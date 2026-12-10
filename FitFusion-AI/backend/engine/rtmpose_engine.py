import json
import threading
from pathlib import Path
import cv2
import numpy as np
from rtmlib import Wholebody

from .detectors.utils import (
    DATA_DIR,
    MODELS_ONNX_DIR,
    AngleSmoother,
    LandmarkReliabilityTracker,
    build_explainable_error,
    build_rep_record,
    format_camera_guidance,
)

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

# Exercises whose rest posture is at the lower angle before raising up
LOW_START_EXERCISES = {"lateral_raise", "overhead_press"}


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
    """
    Independent left/right COCO-17 angle rep counter with 4-phase full-cycle completion,
    hysteresis, multi-signal landmark reliability, side-view lock, and explainable quality records.
    """

    def __init__(self, exercise_type: str, config: dict, smoothing_window: int = 3):
        self.exercise_type = exercise_type
        self.config = config
        self.smoothing_window = smoothing_window
        self.min_rep_time = 0.35
        self.min_rom_delta = 25.0
        self.reliability = LandmarkReliabilityTracker()
        self.left_smoother = AngleSmoother(window=smoothing_window)
        self.right_smoother = AngleSmoother(window=smoothing_window)
        self.reset()

    def reset(self):
        self.counter = 0
        self.clean_counter = 0
        self.incomplete_counter = 0
        self.left_counter = 0
        self.right_counter = 0
        self.stage = "ready"
        self.results = []
        self.rep_records = []
        self.has_error = False
        self.active_errors = []
        self.pose_incomplete = False
        self.missing_parts = []
        self.camera_guidance = ""
        self.last_confidence = 0.0
        self._conf_sum = 0.0
        self.detected_frames = 0
        self.active_frames = 0
        self.error_active_frames = 0
        self.latest_measurements = {}

        self._side_state = {
            "left": self._new_side_state(),
            "right": self._new_side_state(),
        }
        self._locked_side = None
        self._switch_cand = None
        self._switch_streak = 0

        self._bilat_state = "rest"
        self._bilat_reached_peak = False
        self._bilat_rep_start = None
        self._bilat_start_ang = None
        self._bilat_start_drop = None
        self._bilat_min_drop = 9.9
        self._bilat_last_rep = -10.0
        self._bilat_peak_l = None
        self._bilat_peak_r = None
        self._bilat_errors = []
        self._asym_streak = 0
        self._last_symmetry_warn = -999.0

        self.reliability.reset()
        self.left_smoother.reset()
        self.right_smoother.reset()

    @staticmethod
    def _new_side_state():
        return {
            "stage": "rest",
            "reached_peak": False,
            "rep_start": None,
            "start_angle": None,
            "peak_angle": None,
            "last_rep": -10.0,
            "errors": [],
        }

    @staticmethod
    def calculate_angle(a, b, c):
        try:
            pa = np.array(a, dtype=np.float64)
            pb = np.array(b, dtype=np.float64)
            pc = np.array(c, dtype=np.float64)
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

    def _direction(self) -> str:
        d = self.config.get("angle_direction")
        if d in ("increasing", "decreasing"):
            return d
        return "decreasing" if self.config["up_angle"] < self.config["down_angle"] else "increasing"

    def _is_rest_and_peak(self, ang: float, direction: str, down_th: float, up_th: float) -> tuple[bool, bool, str]:
        if direction == "decreasing":
            if ang >= down_th:
                return True, False, "rest"
            if ang <= up_th:
                return False, True, "peak"
            return False, False, "moving"

        if self.exercise_type in LOW_START_EXERCISES:
            if ang <= down_th:
                return True, False, "rest"
            if ang >= up_th:
                return False, True, "peak"
            return False, False, "moving"

        if ang >= up_th:
            return True, False, "standing"
        if ang <= down_th:
            return False, True, "bottom"
        return False, False, "moving"

    def update(self, keypoints: np.ndarray, scores: np.ndarray, timestamp_sec: float, frame=None):
        kp_cfg = self.config.get("keypoints", {})
        left_idx = kp_cfg.get("left", [5, 7, 9])
        right_idx = kp_cfg.get("right", [6, 8, 10])

        left_ok, left_conf = self.reliability.check_coco17_indices(keypoints, scores, frame, left_idx, score_thresh=0.35)
        right_ok, right_conf = self.reliability.check_coco17_indices(keypoints, scores, frame, right_idx, score_thresh=0.35)

        # For squat, also require upper-body shoulder anchors so missing upper body is rejected
        if self.exercise_type == "squat":
            sh_ok_l, _ = self.reliability.check_coco17_indices(keypoints, scores, frame, [5], score_thresh=0.35)
            sh_ok_r, _ = self.reliability.check_coco17_indices(keypoints, scores, frame, [6], score_thresh=0.35)
            if not (sh_ok_l or sh_ok_r):
                self.pose_incomplete = True
                self.missing_parts = ["shoulders"]
                self.camera_guidance = format_camera_guidance(self.missing_parts, "squat")
                self.has_error = False
                self.active_errors = []
                return None

        if not left_ok and not right_ok:
            self.pose_incomplete = True
            self.missing_parts = ["target joints"]
            self.camera_guidance = format_camera_guidance(self.missing_parts, self.exercise_type)
            self.has_error = False
            self.active_errors = []
            return None

        # Compute torso geometry for frontal vs side-view awareness
        mid_sh = (keypoints[5][:2] + keypoints[6][:2]) * 0.5
        mid_hp = (keypoints[11][:2] + keypoints[12][:2]) * 0.5
        torso = float(np.linalg.norm(mid_sh - mid_hp))
        sh_w = float(np.linalg.norm(keypoints[5][:2] - keypoints[6][:2]))
        is_frontal = torso > 10.0 and (sh_w / torso) >= 0.24

        # Side-profile lock for bicep_curl: prevents far occluded arm from flipping & double counting
        if self.exercise_type == "bicep_curl" and not is_frontal and torso > 10.0:
            if left_ok and right_ok:
                dom = "left" if left_conf >= right_conf else "right"
                if self._locked_side is None:
                    self._locked_side = dom
                elif dom != self._locked_side:
                    cur_st = self._side_state[self._locked_side]
                    margin_ok = abs(left_conf - right_conf) >= 0.12
                    if not cur_st["reached_peak"] and cur_st["stage"] == "rest" and margin_ok:
                        if self._switch_cand == dom:
                            self._switch_streak += 1
                        else:
                            self._switch_cand = dom
                            self._switch_streak = 1
                        if self._switch_streak >= 5:
                            self._locked_side = dom
                            self._switch_streak = 0
                    else:
                        self._switch_streak = 0
                if self._locked_side == "left":
                    right_ok = False
                else:
                    left_ok = False
            elif left_ok:
                self._locked_side = "left"
            elif right_ok:
                self._locked_side = "right"
        else:
            self._locked_side = None

        self.pose_incomplete = False
        self.missing_parts = []
        self.camera_guidance = ""
        confs_now = [c for ok, c in ((left_ok, left_conf), (right_ok, right_conf)) if ok]
        avg_c = sum(confs_now) / len(confs_now) if confs_now else 0.0
        self.last_confidence = round(avg_c, 3)
        self._conf_sum += avg_c
        self.detected_frames += 1

        left_angle = (
            self.left_smoother.update(self.calculate_angle(keypoints[left_idx[0]], keypoints[left_idx[1]], keypoints[left_idx[2]]))
            if left_ok
            else None
        )
        right_angle = (
            self.right_smoother.update(self.calculate_angle(keypoints[right_idx[0]], keypoints[right_idx[1]], keypoints[right_idx[2]]))
            if right_ok
            else None
        )

        if left_angle is None and right_angle is None:
            return None

        up_th = float(self.config["up_angle"])
        down_th = float(self.config["down_angle"])
        direction = self._direction()
        is_leg = bool(self.config.get("is_leg_exercise", False))
        independent_sides = self.exercise_type == "bicep_curl" or is_leg

        self.latest_measurements = {
            "left_angle": round(left_angle, 1) if left_angle is not None else None,
            "right_angle": round(right_angle, 1) if right_angle is not None else None,
            "view": "frontal" if is_frontal else "side",
        }

        # Symmetry check ONLY when genuinely frontal and actively flexed (eliminates side-view & standing noise)
        self.has_error = False
        self.active_errors = []
        min_active_ang = min([a for a in (left_angle, right_angle) if a is not None])
        bilateral_check = (
            not independent_sides
            and is_frontal
            and left_angle is not None
            and right_angle is not None
            and min_active_ang < (up_th - 15.0 if direction == "increasing" else down_th - 15.0)
        )
        if bilateral_check and abs(left_angle - right_angle) > 30.0:
            self._asym_streak += 1
            if self._asym_streak >= 3:
                diff = abs(left_angle - right_angle)
                self.has_error = True
                err_obj = build_explainable_error(
                    code="asymmetric_form",
                    title="Left/Right Asymmetry Warning",
                    stage="asymmetric form",
                    body_part="Left / Right Limbs",
                    measured_label="L/R joint angle difference",
                    measured_value=f"{diff:.1f}°",
                    expected_range="≤ 30°",
                    correction="Keep weight and depth balanced evenly across both sides.",
                    confidence=avg_c,
                    severity="minor",
                    weight=15.0,
                    timestamp_sec=timestamp_sec,
                )
                self.active_errors.append(err_obj)
                self._bilat_errors.append(err_obj)
                if timestamp_sec - self._last_symmetry_warn >= 2.0:
                    self._last_symmetry_warn = timestamp_sec
                    self.results.append(
                        {
                            "stage": "asymmetric form",
                            "timestamp": int(timestamp_sec),
                            "frame": frame.copy() if frame is not None else None,
                            "explain": err_obj,
                        }
                    )
        else:
            self._asym_streak = 0

        # Mode 1: Independent Left/Right Rep Tracking (bicep_curl & single-leg exercises)
        if independent_sides:
            any_active = False
            for side_name, ang, conf in (("left", left_angle, left_conf), ("right", right_angle, right_conf)):
                if ang is None:
                    continue
                st = self._side_state[side_name]
                is_rest, is_peak, st_lbl = self._is_rest_and_peak(ang, direction, down_th, up_th)

                if st["stage"] == "rest":
                    if not is_rest:
                        st["stage"] = "peak" if is_peak else "active"
                        st["rep_start"] = timestamp_sec
                        st["start_angle"] = ang
                        st["peak_angle"] = ang
                        if is_peak:
                            st["reached_peak"] = True
                elif st["stage"] in ("active", "peak", "returning"):
                    if is_peak:
                        st["reached_peak"] = True
                        st["stage"] = "peak"
                    elif st["reached_peak"] and not is_rest:
                        st["stage"] = "returning"

                    if st["peak_angle"] is None:
                        st["peak_angle"] = ang
                    else:
                        if direction == "decreasing" or self.exercise_type not in LOW_START_EXERCISES:
                            st["peak_angle"] = min(st["peak_angle"], ang)
                        else:
                            st["peak_angle"] = max(st["peak_angle"], ang)

                    if is_rest:
                        dur = (timestamp_sec - st["rep_start"]) if st["rep_start"] is not None else 0.0
                        rom = abs((st["start_angle"] or ang) - st["peak_angle"]) if st["peak_angle"] is not None else 0.0
                        if st["reached_peak"] and rom >= self.min_rom_delta and dur >= self.min_rep_time and (timestamp_sec - st["last_rep"]) >= self.min_rep_time:
                            if self.exercise_type == "bicep_curl" and st["peak_angle"] is not None and st["peak_angle"] > 76.0:
                                pc_err = build_explainable_error(
                                    code="peak_contraction",
                                    title="Incomplete Peak Contraction",
                                    stage="peak contraction",
                                    body_part=f"{side_name.title()} Elbow",
                                    measured_label="Minimum elbow flexion angle",
                                    measured_value=f"{st['peak_angle']:.0f}°",
                                    expected_range="≤ 76°",
                                    correction="Curl higher for full bicep contraction before lowering.",
                                    confidence=conf,
                                    severity="minor",
                                    weight=15.0,
                                    timestamp_sec=timestamp_sec,
                                )
                                st["errors"].append(pc_err)
                                self.results.append(
                                    {
                                        "stage": "peak contraction",
                                        "timestamp": int(timestamp_sec),
                                        "frame": frame.copy() if frame is not None else None,
                                        "explain": pc_err,
                                    }
                                )

                            if side_name == "left":
                                self.left_counter += 1
                            else:
                                self.right_counter += 1
                            self.counter = self.left_counter + self.right_counter
                            st["last_rep"] = timestamp_sec

                            rec = build_rep_record(
                                rep_index=self.counter,
                                side=side_name,
                                errors=st["errors"],
                                rom_angle=st["peak_angle"],
                                confidence=conf,
                                timestamp=timestamp_sec,
                                start_timestamp=st["rep_start"],
                                completed=True,
                                measurements={"peak_angle": round(st["peak_angle"], 1)},
                            )
                            self.rep_records.append(rec)
                            if rec["clean"]:
                                self.clean_counter += 1
                        elif dur >= 0.30 and rom >= 15.0:
                            self.incomplete_counter += 1
                            self.rep_records.append(
                                build_rep_record(
                                    rep_index=self.counter + self.incomplete_counter,
                                    side=side_name,
                                    errors=[],
                                    rom_angle=st["peak_angle"],
                                    confidence=conf,
                                    timestamp=timestamp_sec,
                                    start_timestamp=st["rep_start"],
                                    completed=False,
                                    measurements={"peak_angle": round(st["peak_angle"], 1), "reason": "Partial repetition"},
                                )
                            )

                        st["stage"] = "rest"
                        st["reached_peak"] = False
                        st["rep_start"] = None
                        st["start_angle"] = None
                        st["peak_angle"] = None
                        st["errors"] = []

                if st["stage"] != "rest":
                    any_active = True

            if any_active:
                self.active_frames += 1
                if self.has_error:
                    self.error_active_frames += 1

            self.stage = self._side_state["right"]["stage"] if right_ok else self._side_state["left"]["stage"]
            valid_angles = [a for a in (left_angle, right_angle) if a is not None]
            return sum(valid_angles) / len(valid_angles)

        # Mode 2: Bilateral Exercise (with frontal drop-ratio assist for squat 2D foreshortening)
        drop_ratio = None
        if self.exercise_type == "squat" and is_frontal and torso > 10.0 and left_ok and right_ok:
            mid_ank_y = float((keypoints[15][1] + keypoints[16][1]) * 0.5)
            drop_ratio = (mid_ank_y - float(mid_hp[1])) / torso
            self.latest_measurements["drop_ratio"] = round(drop_ratio, 2)

        l_rest, l_peak, l_lbl = self._is_rest_and_peak(left_angle, direction, down_th, up_th) if left_angle is not None else (True, True, None)
        r_rest, r_peak, r_lbl = self._is_rest_and_peak(right_angle, direction, down_th, up_th) if right_angle is not None else (True, True, None)

        both_visible = left_angle is not None and right_angle is not None
        both_rest = l_rest and r_rest
        if drop_ratio is not None:
            both_rest = both_rest and (drop_ratio >= 1.20)
            reached_peak_now = (l_peak and r_peak) or (drop_ratio <= 0.92)
        else:
            reached_peak_now = (l_peak and r_peak) if both_visible else (l_peak if left_angle is not None else r_peak)

        if self._bilat_state == "rest":
            if not both_rest:
                self._bilat_state = "bottom" if reached_peak_now else "descending"
                self._bilat_rep_start = timestamp_sec
                valid_now = [a for a in (left_angle, right_angle) if a is not None]
                self._bilat_start_ang = max(valid_now) if valid_now else None
                self._bilat_start_drop = drop_ratio
                if reached_peak_now:
                    self._bilat_reached_peak = True
        else:
            if reached_peak_now:
                self._bilat_reached_peak = True
                self._bilat_state = "bottom"
            elif self._bilat_reached_peak and not both_rest:
                self._bilat_state = "ascending"

        if not both_rest or self._bilat_reached_peak:
            self.active_frames += 1
            if self.has_error:
                self.error_active_frames += 1

        if drop_ratio is not None and drop_ratio < self._bilat_min_drop:
            self._bilat_min_drop = drop_ratio

        if left_angle is not None and not l_rest:
            self._bilat_peak_l = left_angle if self._bilat_peak_l is None else (
                max(self._bilat_peak_l, left_angle) if self.exercise_type in LOW_START_EXERCISES else min(self._bilat_peak_l, left_angle)
            )
        if right_angle is not None and not r_rest:
            self._bilat_peak_r = right_angle if self._bilat_peak_r is None else (
                max(self._bilat_peak_r, right_angle) if self.exercise_type in LOW_START_EXERCISES else min(self._bilat_peak_r, right_angle)
            )

        if self._bilat_state != "rest" and both_rest:
            dur = (timestamp_sec - self._bilat_rep_start) if self._bilat_rep_start is not None else 0.0
            rom_vals = [v for v in (self._bilat_peak_l, self._bilat_peak_r) if v is not None]
            rom_val = (max(rom_vals) if self.exercise_type in LOW_START_EXERCISES else min(rom_vals)) if rom_vals else None
            rom_ang_ok = rom_val is not None and self._bilat_start_ang is not None and abs(self._bilat_start_ang - rom_val) >= self.min_rom_delta
            rom_drop_ok = self._bilat_start_drop is not None and self._bilat_min_drop < 9.0 and (self._bilat_start_drop - self._bilat_min_drop) >= 0.25

            if self._bilat_reached_peak and (rom_ang_ok or rom_drop_ok) and dur >= self.min_rep_time and (timestamp_sec - self._bilat_last_rep) >= self.min_rep_time:
                if both_visible and self._bilat_peak_l is not None and self._bilat_peak_r is not None:
                    diff = abs(self._bilat_peak_l - self._bilat_peak_r)
                    if is_frontal and diff > 28.0 and min(self._bilat_peak_l, self._bilat_peak_r) < 130.0:
                        asym_err = build_explainable_error(
                            code="asymmetric_depth",
                            title="Asymmetric Depth Warning",
                            stage="asymmetric depth",
                            body_part="Left / Right Side",
                            measured_label="L/R peak angle difference",
                            measured_value=f"{diff:.1f}°",
                            expected_range="≤ 28°",
                            correction="Keep both sides descending to an even depth.",
                            confidence=avg_c,
                            severity="minor",
                            weight=15.0,
                            timestamp_sec=timestamp_sec,
                        )
                        self._bilat_errors.append(asym_err)

                self.counter += 1
                self._bilat_last_rep = timestamp_sec
                rec = build_rep_record(
                    rep_index=self.counter,
                    side="both" if both_visible else ("left" if left_ok else "right"),
                    errors=self._bilat_errors,
                    rom_angle=rom_val,
                    confidence=avg_c,
                    timestamp=timestamp_sec,
                    start_timestamp=self._bilat_rep_start,
                    completed=True,
                    measurements={
                        "rom_angle": round(rom_val, 1) if rom_val is not None else None,
                        "min_drop_ratio": round(self._bilat_min_drop, 2) if self._bilat_min_drop < 9.0 else None,
                    },
                )
                self.rep_records.append(rec)
                if rec["clean"]:
                    self.clean_counter += 1
            elif dur >= 0.30 and (rom_ang_ok or (rom_val is not None and abs((self._bilat_start_ang or rom_val) - rom_val) >= 15.0)):
                self.incomplete_counter += 1
                self.rep_records.append(
                    build_rep_record(
                        rep_index=self.counter + self.incomplete_counter,
                        side="both" if both_visible else ("left" if left_ok else "right"),
                        errors=[],
                        rom_angle=rom_val,
                        confidence=avg_c,
                        timestamp=timestamp_sec,
                        start_timestamp=self._bilat_rep_start,
                        completed=False,
                        measurements={"rom_angle": round(rom_val, 1) if rom_val is not None else None, "reason": "Incomplete repetition"},
                    )
                )

            self._bilat_state = "rest"
            self._bilat_reached_peak = False
            self._bilat_rep_start = None
            self._bilat_start_ang = None
            self._bilat_start_drop = None
            self._bilat_min_drop = 9.9
            self._bilat_peak_l = None
            self._bilat_peak_r = None
            self._bilat_errors = []

        self.stage = self._bilat_state
        valid_angles = [a for a in (left_angle, right_angle) if a is not None]
        return sum(valid_angles) / len(valid_angles)

    def get_counter_payload(self):
        if self.exercise_type == "bicep_curl":
            return {"left_counter": self.left_counter, "right_counter": self.right_counter}
        return self.counter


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
            counter.pose_incomplete = True
            counter.missing_parts = ["full body"]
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

        best_idx = int(np.argmax([float(np.mean(s[:17])) for s in scores_all]))
        kps = keypoints_all[best_idx][:17]
        scs = scores_all[best_idx][:17]
        h_img, w_img = bgr_frame.shape[:2]
        if w_img > 0 and h_img > 0:
            counter.last_norm_kps = [
                [round(float(kps[idx][0]) / w_img, 4), round(float(kps[idx][1]) / h_img, 4), round(float(scs[idx]), 3)]
                for idx in range(min(17, len(kps)))
            ]

        angle = counter.update(kps, scs, timestamp_sec, frame=annotated)
        if counter.pose_incomplete:
            cv2.putText(
                annotated,
                f"Body incomplete: show {', '.join(counter.missing_parts)}",
                (15, 35),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.65,
                (0, 215, 255),
                2,
                cv2.LINE_AA,
            )
            return annotated, False, None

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

        cv2.rectangle(annotated, (0, 0), (340, 46), (20, 26, 34), -1)
        status_txt = "ASYMMETRY" if counter.has_error else (counter.stage or "READY").upper()
        status_col = (80, 100, 255) if counter.has_error else (178, 214, 56)
        cv2.putText(
            annotated,
            f"REPS: {counter.counter} ({counter.clean_counter}) | {status_txt}",
            (12, 30),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.62,
            status_col,
            2,
            cv2.LINE_AA,
        )
        return annotated, True, angle
