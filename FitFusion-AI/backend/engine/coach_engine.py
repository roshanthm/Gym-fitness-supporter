import json
import os
from pathlib import Path
import urllib.error
import urllib.request


DEFAULT_GEMINI_MODEL = "gemini-3-flash-preview"
GEMINI_FALLBACK_MODELS = (
    "gemini-3-flash-preview",
    "gemini-3.5-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-3.5-flash",
    "gemini-flash-latest",
)
BACKEND_ROOT = Path(__file__).resolve().parent.parent


def _load_backend_env_var(key: str, default: str = "") -> str:
    val = os.environ.get(key)
    if val is not None and str(val).strip():
        return str(val).strip()
    env_file = BACKEND_ROOT / ".env"
    if env_file.exists():
        try:
            for line in env_file.read_text(encoding="utf-8").splitlines():
                stripped = line.strip()
                if not stripped or stripped.startswith("#") or "=" not in stripped:
                    continue
                k, v = stripped.split("=", 1)
                if k.strip() == key:
                    cleaned = v.strip().strip('"').strip("'")
                    if cleaned:
                        return cleaned
        except OSError:
            pass
    return default


def _fmt_sec(sec_val) -> str:
    sec = max(0, int(round(float(sec_val or 0))))
    return f"{sec // 60:02d}:{sec % 60:02d}"


def _clean_exercise_name(ex_id: str, catalog_map: dict) -> str:
    if ex_id in catalog_map:
        return catalog_map[ex_id].get("name") or ex_id.replace("_", " ").title()
    return str(ex_id or "").replace("_", " ").title()


def _detect_exercise_id(text: str, catalog_map: dict, history: list) -> str | None:
    lower = (text or "").lower()
    aliases = {
        "squat": ["squat", "squats"],
        "bicep_curl": ["bicep", "curl", "curls", "arm curl"],
        "lunge": ["lunge", "lunges"],
        "plank": ["plank", "planks"],
        "pushup": ["pushup", "push-up", "push up", "pushups"],
        "overhead_press": ["overhead press", "shoulder press", "press"],
        "lateral_raise": ["lateral raise", "side raise"],
        "leg_raise": ["leg raise", "leg raises"],
        "knee_raise": ["knee raise", "knee raises"],
        "situp": ["situp", "sit-up", "sit up"],
        "crunch": ["crunch", "crunches"],
        "pullup": ["pullup", "pull-up", "pull up"],
    }
    for ex_id, words in aliases.items():
        if any(w in lower for w in words):
            return ex_id
    for ex_id, meta in catalog_map.items():
        name_l = str(meta.get("name", "")).lower()
        if ex_id in lower or (name_l and name_l in lower):
            return ex_id

    follow_up_cues = [
        "that",
        "it",
        "this exercise",
        "same exercise",
        "second",
        "first",
        "more detail",
        "fix it",
        "these mistakes",
        "those mistakes",
    ]
    if any(cue in lower for cue in follow_up_cues):
        for msg in reversed(history or []):
            content = str(msg.get("content", "")).lower()
            for ex_id, words in aliases.items():
                if any(w in content for w in words):
                    return ex_id
    return None


def _classify_intent(text: str, history: list, has_video: bool) -> str:
    lower = (text or "").lower()

    if any(k in lower for k in ["improved", "improvement", "better than", "compared to", "has my form"]):
        return "form_improvement_check"

    if any(k in lower for k in ["which exercise", "what exercise", "practise", "practice next"]):
        return "exercise_priority"

    if any(
        k in lower
        for k in [
            "video",
            "upload",
            "last analysis",
            "last report",
            "report",
            "these mistakes",
            "mistakes",
            "form score",
            "explain my last",
        ]
    ):
        if "video" in lower or "last" in lower or "report" in lower or "these mistakes" in lower or has_video:
            return "video_analysis_review"

    if any(
        k in lower
        for k in [
            "build a training plan",
            "training plan",
            "workout plan",
            "program",
            "schedule",
            "routine",
            "what workout",
            "recommend a workout",
        ]
    ):
        return "build_training_plan"

    if any(
        k in lower
        for k in [
            "progress",
            "history",
            "today",
            "this week",
            "stats",
            "consistency",
            "improve in my next",
            "next session",
            "next workout",
            "what should i improve",
            "skipped",
            "incomplete",
        ]
    ):
        return "progress_and_next_session"

    if any(
        k in lower
        for k in [
            "technique",
            "form",
            "inconsistent",
            "posture",
            "camera",
            "how do i do",
            "setup",
            "cue",
            "fix my",
        ]
    ):
        return "exercise_coaching"

    if any(k in lower for k in ["diet", "eat", "meal", "calorie", "kcal", "nutrition", "protein", "hydrate"]):
        return "nutrition_guidance"

    if history:
        for msg in reversed(history):
            if msg.get("intent"):
                return msg["intent"]
    return "progress_and_next_session"


def _mode_framing(mode: str) -> str:
    if mode == "Mindset":
        return "Mindset focus: maintain calm breathing cadence and deliberate tempo through each repetition."
    if mode == "Balance":
        return "Balance focus: prioritize symmetric joint alignment and controlled range of motion over speed."
    return "Power focus: maintain crisp execution under progressive working sets and measurable targets."


def _plan_for_exercise(ex_id: str, workout_plans: list) -> dict | None:
    for plan in workout_plans or []:
        for pex in plan.get("exercises", []):
            if pex.get("poseId") == ex_id:
                return plan
    return None


class CoachEngine:
    """
    AXION INTELLIGENCE backend reasoning engine.
    - Integrates securely with Google Gemini API when GEMINI_API_KEY is configured on backend.
    - Preserves a real deterministic diagnostic engine as an honest fallback when keys are absent,
      rate-limited, timed out, or unreachable.
    - Reads Pose AI reports, live session snapshots, WorkoutTracker stats, and guided history
      without fabricating metrics or modifying Pose AI logic.
    """

    def __init__(self, processor, tracker):
        self.processor = processor
        self.tracker = tracker

    def get_provider_status(self) -> dict:
        gemini_key = _load_backend_env_var("GEMINI_API_KEY", "")
        gemini_model = _load_backend_env_var("GEMINI_MODEL", DEFAULT_GEMINI_MODEL)
        return {
            "provider": "google_gemini" if gemini_key else "deterministic_fallback",
            "gemini_configured": bool(gemini_key),
            "model": gemini_model if gemini_key else "axion_diagnostic_v2",
            "fallback_available": True,
        }

    def _build_grounding_bundle(self, client_context: dict) -> dict:
        stats = self.tracker.get_dashboard()
        catalog = self.processor.get_catalog()
        catalog_map = {item["id"]: item for item in catalog}

        ctx = client_context or {}
        return {
            "stats": stats,
            "catalog": catalog,
            "catalog_map": catalog_map,
            "last_video": ctx.get("last_video_analysis") or None,
            "video_source": ctx.get("last_video_source") or "",
            "last_rt": ctx.get("last_realtime_stats") or None,
            "guided_history": ctx.get("guided_workout_history") or [],
            "active_workout": ctx.get("active_workout") or None,
            "workout_plans": ctx.get("workout_plans") or [],
            "athlete_goal": ctx.get("athlete_goal") or "Not set",
            "logged_kcal": int(ctx.get("logged_kcal") or 0),
            "run_km": ctx.get("run_km") or None,
        }

    def _summarize_video_errors(self, details: list) -> tuple[dict, list, list]:
        issue_counts = {}
        observed_items = []
        correction_items = []
        seen_corr = set()

        for d in details or []:
            explain = d.get("explain") or {}
            title = explain.get("title") or d.get("stage") or "Form deviation"
            ts = _fmt_sec(d.get("timestamp", 0))
            meas_label = explain.get("measured_label")
            meas_val = explain.get("measured_value")
            exp_range = explain.get("expected_range")

            meas_str = ""
            if meas_label and meas_val is not None:
                meas_str = f" ({meas_label}: {meas_val}"
                if exp_range:
                    meas_str += f", expected {exp_range}"
                meas_str += ")"

            entry = issue_counts.setdefault(
                title,
                {
                    "count": 0,
                    "first_ts": ts,
                    "sample_meas": meas_str,
                    "body_part": explain.get("body_part") or "",
                    "correction": explain.get("correction") or "",
                },
            )
            entry["count"] += 1
            if len(observed_items) < 6:
                observed_items.append(f"[{ts}] {title}{meas_str}")

            corr = explain.get("correction")
            if corr and corr not in seen_corr:
                seen_corr.add(corr)
                correction_items.append(f"{title}: {corr}")

        return issue_counts, observed_items, correction_items

    def generate_proactive_brief(self, mode: str = "Power", client_context: dict = None) -> dict:
        bundle = self._build_grounding_bundle(client_context or {})
        catalog_map = bundle["catalog_map"]
        last_video = bundle["last_video"]
        video_source = bundle["video_source"]
        last_rt = bundle["last_rt"]
        workout_plans = bundle["workout_plans"]

        # Prefer latest video analysis; fall back to latest live Pose AI snapshot if present
        if last_video:
            ex_id = str(last_video.get("type", "squat"))
            ex_name = _clean_exercise_name(ex_id, catalog_map)
            details = last_video.get("details") or []
            form_score = last_video.get("form_score")
            assessment = last_video.get("form_assessment") or {}
            insufficient = bool(assessment.get("insufficient_data"))
            issue_counts, _, _ = self._summarize_video_errors(details)

            if ex_id == "plank":
                hold_sec = float(last_video.get("hold_sec", 0))
                aligned_sec = float(last_video.get("correct_hold_sec", 0))
                metric_summary = f"{hold_sec:.1f}s hold ({aligned_sec:.1f}s aligned)"
                compare_target = f"Aim to raise aligned plank time above {aligned_sec:.1f}s/{hold_sec:.1f}s while keeping posture events below {len(details)}."
            else:
                total_r = int(last_video.get("total_reps", 0))
                clean_r = int(last_video.get("clean_reps", 0))
                metric_summary = f"{clean_r}/{total_r} clean reps"
                compare_target = f"Compare clean reps ({clean_r}/{total_r}) and form score ({'N/A' if insufficient else f'{form_score}/100'}) on your next {ex_name} video or set."

            if issue_counts:
                top_title, top_meta = max(issue_counts.items(), key=lambda kv: kv[1]["count"])
                priority_issue = f"{top_title} ({top_meta['count']}x in {ex_name} clip{top_meta['sample_meas']})"
                improvement_priority = (
                    top_meta["correction"]
                    or f"Stabilize {top_meta['body_part'] or 'joint alignment'} before increasing load or tempo."
                )
            elif insufficient:
                priority_issue = "Insufficient pose coverage in clip"
                improvement_priority = "Reposition camera so all required joints remain visible throughout the full movement."
            else:
                priority_issue = "No form deviations flagged"
                improvement_priority = f"Maintain {ex_name} consistency and progress controlled volume."

            guidance = (catalog_map.get(ex_id) or {}).get("camera_guidance") or {}
            practice_focus = (
                f"Rehearse {ex_name} in Pose AI ({guidance.get('preferred_view', 'recommended camera angle')}) — "
                f"{guidance.get('tip', 'keep full range of motion controlled.')}"
            )

            rel_plan = _plan_for_exercise(ex_id, workout_plans)
            actions = [
                {"type": "launch_pose", "poseId": ex_id, "label": f"Practise {ex_name} in Pose AI"},
                {"type": "navigate", "screen": 7, "label": "Review Video Report"},
            ]
            if rel_plan:
                actions.append(
                    {"type": "start_workout", "planId": rel_plan["id"], "label": f"Start {rel_plan['name']}"}
                )

            return {
                "has_observation": True,
                "source_type": "video_analysis",
                "source_label": video_source or f"{ex_name} video",
                "exercise_id": ex_id,
                "exercise_name": ex_name,
                "score_label": "Insufficient Data" if insufficient else f"{form_score}/100",
                "metric_summary": metric_summary,
                "priority_issue": priority_issue,
                "improvement_priority": improvement_priority,
                "practice_focus": practice_focus,
                "measurable_target": compare_target,
                "follow_up_question": f"Explain the mistakes in my last {ex_name} video analysis",
                "actions": actions,
            }

        if last_rt:
            ex_id = str(last_rt.get("exercise", "squat"))
            ex_name = last_rt.get("exercise_name") or _clean_exercise_name(ex_id, catalog_map)
            total_r = int(last_rt.get("total_reps", 0))
            clean_r = int(last_rt.get("clean_reps", 0))
            total_err = int(last_rt.get("total_errors", 0))
            form_score = last_rt.get("form_score")
            err_list = last_rt.get("errors") or []
            top_err = (err_list[0].get("explain") or {}).get("title") or err_list[0].get("stage") if err_list else None

            return {
                "has_observation": True,
                "source_type": "live_pose",
                "source_label": f"Live Pose AI ({ex_name})",
                "exercise_id": ex_id,
                "exercise_name": ex_name,
                "score_label": f"{form_score}/100" if form_score is not None else "Live",
                "metric_summary": f"{clean_r}/{total_r} clean · {total_err} errors",
                "priority_issue": top_err or ("Minor form deviations" if total_err > 0 else "No live errors flagged"),
                "improvement_priority": f"Keep {ex_name} reps controlled while monitoring real-time cues.",
                "practice_focus": f"Complete a full target set of {ex_name} and compare error count ({total_err}).",
                "measurable_target": f"Reduce live errors below {total_err} on your next {ex_name} set.",
                "follow_up_question": f"What should I improve in my {ex_name} form?",
                "actions": [
                    {"type": "launch_pose", "poseId": ex_id, "label": f"Continue {ex_name} in Pose AI"},
                ],
            }

        return {
            "has_observation": False,
            "source_type": "none",
            "source_label": "No Pose AI report yet",
            "priority_issue": "No recent Pose AI video or live session recorded",
            "improvement_priority": "Run a Pose AI demo or live camera set so Axion Intelligence can diagnose real form patterns.",
            "practice_focus": "Start with Squat, Bicep Curl, Lunge, or Plank in Pose AI.",
            "measurable_target": "Establish a baseline form score and clean-rep ratio.",
            "follow_up_question": "Which exercise should I practise first?",
            "actions": [
                {"type": "navigate", "screen": 7, "label": "Open Pose AI"},
                {"type": "navigate", "screen": 4, "label": "Browse Workouts"},
            ],
        }

    def get_contextual_suggestions(self, mode: str = "Power", client_context: dict = None) -> list:
        bundle = self._build_grounding_bundle(client_context or {})
        suggestions = []

        if bundle["last_video"]:
            v_name = _clean_exercise_name(bundle["last_video"].get("type", ""), bundle["catalog_map"])
            suggestions.append(f"Explain my last {v_name} analysis")
            suggestions.append("Why am I making these mistakes?")
        else:
            suggestions.append("What should I improve?")
            suggestions.append("Which exercise should I practise?")

        suggestions.append("Has my form improved?")
        suggestions.append("What should I focus on in my next workout?")

        if mode == "Mindset":
            suggestions.append("Build a training plan based on my current workout level")
        elif mode == "Balance":
            suggestions.append("Explain the correct technique for Plank")
        else:
            suggestions.append("Why is my squat technique inconsistent?")

        seen = set()
        out = []
        for s in suggestions:
            if s not in seen:
                seen.add(s)
                out.append(s)
        return out[:6]

    def _deterministic_response(self, message: str, mode: str, history: list, bundle: dict) -> dict:
        stats = bundle["stats"]
        catalog_map = bundle["catalog_map"]
        last_video = bundle["last_video"]
        video_source = bundle["video_source"]
        last_rt = bundle["last_rt"]
        guided_history = bundle["guided_history"]
        active_workout = bundle["active_workout"]
        workout_plans = bundle["workout_plans"]

        ex_id = _detect_exercise_id(message, catalog_map, history)
        intent = _classify_intent(message, history, has_video=bool(last_video))

        data_sources = ["Pose AI Catalog (/api/exercises)", "Workout History (/api/stats)"]
        if last_video:
            data_sources.append(f"Last Video Report ({video_source or last_video.get('type', 'video')})")
        if last_rt:
            data_sources.append(f"Live Pose Session ({last_rt.get('exercise_name', last_rt.get('exercise'))})")
        if guided_history:
            data_sources.append(f"Guided Workouts ({len(guided_history)} logged)")

        today_reps = int(stats.get("today", {}).get("total_reps", 0))
        week_reps = int(stats.get("week", {}).get("total_reps", 0))
        week_days = int(stats.get("week", {}).get("days_worked_out", 0))
        weekly_goal = int(stats.get("goals", {}).get("weekly", {}).get("total_workouts", 5))
        recent_sessions = stats.get("recent_sessions", [])

        # Helper to build consistent 5-part coaching sections
        def make_five_part_sections(
            observed: list,
            why_matters: list,
            practise: list,
            next_session: list,
            compare_target: list,
        ) -> list:
            return [
                {"heading": "1. What Was Observed", "tag": "Observed", "items": observed},
                {"heading": "2. Why It Matters", "tag": "Interpretation", "items": why_matters},
                {"heading": "3. What to Practise", "tag": "Guidance", "items": practise},
                {"heading": "4. Next-Session Focus", "tag": "Guidance", "items": next_session},
                {"heading": "5. Measurable Result to Compare", "tag": "Target", "items": compare_target},
            ]

        # ------------------------------------------------------------------
        # 1. VIDEO ANALYSIS EXPLANATION
        # ------------------------------------------------------------------
        if intent == "video_analysis_review":
            if not last_video:
                return {
                    "title": "No Pose AI Report Available Yet",
                    "answer": (
                        "There is no recent Pose AI video analysis report in this session yet, so I cannot "
                        "report specific movement errors from your form. Once you analyze a video or demo clip "
                        "in Pose AI, I will break down every timestamped issue and measured angle."
                    ),
                    "mode": mode,
                    "intent": intent,
                    "insights": [
                        {"label": "Pose AI Report", "value": "None loaded", "kind": "observed"},
                        {"label": "Weekly Logged", "value": f"{week_reps} reps/s", "kind": "observed"},
                    ],
                    "sections": [
                        {
                            "heading": "What Was Observed",
                            "tag": "Observed",
                            "items": [
                                "No analyzed video report is present in your active session.",
                                f"Backend history currently shows {week_reps} total reps/seconds across {week_days} active day(s) this week.",
                            ],
                        },
                        {
                            "heading": "Next Step & General Guidance",
                            "tag": "Guidance",
                            "items": [
                                "Open Pose AI and upload a workout video or click Demo: Squat, Bicep Curl, Plank, or Lunge.",
                                "Return here to get a full 5-part diagnostic breakdown and corrective plan.",
                            ],
                        },
                    ],
                    "actions": [
                        {"type": "navigate", "screen": 7, "label": "Open Pose AI Video Review"},
                        {"type": "navigate", "screen": 4, "label": "Open Workouts"},
                    ],
                    "follow_ups": [
                        "Which exercise should I practise?",
                        "Build a training plan based on my current workout level",
                    ],
                    "data_sources": data_sources,
                    "provider": "deterministic_fallback",
                    "model": "axion_diagnostic_v2",
                    "fallback_used": True,
                    "fallback_reason": "deterministic_default",
                }

            v_type = str(last_video.get("type", "exercise"))
            v_name = _clean_exercise_name(v_type, catalog_map)
            form_score = last_video.get("form_score")
            assessment = last_video.get("form_assessment") or {}
            insufficient = bool(assessment.get("insufficient_data"))
            details = last_video.get("details") or []
            issue_counts, observed_items, correction_items = self._summarize_video_errors(details)
            guidance = (catalog_map.get(v_type) or {}).get("camera_guidance") or {}

            if v_type == "plank":
                hold_sec = float(last_video.get("hold_sec", 0))
                aligned_sec = float(last_video.get("correct_hold_sec", 0))
                align_pct = round((aligned_sec / hold_sec) * 100) if hold_sec > 0 else 0
                insights = [
                    {"label": "Exercise", "value": v_name, "kind": "observed"},
                    {"label": "Form Score", "value": "Insufficient" if insufficient else f"{form_score}/100", "kind": "observed"},
                    {"label": "Aligned Hold", "value": f"{aligned_sec:.1f}s / {hold_sec:.1f}s ({align_pct}%)", "kind": "observed"},
                    {"label": "Posture Events", "value": str(len(details)), "kind": "observed"},
                ]
                overview = (
                    f"Your {v_name} analysis ({video_source or 'video'}) measured {hold_sec:.1f}s total hold "
                    f"with {aligned_sec:.1f}s in aligned posture ({align_pct}%) and a form score of "
                    f"{'Insufficient Data' if insufficient else f'{form_score}/100'}."
                )
                compare_items = [
                    f"Compare aligned hold percentage ({align_pct}%) and total posture events ({len(details)}) on your next {v_name} clip."
                ]
            else:
                total_r = int(last_video.get("total_reps", 0))
                clean_r = int(last_video.get("clean_reps", 0))
                partial_r = int(last_video.get("incomplete_reps", 0))
                insights = [
                    {"label": "Exercise", "value": v_name, "kind": "observed"},
                    {"label": "Form Score", "value": "Insufficient" if insufficient else f"{form_score}/100", "kind": "observed"},
                    {"label": "Clean Reps", "value": f"{clean_r}/{total_r} ({partial_r} partial)", "kind": "observed"},
                    {"label": "Issues Flagged", "value": str(len(details)), "kind": "observed"},
                ]
                overview = (
                    f"Your {v_name} video ({video_source or 'uploaded clip'}) logged {total_r} completed reps "
                    f"({clean_r} clean, {max(0, total_r - clean_r)} imperfect, {partial_r} partial) and scored "
                    f"{'Insufficient Data' if insufficient else f'{form_score}/100'}."
                )
                compare_items = [
                    f"Aim to improve clean reps from {clean_r}/{total_r} and raise form score above {'baseline' if insufficient else f'{form_score}/100'}."
                ]

            if issue_counts:
                top_title, top_meta = max(issue_counts.items(), key=lambda kv: kv[1]["count"])
                overview += f" The highest-frequency issue was '{top_title}' ({top_meta['count']}x)."
                why_items = [
                    f"'{top_title}' occurred {top_meta['count']} time(s){top_meta['sample_meas']}.",
                    f"Consistent {top_meta['body_part'] or 'joint'} alignment keeps force balanced across repetitions and maintains reliable landmark tracking.",
                ]
            else:
                why_items = ["No repeated form deviations were flagged across the analyzed frames."]

            practise_items = correction_items or [
                f"Perform controlled {v_name} sets using {guidance.get('preferred_view', 'recommended camera placement')}."
            ]
            next_items = [
                f"Camera setup: {guidance.get('preferred_view', 'Front/45° view')} — {guidance.get('tip', 'keep required body parts inside the frame.')}",
                _mode_framing(mode),
            ]

            rel_plan = _plan_for_exercise(v_type, workout_plans)
            actions = [
                {"type": "launch_pose", "poseId": v_type, "label": f"Practise {v_name} in Pose AI"},
                {"type": "navigate", "screen": 7, "label": "Inspect Video Report"},
            ]
            if rel_plan:
                actions.append({"type": "start_workout", "planId": rel_plan["id"], "label": f"Start {rel_plan['name']}"})

            return {
                "title": f"{v_name} Video Diagnostic",
                "answer": overview,
                "mode": mode,
                "intent": intent,
                "insights": insights,
                "sections": make_five_part_sections(
                    observed=observed_items or [overview],
                    why_matters=why_items,
                    practise=practise_items,
                    next_session=next_items,
                    compare_target=compare_items,
                ),
                "actions": actions,
                "follow_ups": [
                    f"Which exercise should I practise to improve {v_name}?",
                    "Has my form improved?",
                    "What should I focus on in my next workout?",
                ],
                "data_sources": data_sources,
                "provider": "deterministic_fallback",
                "model": "axion_diagnostic_v2",
                "fallback_used": True,
                "fallback_reason": "deterministic_default",
            }

        # ------------------------------------------------------------------
        # 2. FORM IMPROVEMENT CHECK ("Has my form improved?")
        # ------------------------------------------------------------------
        if intent == "form_improvement_check":
            target_id = ex_id or (last_video.get("type") if last_video else None) or (last_rt.get("exercise") if last_rt else None)
            ex_sessions = [s for s in recent_sessions if not target_id or s.get("exercise") == target_id]
            target_label = _clean_exercise_name(target_id, catalog_map) if target_id else "All Exercises"

            if len(ex_sessions) >= 2:
                # recent_sessions is newest-first
                newest = ex_sessions[0]
                older = ex_sessions[1]
                new_rate = round(int(newest.get("errors", 0)) / max(1, int(newest.get("count", 1))), 2)
                old_rate = round(int(older.get("errors", 0)) / max(1, int(older.get("count", 1))), 2)
                delta = round(old_rate - new_rate, 2)
                trend = "improved (fewer errors per rep)" if delta > 0 else ("more errors per rep" if delta < 0 else "unchanged")

                observed_items = [
                    f"Latest saved {target_label} session ({newest.get('timestamp')}): {newest.get('count')} reps/s with {newest.get('errors')} errors ({new_rate} err/rep).",
                    f"Previous saved session ({older.get('timestamp')}): {older.get('count')} reps/s with {older.get('errors')} errors ({old_rate} err/rep).",
                ]
                if last_video:
                    observed_items.append(
                        f"Current video report ({_clean_exercise_name(last_video.get('type', ''), catalog_map)}): form score {last_video.get('form_score')}/100."
                    )
                answer = f"Comparing your two most recent saved {target_label} sessions, your error rate is {trend} ({old_rate} → {new_rate} errors/rep)."
                compare_items = [f"Track error rate below {new_rate} errors/rep on your next saved session."]
            else:
                observed_items = [
                    f"Only {len(ex_sessions)} saved backend session(s) exist for {target_label}, which is insufficient for a multi-session trend comparison.",
                ]
                if last_video:
                    observed_items.append(
                        f"Current baseline from video report: {_clean_exercise_name(last_video.get('type', ''), catalog_map)} scored {last_video.get('form_score')}/100."
                    )
                answer = (
                    f"There is not enough multi-session history for {target_label} to confirm whether form has improved over time yet. "
                    "I have recorded your current baseline so you can compare after saving another Pose AI set or video."
                )
                compare_items = ["Save at least 2 Pose AI sets or video reviews for the same exercise to compare error rates and form scores."]

            return {
                "title": f"Form Trend Check · {target_label}",
                "answer": answer,
                "mode": mode,
                "intent": intent,
                "insights": [
                    {"label": "Scope", "value": target_label, "kind": "observed"},
                    {"label": "Saved Sessions", "value": str(len(ex_sessions)), "kind": "observed"},
                    {"label": "Video Baseline", "value": f"{last_video.get('form_score')}/100" if last_video else "None", "kind": "observed"},
                ],
                "sections": make_five_part_sections(
                    observed=observed_items,
                    why_matters=["Comparing error rate per repetition across sessions shows whether alignment cues are sticking under fatigue."],
                    practise=[f"Complete a controlled set of {target_label if target_id else 'your target exercise'} in Pose AI and click Finish & Save."],
                    next_session=[_mode_framing(mode)],
                    compare_target=compare_items,
                ),
                "actions": [
                    {"type": "launch_pose", "poseId": target_id or "squat", "label": f"Run {target_label if target_id else 'Squat'} in Pose AI"},
                    {"type": "navigate", "screen": 6, "label": "View Analytics"},
                ],
                "follow_ups": [
                    "What should I improve?",
                    "Build a training plan based on my current workout level",
                ],
                "data_sources": data_sources,
                "provider": "deterministic_fallback",
                "model": "axion_diagnostic_v2",
                "fallback_used": True,
                "fallback_reason": "deterministic_default",
            }

        # ------------------------------------------------------------------
        # 3. EXERCISE PRIORITY ("Which exercise should I practise?")
        # ------------------------------------------------------------------
        if intent == "exercise_priority":
            error_by_ex = {}
            count_by_ex = {}
            for s in recent_sessions:
                ex = s.get("exercise", "squat")
                error_by_ex[ex] = error_by_ex.get(ex, 0) + int(s.get("errors", 0))
                count_by_ex[ex] = count_by_ex.get(ex, 0) + int(s.get("count", 0))

            if last_video and (last_video.get("details") or []):
                priority_id = str(last_video.get("type"))
                reason_obs = (
                    f"Your latest video report ({_clean_exercise_name(priority_id, catalog_map)}) flagged "
                    f"{len(last_video.get('details') or [])} form issue(s) with score {last_video.get('form_score')}/100."
                )
            elif error_by_ex:
                priority_id = max(error_by_ex.keys(), key=lambda k: error_by_ex[k] / max(1, count_by_ex.get(k, 1)))
                reason_obs = (
                    f"In saved backend history, {_clean_exercise_name(priority_id, catalog_map)} has "
                    f"{error_by_ex[priority_id]} form errors across {count_by_ex[priority_id]} logged reps/s."
                )
            else:
                priority_id = "squat"
                reason_obs = "No exercise errors are recorded yet; Squat offers full ML form-alignment diagnostics to establish a baseline."

            p_name = _clean_exercise_name(priority_id, catalog_map)
            guidance = (catalog_map.get(priority_id) or {}).get("camera_guidance") or {}
            rel_plan = _plan_for_exercise(priority_id, workout_plans)
            actions = [{"type": "launch_pose", "poseId": priority_id, "label": f"Practise {p_name} in Pose AI"}]
            if rel_plan:
                actions.append({"type": "start_workout", "planId": rel_plan["id"], "label": f"Start {rel_plan['name']}"})

            return {
                "title": f"Priority Practice: {p_name}",
                "answer": f"Based on your available Axion observations, {p_name} is the highest-value movement to practise next. {reason_obs}",
                "mode": mode,
                "intent": intent,
                "insights": [
                    {"label": "Priority Exercise", "value": p_name, "kind": "guidance"},
                    {"label": "Camera View", "value": guidance.get("preferred_view", "Front/45°"), "kind": "guidance"},
                ],
                "sections": make_five_part_sections(
                    observed=[reason_obs],
                    why_matters=[f"Addressing the movement with the most flagged deviations improves overall workout quality before adding volume."],
                    practise=[f"Set up {guidance.get('preferred_view', 'recommended camera angle')} — {guidance.get('tip', 'keep required joints in frame.')}"],
                    next_session=[f"Run 2–3 slow, deliberate sets of {p_name} focusing on clean form cues.", _mode_framing(mode)],
                    compare_target=[f"Compare your clean-rep count and error count for {p_name} against your current baseline."],
                ),
                "actions": actions,
                "follow_ups": [
                    f"Explain the correct technique for {p_name}",
                    "Build a training plan based on my current workout level",
                ],
                "data_sources": data_sources,
                "provider": "deterministic_fallback",
                "model": "axion_diagnostic_v2",
                "fallback_used": True,
                "fallback_reason": "deterministic_default",
            }

        # ------------------------------------------------------------------
        # 4. BUILD ADAPTIVE TRAINING PLAN
        # ------------------------------------------------------------------
        if intent == "build_training_plan":
            lower_msg = message.lower()
            incomplete_runs = [h for h in guided_history if h.get("completionStatus") in ("ended_early", "completed_with_skips")]
            completed_runs = [h for h in guided_history if h.get("completionStatus") == "completed"]

            if week_days >= 4 or len(completed_runs) >= 3:
                fitness_level = "Consistent / Intermediate"
            elif week_days >= 1 or week_reps > 0 or guided_history:
                fitness_level = "Building Consistency"
            else:
                fitness_level = "Baseline / Starting Out"

            chosen_plan_id = "full_body_foundation"
            reason = "Balances lower-body, push, arm, and core mechanics supported by live Pose AI coaching."

            if any(k in lower_msg for k in ["core", "plank", "abs", "stability"]):
                chosen_plan_id = "core_stability_flow"
                reason = "Matches your core focus using live plank alignment timing and trunk control."
            elif any(k in lower_msg for k in ["leg", "lower", "squat", "lunge"]):
                chosen_plan_id = "lower_body_power"
                reason = "Targets leg strength and knee-tracking alignment monitored by Squat and Lunge ML detectors."
            elif any(k in lower_msg for k in ["upper", "arm", "bicep", "push", "shoulder"]):
                chosen_plan_id = "upper_body_sculpt"
                reason = "Targets pushing mechanics, bicep curl posture, and shoulder raises."
            elif len(incomplete_runs) > len(completed_runs) and fitness_level != "Consistent / Intermediate":
                chosen_plan_id = "core_stability_flow"
                reason = (
                    f"Observed {len(incomplete_runs)} incomplete/skipped session(s) out of {len(guided_history)}; "
                    "a shorter 12-minute Core & Stability session supports higher completion consistency."
                )
            elif last_video and last_video.get("type") in ("squat", "lunge") and int(last_video.get("form_score") or 100) < 90:
                chosen_plan_id = "lower_body_power"
                reason = f"Your last {last_video.get('type')} analysis scored {last_video.get('form_score')}/100; this plan reinforces lower-body alignment."

            plan_obj = next((p for p in workout_plans if p.get("id") == chosen_plan_id), None)
            plan_name = plan_obj.get("name", "Full Body Workout") if plan_obj else "Full Body Workout"
            plan_exercises = (plan_obj or {}).get("exercises", [])
            plan_lines = [
                f"{ex['name']}: {ex['sets']} sets × {ex['targetValue']} {'s hold' if ex.get('targetType') == 'hold' else 'reps'} (Rest {ex['restSec']}s)"
                for ex in plan_exercises
            ]

            return {
                "title": f"Adaptive Plan: {plan_name}",
                "answer": (
                    f"Based on your tracked activity ({week_days}/{weekly_goal} active days, {week_reps} logged reps/s, "
                    f"{len(guided_history)} guided sessions), your observed stage is {fitness_level}. Recommended program: {plan_name}."
                ),
                "mode": mode,
                "intent": intent,
                "insights": [
                    {"label": "Observed Level", "value": fitness_level, "kind": "observed"},
                    {"label": "Weekly Activity", "value": f"{week_days}/{weekly_goal} days", "kind": "observed"},
                    {"label": "Recommended", "value": plan_name, "kind": "guidance"},
                ],
                "sections": make_five_part_sections(
                    observed=[f"{week_days}/{weekly_goal} active days this week; {len(guided_history)} guided workout(s) logged."],
                    why_matters=[reason],
                    practise=plan_lines or ["Follow the guided sequence inside Workouts."],
                    next_session=[f"Launch {plan_name} with Pose AI tracking enabled for clean-rep verification.", _mode_framing(mode)],
                    compare_target=["Compare completed sets percentage and total clean reps after finishing the session."],
                ),
                "actions": [
                    {"type": "start_workout", "planId": chosen_plan_id, "label": f"Start {plan_name}"},
                    {"type": "navigate", "screen": 4, "label": "View All Plans"},
                ],
                "follow_ups": [
                    "What should I focus on in my next workout?",
                    "Has my form improved?",
                ],
                "data_sources": data_sources,
                "provider": "deterministic_fallback",
                "model": "axion_diagnostic_v2",
                "fallback_used": True,
                "fallback_reason": "deterministic_default",
            }

        # ------------------------------------------------------------------
        # 5. EXERCISE TECHNIQUE COACHING
        # ------------------------------------------------------------------
        if intent == "exercise_coaching" or ex_id:
            target_id = ex_id or (last_video.get("type") if last_video else None) or "squat"
            meta = catalog_map.get(target_id)
            target_name = _clean_exercise_name(target_id, catalog_map)

            ex_sessions = [s for s in recent_sessions if s.get("exercise") == target_id]
            total_ex_count = sum(int(s.get("count", 0)) for s in ex_sessions)
            total_ex_err = sum(int(s.get("errors", 0)) for s in ex_sessions)
            daily_goal = int(stats.get("goals", {}).get("daily", {}).get(target_id, 0))
            today_ex_done = int(stats.get("today", {}).get("exercises", {}).get(target_id, 0))

            observed_bullets = []
            if last_video and last_video.get("type") == target_id:
                v_details = last_video.get("details") or []
                observed_bullets.append(
                    f"Latest video review ({video_source or target_id}): score {last_video.get('form_score')}/100 with {len(v_details)} flagged event(s)."
                )
                for d in v_details[:3]:
                    exp = d.get("explain") or {}
                    if exp.get("title"):
                        val = f" ({exp.get('measured_label')}: {exp.get('measured_value')})" if exp.get("measured_value") is not None else ""
                        observed_bullets.append(f"[{_fmt_sec(d.get('timestamp', 0))}] {exp.get('title')}{val}.")
            if last_rt and last_rt.get("exercise") == target_id:
                observed_bullets.append(
                    f"Latest live session: {last_rt.get('total_reps', 0)} reps, {last_rt.get('total_errors', 0)} errors, score {last_rt.get('form_score', 0)}/100."
                )
            if ex_sessions:
                observed_bullets.append(
                    f"Saved backend history ({len(ex_sessions)} session(s)): {total_ex_count} total {'sec' if target_id == 'plank' else 'reps'} with {total_ex_err} logged form errors."
                )
            if not observed_bullets:
                observed_bullets.append(f"No {target_name} errors or video clips are recorded in your current session yet.")

            guidance = (meta or {}).get("camera_guidance") or {}
            pref_view = guidance.get("preferred_view", "Front or 45° angled view")
            req_parts = ", ".join(guidance.get("required_parts", ["Full upper & lower body joints"]))
            cam_tip = guidance.get("tip", "Keep required joints unobstructed inside the camera frame.")
            cfg = (meta or {}).get("config") or {}
            engine_desc = (
                "MediaPipe ML full-cycle form & posture detection"
                if (meta or {}).get("has_form_correction")
                else f"RTMPose ONNX angle counter ({cfg.get('down_angle', '--')}° ↔ {cfg.get('up_angle', '--')}°)"
            )

            practise_items = [f"Camera setup: {pref_view} — keep {req_parts} visible. {cam_tip}"]
            for p in workout_plans:
                for pex in p.get("exercises", []):
                    if pex.get("poseId") == target_id and pex.get("instructions"):
                        practise_items.append(f"Execution cue: {pex['instructions']}")
                        break
                if len(practise_items) >= 2:
                    break

            why_items = [
                f"Tracking engine: {engine_desc}.",
                "Consistent joint tracking and controlled tempo prevent missed cycles and asymmetric loading.",
            ]

            rel_plan = _plan_for_exercise(target_id, workout_plans)
            actions = [{"type": "launch_pose", "poseId": target_id, "label": f"Train {target_name} in Pose AI"}]
            if rel_plan:
                actions.append({"type": "start_workout", "planId": rel_plan["id"], "label": f"Start {rel_plan['name']}"})

            return {
                "title": f"{target_name} Technique & Diagnostics",
                "answer": f"Diagnostic breakdown for {target_name}, separating recorded Axion observations from technique and camera setup.",
                "mode": mode,
                "intent": "exercise_coaching",
                "insights": [
                    {"label": "Exercise", "value": target_name, "kind": "observed"},
                    {"label": "Today / Goal", "value": f"{today_ex_done}/{daily_goal or '--'}", "kind": "observed"},
                    {"label": "Saved Errors", "value": str(total_ex_err) if ex_sessions else "No history", "kind": "observed"},
                    {"label": "Camera View", "value": pref_view, "kind": "guidance"},
                ],
                "sections": make_five_part_sections(
                    observed=observed_bullets,
                    why_matters=why_items,
                    practise=practise_items,
                    next_session=[f"Perform a controlled test set of {target_name} in Pose AI.", _mode_framing(mode)],
                    compare_target=[f"Compare clean reps and error count on {target_name} after your next set."],
                ),
                "actions": actions,
                "follow_ups": [
                    f"Explain my last {target_name} analysis",
                    "Has my form improved?",
                ],
                "data_sources": data_sources,
                "provider": "deterministic_fallback",
                "model": "axion_diagnostic_v2",
                "fallback_used": True,
                "fallback_reason": "deterministic_default",
            }

        # ------------------------------------------------------------------
        # 6. NUTRITION QUERY
        # ------------------------------------------------------------------
        if intent == "nutrition_guidance":
            logged_kcal = bundle["logged_kcal"]
            return {
                "title": "Nutrition & Fueling Check",
                "answer": f"You currently have {logged_kcal} kcal logged in Diet Plan today (Axion tracks logged meals, not estimated calorie burn).",
                "mode": mode,
                "intent": intent,
                "insights": [
                    {"label": "Logged Meals", "value": f"{logged_kcal} kcal", "kind": "observed"},
                    {"label": "Active Goal", "value": bundle["athlete_goal"], "kind": "observed"},
                ],
                "sections": [
                    {
                        "heading": "1. What Was Observed",
                        "tag": "Observed",
                        "items": [f"Logged meals today: {logged_kcal} kcal against the 4-meal (1,850 kcal) template."],
                    },
                    {
                        "heading": "2. General Fueling Guidance",
                        "tag": "Guidance",
                        "items": [
                            "Log your meals inside Diet Plan to track daily intake accurately.",
                            _mode_framing(mode),
                        ],
                    },
                ],
                "actions": [{"type": "navigate", "screen": 5, "label": "Open Diet Plan"}],
                "follow_ups": [
                    "What should I focus on in my next workout?",
                    "Build a training plan based on my current workout level",
                ],
                "data_sources": data_sources + ["Diet Plan Context (loggedKcal)"],
                "provider": "deterministic_fallback",
                "model": "axion_diagnostic_v2",
                "fallback_used": True,
                "fallback_reason": "deterministic_default",
            }

        # ------------------------------------------------------------------
        # 7. PROGRESS & NEXT-SESSION IMPROVEMENT (DEFAULT)
        # ------------------------------------------------------------------
        error_by_ex = {}
        count_by_ex = {}
        for sess in recent_sessions:
            ex = sess.get("exercise", "unknown")
            error_by_ex[ex] = error_by_ex.get(ex, 0) + int(sess.get("errors", 0))
            count_by_ex[ex] = count_by_ex.get(ex, 0) + int(sess.get("count", 0))

        observed_progress = [
            f"Today: {today_reps} reps/s logged; This week: {week_reps} total across {week_days}/{weekly_goal} active days.",
        ]
        if guided_history:
            comp_cnt = sum(1 for h in guided_history if h.get("completionStatus") == "completed")
            early_cnt = sum(1 for h in guided_history if h.get("completionStatus") == "ended_early")
            part_cnt = sum(1 for h in guided_history if h.get("completionStatus") == "completed_with_skips")
            observed_progress.append(
                f"Guided workouts: {len(guided_history)} recorded ({comp_cnt} completed, {part_cnt} partial, {early_cnt} ended early)."
            )
        if active_workout and active_workout.get("status") == "in_progress":
            observed_progress.append(
                f"Active guided workout in progress: {active_workout.get('planName')} (Exercise {int(active_workout.get('currentExIdx', 0)) + 1}, Set {active_workout.get('currentSetNum', 1)})."
            )
        if last_video:
            observed_progress.append(
                f"Latest Pose AI video report: {_clean_exercise_name(last_video.get('type', ''), catalog_map)} scored {last_video.get('form_score')}/100 ({len(last_video.get('details') or [])} issues)."
            )

        weakest_ex = None
        if error_by_ex:
            weakest_ex = max(error_by_ex.keys(), key=lambda k: error_by_ex[k] / max(1, count_by_ex.get(k, 1)))

        why_items = []
        practise_items = []
        if weakest_ex and error_by_ex[weakest_ex] > 0:
            w_name = _clean_exercise_name(weakest_ex, catalog_map)
            why_items.append(
                f"{w_name} currently accounts for {error_by_ex[weakest_ex]} errors across {count_by_ex[weakest_ex]} reps/s in your saved history."
            )
            practise_items.append(f"Run a focused {w_name} technique set in Pose AI before progressing load.")
        elif last_video and (last_video.get("details") or []):
            v_name = _clean_exercise_name(last_video.get("type", ""), catalog_map)
            why_items.append(
                f"Your latest {v_name} video flagged {len(last_video.get('details') or [])} form event(s), indicating specific alignment cues to tighten."
            )
            practise_items.append(f"Review the timestamps in your {v_name} report and practise slow-tempo reps.")
        else:
            why_items.append("Building a consistent multi-day baseline lets Axion track clean-rep percentage and error trends accurately.")
            practise_items.append("Complete one guided workout or analyze a Pose AI video to establish your baseline.")

        next_items = [
            f"Target {weekly_goal - week_days} more active day(s) this week." if week_days < weekly_goal else "Weekly day target achieved—focus on clean-rep percentage.",
            _mode_framing(mode),
        ]
        compare_items = [
            f"Compare weekly active days ({week_days}/{weekly_goal}), total reps ({week_reps}), and form score after your next workout."
        ]

        actions = []
        if active_workout and active_workout.get("status") == "in_progress":
            actions.append({"type": "navigate", "screen": 4, "label": f"Resume {active_workout.get('planName')}"})
        else:
            actions.append({"type": "start_workout", "planId": "full_body_foundation", "label": "Start Full Body Workout"})
        if weakest_ex:
            actions.append({"type": "launch_pose", "poseId": weakest_ex, "label": f"Practise {_clean_exercise_name(weakest_ex, catalog_map)}"})
        actions.append({"type": "navigate", "screen": 6, "label": "Open Analytics"})

        return {
            "title": "Training Progress & Next-Session Strategy",
            "answer": (
                f"Your tracked Axion data shows {week_reps} reps/hold seconds across {week_days}/{weekly_goal} "
                f"active day(s) this week and {len(guided_history)} guided session(s)."
            ),
            "mode": mode,
            "intent": intent,
            "insights": [
                {"label": "Today Logged", "value": f"{today_reps} reps/s", "kind": "observed"},
                {"label": "Weekly Days", "value": f"{week_days}/{weekly_goal}", "kind": "observed"},
                {"label": "Guided Sessions", "value": str(len(guided_history)), "kind": "observed"},
                {
                    "label": "Priority",
                    "value": _clean_exercise_name(weakest_ex, catalog_map) if weakest_ex else "Baseline",
                    "kind": "guidance",
                },
            ],
            "sections": make_five_part_sections(
                observed=observed_progress,
                why_matters=why_items,
                practise=practise_items,
                next_session=next_items,
                compare_target=compare_items,
            ),
            "actions": actions,
            "follow_ups": [
                "Explain my last analysis" if last_video else "Which exercise should I practise?",
                "Has my form improved?",
                "Build a training plan based on my current workout level",
            ],
            "data_sources": data_sources,
            "provider": "deterministic_fallback",
            "model": "axion_diagnostic_v2",
            "fallback_used": True,
            "fallback_reason": "deterministic_default",
        }

    def _try_gemini_synthesis(
        self, message: str, mode: str, history: list, base_diag: dict, bundle: dict
    ) -> tuple[dict | None, str]:
        gemini_key = _load_backend_env_var("GEMINI_API_KEY", "")
        if not gemini_key:
            return None, "missing_api_key"

        configured_model = _load_backend_env_var("GEMINI_MODEL", DEFAULT_GEMINI_MODEL)
        candidate_models = []
        for candidate in (configured_model, *GEMINI_FALLBACK_MODELS):
            clean_m = str(candidate or "").strip()
            if clean_m and clean_m not in candidate_models:
                candidate_models.append(clean_m)

        system_prompt = (
            "You are AXION INTELLIGENCE ('Your intelligent training companion'). "
            "You interpret real Pose AI reports, workout history, and live session telemetry. "
            "STRICT RULES:\n"
            "1. Use ONLY the verified telemetry and observations provided in DATA. Never invent numbers, reps, scores, timestamps, calories, or errors.\n"
            "2. Never diagnose injuries, make medical claims, or guarantee injury prevention.\n"
            "3. Distinguish observed facts from general training guidance.\n"
            "4. If no Pose AI report exists in DATA, state that honestly.\n"
            "5. Return strict JSON with keys:\n"
            "   - title (string, concise)\n"
            "   - answer (string, 2-4 clear sentences directly answering the user)\n"
            "   - observed (array of 1-3 short strings)\n"
            "   - why_it_matters (array of 1-2 short strings)\n"
            "   - practise (array of 1-3 short strings)\n"
            "   - next_session (array of 1-2 short strings)\n"
            "   - compare_target (array of 1 short string)\n"
            "   - follow_ups (array of 2-3 short natural follow-up questions)\n"
            f"Coaching mode: {mode}."
        )

        context_payload = {
            "user_question": message,
            "recent_history": history[-6:] if history else [],
            "athlete_goal": bundle["athlete_goal"],
            "last_video_analysis": bundle["last_video"],
            "last_video_source": bundle["video_source"],
            "last_realtime_stats": bundle["last_rt"],
            "workout_stats": {
                "today": bundle["stats"].get("today"),
                "week": bundle["stats"].get("week"),
                "goals": bundle["stats"].get("goals"),
                "recent_sessions": bundle["stats"].get("recent_sessions", [])[:6],
            },
            "guided_workout_history": bundle["guided_history"][:5],
            "deterministic_baseline": {
                "title": base_diag.get("title"),
                "insights": base_diag.get("insights"),
            },
        }

        req_body = json.dumps(
            {
                "contents": [
                    {
                        "role": "user",
                        "parts": [
                            {
                                "text": f"{system_prompt}\n\nDATA:\n{json.dumps(context_payload)}"
                            }
                        ],
                    }
                ],
                "generationConfig": {
                    "temperature": 0.25,
                    "responseMimeType": "application/json",
                },
            }
        ).encode("utf-8")

        last_err_reason = "provider_unavailable"
        for gemini_model in candidate_models:
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{gemini_model}:generateContent?key={gemini_key}"
            )
            req = urllib.request.Request(
                url,
                data=req_body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )

            try:
                with urllib.request.urlopen(req, timeout=14) as resp:
                    raw = json.loads(resp.read().decode("utf-8"))
                txt = raw["candidates"][0]["content"]["parts"][0]["text"]
                parsed = json.loads(txt)
                if not isinstance(parsed, dict) or not parsed.get("answer"):
                    return None, "invalid_provider_response"

                sections = []
                mapping = [
                    ("1. What Was Observed", "Observed", parsed.get("observed")),
                    ("2. Why It Matters", "Interpretation", parsed.get("why_it_matters")),
                    ("3. What to Practise", "Guidance", parsed.get("practise")),
                    ("4. Next-Session Focus", "Guidance", parsed.get("next_session")),
                    ("5. Measurable Result to Compare", "Target", parsed.get("compare_target")),
                ]
                for heading, tag, items in mapping:
                    if isinstance(items, list) and any(str(x).strip() for x in items):
                        sections.append(
                            {
                                "heading": heading,
                                "tag": tag,
                                "items": [str(x).strip() for x in items if str(x).strip()],
                            }
                        )

                follow_ups = parsed.get("follow_ups")
                if not isinstance(follow_ups, list) or not follow_ups:
                    follow_ups = base_diag.get("follow_ups", [])

                return (
                    {
                        **base_diag,
                        "title": str(parsed.get("title") or base_diag["title"]),
                        "answer": str(parsed["answer"]),
                        "sections": sections or base_diag["sections"],
                        "follow_ups": [str(q) for q in follow_ups[:3]],
                        "provider": "google_gemini",
                        "model": gemini_model,
                        "fallback_used": False,
                        "fallback_reason": None,
                    },
                    "ok",
                )
            except urllib.error.HTTPError as err:
                if err.code in (404, 500, 502, 503, 504):
                    last_err_reason = f"http_error_{err.code}"
                    continue
                if err.code == 429:
                    return None, "rate_limited"
                if err.code in (400, 401, 403):
                    return None, f"auth_or_config_error_{err.code}"
                return None, f"http_error_{err.code}"
            except TimeoutError:
                last_err_reason = "timeout"
                continue
            except (urllib.error.URLError, KeyError, IndexError, json.JSONDecodeError, ValueError):
                return None, "provider_unavailable"

        return None, last_err_reason

    def generate_response(
        self,
        message: str,
        mode: str = "Power",
        history: list = None,
        client_context: dict = None,
    ) -> dict:
        clean_msg = (message or "").strip()
        if not clean_msg:
            clean_msg = "What should I improve?"

        bundle = self._build_grounding_bundle(client_context or {})
        base_diag = self._deterministic_response(clean_msg, mode, history or [], bundle)
        gemini_resp, reason = self._try_gemini_synthesis(
            clean_msg, mode, history or [], base_diag, bundle
        )
        if gemini_resp is not None:
            return gemini_resp

        base_diag["fallback_used"] = True
        base_diag["fallback_reason"] = reason
        base_diag["provider"] = "deterministic_fallback"
        base_diag["model"] = "axion_diagnostic_v2"
        return base_diag
