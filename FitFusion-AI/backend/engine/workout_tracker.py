from collections import defaultdict
import datetime
import json
from pathlib import Path
import threading

from .detectors.utils import DATA_DIR


DEFAULT_DAILY_GOALS = {
    "squat": 30,
    "bicep_curl": 30,
    "lunge": 20,
    "plank": 60,
    "pushup": 30,
    "situp": 30,
    "lateral_raise": 20,
    "overhead_press": 20,
    "leg_raise": 20,
    "knee_raise": 20,
    "knee_press": 20,
    "crunch": 30,
    "pullup": 15,
}


class WorkoutTracker:
    """Thread-safe JSON workout history and goals tracker."""

    def __init__(self, data_dir: Path = DATA_DIR):
        self.data_dir = Path(data_dir)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.history_file = self.data_dir / "workout_history.json"
        self.goals_file = self.data_dir / "workout_goals.json"
        self._lock = threading.Lock()
        self.workout_history = self._load_history()
        self.workout_goals = self._load_goals()

    def _load_history(self) -> dict:
        if self.history_file.exists():
            try:
                return json.loads(self.history_file.read_text(encoding="utf-8"))
            except (json.JSONDecodeError, OSError):
                pass
        return {
            "daily_records": {},
            "sessions": [],
            "last_updated": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        }

    def _load_goals(self) -> dict:
        if self.goals_file.exists():
            try:
                data = json.loads(self.goals_file.read_text(encoding="utf-8"))
                daily = {**DEFAULT_DAILY_GOALS, **data.get("daily", {})}
                weekly = {"total_workouts": 5, **data.get("weekly", {})}
                return {"daily": daily, "weekly": weekly}
            except (json.JSONDecodeError, OSError):
                pass
        return {"daily": dict(DEFAULT_DAILY_GOALS), "weekly": {"total_workouts": 5}}

    def _save_history(self) -> None:
        self.workout_history["last_updated"] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        self.history_file.write_text(
            json.dumps(self.workout_history, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    def _save_goals(self) -> None:
        self.goals_file.write_text(
            json.dumps(self.workout_goals, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    def add_workout_record(
        self,
        exercise_type: str,
        count: int,
        errors_count: int = 0,
        source: str = "realtime",
    ) -> dict:
        with self._lock:
            today = datetime.datetime.now().strftime("%Y-%m-%d")
            records = self.workout_history.setdefault("daily_records", {})
            today_map = records.setdefault(today, {})
            today_map[exercise_type] = today_map.get(exercise_type, 0) + int(count)

            sessions = self.workout_history.setdefault("sessions", [])
            sessions.append(
                {
                    "timestamp": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                    "exercise": exercise_type,
                    "count": int(count),
                    "errors": int(errors_count),
                    "source": source,
                }
            )
            self.workout_history["sessions"] = sessions[-100:]
            self._save_history()
            pct = self._goal_pct_unlocked(exercise_type)
            return {
                "exercise": exercise_type,
                "added": int(count),
                "today_total": today_map[exercise_type],
                "goal_percentage": pct,
                "goal_reached": pct >= 100,
            }

    def _goal_pct_unlocked(self, exercise_type: str) -> int:
        today = datetime.datetime.now().strftime("%Y-%m-%d")
        current = self.workout_history.get("daily_records", {}).get(today, {}).get(exercise_type, 0)
        goal = self.workout_goals.get("daily", {}).get(exercise_type, 0)
        if goal <= 0:
            return 100 if current > 0 else 0
        return min(100, int((current / goal) * 100))

    def get_dashboard(self, year: int = None, month: int = None) -> dict:
        with self._lock:
            now = datetime.datetime.now()
            today_str = now.strftime("%Y-%m-%d")
            daily_records = self.workout_history.get("daily_records", {})
            today_raw = dict(daily_records.get(today_str, {}))

            # Weekly stats (Mon-Sun)
            week_start = (now - datetime.timedelta(days=now.weekday())).replace(
                hour=0, minute=0, second=0, microsecond=0
            )
            week_end = week_start + datetime.timedelta(days=6, hours=23, minutes=59, seconds=59)
            week_totals = defaultdict(int)
            week_days = 0
            weekday_data = []
            day_names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
            for i in range(7):
                d = week_start + datetime.timedelta(days=i)
                d_str = d.strftime("%Y-%m-%d")
                ex_map = daily_records.get(d_str, {})
                if sum(ex_map.values()) > 0:
                    week_days += 1
                for ex, cnt in ex_map.items():
                    week_totals[ex] += cnt
                weekday_data.append(
                    {
                        "date": d_str,
                        "day": day_names[i],
                        "total_reps": sum(ex_map.values()),
                        "exercises": ex_map,
                    }
                )

            # Monthly stats
            target_year = year or now.year
            target_month = month or now.month
            first_day = datetime.datetime(target_year, target_month, 1)
            next_month = (
                datetime.datetime(target_year + 1, 1, 1)
                if target_month == 12
                else datetime.datetime(target_year, target_month + 1, 1)
            )
            last_day = next_month - datetime.timedelta(days=1)

            month_totals = defaultdict(int)
            month_days = 0
            for d_str, ex_map in daily_records.items():
                try:
                    dt = datetime.datetime.strptime(d_str, "%Y-%m-%d")
                except ValueError:
                    continue
                if first_day <= dt <= last_day and sum(ex_map.values()) > 0:
                    month_days += 1
                    for ex, cnt in ex_map.items():
                        month_totals[ex] += cnt

            return {
                "today": {
                    "date": today_str,
                    "exercises": today_raw,
                    "total_reps": sum(today_raw.values()),
                },
                "week": {
                    "exercises": dict(week_totals),
                    "total_reps": sum(week_totals.values()),
                    "days_worked_out": week_days,
                    "weekdays": weekday_data,
                },
                "month": {
                    "year": target_year,
                    "month": target_month,
                    "exercises": dict(month_totals),
                    "total_reps": sum(month_totals.values()),
                    "days_worked_out": month_days,
                },
                "goals": self.workout_goals,
                "recent_sessions": list(reversed(self.workout_history.get("sessions", [])[-15:])),
            }

    def update_goal(self, exercise_type: str, count: int) -> dict:
        with self._lock:
            self.workout_goals.setdefault("daily", {})[exercise_type] = max(1, int(count))
            self._save_goals()
            return self.workout_goals

    def update_weekly_goal(self, count: int) -> dict:
        with self._lock:
            self.workout_goals.setdefault("weekly", {})["total_workouts"] = max(1, min(7, int(count)))
            self._save_goals()
            return self.workout_goals
