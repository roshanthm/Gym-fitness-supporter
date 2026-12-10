import datetime
import hashlib
import json
from pathlib import Path
import threading
import uuid

from .detectors.utils import DATA_DIR


class TrainingHistoryStore:
    """
    Thread-safe persistent store for Pose AI camera sessions and video analyses.
    Completely decoupled from Pose AI detectors/processors: it only consumes their
    output payloads and persists normalized, deduplicated training records.
    """

    def __init__(self, data_dir: Path = DATA_DIR):
        self.data_dir = Path(data_dir)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.file_path = self.data_dir / "training_history.json"
        self._lock = threading.Lock()
        self._data = self._load()

    def _load(self) -> dict:
        if self.file_path.exists():
            try:
                raw = json.loads(self.file_path.read_text(encoding="utf-8"))
                if isinstance(raw, dict) and isinstance(raw.get("sessions"), list):
                    return raw
            except (json.JSONDecodeError, OSError):
                pass
        return {
            "sessions": [],
            "last_updated": datetime.datetime.now().isoformat(timespec="seconds"),
        }

    def _save(self) -> None:
        self._data["last_updated"] = datetime.datetime.now().isoformat(timespec="seconds")
        self.file_path.write_text(
            json.dumps(self._data, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    @staticmethod
    def _normalize_errors(details: list) -> list:
        normalized = []
        for item in details or []:
            if not isinstance(item, dict):
                continue
            explain = item.get("explain") if isinstance(item.get("explain"), dict) else {}
            normalized.append(
                {
                    "stage": item.get("stage") or "form_issue",
                    "title": explain.get("title") or item.get("title") or item.get("stage") or "Form deviation",
                    "body_part": explain.get("body_part") or item.get("body_part"),
                    "timestamp": item.get("timestamp"),
                    "measured_label": explain.get("measured_label"),
                    "measured_value": explain.get("measured_value"),
                    "expected_range": explain.get("expected_range"),
                    "correction": explain.get("correction") or item.get("correction"),
                    "confidence": explain.get("confidence") if explain.get("confidence") is not None else item.get("confidence"),
                    "severity": explain.get("severity") or item.get("severity"),
                }
            )
        return normalized

    @staticmethod
    def _make_idempotency_key(record: dict) -> str:
        explicit = record.get("idempotency_key")
        if explicit:
            return str(explicit)
        if record.get("analysis_ref"):
            return f"analysis::{record.get('exercise')}::{record.get('analysis_ref')}"
        if record.get("source_type") == "video" and record.get("video_name"):
            return f"video::{record.get('exercise')}::{record.get('video_name')}"
        fingerprint = {
            "source_type": record.get("source_type"),
            "exercise": record.get("exercise"),
            "engine": record.get("engine"),
            "total_reps": record.get("total_reps"),
            "duration_sec": record.get("duration_sec"),
            "form_score": record.get("form_score"),
            "recorded_at_min": str(record.get("recorded_at") or "")[:16],
        }
        raw = json.dumps(fingerprint, sort_keys=True)
        return "hash::" + hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]

    def save_session(self, payload: dict) -> tuple[dict, bool]:
        """
        Save a camera or video training record idempotently.
        Returns (saved_record, created_new_bool).
        """
        if not isinstance(payload, dict):
            raise ValueError("Session payload must be a JSON object")

        source_type = str(payload.get("source_type") or "camera").lower()
        if source_type not in ("camera", "video"):
            source_type = "camera"

        exercise = str(payload.get("exercise") or payload.get("type") or "").strip().lower()
        if not exercise:
            raise ValueError("Missing exercise name")

        now_iso = datetime.datetime.now().isoformat(timespec="seconds")
        details = payload.get("details") if isinstance(payload.get("details"), list) else []
        errors_list = payload.get("errors") if isinstance(payload.get("errors"), list) else self._normalize_errors(details)

        total_reps = payload.get("total_reps")
        if total_reps is None and payload.get("counter") is not None:
            total_reps = payload.get("counter")

        error_count = payload.get("error_count")
        if error_count is None:
            error_count = payload.get("total_errors")
        error_count = max(int(error_count or 0), len(errors_list))

        record = {
            "session_id": str(payload.get("session_id") or f"th_{uuid.uuid4().hex[:12]}"),
            "source_type": source_type,
            "session_source": source_type.upper(),
            "data_source": str(
                payload.get("data_source")
                or ("Pose AI Video Analysis" if source_type == "video" else "Pose AI Live Camera")
            ),
            "exercise": exercise,
            "engine": str(payload.get("engine") or "unknown"),
            "recorded_at": str(payload.get("recorded_at") or now_iso),
            "total_reps": int(total_reps) if total_reps is not None else None,
            "clean_reps": int(payload["clean_reps"]) if payload.get("clean_reps") is not None else None,
            "incomplete_reps": int(payload["incomplete_reps"]) if payload.get("incomplete_reps") is not None else None,
            "duration_sec": float(payload["duration_sec"]) if payload.get("duration_sec") is not None else None,
            "hold_sec": float(payload["hold_sec"]) if payload.get("hold_sec") is not None else None,
            "correct_hold_sec": float(payload["correct_hold_sec"]) if payload.get("correct_hold_sec") is not None else None,
            "form_score": float(payload["form_score"]) if payload.get("form_score") is not None else None,
            "confidence": float(payload["confidence"]) if payload.get("confidence") is not None else None,
            "error_count": int(error_count or 0),
            "errors": errors_list[:40],
            "video_name": payload.get("video_name"),
            "analysis_ref": payload.get("analysis_ref") or payload.get("video_name"),
            "video_source": payload.get("video_source") or payload.get("source_label"),
            "insufficient_data": bool(payload.get("insufficient_data", False)),
            "idempotency_key": payload.get("idempotency_key"),
        }
        record["idempotency_key"] = self._make_idempotency_key(record)

        with self._lock:
            sessions = self._data.setdefault("sessions", [])
            for existing in sessions:
                if existing.get("idempotency_key") == record["idempotency_key"]:
                    return existing, False
                if payload.get("session_id") and existing.get("session_id") == payload.get("session_id"):
                    return existing, False
            sessions.insert(0, record)
            # Keep bounded history (up to 500 records)
            self._data["sessions"] = sessions[:500]
            self._save()
            return record, True

    def record_video_analysis(
        self,
        result: dict,
        video_source: str = "",
        analysis_ref: str = "",
    ) -> tuple[dict, bool] | tuple[None, bool]:
        if not isinstance(result, dict) or not result.get("type"):
            return None, False
        assessment = result.get("form_assessment") if isinstance(result.get("form_assessment"), dict) else {}
        reliability = result.get("reliability") if isinstance(result.get("reliability"), dict) else {}
        ref = analysis_ref or result.get("video_name") or ""
        payload = {
            "source_type": "video",
            "data_source": "Pose AI Video Analysis",
            "exercise": result.get("type"),
            "engine": result.get("engine") or "unknown",
            "total_reps": result.get("total_reps"),
            "clean_reps": result.get("clean_reps"),
            "incomplete_reps": result.get("incomplete_reps"),
            "duration_sec": result.get("duration_sec"),
            "hold_sec": result.get("hold_sec"),
            "correct_hold_sec": result.get("correct_hold_sec"),
            "form_score": result.get("form_score"),
            "confidence": (
                assessment.get("detection_confidence")
                if assessment.get("detection_confidence") is not None
                else reliability.get("avg_landmark_confidence")
            ),
            "total_errors": result.get("total_errors"),
            "details": result.get("details") or [],
            "video_name": result.get("video_name") or ref or None,
            "analysis_ref": ref or None,
            "video_source": video_source or result.get("video_name") or "",
            "insufficient_data": bool(assessment.get("insufficient_data", False)),
            "idempotency_key": f"analysis::{result.get('type')}::{ref}" if ref else None,
        }
        return self.save_session(payload)

    def list_sessions(
        self,
        exercise: str | None = None,
        source_type: str | None = None,
        limit: int = 100,
    ) -> list:
        with self._lock:
            items = list(self._data.get("sessions", []))
        if exercise and exercise.lower() != "all":
            ex_l = exercise.lower()
            items = [s for s in items if str(s.get("exercise", "")).lower() == ex_l]
        if source_type and source_type.lower() != "all":
            st_l = source_type.lower()
            items = [s for s in items if str(s.get("source_type", "")).lower() == st_l]
        return items[: max(1, min(limit, 500))]

    def get_session(self, session_id: str) -> dict | None:
        with self._lock:
            for item in self._data.get("sessions", []):
                if item.get("session_id") == session_id:
                    return item
        return None

    def get_recurring_errors(self, exercise: str | None = None, limit: int = 8) -> list:
        sessions = self.list_sessions(exercise=exercise, limit=200)
        counts = {}
        for sess in sessions:
            ex = sess.get("exercise", "unknown")
            for err in sess.get("errors", []):
                title = err.get("title") or err.get("stage") or "Form deviation"
                key = (ex, title)
                if key not in counts:
                    counts[key] = {
                        "exercise": ex,
                        "title": title,
                        "body_part": err.get("body_part"),
                        "count": 0,
                        "last_seen": sess.get("recorded_at"),
                        "correction": err.get("correction"),
                    }
                counts[key]["count"] += 1
        ranked = sorted(counts.values(), key=lambda x: x["count"], reverse=True)
        return ranked[:limit]

    def compare_sessions(
        self,
        exercise: str | None = None,
        source_type: str | None = None,
    ) -> dict:
        """
        Compare only compatible sessions (same exercise, same source_type, same engine).
        Returns observed_improvement, no_significant_change, or insufficient_data.
        Never manufactures percentages or mixes incompatible scoring systems.
        """
        sessions = self.list_sessions(exercise=exercise, source_type=source_type, limit=200)
        if not sessions:
            return {
                "status": "insufficient_data",
                "reason": "No saved Pose AI sessions exist yet for comparison.",
                "comparisons": [],
            }

        # Group by compatible tuple (exercise, source_type, engine)
        groups = {}
        for sess in sessions:
            if sess.get("insufficient_data"):
                continue
            key = (
                sess.get("exercise", "unknown"),
                sess.get("source_type", "camera"),
                sess.get("engine", "unknown"),
            )
            groups.setdefault(key, []).append(sess)

        comparisons = []
        for (ex, src, eng), grp in groups.items():
            # Sessions are stored newest-first; reverse first so equal timestamps stay oldest -> newest
            ordered = sorted(reversed(grp), key=lambda s: str(s.get("recorded_at") or ""))
            if len(ordered) < 2:
                comparisons.append(
                    {
                        "exercise": ex,
                        "source_type": src,
                        "engine": eng,
                        "session_count": len(ordered),
                        "status": "insufficient_data",
                        "summary": f"Only {len(ordered)} valid {src} session recorded for {ex} ({eng}); at least 2 comparable sessions are needed.",
                    }
                )
                continue

            baseline = ordered[0]
            latest = ordered[-1]
            prev = ordered[-2]

            score_delta = None
            if baseline.get("form_score") is not None and latest.get("form_score") is not None:
                score_delta = round(float(latest["form_score"]) - float(baseline["form_score"]), 1)

            err_delta = int(latest.get("error_count", 0)) - int(baseline.get("error_count", 0))
            reps_delta = None
            if baseline.get("total_reps") is not None and latest.get("total_reps") is not None:
                reps_delta = int(latest["total_reps"]) - int(baseline["total_reps"])

            status = "no_significant_change"
            if (score_delta is not None and score_delta >= 5.0) or (err_delta <= -2):
                status = "observed_improvement"
            elif (score_delta is not None and score_delta <= -5.0) or (err_delta >= 2):
                status = "regression_observed"

            comparisons.append(
                {
                    "exercise": ex,
                    "source_type": src,
                    "engine": eng,
                    "session_count": len(ordered),
                    "status": status,
                    "baseline_session_id": baseline.get("session_id"),
                    "previous_session_id": prev.get("session_id"),
                    "latest_session_id": latest.get("session_id"),
                    "baseline_date": baseline.get("recorded_at"),
                    "latest_date": latest.get("recorded_at"),
                    "baseline_form_score": baseline.get("form_score"),
                    "latest_form_score": latest.get("form_score"),
                    "form_score_delta": score_delta,
                    "baseline_errors": baseline.get("error_count"),
                    "latest_errors": latest.get("error_count"),
                    "error_count_delta": err_delta,
                    "baseline_reps": baseline.get("total_reps"),
                    "latest_reps": latest.get("total_reps"),
                    "reps_delta": reps_delta,
                    "latest_confidence": latest.get("confidence"),
                    "summary": self._format_comparison_summary(
                        ex, src, eng, len(ordered), status, score_delta, err_delta, reps_delta
                    ),
                }
            )

        overall_status = "insufficient_data"
        if any(c["status"] == "observed_improvement" for c in comparisons):
            overall_status = "observed_improvement"
        elif any(c["status"] in ("no_significant_change", "regression_observed") for c in comparisons):
            overall_status = next(
                c["status"] for c in comparisons if c["status"] != "insufficient_data"
            )

        return {
            "status": overall_status,
            "comparisons": comparisons,
        }

    @staticmethod
    def _format_comparison_summary(
        ex: str,
        src: str,
        eng: str,
        count: int,
        status: str,
        score_delta,
        err_delta: int,
        reps_delta,
    ) -> str:
        parts = [f"{ex} ({src}, {eng}) across {count} sessions:"]
        if score_delta is not None:
            sign = "+" if score_delta > 0 else ""
            parts.append(f"form score {sign}{score_delta} pts")
        err_sign = "+" if err_delta > 0 else ""
        parts.append(f"errors {err_sign}{err_delta}")
        if reps_delta is not None:
            r_sign = "+" if reps_delta > 0 else ""
            parts.append(f"reps {r_sign}{reps_delta}")
        label = status.replace("_", " ")
        return " ".join(parts) + f" -> {label}."
