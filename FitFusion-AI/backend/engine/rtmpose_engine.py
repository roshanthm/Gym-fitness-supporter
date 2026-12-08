from collections import deque
import json
import threading
import time
from pathlib import Path
import cv2
import numpy as np
from rtmlib import Wholebody

from .detectors.utils import DATA_DIR, MODELS_ONNX_DIR


SKELETON_CONNECTIONS = [
    (0, 1), (0, 2), (1, 3), (2, 4),
    (5, 6), (5, 11), (6, 12), (11, 12),
    (5, 7), (7, 9), (6, 8), (8, 10),
    (11, 13), (13, 15), (12, 14), (14, 16),
]

COLOR_BY_IDX = {
    0: (51, 153, 255), 1: (51, 153, 255), 2: (51, 153, 255), 3: (51, 153, 255), 4: (51, 153, 255),
    5: (255, 153, 51), 6: (255, 153, 51), 11: (255, 153, 51), 12: (255, 153, 51),
    7: (153, 255, 51), 8: (153, 255, 51), 9: (153, 255, 51), 10: (153, 255, 51),
    13: (255, 51, 153), 14: (255, 51, 153), 15: (255, 51, 153), 16: (255, 51, 153),
}


def load_exercises_config(data_dir: Path = DATA_DIR) -> dict:
    cfg_path = Path(data_dir) / "exercises.json"
    if not cfg_path.exists():
        return {}
    data = json.loads(cfg_path.read_text(encoding="utf-8"))
    return data.get("exercises", {})


def save_exercises_config(exercises: dict, data_dir: Path = DATA_DIR) -> None:
    cfg_path = Path(data_dir) / "exercises.json"
    cfg_path.write_text(
        json.dumps({"exercises": exercises}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


class AngleExerciseCounter:
    """Smoothed COCO-17 angle rep counter with symmetry check."""

    def __init__(self, exercise_type: str, config: dict, smoothing_window: int = 5):
        self.exercise_type = exercise_type
        self.config = config
        self.counter = 0
        self.stage = None
        self.angle_history = deque(maxlen=smoothing_window)
        self.last_count_time = 0.0
        self.min_rep_time = 0.4
        self.leg_stages = {"left": None, "right": None}
        self.results = []
        self.has_error = False
        self._last_symmetry_warn = -999

    def reset(self):
        self.counter = 0
        self.stage = None
        self.angle_history.clear()
        self.last_count_time = 0.0
        self.leg_stages = {"left": None, "right": None}
        self.results = []
        self.has_error = False
        self._last_symmetry_warn = -999

    @staticmethod
    def calculate_angle(a, b, c):
        try:
            pa, pb, pc = np.array(a, dtype=np.float64), np.array(b, dtype=np.float64), np.array(c, dtype=np.float64)
            if np.any(np.isnan([pa, pb, pc])):
                return None
            if (pa[0] == 0 and pa[1] == 0) or (pb[0] == 0 and pb[1] == 0) or (pc[0] == 0 and pc[1] == 0):
                return None
            ba = pa - pb
            bc = pc - pb
            norm_ba, norm_bc = np.linalg.norm(ba), np.linalg.norm(bc)
            if norm_ba == 0 or norm_bc == 0:
                return None
            cos_val = np.clip(np.dot(ba, bc) / (norm_ba * norm_bc), -1.0, 1.0)
            return float(np.degrees(np.arccos(cos_val)))
        except Exception:
            return None

    def _smooth(self, angle: float):
        if angle is None:
            return None
        self.angle_history.append(angle)
        if len(self.angle_history) < 3:
            return angle
        arr = np.array(self.angle_history)
        med = np.median(arr)
        std = np.std(arr)
        filtered = arr[np.abs(arr - med) <= 2 * std]
        return float(np.mean(filtered)) if len(filtered) > 0 else angle

    def _direction(self) -> str:
        d = self.config.get("angle_direction")
        if d in ("increasing", "decreasing"):
            return d
        return "decreasing" if self.config["up_angle"] < self.config["down_angle"] else "increasing"

    def update(self, keypoints: np.ndarray, scores: np.ndarray, timestamp_sec: float, frame=None):
        kp_cfg = self.config.get("keypoints", {})
        left_idx = kp_cfg.get("left", [5, 7, 9])
        right_idx = kp_cfg.get("right", [6, 8, 10])

        left_ok = all(scores[i] > 0.35 for i in left_idx)
        right_ok = all(scores[i] > 0.35 for i in right_idx)

        left_angle = self.calculate_angle(keypoints[left_idx[0]], keypoints[left_idx[1]], keypoints[left_idx[2]]) if left_ok else None
        right_angle = self.calculate_angle(keypoints[right_idx[0]], keypoints[right_idx[1]], keypoints[right_idx[2]]) if right_ok else None

        if left_angle is None and right_angle is None:
            return None

        up_th = self.config["up_angle"]
        down_th = self.config["down_angle"]
        direction = self._direction()
        is_leg = bool(self.config.get("is_leg_exercise", False))
        can_count = (timestamp_sec - self.last_count_time) >= self.min_rep_time

        # Basic symmetry feedback for bilateral exercises (skip bicep_curl since single-arm curls are valid)
        self.has_error = False
        bilateral_check = self.exercise_type not in ("bicep_curl",) and not is_leg
        if bilateral_check and left_angle is not None and right_angle is not None:
            if abs(left_angle - right_angle) > 28:
                self.has_error = True
                if timestamp_sec - self._last_symmetry_warn >= 2:
                    self._last_symmetry_warn = timestamp_sec
                    self.results.append(
                        {
                            "stage": "asymmetric form",
                            "timestamp": int(timestamp_sec),
                            "frame": frame.copy() if frame is not None else None,
                        }
                    )

        if is_leg:
            for side, ang in (("left", left_angle), ("right", right_angle)):
                if ang is None:
                    continue
                if direction == "decreasing":
                    if ang > down_th:
                        self.leg_stages[side] = "down"
                    elif ang < up_th and self.leg_stages[side] == "down" and can_count:
                        self.leg_stages[side] = "up"
                        self.counter += 1
                        self.last_count_time = timestamp_sec
                        can_count = False
                else:
                    if ang > up_th:
                        self.leg_stages[side] = "up"
                    elif ang < down_th and self.leg_stages[side] == "up" and can_count:
                        self.leg_stages[side] = "down"
                        self.counter += 1
                        self.last_count_time = timestamp_sec
                        can_count = False
            self.stage = self.leg_stages["left"] or self.leg_stages["right"]
            valid_angles = [a for a in (left_angle, right_angle) if a is not None]
            return sum(valid_angles) / len(valid_angles)

        valid_angles = [a for a in (left_angle, right_angle) if a is not None]
        if self.exercise_type == "bicep_curl" and len(valid_angles) == 2:
            # Support single-arm, alternating, and double-arm curls seamlessly
            raw_angle = min(valid_angles)
        else:
            raw_angle = sum(valid_angles) / len(valid_angles)
        smoothed = self._smooth(raw_angle)
        if smoothed is None:
            return None

        if direction == "decreasing":
            if smoothed > down_th:
                self.stage = "down"
            elif smoothed < up_th and self.stage == "down" and can_count:
                self.stage = "up"
                self.counter += 1
                self.last_count_time = timestamp_sec
        else:
            if smoothed > up_th:
                self.stage = "up"
            elif smoothed < down_th and self.stage == "up" and can_count:
                self.stage = "down"
                self.counter += 1
                self.last_count_time = timestamp_sec

        return smoothed


class RTMPoseEngine:
    """Shared thread-safe RTMPose ONNX inference wrapper."""

    _MODELS = {
        "lightweight": "rtmpose-t_simcc-body7_pt-body7_420e-256x192-026a1439_20230504.onnx",
        "balanced": "rtmpose-s_simcc-body7_pt-body7_420e-256x192-acd4a1ef_20230504.onnx",
        "performance": "rtmpose-m_simcc-body7_pt-body7_420e-256x192-e48f03d0_20230504.onnx",
    }

    def __init__(self, mode: str = "balanced"):
        self._lock = threading.Lock()
        self.mode = mode if mode in self._MODELS else "balanced"
        self.wholebody = self._init_model(self.mode)

    def _init_model(self, mode: str):
        det_model = MODELS_ONNX_DIR / "yolox_nano_8xb8-300e_humanart-40f6f0d0.onnx"
        pose_model = MODELS_ONNX_DIR / self._MODELS[mode]
        if det_model.exists() and pose_model.exists():
            return Wholebody(
                det=str(det_model),
                det_input_size=(416, 416),
                pose=str(pose_model),
                pose_input_size=(192, 256),
                backend="onnxruntime",
                device="cpu",
            )
        return Wholebody(mode=mode, backend="onnxruntime", device="cpu")

    def infer_and_draw(self, bgr_frame: np.ndarray, counter: AngleExerciseCounter, config: dict, timestamp_sec: float):
        with self._lock:
            keypoints_all, scores_all = self.wholebody(bgr_frame)

        annotated = bgr_frame.copy()
        if keypoints_all is None or len(keypoints_all) == 0:
            cv2.putText(
                annotated,
                "Step back so your full body is visible",
                (15, 35),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.7,
                (0, 215, 255),
                2,
                cv2.LINE_AA,
            )
            return annotated, False, None

        # Pick highest-confidence person
        best_idx = int(np.argmax([float(np.mean(s[:17])) for s in scores_all]))
        kps = keypoints_all[best_idx][:17]
        scs = scores_all[best_idx][:17]

        angle = counter.update(kps, scs, timestamp_sec, frame=annotated)

        # Draw skeleton
        for i, j in SKELETON_CONNECTIONS:
            if scs[i] > 0.35 and scs[j] > 0.35:
                color = (0, 70, 255) if counter.has_error else COLOR_BY_IDX.get(i, (56, 214, 178))
                pt1 = (int(kps[i][0]), int(kps[i][1]))
                pt2 = (int(kps[j][0]), int(kps[j][1]))
                cv2.line(annotated, pt1, pt2, color, 2, cv2.LINE_AA)

        for i in range(17):
            if scs[i] > 0.35:
                color = (0, 70, 255) if counter.has_error else COLOR_BY_IDX.get(i, (56, 214, 178))
                pt = (int(kps[i][0]), int(kps[i][1]))
                cv2.circle(annotated, pt, 4, color, -1, cv2.LINE_AA)

        # Highlight primary angle triangle
        ang_pts = config.get("angle_point", [])
        if len(ang_pts) == 3 and all(scs[idx] > 0.35 for idx in ang_pts):
            p1 = (int(kps[ang_pts[0]][0]), int(kps[ang_pts[0]][1]))
            p2 = (int(kps[ang_pts[1]][0]), int(kps[ang_pts[1]][1]))
            p3 = (int(kps[ang_pts[2]][0]), int(kps[ang_pts[2]][1]))
            cv2.line(annotated, p1, p2, (0, 255, 255), 3, cv2.LINE_AA)
            cv2.line(annotated, p2, p3, (0, 255, 255), 3, cv2.LINE_AA)
            cv2.circle(annotated, p2, 6, (0, 255, 255), -1)
            if angle is not None:
                cv2.putText(
                    annotated,
                    f"{int(angle)} deg",
                    (p2[0] + 8, max(25, p2[1] - 12)),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.6,
                    (0, 255, 255),
                    2,
                    cv2.LINE_AA,
                )

        # HUD banner
        cv2.rectangle(annotated, (0, 0), (320, 46), (20, 26, 34), -1)
        status_txt = "ASYMMETRY" if counter.has_error else (counter.stage or "READY").upper()
        status_col = (80, 100, 255) if counter.has_error else (178, 214, 56)
        cv2.putText(
            annotated,
            f"REPS: {counter.counter}  |  {status_txt}",
            (12, 30),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.7,
            status_col,
            2,
            cv2.LINE_AA,
        )
        return annotated, True, angle
