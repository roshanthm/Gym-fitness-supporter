import math
import pickle
import cv2
import mediapipe as mp
import numpy as np

from .utils import (
    AngleSmoother,
    LandmarkReliabilityTracker,
    build_explainable_error,
    build_rep_record,
    calculate_angle,
    calculate_distance,
    format_camera_guidance,
    get_drawing_color,
    get_static_file_url,
)

mp_pose = mp.solutions.pose
mp_drawing = mp.solutions.drawing_utils


def analyze_foot_knee_placement(
    results,
    stage: str,
    foot_shoulder_ratio_thresholds: list,
    knee_ankle_ratio_thresholds: dict,
    visibility_threshold: float,
) -> dict:
    """
    Evaluate foot-to-shoulder width ratio and knee-to-ankle width ratio independently.
    Using ankle width (instead of foot-index toe width) prevents wide/toed-out stances
    from triggering false-positive knee-valgus warnings.

    Return codes:
        -1: Unknown due to poor visibility / degenerate width
         0: Correct placement
         1: Placement too tight
         2: Placement too wide
    """
    analyzed_results = {
        "foot_placement": -1,
        "knee_placement": -1,
        "foot_shoulder_ratio": None,
        "knee_ankle_ratio": None,
    }

    landmarks = results.pose_landmarks.landmark

    req_vis = [
        landmarks[mp_pose.PoseLandmark.LEFT_SHOULDER.value].visibility,
        landmarks[mp_pose.PoseLandmark.RIGHT_SHOULDER.value].visibility,
        landmarks[mp_pose.PoseLandmark.LEFT_ANKLE.value].visibility,
        landmarks[mp_pose.PoseLandmark.RIGHT_ANKLE.value].visibility,
        landmarks[mp_pose.PoseLandmark.LEFT_KNEE.value].visibility,
        landmarks[mp_pose.PoseLandmark.RIGHT_KNEE.value].visibility,
    ]
    if any(v < visibility_threshold for v in req_vis):
        return analyzed_results

    left_shoulder = [
        landmarks[mp_pose.PoseLandmark.LEFT_SHOULDER.value].x,
        landmarks[mp_pose.PoseLandmark.LEFT_SHOULDER.value].y,
    ]
    right_shoulder = [
        landmarks[mp_pose.PoseLandmark.RIGHT_SHOULDER.value].x,
        landmarks[mp_pose.PoseLandmark.RIGHT_SHOULDER.value].y,
    ]
    shoulder_width = calculate_distance(left_shoulder, right_shoulder)
    if shoulder_width < 1e-4:
        return analyzed_results

    # Prefer foot index if visible, fallback to ankle width for stance check
    lf_vis = landmarks[mp_pose.PoseLandmark.LEFT_FOOT_INDEX.value].visibility
    rf_vis = landmarks[mp_pose.PoseLandmark.RIGHT_FOOT_INDEX.value].visibility
    if lf_vis >= visibility_threshold and rf_vis >= visibility_threshold:
        left_foot = [
            landmarks[mp_pose.PoseLandmark.LEFT_FOOT_INDEX.value].x,
            landmarks[mp_pose.PoseLandmark.LEFT_FOOT_INDEX.value].y,
        ]
        right_foot = [
            landmarks[mp_pose.PoseLandmark.RIGHT_FOOT_INDEX.value].x,
            landmarks[mp_pose.PoseLandmark.RIGHT_FOOT_INDEX.value].y,
        ]
        foot_width = calculate_distance(left_foot, right_foot)
    else:
        left_foot = [
            landmarks[mp_pose.PoseLandmark.LEFT_ANKLE.value].x,
            landmarks[mp_pose.PoseLandmark.LEFT_ANKLE.value].y,
        ]
        right_foot = [
            landmarks[mp_pose.PoseLandmark.RIGHT_ANKLE.value].x,
            landmarks[mp_pose.PoseLandmark.RIGHT_ANKLE.value].y,
        ]
        foot_width = calculate_distance(left_foot, right_foot)

    foot_shoulder_ratio = round(foot_width / shoulder_width, 2)
    analyzed_results["foot_shoulder_ratio"] = foot_shoulder_ratio

    min_fs, max_fs = foot_shoulder_ratio_thresholds
    if min_fs <= foot_shoulder_ratio <= max_fs:
        analyzed_results["foot_placement"] = 0
    elif foot_shoulder_ratio < min_fs:
        analyzed_results["foot_placement"] = 1
    else:
        analyzed_results["foot_placement"] = 2

    left_ankle = [
        landmarks[mp_pose.PoseLandmark.LEFT_ANKLE.value].x,
        landmarks[mp_pose.PoseLandmark.LEFT_ANKLE.value].y,
    ]
    right_ankle = [
        landmarks[mp_pose.PoseLandmark.RIGHT_ANKLE.value].x,
        landmarks[mp_pose.PoseLandmark.RIGHT_ANKLE.value].y,
    ]
    ankle_width = calculate_distance(left_ankle, right_ankle)
    if ankle_width < 1e-4:
        return analyzed_results

    left_knee = [
        landmarks[mp_pose.PoseLandmark.LEFT_KNEE.value].x,
        landmarks[mp_pose.PoseLandmark.LEFT_KNEE.value].y,
    ]
    right_knee = [
        landmarks[mp_pose.PoseLandmark.RIGHT_KNEE.value].x,
        landmarks[mp_pose.PoseLandmark.RIGHT_KNEE.value].y,
    ]
    knee_width = calculate_distance(left_knee, right_knee)

    knee_ankle_ratio = round(knee_width / ankle_width, 2)
    analyzed_results["knee_ankle_ratio"] = knee_ankle_ratio

    thresholds = knee_ankle_ratio_thresholds.get(stage)
    if thresholds is None:
        return analyzed_results

    min_ka, max_ka = thresholds
    if min_ka <= knee_ankle_ratio <= max_ka:
        analyzed_results["knee_placement"] = 0
    elif knee_ankle_ratio < min_ka:
        analyzed_results["knee_placement"] = 1
    else:
        analyzed_results["knee_placement"] = 2

    return analyzed_results


class SquatDetection:
    ML_MODEL_PATH = get_static_file_url("model/squat_model.pkl")

    VISIBILITY_THRESHOLD = 0.50
    FOOT_SHOULDER_RATIO_THRESHOLDS = [1.10, 2.85]
    KNEE_ANKLE_RATIO_THRESHOLDS = {
        "descending": [0.89, 1.75],
        "bottom": [0.89, 1.75],
        "ascending": [0.89, 1.75],
    }

    # Joint-angle & frontal hip-descent thresholds with hysteresis
    BOTTOM_ANGLE_THRESHOLD = 122.0
    ASCEND_EXIT_ANGLE_DELTA = 14.0
    STANDING_ANGLE_THRESHOLD = 148.0
    ACTIVE_CHECK_ANGLE_THRESHOLD = 142.0
    FRONTAL_BOTTOM_DROP_RATIO = 0.92
    FRONTAL_STANDING_DROP_RATIO = 1.20
    FRONTAL_ACTIVE_DROP_RATIO = 1.15
    MIN_ROM_ANGLE_DELTA = 25.0
    MIN_ROM_DROP_DELTA = 0.25
    ASYMMETRY_DEPTH_THRESHOLD = 26.0
    MIN_REP_DURATION_SEC = 0.35
    MIN_REP_INTERVAL_SEC = 0.35
    OCCLUSION_GRACE_SEC = 0.8

    def __init__(self, model=None) -> None:
        self.init_important_landmarks()
        if model is not None:
            self.model = model
        else:
            self.load_machine_learning_model()

        self.reliability = LandmarkReliabilityTracker()
        self.left_smoother = AngleSmoother(window=3)
        self.right_smoother = AngleSmoother(window=3)

        self.clear_results()

    def init_important_landmarks(self) -> None:
        self.important_landmarks = [
            "NOSE",
            "LEFT_SHOULDER",
            "RIGHT_SHOULDER",
            "LEFT_HIP",
            "RIGHT_HIP",
            "LEFT_KNEE",
            "RIGHT_KNEE",
            "LEFT_ANKLE",
            "RIGHT_ANKLE",
        ]
        self.headers = ["label"]
        for lm in self.important_landmarks:
            self.headers += [
                f"{lm.lower()}_x",
                f"{lm.lower()}_y",
                f"{lm.lower()}_z",
                f"{lm.lower()}_v",
            ]

    def load_machine_learning_model(self) -> None:
        if not self.ML_MODEL_PATH:
            self.model = None
            return
        try:
            with open(self.ML_MODEL_PATH, "rb") as f:
                self.model = pickle.load(f)
        except Exception:
            self.model = None

    def handle_detected_results(self, video_name: str) -> tuple:
        file_name, _ = video_name.split(".")
        save_folder = get_static_file_url("images")
        for index, error in enumerate(self.results):
            try:
                image_name = f"{file_name}_{index}.jpg"
                cv2.imwrite(f"{save_folder}/{file_name}_{index}.jpg", error["frame"])
                self.results[index]["frame"] = image_name
            except Exception as e:
                print("ERROR cannot save frame: " + str(e))
                self.results[index]["frame"] = None
        return self.results, self.counter

    def clear_results(self) -> None:
        self.current_stage = "standing"
        self.previous_stage = {"feet": "correct", "knee": "correct"}
        self.counter = 0
        self.clean_counter = 0
        self.incomplete_counter = 0
        self.results = []
        self.rep_records = []
        self.has_error = False
        self.active_errors = []

        self.pose_valid = True
        self.pose_incomplete = False
        self.missing_parts = []
        self.camera_guidance = ""
        self.last_confidence = 0.0
        self._conf_sum = 0.0
        self.active_frames = 0
        self.error_active_frames = 0
        self.detected_frames = 0
        self.latest_measurements = {}

        self._reset_cycle_state()
        self._last_rep_time = -10.0
        self._last_valid_sec = None
        self._feet_err_streak = 0
        self._knee_err_streak = 0
        self._last_eval_sec = 0.0

        self.reliability.reset()
        self.left_smoother.reset()
        self.right_smoother.reset()

    def _reset_cycle_state(self) -> None:
        self._cycle_state = "standing"
        self._rep_start_sec = None
        self._start_angle = None
        self._start_drop = None
        self._left_reached_bottom = False
        self._right_reached_bottom = False
        self._left_min_angle = 180.0
        self._right_min_angle = 180.0
        self._min_drop_ratio = 9.9
        self._current_rep_errors = []
        self._feet_logged_in_rep = False
        self._knee_logged_in_rep = False
        self._last_fs_ratio = None
        self._last_ka_ratio = None

    def break_continuity(self) -> None:
        """Preserve brief occlusion grace window; reset cycle only after extended pose loss."""
        if self._last_valid_sec is not None and (self._last_eval_sec - self._last_valid_sec) > self.OCCLUSION_GRACE_SEC:
            self._reset_cycle_state()
            self.current_stage = "standing"
        self.has_error = False
        self.active_errors = []

    def _record_rep_error(self, err_obj: dict):
        self._current_rep_errors.append(err_obj)

    def detect(self, mp_results, image, timestamp, elapsed_sec: float = None) -> None:
        try:
            t_sec = float(elapsed_sec) if elapsed_sec is not None else float(timestamp)
            self._last_eval_sec = t_sec

            rel = self.reliability.check_mediapipe(
                mp_results=mp_results,
                image=image,
                required_groups={
                    "shoulders": {"landmarks": ["LEFT_SHOULDER", "RIGHT_SHOULDER"], "min_valid": 1},
                    "hips": {"landmarks": ["LEFT_HIP", "RIGHT_HIP"], "min_valid": 1},
                    "left_leg": {"landmarks": ["LEFT_KNEE", "LEFT_ANKLE"], "min_valid": 2, "optional": True},
                    "right_leg": {"landmarks": ["RIGHT_KNEE", "RIGHT_ANKLE"], "min_valid": 2, "optional": True},
                },
                vis_thresh=self.VISIBILITY_THRESHOLD,
                check_segments=[
                    ("LEFT_HIP", "LEFT_KNEE"),
                    ("LEFT_KNEE", "LEFT_ANKLE"),
                    ("RIGHT_HIP", "RIGHT_KNEE"),
                    ("RIGHT_KNEE", "RIGHT_ANKLE"),
                ],
                upright_pairs=[("LEFT_HIP", "LEFT_ANKLE"), ("RIGHT_HIP", "RIGHT_ANKLE")],
            )

            lm = mp_results.pose_landmarks.landmark
            ls = [lm[mp_pose.PoseLandmark.LEFT_SHOULDER.value].x, lm[mp_pose.PoseLandmark.LEFT_SHOULDER.value].y]
            rs = [lm[mp_pose.PoseLandmark.RIGHT_SHOULDER.value].x, lm[mp_pose.PoseLandmark.RIGHT_SHOULDER.value].y]
            lh = [lm[mp_pose.PoseLandmark.LEFT_HIP.value].x, lm[mp_pose.PoseLandmark.LEFT_HIP.value].y]
            rh = [lm[mp_pose.PoseLandmark.RIGHT_HIP.value].x, lm[mp_pose.PoseLandmark.RIGHT_HIP.value].y]

            mid_sh = [(ls[0] + rs[0]) * 0.5, (ls[1] + rs[1]) * 0.5]
            mid_hp = [(lh[0] + rh[0]) * 0.5, (lh[1] + rh[1]) * 0.5]
            torso_len = max(1e-4, calculate_distance(mid_sh, mid_hp))
            sh_width = calculate_distance(ls, rs)
            is_frontal = (sh_width / torso_len) >= 0.22

            left_leg_ok = rel["group_valid"].get("left_leg", False) and rel["point_status"].get("LEFT_HIP", False)
            right_leg_ok = rel["group_valid"].get("right_leg", False) and rel["point_status"].get("RIGHT_HIP", False)
            both_shoulders_ok = rel["point_status"].get("LEFT_SHOULDER", False) and rel["point_status"].get("RIGHT_SHOULDER", False)

            missing = list(rel["missing_parts"])
            if is_frontal:
                if not both_shoulders_ok and "shoulders" not in missing:
                    missing.append("shoulders")
                if not (left_leg_ok and right_leg_ok):
                    missing.append("legs")
            else:
                if not (left_leg_ok or right_leg_ok):
                    missing.append("legs")

            if missing:
                self.pose_valid = False
                self.pose_incomplete = True
                self.missing_parts = sorted(set(missing))
                self.camera_guidance = format_camera_guidance(self.missing_parts, "squat")
                self.last_confidence = rel["confidence"]
                self.break_continuity()
                cv2.putText(
                    image,
                    f"Body incomplete: show {', '.join(self.missing_parts)}",
                    (15, 35),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.65,
                    (0, 215, 255),
                    2,
                    cv2.LINE_AA,
                )
                return

            self.pose_valid = True
            self.pose_incomplete = False
            self.missing_parts = []
            self.camera_guidance = ""
            self.last_confidence = rel["confidence"]
            self._conf_sum += rel["confidence"]
            self.detected_frames += 1
            self._last_valid_sec = t_sec

            left_angle = None
            right_angle = None
            if left_leg_ok:
                lk = [lm[mp_pose.PoseLandmark.LEFT_KNEE.value].x, lm[mp_pose.PoseLandmark.LEFT_KNEE.value].y]
                la = [lm[mp_pose.PoseLandmark.LEFT_ANKLE.value].x, lm[mp_pose.PoseLandmark.LEFT_ANKLE.value].y]
                left_angle = self.left_smoother.update(calculate_angle(lh, lk, la))
            if right_leg_ok:
                rk = [lm[mp_pose.PoseLandmark.RIGHT_KNEE.value].x, lm[mp_pose.PoseLandmark.RIGHT_KNEE.value].y]
                ra = [lm[mp_pose.PoseLandmark.RIGHT_ANKLE.value].x, lm[mp_pose.PoseLandmark.RIGHT_ANKLE.value].y]
                right_angle = self.right_smoother.update(calculate_angle(rh, rk, ra))

            valid_angles = [a for a in (left_angle, right_angle) if a is not None]
            if not valid_angles:
                return

            min_cur = min(valid_angles)
            max_cur = max(valid_angles)

            drop_ratio = None
            if is_frontal and left_leg_ok and right_leg_ok:
                la_y = lm[mp_pose.PoseLandmark.LEFT_ANKLE.value].y
                ra_y = lm[mp_pose.PoseLandmark.RIGHT_ANKLE.value].y
                drop_ratio = ((la_y + ra_y) * 0.5 - mid_hp[1]) / torso_len

            self.latest_measurements = {
                "left_knee_angle": round(left_angle, 1) if left_angle is not None else None,
                "right_knee_angle": round(right_angle, 1) if right_angle is not None else None,
                "drop_ratio": round(drop_ratio, 2) if drop_ratio is not None else None,
                "view": "frontal" if is_frontal else "side",
            }

            is_standing_now = (
                (left_angle is None or left_angle >= self.STANDING_ANGLE_THRESHOLD)
                and (right_angle is None or right_angle >= self.STANDING_ANGLE_THRESHOLD)
                and (drop_ratio is None or drop_ratio >= self.FRONTAL_STANDING_DROP_RATIO)
            )
            in_descent_zone = min_cur < self.ACTIVE_CHECK_ANGLE_THRESHOLD or (
                drop_ratio is not None and drop_ratio <= self.FRONTAL_ACTIVE_DROP_RATIO
            )
            at_bottom_now = min_cur <= self.BOTTOM_ANGLE_THRESHOLD or (
                drop_ratio is not None and drop_ratio <= self.FRONTAL_BOTTOM_DROP_RATIO
            )

            # Full-cycle 4-phase state machine: STANDING -> DESCENDING -> BOTTOM -> ASCENDING -> STANDING
            if self._cycle_state == "standing":
                if in_descent_zone:
                    self._cycle_state = "bottom" if at_bottom_now else "descending"
                    self._rep_start_sec = t_sec
                    self._start_angle = max_cur
                    self._start_drop = drop_ratio
            elif self._cycle_state == "descending":
                if at_bottom_now:
                    self._cycle_state = "bottom"
                elif is_standing_now:
                    # Returned to standing without reaching squat depth -> incomplete rep
                    rom_delta = (self._start_angle - min(self._left_min_angle, self._right_min_angle)) if self._start_angle else 0.0
                    if rom_delta >= 15.0 and self._rep_start_sec is not None and (t_sec - self._rep_start_sec) >= 0.30:
                        self.incomplete_counter += 1
                        self.rep_records.append(
                            build_rep_record(
                                rep_index=self.counter + self.incomplete_counter,
                                side="both" if is_frontal else ("left" if left_leg_ok else "right"),
                                errors=[],
                                rom_angle=min(self._left_min_angle, self._right_min_angle),
                                confidence=rel["confidence"],
                                timestamp=t_sec,
                                start_timestamp=self._rep_start_sec,
                                completed=False,
                                measurements={
                                    "min_knee_angle": round(min(self._left_min_angle, self._right_min_angle), 1),
                                    "reason": "Did not reach full squat depth",
                                },
                            )
                        )
                    self._reset_cycle_state()
            elif self._cycle_state == "bottom":
                if is_standing_now:
                    self._complete_squat_rep(
                        t_sec, is_frontal, left_leg_ok, left_angle, right_angle, rel["confidence"]
                    )
                elif not at_bottom_now and (
                    min_cur > min(self._left_min_angle, self._right_min_angle) + self.ASCEND_EXIT_ANGLE_DELTA
                    or (drop_ratio is not None and drop_ratio > self._min_drop_ratio + 0.12)
                ):
                    self._cycle_state = "ascending"
            elif self._cycle_state == "ascending":
                if at_bottom_now:
                    self._cycle_state = "bottom"
                elif is_standing_now:
                    self._complete_squat_rep(
                        t_sec, is_frontal, left_leg_ok, left_angle, right_angle, rel["confidence"]
                    )

            self.current_stage = self._cycle_state
            is_active = self._cycle_state != "standing"
            if is_active:
                self.active_frames += 1

            # Update per-rep depth extremes while active
            if is_active:
                if left_angle is not None:
                    if left_angle <= self.BOTTOM_ANGLE_THRESHOLD or (drop_ratio is not None and drop_ratio <= self.FRONTAL_BOTTOM_DROP_RATIO):
                        self._left_reached_bottom = True
                    if left_angle < self._left_min_angle:
                        self._left_min_angle = left_angle
                if right_angle is not None:
                    if right_angle <= self.BOTTOM_ANGLE_THRESHOLD or (drop_ratio is not None and drop_ratio <= self.FRONTAL_BOTTOM_DROP_RATIO):
                        self._right_reached_bottom = True
                    if right_angle < self._right_min_angle:
                        self._right_min_angle = right_angle
                if drop_ratio is not None and drop_ratio < self._min_drop_ratio:
                    self._min_drop_ratio = drop_ratio

            # Form checks (frontal view only, and only while actively squatting — never at standing setup)
            feet_placement = "correct"
            knee_placement = "correct"
            current_active_errors = []

            if is_frontal and is_active:
                analyzed = analyze_foot_knee_placement(
                    results=mp_results,
                    stage=self.current_stage,
                    foot_shoulder_ratio_thresholds=self.FOOT_SHOULDER_RATIO_THRESHOLDS,
                    knee_ankle_ratio_thresholds=self.KNEE_ANKLE_RATIO_THRESHOLDS,
                    visibility_threshold=self.VISIBILITY_THRESHOLD,
                )
                fp_code = analyzed["foot_placement"]
                kp_code = analyzed["knee_placement"]
                fs_ratio = analyzed["foot_shoulder_ratio"]
                ka_ratio = analyzed["knee_ankle_ratio"]
                if fs_ratio is not None:
                    self._last_fs_ratio = fs_ratio
                    self.latest_measurements["foot_shoulder_ratio"] = fs_ratio
                if ka_ratio is not None:
                    self._last_ka_ratio = ka_ratio
                    self.latest_measurements["knee_ankle_ratio"] = ka_ratio

                feet_placement = {0: "correct", 1: "too tight", 2: "too wide"}.get(fp_code, "unknown")
                knee_placement = {0: "correct", 1: "too tight", 2: "too wide"}.get(kp_code, "unknown")

                # Feet placement error with 2-frame debounce & per-rep deduplication
                if feet_placement in ("too tight", "too wide"):
                    self._feet_err_streak += 1
                    if self._feet_err_streak >= 2:
                        err_obj = build_explainable_error(
                            code=f"feet_{feet_placement.replace(' ', '_')}",
                            title="Stance Width Warning",
                            stage=f"feet {feet_placement}",
                            body_part="Feet / Stance",
                            measured_label="Foot-to-shoulder width ratio",
                            measured_value=f"{fs_ratio:.2f}x" if fs_ratio is not None else "N/A",
                            expected_range=f"{self.FOOT_SHOULDER_RATIO_THRESHOLDS[0]:.2f}x – {self.FOOT_SHOULDER_RATIO_THRESHOLDS[1]:.2f}x",
                            correction=(
                                "Widen your stance closer to shoulder width."
                                if feet_placement == "too tight"
                                else "Bring your feet slightly closer to shoulder width."
                            ),
                            confidence=rel["confidence"],
                            severity="minor",
                            weight=15.0,
                            timestamp_sec=t_sec,
                        )
                        current_active_errors.append(err_obj)
                        if not self._feet_logged_in_rep:
                            self._feet_logged_in_rep = True
                            self.results.append(
                                {
                                    "stage": f"feet {feet_placement}",
                                    "frame": image.copy(),
                                    "timestamp": int(timestamp),
                                    "explain": err_obj,
                                }
                            )
                            self.previous_stage["feet"] = feet_placement
                        self._record_rep_error(err_obj)
                elif feet_placement == "correct":
                    self._feet_err_streak = 0
                    self.previous_stage["feet"] = "correct"

                # Knee placement checked INDEPENDENTLY of feet placement via knee/ankle ratio
                if knee_placement in ("too tight", "too wide"):
                    self._knee_err_streak += 1
                    if self._knee_err_streak >= 2:
                        err_obj = build_explainable_error(
                            code=f"knee_{knee_placement.replace(' ', '_')}",
                            title="Knee Alignment Warning",
                            stage=f"knee {knee_placement}",
                            body_part="Knees / Lower Body",
                            measured_label="Knee-to-ankle width ratio",
                            measured_value=f"{ka_ratio:.2f}x" if ka_ratio is not None else "N/A",
                            expected_range="0.89x – 1.75x",
                            correction=(
                                "Your knees are caving inward — press knees outward over mid-foot."
                                if knee_placement == "too tight"
                                else "Track your knees naturally over your toes without excessive flare."
                            ),
                            confidence=rel["confidence"],
                            severity="major" if knee_placement == "too tight" else "minor",
                            weight=30.0 if knee_placement == "too tight" else 15.0,
                            timestamp_sec=t_sec,
                        )
                        current_active_errors.append(err_obj)
                        if not self._knee_logged_in_rep:
                            self._knee_logged_in_rep = True
                            self.results.append(
                                {
                                    "stage": f"knee {knee_placement}",
                                    "frame": image.copy(),
                                    "timestamp": int(timestamp),
                                    "explain": err_obj,
                                }
                            )
                            self.previous_stage["knee"] = knee_placement
                        self._record_rep_error(err_obj)
                elif knee_placement == "correct":
                    self._knee_err_streak = 0
                    self.previous_stage["knee"] = "correct"
            else:
                self._feet_err_streak = 0
                self._knee_err_streak = 0
                if not is_active:
                    self.previous_stage["feet"] = "correct"
                    self.previous_stage["knee"] = "correct"

            self.active_errors = current_active_errors
            self.has_error = len(current_active_errors) > 0
            if is_active and self.has_error:
                self.error_active_frames += 1

            # Draw landmarks & HUD
            landmark_color, connection_color = get_drawing_color(self.has_error)
            mp_drawing.draw_landmarks(
                image,
                mp_results.pose_landmarks,
                mp_pose.POSE_CONNECTIONS,
                mp_drawing.DrawingSpec(color=landmark_color, thickness=2, circle_radius=2),
                mp_drawing.DrawingSpec(color=connection_color, thickness=2, circle_radius=1),
            )

            cv2.rectangle(image, (0, 0), (370, 40), (245, 117, 16), -1)
            cv2.putText(image, "COUNT", (10, 12), cv2.FONT_HERSHEY_COMPLEX, 0.3, (0, 0, 0), 1, cv2.LINE_AA)
            cv2.putText(
                image,
                f"{self.counter} ({self.clean_counter} clean), {self.current_stage}",
                (5, 26),
                cv2.FONT_HERSHEY_COMPLEX,
                0.42,
                (255, 255, 255),
                1,
                cv2.LINE_AA,
            )
            cv2.putText(image, "FEET", (195, 12), cv2.FONT_HERSHEY_COMPLEX, 0.3, (0, 0, 0), 1, cv2.LINE_AA)
            cv2.putText(image, feet_placement, (190, 26), cv2.FONT_HERSHEY_COMPLEX, 0.42, (255, 255, 255), 1, cv2.LINE_AA)
            cv2.putText(image, "KNEE", (285, 12), cv2.FONT_HERSHEY_COMPLEX, 0.3, (0, 0, 0), 1, cv2.LINE_AA)
            cv2.putText(image, knee_placement, (280, 26), cv2.FONT_HERSHEY_COMPLEX, 0.42, (255, 255, 255), 1, cv2.LINE_AA)

        except Exception as e:
            print(f"Error while detecting squat errors: {e}")

    def _complete_squat_rep(self, t_sec, is_frontal, left_leg_ok, left_angle, right_angle, confidence):
        duration = (t_sec - self._rep_start_sec) if self._rep_start_sec is not None else 0.0
        min_ang = min(self._left_min_angle, self._right_min_angle)
        rom_ang_ok = self._start_angle is not None and (self._start_angle - min_ang) >= self.MIN_ROM_ANGLE_DELTA
        rom_drop_ok = self._start_drop is not None and self._min_drop_ratio < 9.0 and (self._start_drop - self._min_drop_ratio) >= self.MIN_ROM_DROP_DELTA
        reached_depth = (
            (self._left_reached_bottom and self._right_reached_bottom)
            if (is_frontal and left_angle is not None and right_angle is not None)
            else (self._left_reached_bottom or self._right_reached_bottom)
        )

        if reached_depth and (rom_ang_ok or rom_drop_ok) and duration >= self.MIN_REP_DURATION_SEC and (t_sec - self._last_rep_time) >= self.MIN_REP_INTERVAL_SEC:
            if is_frontal and left_angle is not None and right_angle is not None:
                diff = abs(self._left_min_angle - self._right_min_angle)
                if diff > self.ASYMMETRY_DEPTH_THRESHOLD and min_ang < 130.0:
                    self._record_rep_error(
                        build_explainable_error(
                            code="asymmetric_depth",
                            title="Asymmetric Squat Depth",
                            stage="asymmetric depth",
                            body_part="Left / Right Knees",
                            measured_label="L/R knee depth difference",
                            measured_value=f"{diff:.1f}°",
                            expected_range=f"≤ {self.ASYMMETRY_DEPTH_THRESHOLD:.0f}°",
                            correction="Distribute weight evenly across both legs during descent.",
                            confidence=confidence,
                            severity="minor",
                            weight=15.0,
                            timestamp_sec=t_sec,
                        )
                    )

            self.counter += 1
            self._last_rep_time = t_sec
            rec = build_rep_record(
                rep_index=self.counter,
                side="both" if is_frontal else ("left" if left_leg_ok else "right"),
                errors=self._current_rep_errors,
                rom_angle=min_ang,
                confidence=confidence,
                timestamp=t_sec,
                start_timestamp=self._rep_start_sec,
                completed=True,
                measurements={
                    "min_knee_angle": round(min_ang, 1),
                    "min_drop_ratio": round(self._min_drop_ratio, 2) if self._min_drop_ratio < 9.0 else None,
                    "foot_shoulder_ratio": self._last_fs_ratio,
                    "knee_ankle_ratio": self._last_ka_ratio,
                },
            )
            self.rep_records.append(rec)
            if rec["clean"]:
                self.clean_counter += 1
        elif duration >= 0.30:
            self.incomplete_counter += 1
            self.rep_records.append(
                build_rep_record(
                    rep_index=self.counter + self.incomplete_counter,
                    side="both" if is_frontal else ("left" if left_leg_ok else "right"),
                    errors=[],
                    rom_angle=min_ang,
                    confidence=confidence,
                    timestamp=t_sec,
                    start_timestamp=self._rep_start_sec,
                    completed=False,
                    measurements={"min_knee_angle": round(min_ang, 1), "reason": "Insufficient range of motion"},
                )
            )

        self._reset_cycle_state()
