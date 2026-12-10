import json
import os
import re
import urllib.error
import urllib.request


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

    # Multi-turn follow-up resolution from recent conversation
    follow_up_cues = ["that", "it", "this exercise", "same exercise", "second", "first", "more detail", "fix it"]
    if any(cue in lower for cue in follow_up_cues):
        for msg in reversed(history or []):
            content = str(msg.get("content", "")).lower()
            for ex_id, words in aliases.items():
                if any(w in content for w in words):
                    return ex_id
    return None


def _classify_intent(text: str, history: list, has_video: bool) -> str:
    lower = (text or "").lower()

    if any(k in lower for k in ["video", "upload", "last analysis", "report", "mistake", "mistakes", "errors in my last", "form score"]):
        if "video" in lower or "last analysis" in lower or "report" in lower or has_video:
            return "video_analysis_review"

    if any(k in lower for k in ["build a training plan", "training plan", "workout plan", "program", "schedule", "routine", "what workout", "recommend a workout"]):
        return "build_training_plan"

    if any(k in lower for k in ["progress", "history", "today", "this week", "stats", "consistency", "improve in my next", "next session", "skipped", "incomplete"]):
        return "progress_and_next_session"

    if any(k in lower for k in ["technique", "form", "inconsistent", "posture", "camera", "how do i do", "setup", "cue", "fix my"]):
        return "exercise_coaching"

    if any(k in lower for k in ["diet", "eat", "meal", "calorie", "kcal", "nutrition", "protein", "hydrate", "hydration"]):
        return "nutrition_guidance"

    if any(k in lower for k in ["mindset", "focus", "motivation", "pace", "breathing", "bpm", "run"]):
        return "mindset_and_pacing"

    # Follow-up question without explicit topic: continue prior turn topic
    if history:
        for msg in reversed(history):
            if msg.get("intent"):
                return msg["intent"]
    return "progress_and_next_session" if not _detect_exercise_id(text, {}, history) else "exercise_coaching"


def _mode_framing(mode: str) -> str:
    if mode == "Mindset":
        return "Focus on deliberate control, breathing rhythm, and repeatable cues rather than rushing volume."
    if mode == "Balance":
        return "Prioritize alignment quality, joint control, and sustainable consistency over intensity."
    return "Prioritize clean execution under progressive volume and measurable target completion."


class CoachEngine:
    """
    Data-grounded Axion Intelligence reasoning engine.
    Combines live WorkoutTracker stats, HybridProcessor catalog metadata,
    uploaded video analysis reports, and guided workout history.
    Optionally enhances phrasing via backend-configured GEMINI_API_KEY or OPENAI_API_KEY
    without ever fabricating metrics or exposing credentials to the client.
    """

    def __init__(self, processor, tracker):
        self.processor = processor
        self.tracker = tracker

    def _build_grounding_bundle(self, client_context: dict) -> dict:
        stats = self.tracker.get_dashboard()
        catalog = self.processor.get_catalog()
        catalog_map = {item["id"]: item for item in catalog}

        last_video = (client_context or {}).get("last_video_analysis") or None
        video_source = (client_context or {}).get("last_video_source") or ""
        last_rt = (client_context or {}).get("last_realtime_stats") or None
        guided_history = (client_context or {}).get("guided_workout_history") or []
        active_workout = (client_context or {}).get("active_workout") or None
        workout_plans = (client_context or {}).get("workout_plans") or []
        athlete_goal = (client_context or {}).get("athlete_goal") or "Not set"
        logged_kcal = int((client_context or {}).get("logged_kcal") or 0)
        run_km = (client_context or {}).get("run_km") or None

        return {
            "stats": stats,
            "catalog": catalog,
            "catalog_map": catalog_map,
            "last_video": last_video,
            "video_source": video_source,
            "last_rt": last_rt,
            "guided_history": guided_history,
            "active_workout": active_workout,
            "workout_plans": workout_plans,
            "athlete_goal": athlete_goal,
            "logged_kcal": logged_kcal,
            "run_km": run_km,
        }

    def get_contextual_suggestions(self, mode: str = "Power", client_context: dict = None) -> list:
        bundle = self._build_grounding_bundle(client_context or {})
        suggestions = []

        if bundle["last_video"]:
            v_type = _clean_exercise_name(bundle["last_video"].get("type", ""), bundle["catalog_map"])
            suggestions.append(f"Explain the mistakes in my last {v_type} video analysis")
        else:
            suggestions.append("Why is my squat technique inconsistent?")

        if bundle["guided_history"] or bundle["stats"]["week"]["total_reps"] > 0:
            suggestions.append("What should I improve in my next session?")
            suggestions.append("Help me understand my workout progress")
        else:
            suggestions.append("Build a training plan based on my current workout level")

        if mode == "Mindset":
            suggestions.append("How do I stay consistent when workouts feel tough?")
        elif mode == "Balance":
            suggestions.append("How should I balance mobility and strength this week?")
        else:
            suggestions.append("Build a training plan based on my current workout level")

        # Deduplicate while preserving order
        seen = set()
        out = []
        for s in suggestions:
            if s not in seen:
                seen.add(s)
                out.append(s)
        return out[:4]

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

        # Track genuine data sources consulted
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

        insights = []
        sections = []
        actions = []
        follow_ups = []

        # ------------------------------------------------------------------
        # 1. VIDEO ANALYSIS EXPLANATION
        # ------------------------------------------------------------------
        if intent == "video_analysis_review":
            if not last_video:
                return {
                    "title": "No Video Analysis Report Loaded Yet",
                    "answer": (
                        "I checked your current session and there is no analyzed video report loaded yet. "
                        "Once you run a video upload or built-in demo in Pose AI, I can break down every "
                        "detected form error, timestamp, and measured angle against configured ranges."
                    ),
                    "mode": mode,
                    "intent": intent,
                    "insights": [
                        {"label": "Video Report", "value": "None loaded", "kind": "status"},
                        {"label": "Weekly Logged", "value": f"{week_reps} reps/s", "kind": "observed"},
                    ],
                    "sections": [
                        {
                            "heading": "How to Generate Real Analysis",
                            "items": [
                                "Open Pose AI and run Demo: Squat, Bicep Curl, Plank, or Lunge—or upload your own workout video.",
                                "Return to Axion Intelligence and ask me to explain the mistakes or build a corrective plan.",
                            ],
                        }
                    ],
                    "actions": [
                        {"type": "navigate", "screen": 7, "label": "Open Pose AI Video Review"},
                    ],
                    "follow_ups": [
                        "Explain the correct technique for Squat",
                        "Build a training plan based on my current workout level",
                    ],
                    "data_sources": data_sources,
                    "engine": "axion_diagnostic_v1",
                }

            v_type = str(last_video.get("type", "exercise"))
            v_name = _clean_exercise_name(v_type, catalog_map)
            form_score = last_video.get("form_score")
            assessment = last_video.get("form_assessment") or {}
            insufficient = bool(assessment.get("insufficient_data"))
            details = last_video.get("details") or []
            rep_records = last_video.get("rep_records") or []

            if v_type == "plank":
                hold_sec = float(last_video.get("hold_sec", 0))
                aligned_sec = float(last_video.get("correct_hold_sec", 0))
                align_pct = round((aligned_sec / hold_sec) * 100) if hold_sec > 0 else 0
                insights = [
                    {"label": "Exercise", "value": v_name, "kind": "observed"},
                    {"label": "Form Score", "value": "Insufficient" if insufficient else f"{form_score}/100", "kind": "observed"},
                    {"label": "Hold Time", "value": f"{hold_sec:.1f}s ({align_pct}% aligned)", "kind": "observed"},
                    {"label": "Posture Events", "value": str(len(details)), "kind": "observed"},
                ]
                overview_line = (
                    f"Your last {v_name} analysis ({video_source or 'video'}) recorded {hold_sec:.1f}s total hold "
                    f"with {aligned_sec:.1f}s in aligned posture ({align_pct}%) and a form score of "
                    f"{'Insufficient Data' if insufficient else f'{form_score}/100'}."
                )
            else:
                total_r = int(last_video.get("total_reps", 0))
                clean_r = int(last_video.get("clean_reps", 0))
                partial_r = int(last_video.get("incomplete_reps", 0))
                insights = [
                    {"label": "Exercise", "value": v_name, "kind": "observed"},
                    {"label": "Form Score", "value": "Insufficient" if insufficient else f"{form_score}/100", "kind": "observed"},
                    {"label": "Completed Reps", "value": f"{clean_r}/{total_r} clean", "kind": "observed"},
                    {"label": "Issues Flagged", "value": str(len(details)), "kind": "observed"},
                ]
                overview_line = (
                    f"Your last {v_name} video ({video_source or 'uploaded clip'}) logged {total_r} completed reps "
                    f"({clean_r} clean, {max(0, total_r - clean_r)} imperfect, {partial_r} partial) with a score of "
                    f"{'Insufficient Data' if insufficient else f'{form_score}/100'}."
                )

            issue_counts = {}
            observed_items = []
            correction_items = []
            seen_corrections = set()

            for idx, d in enumerate(details[:6]):
                explain = d.get("explain") or {}
                title = explain.get("title") or d.get("stage") or "Form deviation"
                issue_counts[title] = issue_counts.get(title, 0) + 1
                ts = _fmt_sec(d.get("timestamp", 0))
                meas_label = explain.get("measured_label")
                meas_val = explain.get("measured_value")
                exp_range = explain.get("expected_range")
                meas_text = ""
                if meas_label and meas_val is not None:
                    meas_text = f" — {meas_label}: {meas_val}"
                    if exp_range:
                        meas_text += f" (expected {exp_range})"
                observed_items.append(f"[{ts}] {title}{meas_text}")
                corr = explain.get("correction")
                if corr and corr not in seen_corrections:
                    seen_corrections.add(corr)
                    correction_items.append(f"{title}: {corr}")

            if issue_counts:
                top_issue, top_cnt = max(issue_counts.items(), key=lambda kv: kv[1])
                overview_line += f" The most frequent pattern was '{top_issue}' ({top_cnt} occurrences)."
            elif not insufficient:
                overview_line += " No form errors were flagged across detected frames."

            sections.append({
                "heading": "Observed Video Findings",
                "items": observed_items or ["No individual form error events were flagged in this clip."],
            })
            if correction_items:
                sections.append({
                    "heading": "Actionable Technique Adjustments",
                    "items": correction_items + [_mode_framing(mode)],
                })
            else:
                sections.append({
                    "heading": "Guidance",
                    "items": [_mode_framing(mode)],
                })

            actions = [
                {"type": "launch_pose", "poseId": v_type, "label": f"Practice {v_name} in Pose AI"},
                {"type": "navigate", "screen": 7, "label": "Inspect Video Report"},
            ]
            follow_ups = [
                f"Build a workout to fix my {v_name} form",
                "What should I improve in my next session?",
            ]
            return {
                "title": f"{v_name} Video Diagnostic",
                "answer": overview_line,
                "mode": mode,
                "intent": intent,
                "insights": insights,
                "sections": sections,
                "actions": actions,
                "follow_ups": follow_ups,
                "data_sources": data_sources,
                "engine": "axion_diagnostic_v1",
            }

        # ------------------------------------------------------------------
        # 2. BUILD ADAPTIVE TRAINING PLAN
        # ------------------------------------------------------------------
        if intent == "build_training_plan":
            lower_msg = message.lower()
            incomplete_runs = [h for h in guided_history if h.get("completionStatus") in ("ended_early", "completed_with_skips")]
            completed_runs = [h for h in guided_history if h.get("completionStatus") == "completed"]

            # Determine appropriate level from real history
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
                reason = "Matches your core/stability request using live plank alignment timing and trunk control."
            elif any(k in lower_msg for k in ["leg", "lower", "squat", "lunge"]):
                chosen_plan_id = "lower_body_power"
                reason = "Targets leg strength and knee-tracking stability directly monitored by the Squat and Lunge ML detectors."
            elif any(k in lower_msg for k in ["upper", "arm", "bicep", "push", "shoulder"]):
                chosen_plan_id = "upper_body_sculpt"
                reason = "Focuses on pushing, bicep curls without torso sway, and shoulder presses."
            elif len(incomplete_runs) > len(completed_runs) and fitness_level != "Consistent / Intermediate":
                chosen_plan_id = "core_stability_flow"
                reason = (
                    f"You have {len(incomplete_runs)} unfinished or skipped guided session(s) out of {len(guided_history)}. "
                    "Starting with a focused 12-minute, 3-movement Core & Stability plan increases completion consistency."
                )
            elif last_video and last_video.get("type") in ("squat", "lunge") and int(last_video.get("form_score") or 100) < 90:
                chosen_plan_id = "lower_body_power"
                reason = (
                    f"Your last {last_video.get('type')} analysis scored {last_video.get('form_score')}/100; "
                    "this plan reinforces squat and lunge mechanics with controlled rest."
                )

            plan_obj = next((p for p in workout_plans if p.get("id") == chosen_plan_id), None)
            plan_name = plan_obj.get("name", "Full Body Workout") if plan_obj else "Full Body Workout"
            plan_exercises = (plan_obj or {}).get("exercises", [])

            insights = [
                {"label": "Observed Level", "value": fitness_level, "kind": "observed"},
                {"label": "Weekly Activity", "value": f"{week_days}/{weekly_goal} days", "kind": "observed"},
                {"label": "Recommended", "value": plan_name, "kind": "guidance"},
            ]

            plan_lines = []
            for ex in plan_exercises:
                target_txt = f"{ex['targetValue']}s hold" if ex.get("targetType") == "hold" else f"{ex['targetValue']} reps"
                plan_lines.append(f"{ex['name']}: {ex['sets']} sets × {target_txt} (Rest {ex['restSec']}s · {ex.get('cameraView', 'Camera')})")

            sections = [
                {"heading": "Why This Plan Fits Your Data", "items": [reason, _mode_framing(mode)]},
                {"heading": f"{plan_name} Sequence", "items": plan_lines or ["Open Workouts to inspect exercises."]},
            ]
            actions = [
                {"type": "start_workout", "planId": chosen_plan_id, "label": f"Start {plan_name}"},
                {"type": "navigate", "screen": 4, "label": "View All Plans"},
            ]
            follow_ups = [
                "How should I set up the camera for the first exercise?",
                "Help me understand my workout progress",
            ]
            return {
                "title": f"Adaptive Plan: {plan_name}",
                "answer": (
                    f"Based on your recorded activity ({week_days}/{weekly_goal} active days this week, "
                    f"{week_reps} logged reps/hold sec, and {len(guided_history)} guided sessions), "
                    f"your current stage is {fitness_level}. I recommend {plan_name}."
                ),
                "mode": mode,
                "intent": intent,
                "insights": insights,
                "sections": sections,
                "actions": actions,
                "follow_ups": follow_ups,
                "data_sources": data_sources,
                "engine": "axion_diagnostic_v1",
            }

        # ------------------------------------------------------------------
        # 3. EXERCISE-SPECIFIC TECHNIQUE & INCONSISTENCY COACHING
        # ------------------------------------------------------------------
        if intent == "exercise_coaching" or ex_id:
            target_id = ex_id or (last_video.get("type") if last_video else None) or "squat"
            meta = catalog_map.get(target_id)
            target_name = _clean_exercise_name(target_id, catalog_map)

            # Gather real observed records for this exercise
            ex_sessions = [s for s in recent_sessions if s.get("exercise") == target_id]
            total_ex_count = sum(int(s.get("count", 0)) for s in ex_sessions)
            total_ex_err = sum(int(s.get("errors", 0)) for s in ex_sessions)
            daily_goal = int(stats.get("goals", {}).get("daily", {}).get(target_id, 0))
            today_ex_done = int(stats.get("today", {}).get("exercises", {}).get(target_id, 0))

            observed_bullets = []
            if last_video and last_video.get("type") == target_id:
                v_details = last_video.get("details") or []
                v_score = last_video.get("form_score")
                observed_bullets.append(
                    f"Last video review ({video_source or target_id}): score {v_score}/100 with {len(v_details)} flagged event(s)."
                )
                for d in v_details[:3]:
                    exp = d.get("explain") or {}
                    if exp.get("title"):
                        val = f" ({exp.get('measured_label')}: {exp.get('measured_value')})" if exp.get("measured_value") is not None else ""
                        observed_bullets.append(f"Repeated/flagged cue at {_fmt_sec(d.get('timestamp', 0))}: {exp.get('title')}{val}.")
            if last_rt and last_rt.get("exercise") == target_id:
                observed_bullets.append(
                    f"Latest live camera session: {last_rt.get('total_reps', 0)} reps, {last_rt.get('total_errors', 0)} form errors, score {last_rt.get('form_score', 0)}/100."
                )
            if ex_sessions:
                observed_bullets.append(
                    f"Saved backend history ({len(ex_sessions)} session(s)): {total_ex_count} total {'sec' if target_id == 'plank' else 'reps'} with {total_ex_err} logged form errors."
                )
            if not observed_bullets:
                observed_bullets.append(
                    f"No {target_name} errors or video clips are recorded in your current history yet. Below is the exact biomechanics & Pose AI tracking setup."
                )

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

            technique_cues = [
                f"Tracking engine: {engine_desc}.",
                f"Camera setup: {pref_view} — keep {req_parts} visible. {cam_tip}",
            ]
            # Pull structured cue from workout plans if available
            for p in workout_plans:
                for pex in p.get("exercises", []):
                    if pex.get("poseId") == target_id and pex.get("instructions"):
                        technique_cues.append(f"Form execution: {pex['instructions']}")
                        break
                if len(technique_cues) >= 3:
                    break

            # Add inconsistency diagnosis specifically when user asks why inconsistent
            if "inconsistent" in message.lower():
                technique_cues.append(
                    "Common causes of Pose AI inconsistency: missing ankle/hip landmarks in frame, rushing through the bottom/peak range faster than 0.35s, or asymmetric stance shifting knee-valgus angles."
                )

            insights = [
                {"label": "Exercise", "value": target_name, "kind": "observed"},
                {"label": "Today / Goal", "value": f"{today_ex_done}/{daily_goal or '--'}", "kind": "observed"},
                {"label": "Saved Errors", "value": str(total_ex_err) if ex_sessions else "No history", "kind": "observed"},
                {"label": "Camera View", "value": pref_view, "kind": "guidance"},
            ]
            sections = [
                {"heading": "Observed Data", "items": observed_bullets},
                {"heading": "Technique & Pose AI Calibration", "items": technique_cues + [_mode_framing(mode)]},
            ]
            actions = [
                {"type": "launch_pose", "poseId": target_id, "label": f"Train {target_name} in Pose AI"},
            ]
            follow_ups = [
                f"Explain the mistakes in my last {target_name} video analysis",
                f"Build a workout plan featuring {target_name}",
            ]
            return {
                "title": f"{target_name} Technique & Diagnostics",
                "answer": (
                    f"Here is the diagnostic breakdown for {target_name}, separating what is recorded in your "
                    f"Axion data from general technique and camera guidance."
                ),
                "mode": mode,
                "intent": "exercise_coaching",
                "insights": insights,
                "sections": sections,
                "actions": actions,
                "follow_ups": follow_ups,
                "data_sources": data_sources,
                "engine": "axion_diagnostic_v1",
            }

        # ------------------------------------------------------------------
        # 4. NUTRITION / MINDSET SPECIFIC QUERIES
        # ------------------------------------------------------------------
        if intent == "nutrition_guidance":
            logged_kcal = bundle["logged_kcal"]
            insights = [
                {"label": "Logged Meals Today", "value": f"{logged_kcal} kcal", "kind": "observed"},
                {"label": "Active Goal", "value": bundle["athlete_goal"], "kind": "observed"},
                {"label": "Target Reference", "value": "1,850 kcal plan", "kind": "guidance"},
            ]
            return {
                "title": "Nutrition & Fueling Check",
                "answer": (
                    f"You currently have {logged_kcal} kcal logged in Diet Plan today "
                    "(Axion tracks logged meal entries, not estimated calorie burn from workouts)."
                ),
                "mode": mode,
                "intent": intent,
                "insights": insights,
                "sections": [
                    {
                        "heading": "Observed Intake vs. Plan",
                        "items": [
                            f"Logged meals today: {logged_kcal} kcal against the 4-meal (1,850 kcal) template.",
                            "Pair pre-workout carbohydrates (e.g., oats/banana) before Strength sessions and protein-rich meals after completion.",
                        ],
                    }
                ],
                "actions": [{"type": "navigate", "screen": 5, "label": "Open Diet Plan"}],
                "follow_ups": [
                    "Build a training plan based on my current workout level",
                    "Help me understand my workout progress",
                ],
                "data_sources": data_sources + ["Diet Plan Context (loggedKcal)"],
                "engine": "axion_diagnostic_v1",
            }

        # ------------------------------------------------------------------
        # 5. PROGRESS & NEXT-SESSION IMPROVEMENT (DEFAULT INTELLIGENT SUMMARY)
        # ------------------------------------------------------------------
        error_by_ex = {}
        count_by_ex = {}
        for sess in recent_sessions:
            ex = sess.get("exercise", "unknown")
            error_by_ex[ex] = error_by_ex.get(ex, 0) + int(sess.get("errors", 0))
            count_by_ex[ex] = count_by_ex.get(ex, 0) + int(sess.get("count", 0))

        observed_progress = [
            f"Today: {today_reps} reps/hold sec logged; This week: {week_reps} total across {week_days}/{weekly_goal} active days.",
        ]
        if guided_history:
            comp_cnt = sum(1 for h in guided_history if h.get("completionStatus") == "completed")
            early_cnt = sum(1 for h in guided_history if h.get("completionStatus") == "ended_early")
            part_cnt = sum(1 for h in guided_history if h.get("completionStatus") == "completed_with_skips")
            observed_progress.append(
                f"Guided workouts: {len(guided_history)} recorded ({comp_cnt} completed, {part_cnt} partial, {early_cnt} ended early)."
            )
            latest_g = guided_history[0]
            observed_progress.append(
                f"Most recent guided session: {latest_g.get('planName')} ({latest_g.get('setsCompleted')}/{latest_g.get('setsTotal')} sets, status: {latest_g.get('completionStatus')})."
            )
        if active_workout and active_workout.get("status") == "in_progress":
            observed_progress.append(
                f"In-progress workout paused/waiting: {active_workout.get('planName')} (Exercise {int(active_workout.get('currentExIdx', 0)) + 1}, Set {active_workout.get('currentSetNum', 1)})."
            )
        if last_video:
            observed_progress.append(
                f"Last video review: {_clean_exercise_name(last_video.get('type', ''), catalog_map)} scored {last_video.get('form_score')}/100 with {len(last_video.get('details') or [])} issue event(s)."
            )

        adjustments = []
        weakest_ex = None
        if error_by_ex:
            weakest_ex = max(error_by_ex.keys(), key=lambda k: error_by_ex[k] / max(1, count_by_ex.get(k, 1)))
            if error_by_ex[weakest_ex] > 0:
                w_name = _clean_exercise_name(weakest_ex, catalog_map)
                adjustments.append(
                    f"Focus on {w_name}: recorded {error_by_ex[weakest_ex]} form errors across {count_by_ex[weakest_ex]} logged reps/sec in backend history."
                )
        if week_days < weekly_goal:
            adjustments.append(
                f"Consistency target: {weekly_goal - week_days} more training day(s) needed to hit your {weekly_goal}-day weekly goal."
            )
        if not adjustments:
            adjustments.append("Start a guided workout or analyze a Pose AI clip so I can surface exercise-specific improvement priorities.")
        adjustments.append(_mode_framing(mode))

        insights = [
            {"label": "Today Logged", "value": f"{today_reps} reps/s", "kind": "observed"},
            {"label": "Weekly Days", "value": f"{week_days}/{weekly_goal}", "kind": "observed"},
            {"label": "Guided Sessions", "value": str(len(guided_history)), "kind": "observed"},
            {"label": "Focus Priority", "value": _clean_exercise_name(weakest_ex, catalog_map) if weakest_ex else "Baseline", "kind": "guidance"},
        ]

        if active_workout and active_workout.get("status") == "in_progress":
            actions.append({"type": "navigate", "screen": 4, "label": f"Resume {active_workout.get('planName')}"})
        else:
            actions.append({"type": "start_workout", "planId": "full_body_foundation", "label": "Start Full Body Workout"})
        if weakest_ex:
            actions.append({"type": "launch_pose", "poseId": weakest_ex, "label": f"Drill {_clean_exercise_name(weakest_ex, catalog_map)} in Pose AI"})
        actions.append({"type": "navigate", "screen": 6, "label": "Open Analytics"})

        follow_ups = [
            "Explain the mistakes in my last video analysis" if last_video else "Why is my squat technique inconsistent?",
            "Build a training plan based on my current workout level",
        ]

        return {
            "title": "Training Progress & Next-Session Strategy",
            "answer": (
                f"Across your tracked Axion records, you have {week_reps} reps/hold seconds across "
                f"{week_days} active day(s) this week (goal: {weekly_goal})."
            ),
            "mode": mode,
            "intent": intent,
            "insights": insights,
            "sections": [
                {"heading": "Observed Training Data", "items": observed_progress},
                {"heading": "Next-Session Adjustments", "items": adjustments},
            ],
            "actions": actions,
            "follow_ups": follow_ups,
            "data_sources": data_sources,
            "engine": "axion_diagnostic_v1",
        }

    def _try_llm_synthesis(self, message: str, mode: str, history: list, base_diag: dict, bundle: dict) -> dict | None:
        gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
        openai_key = os.environ.get("OPENAI_API_KEY", "").strip()
        if not gemini_key and not openai_key:
            return None

        system_prompt = (
            "You are AXION INTELLIGENCE ('Your intelligent training companion'). "
            "Answer concisely using ONLY the verified telemetry, workout history, and Pose AI diagnostics provided below. "
            "Never invent numbers, calories, reps, timestamps, or medical diagnoses. "
            "Return strict JSON with keys: title (string), answer (string, 2-4 sentences). "
            f"Coaching mode: {mode}."
        )
        context_payload = {
            "user_question": message,
            "recent_history": history[-4:] if history else [],
            "verified_diagnostics": base_diag,
            "athlete_goal": bundle["athlete_goal"],
        }

        try:
            if gemini_key:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={gemini_key}"
                req_body = json.dumps({
                    "contents": [
                        {
                            "role": "user",
                            "parts": [{"text": f"{system_prompt}\n\nDATA:\n{json.dumps(context_payload)}"}],
                        }
                    ],
                    "generationConfig": {"temperature": 0.3, "responseMimeType": "application/json"},
                }).encode("utf-8")
                req = urllib.request.Request(
                    url,
                    data=req_body,
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=8) as resp:
                    raw = json.loads(resp.read().decode("utf-8"))
                txt = raw["candidates"][0]["content"]["parts"][0]["text"]
                parsed = json.loads(txt)
                if isinstance(parsed, dict) and parsed.get("answer"):
                    return {
                        **base_diag,
                        "title": parsed.get("title") or base_diag["title"],
                        "answer": parsed["answer"],
                        "engine": "gemini-2.5-flash+axion_diagnostics",
                    }

            if openai_key:
                req_body = json.dumps({
                    "model": "gpt-4o-mini",
                    "temperature": 0.3,
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": json.dumps(context_payload)},
                    ],
                }).encode("utf-8")
                req = urllib.request.Request(
                    "https://api.openai.com/v1/chat/completions",
                    data=req_body,
                    headers={
                        "Content-Type": "application/json",
                        "Authorization": f"Bearer {openai_key}",
                    },
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=8) as resp:
                    raw = json.loads(resp.read().decode("utf-8"))
                txt = raw["choices"][0]["message"]["content"]
                parsed = json.loads(txt)
                if isinstance(parsed, dict) and parsed.get("answer"):
                    return {
                        **base_diag,
                        "title": parsed.get("title") or base_diag["title"],
                        "answer": parsed["answer"],
                        "engine": "gpt-4o-mini+axion_diagnostics",
                    }
        except (urllib.error.URLError, TimeoutError, KeyError, json.JSONDecodeError, ValueError):
            return None
        return None

    def generate_response(self, message: str, mode: str = "Power", history: list = None, client_context: dict = None) -> dict:
        clean_msg = (message or "").strip()
        if not clean_msg:
            clean_msg = "Help me understand my workout progress"

        bundle = self._build_grounding_bundle(client_context or {})
        diag = self._deterministic_response(clean_msg, mode, history or [], bundle)
        llm_enhanced = self._try_llm_synthesis(clean_msg, mode, history or [], diag, bundle)
        return llm_enhanced or diag
