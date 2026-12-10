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
    lower = (text or "").lower().strip()

    # 1. Progress & Training History Comparisons (check multi-session / recurring first)
    if any(
        k in lower
        for k in [
            "has my form improved",
            "form improved",
            "improved",
            "improvement",
            "better than",
            "compared to",
            "progress",
            "training history",
            "previous session",
            "saved session",
            "most common",
            "recurring error",
            "which exercise should i",
            "what exercise should i",
            "practise",
            "practice next",
            "what should i improve",
            "next session",
            "next workout",
            "this week",
            "my stats",
            "consistency",
        ]
    ):
        return "progress_history"

    # 2. Explicit Personalised Pose AI Diagnostics
    if any(
        k in lower
        for k in [
            "last analysis",
            "last report",
            "last squat",
            "last video",
            "last lunge",
            "last plank",
            "last curl",
            "video analysis",
            "video report",
            "video session",
            "squat video",
            "lunge video",
            "plank video",
            "curl video",
            "explain my",
            "my mistakes",
            "mistakes did i",
            "these mistakes",
            "detected error",
            "form score",
        ]
    ):
        return "pose_diagnostics"

    # 3. Workout Planning
    if any(
        k in lower
        for k in [
            "build a training plan",
            "training plan",
            "workout plan",
            "weekly split",
            "program",
            "routine",
            "recommend a workout",
            "what workout",
        ]
    ):
        return "workout_planning"

    # 4. Nutrition & Dietary Knowledge
    if any(
        k in lower
        for k in [
            "unhealthy",
            "healthy food",
            "foods are healthy",
            "foods should i",
            "foods to limit",
            "avoid eating",
            "junk food",
            "food",
            "foods",
            "eat",
            "eating",
            "diet",
            "nutrition",
            "protein",
            "carb",
            "carbs",
            "fat",
            "fats",
            "fiber",
            "sugar",
            "salt",
            "sodium",
            "processed",
            "snack",
            "snacks",
            "breakfast",
            "lunch",
            "dinner",
            "meal",
            "meals",
            "calorie",
            "kcal",
            "hydrate",
            "hydration",
            "water",
            "drink",
        ]
    ):
        return "nutrition"

    # 5. Recovery & Wellness
    if any(
        k in lower
        for k in [
            "recovery",
            "recover",
            "rest between sets",
            "rest day",
            "muscle soreness",
            "soreness",
            "sore",
            "doms",
            "sleep",
            "fatigue",
            "overtraining",
            "warm up",
            "warmup",
            "cool down",
            "stretch",
        ]
    ):
        return "recovery_wellness"

    # 6. General Fitness Knowledge
    if any(
        k in lower
        for k in [
            "stamina",
            "endurance",
            "cardio",
            "strength training",
            "work out every day",
            "exercise every day",
            "beginner",
            "start exercising",
            "flexibility",
            "mobility",
            "aerobic",
            "how often should",
            "how many days",
        ]
    ):
        return "general_fitness"

    # 7. Exercise Technique
    if any(
        k in lower
        for k in [
            "technique",
            "how do i do",
            "how to do",
            "correct form",
            "posture",
            "camera",
            "setup",
            "cue",
            "fix my",
            "squat",
            "lunge",
            "plank",
            "bicep",
            "curl",
            "pushup",
            "push-up",
        ]
    ):
        if "video" in lower and has_video:
            return "pose_diagnostics"
        return "exercise_technique"

    # 8. General Conversation / Greetings
    if any(
        k in lower
        for k in [
            "hello",
            "hi ",
            "hey",
            "good morning",
            "good evening",
            "thank",
            "who are you",
            "what can you do",
            "help me",
        ]
    ) or lower in ("hi", "hey", "hello", "help"):
        return "general_conversation"

    follow_up_phrases = [
        "tell me more",
        "explain more",
        "more detail",
        "why?",
        "what about",
        "examples",
        "how so",
        "and that",
    ]
    if history and any(p in lower for p in follow_up_phrases):
        for msg in reversed(history):
            if msg.get("intent"):
                return msg["intent"]
    return "general_fitness"


def _mode_framing(mode: str) -> str:
    if mode == "Mindset":
        return "Mindset focus: build consistent weekly habits, calm breathing cadence, and full workout completion."
    if mode == "Balance":
        return "Balance focus: prioritize joint alignment, stability, and controlled movement tempo."
    return "Power focus: prioritize crisp rep execution, working-set intensity, and measurable strength output."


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

    def __init__(self, processor, tracker, training_history=None):
        self.processor = processor
        self.tracker = tracker
        self.training_history = training_history

    def get_provider_status(self) -> dict:
        gemini_key = _load_backend_env_var("GEMINI_API_KEY", "")
        gemini_model = _load_backend_env_var("GEMINI_MODEL", DEFAULT_GEMINI_MODEL)
        return {
            "provider": "google_gemini" if gemini_key else "deterministic_fallback",
            "gemini_configured": bool(gemini_key),
            "model": gemini_model if gemini_key else "axion_diagnostic_v2",
            "fallback_available": True,
        }

    def get_mode_intelligence(self, mode: str = "Power", client_context: dict = None) -> dict:
        bundle = self._build_grounding_bundle(client_context or {})
        stats = bundle["stats"]
        saved_sessions = bundle["saved_sessions"]
        guided = bundle["guided_history"]
        recurring = bundle["recurring_errors"]

        week_reps = int(stats.get("week", {}).get("total_reps", 0))
        week_days = int(stats.get("week", {}).get("days_worked_out", 0))
        weekly_goal = int(stats.get("goals", {}).get("weekly", {}).get("total_workouts", 5))

        clean_totals = [
            (int(s["clean_reps"]), int(s["total_reps"]))
            for s in saved_sessions
            if s.get("clean_reps") is not None and s.get("total_reps")
        ]
        clean_pct = (
            f"{round(sum(c for c, _ in clean_totals) / sum(t for _, t in clean_totals) * 100)}%"
            if clean_totals and sum(t for _, t in clean_totals) > 0
            else "N/A"
        )
        scored = [float(s["form_score"]) for s in saved_sessions if s.get("form_score") is not None]
        avg_score = f"{round(sum(scored) / len(scored))}/100" if scored else "N/A"

        completed_guided = sum(1 for g in guided if g.get("completionStatus") == "completed")
        guided_rate = (
            f"{round((completed_guided / len(guided)) * 100)}%"
            if guided
            else "N/A"
        )

        plank_holds = [
            float(s["hold_sec"])
            for s in saved_sessions
            if s.get("exercise") == "plank" and s.get("hold_sec") is not None
        ]
        best_plank = f"{max(plank_holds):.1f}s" if plank_holds else "N/A"
        total_err_events = sum(int(s.get("error_count", 0)) for s in saved_sessions)
        top_err = recurring[0]["title"] if recurring else "None logged"

        definitions = {
            "Power": {
                "mode": "Power",
                "headline": "Strength, Rep Output & Intensity",
                "explanation": "Focuses on working-set rep quality, progressive load, and measurable strength output.",
                "user_benefit": "Helps prioritize clean working reps and structured progression targets.",
                "metrics": [
                    {"label": "Weekly Reps/s", "value": str(week_reps)},
                    {"label": "Clean Rep Ratio", "value": clean_pct},
                    {"label": "Avg Form Score", "value": avg_score},
                ],
                "recommendation": (
                    "Push clean working-set volume while keeping rep quality high."
                    if week_reps > 0
                    else "Complete a strength set in Workouts or Pose AI to establish your baseline."
                ),
            },
            "Mindset": {
                "mode": "Mindset",
                "headline": "Consistency, Habits & Adherence",
                "explanation": "Focuses on weekly training rhythm, finishing planned workouts, and sustainable pacing.",
                "user_benefit": "Keeps your training streak measurable without burnout or skipped sets.",
                "metrics": [
                    {"label": "Active Days", "value": f"{week_days}/{weekly_goal}"},
                    {"label": "Plan Completion", "value": guided_rate},
                    {"label": "Saved Sessions", "value": str(len(saved_sessions))},
                ],
                "recommendation": (
                    f"Log {max(0, weekly_goal - week_days)} more active day(s) to hit your weekly consistency target."
                    if week_days < weekly_goal
                    else "Weekly consistency target met — maintain steady recovery and habit rhythm."
                ),
            },
            "Balance": {
                "mode": "Balance",
                "headline": "Stability, Alignment & Control",
                "explanation": "Focuses on joint tracking, core bracing, and reducing repeated posture deviations.",
                "user_benefit": "Targets recurring alignment issues and controlled tempo under fatigue.",
                "metrics": [
                    {"label": "Top Deviation", "value": top_err},
                    {"label": "Best Plank Hold", "value": best_plank},
                    {"label": "Saved Error Events", "value": str(total_err_events)},
                ],
                "recommendation": (
                    f"Prioritize slow-tempo control to reduce '{top_err}'."
                    if recurring
                    else "Run a Squat or Plank check in Pose AI to baseline joint alignment and stability."
                ),
            },
        }
        return definitions.get(mode, definitions["Power"])

    def _build_grounding_bundle(self, client_context: dict) -> dict:
        stats = self.tracker.get_dashboard()
        catalog = self.processor.get_catalog()
        catalog_map = {item["id"]: item for item in catalog}

        saved_sessions = self.training_history.list_sessions(limit=40) if self.training_history else []
        recurring_errors = self.training_history.get_recurring_errors(limit=6) if self.training_history else []
        progress_comparison = self.training_history.compare_sessions() if self.training_history else {
            "status": "insufficient_data",
            "comparisons": [],
        }

        ctx = client_context or {}
        return {
            "stats": stats,
            "catalog": catalog,
            "catalog_map": catalog_map,
            "saved_sessions": saved_sessions,
            "recurring_errors": recurring_errors,
            "progress_comparison": progress_comparison,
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
        # 0. GENERAL CONVERSATION / NUTRITION / RECOVERY / GENERAL FITNESS
        # ------------------------------------------------------------------
        lower_q = (message or "").lower()

        if intent == "general_conversation":
            is_simple_greet = lower_q.strip("!.? ") in ("hi", "hello", "hey", "good morning", "good evening")
            return {
                "title": "Axion Intelligence",
                "answer": (
                    "Hey! How can I help you today?"
                    if is_simple_greet
                    else "Hey! I'm Axion Intelligence. Ask me anything about fitness, nutrition, recovery, workout planning, or your saved Pose AI sessions."
                ),
                "mode": mode,
                "intent": intent,
                "response_style": "conversational",
                "insights": [],
                "sections": [],
                "actions": [],
                "follow_ups": [
                    "Which foods are healthy?",
                    "How can I improve my stamina?",
                    "Explain my last squat analysis",
                ],
                "data_sources": ["Axion Intelligence"],
                "provider": "deterministic_fallback",
                "model": "axion_diagnostic_v2",
                "fallback_used": True,
                "fallback_reason": "deterministic_default",
            }

        if intent == "nutrition":
            if "protein" in lower_q:
                title = "Protein & Muscle Support"
                answer = (
                    "Protein provides amino acids that support muscle repair, tissue maintenance, and satiety. "
                    "Public-health guidance (such as NHS/WHO) recommends including varied protein sources across meals rather than relying on a single food."
                )
                bullets = [
                    "Lean animal sources: eggs, Greek yogurt, cottage cheese, chicken breast, turkey, and fish (salmon, tuna).",
                    "Plant-based sources: lentils, chickpeas, black beans, tofu, tempeh, edamame, quinoa, and unsalted nuts/seeds.",
                    "Practical approach: aim for a palm-sized protein portion at each main meal; individual needs vary by body size and activity level.",
                ]
            elif "before" in lower_q or "pre-workout" in lower_q or "pre workout" in lower_q:
                title = "Pre-Workout Fueling"
                answer = (
                    "Before training, focus on easily digestible carbohydrates for energy paired with a moderate amount of protein, "
                    "while keeping heavy fats and very high fiber lower right before exercise to avoid stomach discomfort."
                )
                bullets = [
                    "1–3 hours before: oats with banana and yogurt, whole-grain toast with eggs, or rice with chicken/tofu.",
                    "30–60 minutes before (light snack): a banana, a handful of berries, or a small fruit smoothie.",
                    "Hydrate steadily with water leading up to the session.",
                ]
            elif "after" in lower_q or "post-workout" in lower_q or "post workout" in lower_q:
                title = "Post-Workout Nutrition"
                answer = (
                    "After exercising, a balanced meal combining protein (for muscle repair) and carbohydrates (to replenish glycogen) "
                    "along with fluids helps support recovery."
                )
                bullets = [
                    "Examples: grilled fish or tofu with rice and vegetables, Greek yogurt with berries and oats, or a bean-and-quinoa bowl.",
                    "Rehydrate with water, especially after sweaty or longer sessions.",
                ]
            elif "limit" in lower_q or "unhealthy" in lower_q or "avoid" in lower_q or "junk" in lower_q:
                title = "Foods to Limit for General Health"
                answer = (
                    "WHO and NHS dietary guidelines recommend limiting ultra-processed foods high in added sugars, saturated/trans fats, and excess sodium, "
                    "while focusing on whole, minimally processed foods. Frequency, portion size, and overall dietary patterns matter."
                )
                bullets = [
                    "Sugary drinks & sweets: soft drinks, sweetened energy drinks, pastries, and candy.",
                    "Highly processed snacks: packaged chips, instant noodles, and high-sodium snack foods.",
                    "Processed meats & deep-fried foods: sausages, bacon, and frequently consumed fried fast foods.",
                    "Practical swap: replace sugary drinks with water or unsweetened tea, and swap packaged snacks for fruit, yogurt, or unsalted nuts.",
                ]
            elif "breakfast" in lower_q:
                title = "Balanced Breakfast Ideas"
                answer = (
                    "A balanced breakfast pairs complex carbohydrates, protein, and healthy fats or fiber to support steady morning energy."
                )
                bullets = [
                    "Oatmeal topped with Greek yogurt, chia seeds, and berries.",
                    "Scrambled or boiled eggs on whole-grain toast with spinach and tomato.",
                    "Smoothie with milk or soy milk, banana, oats, and nut butter.",
                ]
            else:
                title = "Healthy Foods & Balanced Nutrition"
                answer = (
                    "A healthy diet emphasizes minimally processed whole foods across vegetables, fruits, whole grains, lean proteins, and unsaturated fats, "
                    "aligned with WHO and NHS balanced-plate guidance."
                )
                bullets = [
                    "Vegetables & fruits: leafy greens, broccoli, peppers, berries, apples, and citrus for micronutrients and fiber.",
                    "Whole grains & legumes: oats, brown rice, quinoa, whole-wheat bread, lentils, and chickpeas for steady energy.",
                    "Proteins & healthy fats: fish, eggs, yogurt, tofu, beans, olive oil, avocado, and unsalted nuts.",
                    "Individual calorie and macro needs vary by age, body size, and training load; avoid extreme restrictive diets.",
                ]

            return {
                "title": title,
                "answer": answer,
                "mode": mode,
                "intent": intent,
                "response_style": "conversational",
                "insights": [],
                "sections": [
                    {"heading": "Key Recommendations", "tag": "Guidance", "items": bullets},
                    {
                        "heading": "Evidence & Caveats",
                        "tag": "General Consensus",
                        "items": [
                            "Based on general public-health consensus (WHO / NHS Eatwell principles); individual medical or allergy needs should be reviewed with a registered dietitian or clinician.",
                        ],
                    },
                ],
                "actions": [],
                "follow_ups": [
                    "What should I eat before a workout?",
                    "Which foods are rich in protein?",
                    "What is a balanced diet?",
                ],
                "data_sources": ["General Nutrition Consensus (WHO/NHS Principles)"],
                "provider": "deterministic_fallback",
                "model": "axion_diagnostic_v2",
                "fallback_used": True,
                "fallback_reason": "deterministic_default",
            }

        if intent == "recovery_wellness":
            if "sore" in lower_q or "doms" in lower_q:
                title = "Understanding Muscle Soreness (DOMS)"
                answer = (
                    "Delayed-onset muscle soreness (DOMS) typically peaks 24–72 hours after unfamiliar or higher-intensity exercise "
                    "due to microscopic muscle fiber stress and localized inflammation as tissue adapts."
                )
                bullets = [
                    "Light movement (walking, gentle cycling), adequate sleep, and hydration help comfort while recovering.",
                    "Progress training volume gradually so soreness stays mild; sharp, sudden, or joint-specific pain warrants stopping and consulting a healthcare professional.",
                ]
            elif "between sets" in lower_q or "rest between" in lower_q:
                title = "Rest Periods Between Sets"
                answer = (
                    "Rest duration between sets depends on your training goal: shorter rests emphasize endurance/conditioning, "
                    "while longer rests preserve force output for heavier strength work."
                )
                bullets = [
                    "Strength / heavy compound lifts: ~2–3 minutes between sets.",
                    "Hypertrophy / general fitness: ~60–90 seconds between sets.",
                    "Muscular endurance / circuits: ~30–60 seconds.",
                ]
            else:
                title = "Why Recovery Matters"
                answer = (
                    "Exercise provides the training stimulus, while recovery (sleep, nutrition, and rest days) is when muscles repair, "
                    "energy stores replenish, and performance actually adapts."
                )
                bullets = [
                    "Aim for 7–9 hours of quality sleep and schedule lighter or rest days between intense sessions.",
                    "Watch for persistent fatigue or declining rep quality as signs to dial back intensity.",
                ]

            return {
                "title": title,
                "answer": answer,
                "mode": mode,
                "intent": intent,
                "response_style": "conversational",
                "insights": [],
                "sections": [{"heading": "Practical Recovery Guidance", "tag": "Guidance", "items": bullets}],
                "actions": [],
                "follow_ups": [
                    "Can I work out every day?",
                    "What should I eat after exercising?",
                ],
                "data_sources": ["General Exercise & Recovery Guidance"],
                "provider": "deterministic_fallback",
                "model": "axion_diagnostic_v2",
                "fallback_used": True,
                "fallback_reason": "deterministic_default",
            }

        if intent == "general_fitness":
            if "stamina" in lower_q or "endurance" in lower_q:
                title = "Building Stamina & Cardiovascular Endurance"
                answer = (
                    "Stamina improves when you gradually challenge your heart, lungs, and working muscles through consistent aerobic activity "
                    "combined with progressive volume over weeks."
                )
                bullets = [
                    "Follow WHO/NHS baseline activity guidance: aim for at least 150 minutes of moderate aerobic activity (brisk walking, cycling, swimming) per week, or 75 minutes vigorous.",
                    "Mix steady-state Zone 2 sessions (conversational pace) with 1–2 shorter interval sessions per week.",
                    "Increase total weekly duration gradually (e.g., ~10% per week) to avoid overreaching.",
                ]
            elif "cardio" in lower_q and "strength" in lower_q:
                title = "Strength Training vs. Cardio"
                answer = (
                    "Strength training challenges muscles against resistance to build muscular strength, bone density, and joint stability, "
                    "whereas cardio (aerobic exercise) trains the heart and lungs to sustain rhythmic movement over time."
                )
                bullets = [
                    "Strength examples: squats, lunges, push-ups, bicep curls, planks (2+ days/week per WHO/NHS guidelines).",
                    "Cardio examples: brisk walking, running, cycling, swimming (150+ min moderate/week).",
                    "Combining both supports overall fitness, work capacity, and long-term health.",
                ]
            elif "every day" in lower_q:
                title = "Working Out Every Day"
                answer = (
                    "Light daily movement (such as walking or mobility work) is generally healthy for most people, "
                    "but doing high-intensity or heavy strength sessions on the same muscles every day without rest can impair recovery."
                )
                bullets = [
                    "Alternate intense strength days with lower-intensity cardio, mobility, or dedicated rest days.",
                    "Let muscle groups recover 48 hours after challenging resistance sessions.",
                ]
            elif "flexibility" in lower_q or "mobility" in lower_q:
                title = "Improving Flexibility & Mobility"
                answer = (
                    "Flexibility improves through consistent, gentle stretching and moving joints through their full comfortable range of motion."
                )
                bullets = [
                    "Use dynamic mobility before workouts (leg swings, arm circles, bodyweight squats).",
                    "Hold static stretches (20–30 seconds, without bouncing or pain) after workouts when muscles are warm.",
                ]
            else:
                title = "Starting & Structuring Fitness"
                answer = (
                    "For beginners, consistency matters more than intensity: start with 2–3 full-body sessions per week using controlled bodyweight movements "
                    "alongside regular brisk walking."
                )
                bullets = [
                    "Focus on fundamental patterns: squat, lunge, push, pull, and core brace (plank).",
                    "Keep intensity manageable so you finish sessions feeling energized rather than exhausted.",
                ]

            return {
                "title": title,
                "answer": answer,
                "mode": mode,
                "intent": intent,
                "response_style": "conversational",
                "insights": [],
                "sections": [{"heading": "Evidence-Based Guidance", "tag": "Guidance", "items": bullets}],
                "actions": [{"type": "navigate", "screen": 4, "label": "Explore Workouts"}],
                "follow_ups": [
                    "What is the difference between strength training and cardio?",
                    "Why is recovery important?",
                    "Build a training plan based on my current workout level",
                ],
                "data_sources": ["General Fitness Consensus (WHO/NHS Guidelines)"],
                "provider": "deterministic_fallback",
                "model": "axion_diagnostic_v2",
                "fallback_used": True,
                "fallback_reason": "deterministic_default",
            }

        # ------------------------------------------------------------------
        # 1. VIDEO / POSE AI ANALYSIS EXPLANATION
        # ------------------------------------------------------------------
        if intent == "pose_diagnostics":
            # Fall back to latest saved video session from persistent history if React memory is empty
            if not last_video:
                saved_videos = [
                    s for s in bundle.get("saved_sessions", []) if s.get("source_type") == "video"
                ]
                if saved_videos:
                    sv = saved_videos[0]
                    last_video = {
                        "type": sv.get("exercise"),
                        "form_score": sv.get("form_score"),
                        "total_reps": sv.get("total_reps"),
                        "clean_reps": sv.get("clean_reps"),
                        "incomplete_reps": sv.get("incomplete_reps"),
                        "hold_sec": sv.get("hold_sec"),
                        "correct_hold_sec": sv.get("correct_hold_sec"),
                        "form_assessment": {"insufficient_data": bool(sv.get("insufficient_data"))},
                        "details": [
                            {"stage": e.get("stage"), "timestamp": e.get("timestamp"), "explain": e}
                            for e in (sv.get("errors") or [])
                        ],
                    }
                    video_source = sv.get("video_source") or sv.get("video_name") or "Saved Video"
                    data_sources.append(f"Persistent History ({video_source})")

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
        # 2. PROGRESS & FORM IMPROVEMENT CHECK
        # ------------------------------------------------------------------
        if intent == "progress_history" and any(
            k in lower_q for k in ["improved", "improvement", "better than", "compared to", "has my form"]
        ):
            target_id = ex_id or (last_video.get("type") if last_video else None) or (last_rt.get("exercise") if last_rt else None)
            target_label = _clean_exercise_name(target_id, catalog_map) if target_id else "All Exercises"
            comp_data = bundle.get("progress_comparison") or {}
            comp_list = [
                c for c in (comp_data.get("comparisons") or [])
                if not target_id or c.get("exercise") == target_id
            ]
            comparable = [c for c in comp_list if c.get("status") != "insufficient_data"]

            if comparable:
                top_c = comparable[0]
                c_ex_name = _clean_exercise_name(top_c["exercise"], catalog_map)
                observed_items = [top_c["summary"]]
                status_text = top_c["status"].replace("_", " ").title()
                answer = (
                    f"Compatible {c_ex_name} comparison ({top_c['source_type']}, {top_c['engine']}, "
                    f"{top_c['session_count']} sessions): {status_text}. {top_c['summary']}"
                )
                compare_items = [
                    f"Continue saving {c_ex_name} {top_c['source_type']} sessions using {top_c['engine']} so comparisons remain apples-to-apples."
                ]
            else:
                ex_sessions = [s for s in recent_sessions if not target_id or s.get("exercise") == target_id]
                observed_items = [
                    f"Comparable multi-session Pose AI history for {target_label} is currently insufficient ({len(comp_list)} group(s) with <2 compatible sessions; {len(ex_sessions)} legacy stat row(s)).",
                ]
                if last_video:
                    observed_items.append(
                        f"Current baseline from video report: {_clean_exercise_name(last_video.get('type', ''), catalog_map)} scored {last_video.get('form_score')}/100."
                    )
                answer = (
                    f"Insufficient historical data to confirm whether {target_label} form has improved yet. "
                    "At least 2 compatible sessions (same exercise, same source type, same engine) are required for a valid comparison."
                )
                compare_items = ["Save at least 2 compatible camera sessions or 2 video analyses for the same exercise and engine."]

            return {
                "title": f"Form Trend Check · {target_label}",
                "answer": answer,
                "mode": mode,
                "intent": intent,
                "insights": [
                    {"label": "Scope", "value": target_label, "kind": "observed"},
                    {"label": "Comparison Status", "value": comparable[0]["status"].replace("_", " ").title() if comparable else "Insufficient Data", "kind": "observed"},
                    {"label": "Video Baseline", "value": f"{last_video.get('form_score')}/100" if last_video else "None", "kind": "observed"},
                ],
                "sections": make_five_part_sections(
                    observed=observed_items,
                    why_matters=["Comparing only compatible sessions (same exercise, camera vs video, and engine) prevents misleading progress claims."],
                    practise=[f"Complete a controlled set of {target_label if target_id else 'your target exercise'} in Pose AI and save the session."],
                    next_session=[_mode_framing(mode)],
                    compare_target=compare_items,
                ),
                "actions": [
                    {"type": "launch_pose", "poseId": target_id or "squat", "label": f"Run {target_label if target_id else 'Squat'} in Pose AI"},
                ],
                "follow_ups": [
                    "What should I improve?",
                    "Build a training plan based on my current workout level",
                ],
                "data_sources": data_sources + ["Persistent Training History (/api/history/compare)"],
                "provider": "deterministic_fallback",
                "model": "axion_diagnostic_v2",
                "fallback_used": True,
                "fallback_reason": "deterministic_default",
            }

        # ------------------------------------------------------------------
        # 3. EXERCISE PRIORITY ("Which exercise should I practise?")
        # ------------------------------------------------------------------
        if intent == "progress_history" and any(
            k in lower_q for k in ["which exercise", "what exercise", "practise", "practice next"]
        ):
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
        if intent == "workout_planning":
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
        if intent == "exercise_technique":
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
                "intent": "exercise_technique",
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

        intent = base_diag.get("intent", "general_fitness")
        is_general_intent = intent in (
            "general_fitness",
            "nutrition",
            "recovery_wellness",
            "general_conversation",
        )

        if is_general_intent:
            system_prompt = (
                "You are AXION INTELLIGENCE ('Your intelligent training companion'), a professional AI fitness and nutrition assistant. "
                "Answer the user's general question directly, clearly, and conversationally.\n"
                "STRICT RULES:\n"
                "1. Answer the actual question naturally with concrete, practical examples. Do NOT bring up squat reports, rep counts, or Pose AI diagnostics unless the user asked.\n"
                "2. Ground fitness and nutrition guidance in recognised public-health consensus (e.g., WHO, NHS, ACSM) when relevant, without inventing fake citations or study URLs.\n"
                "3. Distinguish established guidance from individual variation; avoid extreme dieting, unsupported supplements, medical diagnoses, or guaranteed injury-prevention claims.\n"
                "4. If the user asks about a medical symptom or sharp pain, advise consulting a qualified clinician.\n"
                "5. Return strict JSON with keys:\n"
                "   - title (string, concise topic title)\n"
                "   - answer (string, 2-5 natural sentences directly answering the question)\n"
                "   - sections (array of 1-3 objects with {heading, tag, items}, where tag is 'Guidance' or 'Evidence & Caveats' and items is an array of 2-4 concise bullets)\n"
                "   - follow_ups (array of 2-3 short relevant follow-up questions)\n"
                f"Coaching mode: {mode}. Intent: {intent}."
            )
            filtered_hist = [
                m for m in (history[-6:] if history else [])
                if m.get("intent") in (None, "general_fitness", "nutrition", "recovery_wellness", "general_conversation")
            ]
            context_payload = {
                "user_question": message,
                "intent": intent,
                "recent_history": filtered_hist,
                "athlete_goal": bundle["athlete_goal"],
            }
        else:
            mode_info = self.get_mode_intelligence(mode, {})
            system_prompt = (
                "You are AXION INTELLIGENCE ('Your intelligent training companion'). "
                "You interpret real Pose AI reports, persistent training history, and live session telemetry.\n"
                "STRICT RULES:\n"
                "1. Use ONLY the verified telemetry and observations provided in DATA. Never invent numbers, reps, scores, timestamps, calories, or improvement percentages.\n"
                "2. Never diagnose injuries, make medical claims, or guarantee injury prevention.\n"
                "3. Clearly distinguish directly observed facts from general training guidance.\n"
                "4. For progress comparisons, rely strictly on progress_comparison (same exercise, same source_type, same engine). If insufficient_data, say so honestly.\n"
                "5. Return strict JSON with keys:\n"
                "   - title (string, concise)\n"
                "   - answer (string, 2-4 clear sentences directly answering the user)\n"
                "   - observed (array of 1-3 short strings)\n"
                "   - why_it_matters (array of 1-2 short strings)\n"
                "   - practise (array of 1-3 short strings)\n"
                "   - next_session (array of 1-2 short strings)\n"
                "   - compare_target (array of 1 short string)\n"
                "   - follow_ups (array of 2-3 short natural follow-up questions)\n"
                f"Coaching mode: {mode} ({mode_info.get('headline')})."
            )
            context_payload = {
                "user_question": message,
                "intent": intent,
                "recent_history": history[-6:] if history else [],
                "athlete_goal": bundle["athlete_goal"],
                "mode_summary": mode_info,
                "last_video_analysis": bundle["last_video"],
                "last_video_source": bundle["video_source"],
                "last_realtime_stats": bundle["last_rt"],
                "saved_history_sessions": bundle["saved_sessions"][:10],
                "recurring_errors": bundle["recurring_errors"],
                "progress_comparison": bundle["progress_comparison"],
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
                if is_general_intent:
                    raw_secs = parsed.get("sections")
                    if isinstance(raw_secs, list):
                        for sec in raw_secs[:3]:
                            if not isinstance(sec, dict):
                                continue
                            items = sec.get("items")
                            if isinstance(items, list) and any(str(x).strip() for x in items):
                                sections.append(
                                    {
                                        "heading": str(sec.get("heading") or "Key Guidance"),
                                        "tag": str(sec.get("tag") or "Guidance"),
                                        "items": [str(x).strip() for x in items if str(x).strip()][:5],
                                    }
                                )
                else:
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
                        "response_style": "conversational" if is_general_intent else "diagnostic",
                        "insights": [] if is_general_intent else base_diag.get("insights", []),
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
                    last_err_reason = "rate_limited"
                    continue
                if err.code in (400, 401, 403):
                    return None, f"auth_or_config_error_{err.code}"
                return None, f"http_error_{err.code}"
            except TimeoutError:
                last_err_reason = "timeout"
                continue
            except (urllib.error.URLError, KeyError, IndexError, json.JSONDecodeError, ValueError):
                return None, "provider_unavailable"

        return None, last_err_reason

    @staticmethod
    def _format_deterministic_markdown(diag: dict) -> str:
        lines = []
        title = str(diag.get("title") or "").strip()
        answer = str(diag.get("answer") or "").strip()
        if title:
            lines.append(f"## {title}")
        if answer:
            lines.append(answer)
        for sec in diag.get("sections") or []:
            heading = str(sec.get("heading") or "").strip()
            items = [str(x).strip() for x in (sec.get("items") or []) if str(x).strip()]
            if not items:
                continue
            if heading:
                lines.append(f"### {heading}")
            for it in items:
                lines.append(f"- {it}")
        return "\n\n".join(lines).strip()

    def _build_markdown_prompt_and_payload(
        self, message: str, history: list, base_diag: dict, bundle: dict
    ) -> tuple[str, dict]:
        intent = base_diag.get("intent", "general_fitness")
        is_general_intent = intent in (
            "general_fitness",
            "nutrition",
            "recovery_wellness",
            "general_conversation",
        )
        if is_general_intent:
            system_prompt = (
                "You are AXION INTELLIGENCE, a professional, conversational AI fitness and nutrition assistant.\n"
                "Format your response in clean, well-structured Markdown (use ## headings, ### subheadings, bullet/numbered lists, **bold** key points, and Markdown tables when helpful).\n"
                "RULES:\n"
                "1. Answer the user's actual question directly and naturally with practical examples.\n"
                "2. Do NOT bring up squats, rep counts, or Pose AI diagnostics unless the user asked.\n"
                "3. Ground fitness and nutrition guidance in recognised public-health consensus (WHO, NHS, ACSM) when relevant, without inventing fake citations or URLs.\n"
                "4. Distinguish established recommendations from individual variation; avoid extreme diets, unsupported supplements, medical diagnoses, or guaranteed injury-prevention claims.\n"
                "5. Output ONLY Markdown prose (no JSON wrapper)."
            )
            filtered_hist = [
                m for m in (history[-6:] if history else [])
                if m.get("intent") in (None, "general_fitness", "nutrition", "recovery_wellness", "general_conversation")
            ]
            payload = {
                "user_question": message,
                "intent": intent,
                "recent_history": filtered_hist,
                "athlete_goal": bundle["athlete_goal"],
            }
            return system_prompt, payload

        system_prompt = (
            "You are AXION INTELLIGENCE, a personalised AI fitness coach grounded in real Pose AI telemetry and persistent training history.\n"
            "Format your response in clean, readable Markdown (use ## headings, ### subheadings, bullet lists, **bold** highlights, and Markdown tables when comparing metrics).\n"
            "RULES:\n"
            "1. Use ONLY verified numbers, timestamps, measurements, and sessions from DATA. Never invent reps, scores, timestamps, calories, or improvement percentages.\n"
            "2. Clearly distinguish directly observed Pose AI / history data from general training guidance.\n"
            "3. For progress comparisons, rely strictly on progress_comparison (same exercise, same source_type, same engine). If insufficient_data, state that honestly.\n"
            "4. Never diagnose injuries or guarantee injury prevention.\n"
            "5. Output ONLY Markdown prose (no JSON wrapper)."
        )
        payload = {
            "user_question": message,
            "intent": intent,
            "recent_history": history[-6:] if history else [],
            "athlete_goal": bundle["athlete_goal"],
            "last_video_analysis": bundle["last_video"],
            "last_video_source": bundle["video_source"],
            "last_realtime_stats": bundle["last_rt"],
            "saved_history_sessions": bundle["saved_sessions"][:10],
            "recurring_errors": bundle["recurring_errors"],
            "progress_comparison": bundle["progress_comparison"],
            "workout_stats": {
                "today": bundle["stats"].get("today"),
                "week": bundle["stats"].get("week"),
                "goals": bundle["stats"].get("goals"),
                "recent_sessions": bundle["stats"].get("recent_sessions", [])[:6],
            },
            "guided_workout_history": bundle["guided_history"][:5],
        }
        return system_prompt, payload

    def stream_response(
        self,
        message: str,
        history: list = None,
        client_context: dict = None,
    ):
        """Yield SSE-ready event dicts: {'type': 'delta', 'text': ...} and {'type': 'done', 'meta': ...}."""
        clean_msg = (message or "").strip() or "What should I improve?"
        hist = history or []
        bundle = self._build_grounding_bundle(client_context or {})
        base_diag = self._deterministic_response(clean_msg, "Unified", hist, bundle)
        intent = base_diag.get("intent", "general_fitness")
        is_general = intent in (
            "general_fitness",
            "nutrition",
            "recovery_wellness",
            "general_conversation",
        )

        gemini_key = _load_backend_env_var("GEMINI_API_KEY", "")
        if not gemini_key:
            md_text = self._format_deterministic_markdown(base_diag)
            yield {"type": "delta", "text": md_text}
            yield {
                "type": "done",
                "meta": {
                    "title": base_diag.get("title"),
                    "intent": intent,
                    "provider": "deterministic_fallback",
                    "model": "axion_diagnostic_v2",
                    "fallback_used": True,
                    "fallback_reason": "missing_api_key",
                    "actions": [] if is_general else base_diag.get("actions", []),
                    "follow_ups": base_diag.get("follow_ups", []),
                    "data_sources": base_diag.get("data_sources", []),
                },
            }
            return

        configured_model = _load_backend_env_var("GEMINI_MODEL", DEFAULT_GEMINI_MODEL)
        candidate_models = []
        for candidate in (configured_model, *GEMINI_FALLBACK_MODELS):
            clean_m = str(candidate or "").strip()
            if clean_m and clean_m not in candidate_models:
                candidate_models.append(clean_m)

        system_prompt, payload = self._build_markdown_prompt_and_payload(
            clean_msg, hist, base_diag, bundle
        )
        req_body = json.dumps(
            {
                "contents": [
                    {
                        "role": "user",
                        "parts": [{"text": f"{system_prompt}\n\nDATA:\n{json.dumps(payload)}"}],
                    }
                ],
                "generationConfig": {"temperature": 0.3},
            }
        ).encode("utf-8")

        last_err_reason = "provider_unavailable"
        for gemini_model in candidate_models:
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{gemini_model}:streamGenerateContent?alt=sse&key={gemini_key}"
            )
            req = urllib.request.Request(
                url,
                data=req_body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            emitted_any = False
            try:
                with urllib.request.urlopen(req, timeout=18) as resp:
                    for raw_line in resp:
                        line = raw_line.decode("utf-8", errors="ignore").strip()
                        if not line.startswith("data:"):
                            continue
                        data_str = line[5:].strip()
                        if not data_str or data_str == "[DONE]":
                            continue
                        try:
                            chunk_obj = json.loads(data_str)
                            parts = (
                                chunk_obj.get("candidates", [{}])[0]
                                .get("content", {})
                                .get("parts", [])
                            )
                            for part in parts:
                                txt = part.get("text")
                                if txt:
                                    emitted_any = True
                                    yield {"type": "delta", "text": txt}
                        except (json.JSONDecodeError, KeyError, IndexError, TypeError):
                            continue
                if emitted_any:
                    yield {
                        "type": "done",
                        "meta": {
                            "title": base_diag.get("title"),
                            "intent": intent,
                            "provider": "google_gemini",
                            "model": gemini_model,
                            "fallback_used": False,
                            "fallback_reason": None,
                            "actions": [] if is_general else base_diag.get("actions", []),
                            "follow_ups": base_diag.get("follow_ups", []),
                            "data_sources": base_diag.get("data_sources", []),
                        },
                    }
                    return
                last_err_reason = "empty_stream_response"
            except urllib.error.HTTPError as err:
                if emitted_any:
                    yield {
                        "type": "done",
                        "meta": {
                            "title": base_diag.get("title"),
                            "intent": intent,
                            "provider": "google_gemini",
                            "model": gemini_model,
                            "fallback_used": False,
                            "fallback_reason": None,
                            "actions": [] if is_general else base_diag.get("actions", []),
                            "follow_ups": base_diag.get("follow_ups", []),
                            "data_sources": base_diag.get("data_sources", []),
                        },
                    }
                    return
                if err.code in (404, 500, 502, 503, 504):
                    last_err_reason = f"http_error_{err.code}"
                    continue
                if err.code == 429:
                    last_err_reason = "rate_limited"
                    continue
                if err.code in (400, 401, 403):
                    last_err_reason = f"auth_or_config_error_{err.code}"
                    break
                last_err_reason = f"http_error_{err.code}"
                break
            except TimeoutError:
                last_err_reason = "timeout"
                continue
            except (urllib.error.URLError, OSError, ValueError):
                last_err_reason = "provider_unavailable"
                break

        md_text = self._format_deterministic_markdown(base_diag)
        yield {"type": "delta", "text": md_text}
        yield {
            "type": "done",
            "meta": {
                "title": base_diag.get("title"),
                "intent": intent,
                "provider": "deterministic_fallback",
                "model": "axion_diagnostic_v2",
                "fallback_used": True,
                "fallback_reason": last_err_reason,
                "actions": [] if is_general else base_diag.get("actions", []),
                "follow_ups": base_diag.get("follow_ups", []),
                "data_sources": base_diag.get("data_sources", []),
            },
        }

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
            gemini_resp["markdown"] = self._format_deterministic_markdown(gemini_resp)
            return gemini_resp

        base_diag["fallback_used"] = True
        base_diag["fallback_reason"] = reason
        base_diag["provider"] = "deterministic_fallback"
        base_diag["model"] = "axion_diagnostic_v2"
        base_diag["markdown"] = self._format_deterministic_markdown(base_diag)
        return base_diag
