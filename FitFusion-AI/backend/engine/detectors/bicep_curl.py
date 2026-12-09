import pickle
import traceback
import cv2
import mediapipe as mp
import numpy as np
import pandas as pd

from .utils import (
    AngleSmoother,
    LandmarkReliabilityTracker,
    build_explainable_error,
    build_rep_record,
    calculate_angle,
    calculate_distance,
    extract_important_keypoints,
    format_camera_guidance,
    get_drawing_color,
    get_static_file_url,
)

mp_drawing = mp.solutions.drawing_utils
mp_pose = mp.solutions.pose


class BicepPoseAnalysis:
    MIN_ROM_DELTA = 30.0
    MIN_REP_DURATION_SEC = 0.35
    MIN_REP_INTERVAL_SEC = 0.35

    def __init__(
        self,
        side: str,
        stage_down_threshold: float,
        stage_up_threshold: float,
        peak_contraction_threshold: float,
        loose_upper_arm_angle_threshold: float,
        visibility_threshold: float,
    ):
        self.stage_down_threshold = stage_down_threshold
        self.stage_up_threshold = stage_up_threshold
        self.peak_contraction_threshold = peak_contraction_threshold
        self.loose_upper_arm_angle_threshold = loose_upper_arm_angle_threshold
        self.visibility_threshold = visibility_threshold

        self.side = side
        self.curl_smoother = AngleSmoother(window=3)
        self.upper_arm_smoother = AngleSmoother(window=3)
        self.reset()

    def get_joints(self, landmarks, point_status: dict = None) -> bool:
        side = self.side.upper()
        names = [f"{side}_SHOULDER", f"{side}_ELBOW", f"{side}_WRIST"]
        if point_status is not None:
            is_visible = all(point_status.get(n, False) for n in names)
        else:
            is_visible = all(
                landmarks[mp_pose.PoseLandmark[n].value].visibility > self.visibility_threshold
                for n in names
            )
        self.is_visible = is_visible
        if not is_visible:
            return False

        self.shoulder = [
            landmarks[mp_pose.PoseLandmark[f"{side}_SHOULDER"].value].x,
            landmarks[mp_pose.PoseLandmark[f"{side}_SHOULDER"].value].y,
        ]
        self.elbow = [
            landmarks[mp_pose.PoseLandmark[f"{side}_ELBOW"].value].x,
            landmarks[mp_pose.PoseLandmark[f"{side}_ELBOW"].value].y,
        ]
        self.wrist = [
            landmarks[mp_pose.PoseLandmark[f"{side}_WRIST"].value].x,
            landmarks[mp_pose.PoseLandmark[f"{side}_WRIST"].value].y,
        ]
        return True

    def analyze_pose(
        self,
        landmarks,
        frame,
        results,
        timestamp: int,
        elapsed_sec: float,
        point_status: dict = None,
        lean_back_error: bool = False,
        lean_back_prob: float = 0.0,
        confidence: float = 1.0,
    ):
        has_error = False
        completed_rep = None
        active_errors = []

        if not self.get_joints(landmarks, point_status=point_status):
            return (None, None, False, None, False, [])

        raw_curl = calculate_angle(self.shoulder, self.elbow, self.wrist)
        bicep_curl_angle = self.curl_smoother.update(raw_curl)

        shoulder_projection = [self.shoulder[0], 1.0]
        raw_upper = calculate_angle(self.elbow, self.shoulder, shoulder_projection)
        ground_upper_arm_angle = self.upper_arm_smoother.update(raw_upper)

        curl_int = int(round(bicep_curl_angle))
        upper_int = int(round(ground_upper_arm_angle))

        # Full-cycle 4-phase state machine per arm: rest -> curling -> peak -> lowering -> rest
        if self._cycle_state == "rest":
            if curl_int <= self.stage_up_threshold:
                self._cycle_state = "peak"
                self._rep_start_sec = elapsed_sec
                self._start_angle = max(float(self._last_rest_angle or curl_int), self.stage_down_threshold)
                self._reached_up = True
            elif curl_int < self.stage_down_threshold - 6.0:
                self._cycle_state = "curling"
                self._rep_start_sec = elapsed_sec
                self._start_angle = float(self._last_rest_angle or curl_int)
            else:
                self._last_rest_angle = max(float(self._last_rest_angle or 0.0), float(curl_int))
        elif self._cycle_state == "curling":
            if curl_int <= self.stage_up_threshold:
                self._cycle_state = "peak"
                self._reached_up = True
            elif curl_int >= self.stage_down_threshold:
                # Returned to rest without reaching flexion target -> incomplete curl
                rom = (self._start_angle - self.peak_contraction_angle) if (self._start_angle and self.peak_contraction_angle != 1000) else 0.0
                dur = (elapsed_sec - self._rep_start_sec) if self._rep_start_sec is not None else 0.0
                if rom >= 15.0 and dur >= 0.30:
                    completed_rep = {
                        "side": self.side,
                        "completed": False,
                        "errors": [],
                        "rom_angle": self.peak_contraction_angle,
                        "confidence": confidence,
                        "start_timestamp": self._rep_start_sec,
                        "timestamp": elapsed_sec,
                        "measurements": {"min_elbow_angle": self.peak_contraction_angle, "reason": "Partial curl"},
                    }
                self._reset_cycle()
        elif self._cycle_state == "peak":
            if curl_int >= self.stage_down_threshold:
                completed_rep = self._finish_rep(elapsed_sec, curl_int, confidence, frame, results, timestamp)
            elif curl_int > max(self.stage_up_threshold, self.peak_contraction_angle + 12):
                self._cycle_state = "lowering"
        elif self._cycle_state == "lowering":
            if curl_int <= self.stage_up_threshold:
                self._cycle_state = "peak"
            elif curl_int >= self.stage_down_threshold:
                completed_rep = self._finish_rep(elapsed_sec, curl_int, confidence, frame, results, timestamp)

        self.stage = self._cycle_state
        is_active = self._cycle_state != "rest"

        if is_active:
            if curl_int < self.peak_contraction_angle:
                self.peak_contraction_angle = curl_int
            if upper_int > self._max_upper_arm_angle:
                self._max_upper_arm_angle = upper_int

            # Track lean-back error ONLY during active curl (never credit lean-back compensation as clean)
            if lean_back_error:
                has_error = True
                self._rep_had_lean_back = True
                err_obj = build_explainable_error(
                    code="lean_back",
                    title="Torso Lean-Back Compensation",
                    stage="lean too far back",
                    body_part="Torso / Lower Back",
                    measured_label="Posture classifier confidence",
                    measured_value=f"{lean_back_prob * 100:.0f}%",
                    expected_range="Upright torso",
                    correction="Brace your core and avoid swinging your torso backward to lift.",
                    confidence=lean_back_prob or confidence,
                    severity="major",
                    weight=30.0,
                    timestamp_sec=elapsed_sec,
                )
                active_errors.append(err_obj)
                self._rep_errors.append(err_obj)

            # Evaluate LOOSE UPPER ARM with 2-frame debounce (log once per rep)
            if not lean_back_error and upper_int > self.loose_upper_arm_angle_threshold:
                self._loose_streak += 1
                if self._loose_streak >= 2:
                    has_error = True
                    self._rep_had_loose_arm = True
                    err_obj = build_explainable_error(
                        code="loose_upper_arm",
                        title="Upper Arm Drift Warning",
                        stage="loose upper arm",
                        body_part=f"{self.side.title()} Upper Arm",
                        measured_label="Upper-arm angle from vertical",
                        measured_value=f"{upper_int}°",
                        expected_range=f"≤ {self.loose_upper_arm_angle_threshold}°",
                        correction="Keep your elbow pinned close to your ribs throughout the curl.",
                        confidence=confidence,
                        severity="major",
                        weight=25.0,
                        timestamp_sec=elapsed_sec,
                    )
                    active_errors.append(err_obj)
                    self._rep_errors.append(err_obj)
                    cv2.rectangle(frame, (350, 0), (600, 40), (245, 117, 16), -1)
                    cv2.putText(frame, "ARM ERROR", (360, 12), cv2.FONT_HERSHEY_COMPLEX, 0.5, (0, 0, 0), 1, cv2.LINE_AA)
                    cv2.putText(frame, "LOOSE UPPER ARM", (355, 30), cv2.FONT_HERSHEY_COMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA)
                    if not self.loose_upper_arm and not self._loose_logged_in_rep:
                        self.loose_upper_arm = True
                        self._loose_logged_in_rep = True
                        self.detected_errors["LOOSE_UPPER_ARM"] += 1
                        results.append({"stage": "loose upper arm", "frame": frame.copy(), "timestamp": timestamp, "explain": err_obj})
            else:
                self._loose_streak = 0
                self.loose_upper_arm = False
        else:
            self._loose_streak = 0
            self.loose_upper_arm = False

        return (curl_int, upper_int, has_error, completed_rep, is_active, active_errors)

    def _finish_rep(self, elapsed_sec: float, curl_int: int, confidence: float, frame, results: list, timestamp: int):
        duration = (elapsed_sec - self._rep_start_sec) if self._rep_start_sec is not None else 0.0
        peak_ang = self.peak_contraction_angle if self.peak_contraction_angle != 1000 else curl_int
        rom_delta = (self._start_angle - peak_ang) if self._start_angle is not None else (self.stage_down_threshold - peak_ang)

        rep_out = None
        if self._reached_up and rom_delta >= self.MIN_ROM_DELTA and duration >= self.MIN_REP_DURATION_SEC and (elapsed_sec - self._last_rep_time) >= self.MIN_REP_INTERVAL_SEC:
            # Check shallow peak contraction ONLY if arm wasn't swung via loose upper arm / lean back
            if (
                not self._rep_had_loose_arm
                and not self._rep_had_lean_back
                and peak_ang >= self.peak_contraction_threshold
            ):
                err_obj = build_explainable_error(
                    code="peak_contraction",
                    title="Incomplete Peak Contraction",
                    stage="peak contraction",
                    body_part=f"{self.side.title()} Elbow",
                    measured_label="Minimum elbow flexion angle",
                    measured_value=f"{peak_ang}°",
                    expected_range=f"< {self.peak_contraction_threshold}°",
                    correction="Curl slightly higher to achieve full bicep flexion before lowering.",
                    confidence=confidence,
                    severity="minor",
                    weight=15.0,
                    timestamp_sec=elapsed_sec,
                )
                self.detected_errors["PEAK_CONTRACTION"] += 1
                results.append({"stage": "peak contraction", "frame": frame.copy(), "timestamp": timestamp, "explain": err_obj})
                self._rep_errors.append(err_obj)

            self.counter += 1
            self._last_rep_time = elapsed_sec
            rep_out = {
                "side": self.side,
                "completed": True,
                "errors": list(self._rep_errors),
                "rom_angle": peak_ang,
                "confidence": confidence,
                "start_timestamp": self._rep_start_sec,
                "timestamp": elapsed_sec,
                "measurements": {
                    "min_elbow_angle": peak_ang,
                    "max_upper_arm_angle": self._max_upper_arm_angle,
                },
            }
            if not self._rep_errors:
                self.clean_counter += 1
        elif duration >= 0.30 and rom_delta >= 15.0:
            rep_out = {
                "side": self.side,
                "completed": False,
                "errors": [],
                "rom_angle": peak_ang,
                "confidence": confidence,
                "start_timestamp": self._rep_start_sec,
                "timestamp": elapsed_sec,
                "measurements": {"min_elbow_angle": peak_ang, "reason": "Insufficient ROM or too brief"},
            }

        self._reset_cycle()
        return rep_out

    def _reset_cycle(self):
        self.stage = "rest"
        self._cycle_state = "rest"
        self._rep_start_sec = None
        self._start_angle = None
        self._last_rest_angle = None
        self._reached_up = False
        self.peak_contraction_angle = 1000
        self._max_upper_arm_angle = 0
        self._rep_had_loose_arm = False
        self._rep_had_lean_back = False
        self._loose_logged_in_rep = False
        self._rep_errors = []

    def get_counter(self) -> int:
        return self.counter

    def reset(self):
        self.counter = 0
        self.clean_counter = 0
        self.is_visible = True
        self.detected_errors = {"LOOSE_UPPER_ARM": 0, "PEAK_CONTRACTION": 0}
        self.loose_upper_arm = False
        self._last_rep_time = -10.0
        self._last_rest_angle = None
        self._loose_streak = 0
        self._reset_cycle()
        self.curl_smoother.reset()
        self.upper_arm_smoother.reset()


class BicepCurlDetection:
    ML_MODEL_PATH = get_static_file_url("model/bicep_curl_model.pkl")
    INPUT_SCALER = get_static_file_url("model/bicep_curl_input_scaler.pkl")

    VISIBILITY_THRESHOLD = 0.50
    STAGE_UP_THRESHOLD = 105
    STAGE_DOWN_THRESHOLD = 126
    PEAK_CONTRACTION_THRESHOLD = 65
    LOOSE_UPPER_ARM_ANGLE_THRESHOLD = 40
    POSTURE_ERROR_THRESHOLD = 0.90

    def __init__(self, model=None, input_scaler=None) -> None:
        self.init_important_landmarks()
        if model is not None and input_scaler is not None:
            self.model = model
            self.input_scaler = input_scaler
        else:
            self.load_machine_learning_model()

        self.reliability = LandmarkReliabilityTracker()

        self.left_arm_analysis = BicepPoseAnalysis(
            side="left",
            stage_down_threshold=self.STAGE_DOWN_THRESHOLD,
            stage_up_threshold=self.STAGE_UP_THRESHOLD,
            peak_contraction_threshold=self.PEAK_CONTRACTION_THRESHOLD,
            loose_upper_arm_angle_threshold=self.LOOSE_UPPER_ARM_ANGLE_THRESHOLD,
            visibility_threshold=self.VISIBILITY_THRESHOLD,
        )
        self.right_arm_analysis = BicepPoseAnalysis(
            side="right",
            stage_down_threshold=self.STAGE_DOWN_THRESHOLD,
            stage_up_threshold=self.STAGE_UP_THRESHOLD,
            peak_contraction_threshold=self.PEAK_CONTRACTION_THRESHOLD,
            loose_upper_arm_angle_threshold=self.LOOSE_UPPER_ARM_ANGLE_THRESHOLD,
            visibility_threshold=self.VISIBILITY_THRESHOLD,
        )

        self.clear_results()

    def init_important_landmarks(self) -> None:
        self.important_landmarks = [
            "NOSE",
            "LEFT_SHOULDER",
            "RIGHT_SHOULDER",
            "RIGHT_ELBOW",
            "LEFT_ELBOW",
            "RIGHT_WRIST",
            "LEFT_WRIST",
            "LEFT_HIP",
            "RIGHT_HIP",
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
        if not self.ML_MODEL_PATH or not self.INPUT_SCALER:
            raise Exception("Cannot found bicep curl model")
        try:
            with open(self.ML_MODEL_PATH, "rb") as f:
                self.model = pickle.load(f)
            with open(self.INPUT_SCALER, "rb") as f2:
                self.input_scaler = pickle.load(f2)
        except Exception as e:
            raise Exception(f"Error loading model, {e}")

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

        return self.results, {
            "left_counter": self.left_arm_analysis.get_counter(),
            "right_counter": self.right_arm_analysis.get_counter(),
        }

    def clear_results(self) -> None:
        self.stand_posture = "C"
        self.previous_stand_posture = "C"
        self.current_stage = "rest"
        self.results = []
        self.rep_records = []
        self.has_error = False
        self.active_errors = []
        self.clean_counter = 0
        self.incomplete_counter = 0
        self.pose_valid = True
        self.pose_incomplete = False
        self.missing_parts = []
        self.camera_guidance = ""
        self.last_confidence = 0.0
        self._conf_sum = 0.0
        self.detected_frames = 0
        self.active_frames = 0
        self.error_active_frames = 0
        self.latest_measurements = {}
        self._lean_streak = 0
        self.reliability.reset()
        self.right_arm_analysis.reset()
        self.left_arm_analysis.reset()

    def break_continuity(self) -> None:
        self.has_error = False
        self.active_errors = []

    def detect(self, mp_results, image, timestamp: int, elapsed_sec: float = None) -> None:
        self.has_error = False
        self.active_errors = []
        t_sec = float(elapsed_sec) if elapsed_sec is not None else float(timestamp)

        try:
            rel = self.reliability.check_mediapipe(
                mp_results=mp_results,
                image=image,
                required_groups={
                    "shoulders": {"landmarks": ["LEFT_SHOULDER", "RIGHT_SHOULDER"], "min_valid": 1},
                    "hips": {"landmarks": ["LEFT_HIP", "RIGHT_HIP"], "min_valid": 1, "optional": True},
                    "left_arm": {"landmarks": ["LEFT_SHOULDER", "LEFT_ELBOW", "LEFT_WRIST"], "min_valid": 3, "optional": True},
                    "right_arm": {"landmarks": ["RIGHT_SHOULDER", "RIGHT_ELBOW", "RIGHT_WRIST"], "min_valid": 3, "optional": True},
                },
                vis_thresh=self.VISIBILITY_THRESHOLD,
                check_segments=[
                    ("LEFT_SHOULDER", "LEFT_ELBOW"),
                    ("LEFT_ELBOW", "LEFT_WRIST"),
                    ("RIGHT_SHOULDER", "RIGHT_ELBOW"),
                    ("RIGHT_ELBOW", "RIGHT_WRIST"),
                ],
            )

            left_arm_ok = rel["group_valid"].get("left_arm", False)
            right_arm_ok = rel["group_valid"].get("right_arm", False)
            hips_ok = rel["group_valid"].get("hips", False)

            missing = list(rel["missing_parts"])
            if not (left_arm_ok or right_arm_ok):
                missing.append("arms")

            if missing:
                self.pose_valid = False
                self.pose_incomplete = True
                self.missing_parts = sorted(set(missing))
                self.camera_guidance = format_camera_guidance(self.missing_parts, "bicep_curl")
                self.last_confidence = rel["confidence"]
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

            video_dimensions = [image.shape[1], image.shape[0]]
            landmarks = mp_results.pose_landmarks.landmark

            # Lean-back ML model ONLY runs when hips are genuinely visible & reliable
            predicted_class = "C"
            class_prediction_probability = 1.0
            if hips_ok:
                row = extract_important_keypoints(mp_results, self.important_landmarks)
                X = pd.DataFrame([row], columns=self.headers[1:])
                X_scaled = pd.DataFrame(self.input_scaler.transform(X))
                predicted_class = self.model.predict(X_scaled)[0]
                probs = self.model.predict_proba(X_scaled)[0]
                class_prediction_probability = round(float(probs[np.argmax(probs)]), 2)

                if predicted_class == "L" and class_prediction_probability >= self.POSTURE_ERROR_THRESHOLD:
                    self._lean_streak += 1
                    if self._lean_streak >= 3:
                        self.stand_posture = "L"
                else:
                    self._lean_streak = 0
                    self.stand_posture = "C"
            else:
                self._lean_streak = 0
                self.stand_posture = "C"

            # Side-profile occlusion guard: if shoulders are nearly aligned horizontally, suppress far arm
            point_status = dict(rel["point_status"])
            if left_arm_ok and right_arm_ok:
                ls = [landmarks[mp_pose.PoseLandmark.LEFT_SHOULDER.value].x, landmarks[mp_pose.PoseLandmark.LEFT_SHOULDER.value].y]
                rs = [landmarks[mp_pose.PoseLandmark.RIGHT_SHOULDER.value].x, landmarks[mp_pose.PoseLandmark.RIGHT_SHOULDER.value].y]
                lh = [landmarks[mp_pose.PoseLandmark.LEFT_HIP.value].x, landmarks[mp_pose.PoseLandmark.LEFT_HIP.value].y]
                rh = [landmarks[mp_pose.PoseLandmark.RIGHT_HIP.value].x, landmarks[mp_pose.PoseLandmark.RIGHT_HIP.value].y]
                torso = max(1e-4, calculate_distance([(ls[0]+rs[0])*0.5, (ls[1]+rs[1])*0.5], [(lh[0]+rh[0])*0.5, (lh[1]+rh[1])*0.5]))
                if calculate_distance(ls, rs) / torso < 0.22:
                    l_vis = min(landmarks[mp_pose.PoseLandmark[n].value].visibility for n in ("LEFT_SHOULDER", "LEFT_ELBOW", "LEFT_WRIST"))
                    r_vis = min(landmarks[mp_pose.PoseLandmark[n].value].visibility for n in ("RIGHT_SHOULDER", "RIGHT_ELBOW", "RIGHT_WRIST"))
                    if l_vis >= r_vis + 0.08:
                        for n in ("RIGHT_SHOULDER", "RIGHT_ELBOW", "RIGHT_WRIST"):
                            point_status[n] = False
                    elif r_vis >= l_vis + 0.08:
                        for n in ("LEFT_SHOULDER", "LEFT_ELBOW", "LEFT_WRIST"):
                            point_status[n] = False

            left_res = self.left_arm_analysis.analyze_pose(
                landmarks=landmarks,
                frame=image,
                results=self.results,
                timestamp=int(timestamp),
                elapsed_sec=t_sec,
                point_status=point_status,
                lean_back_error=(self.stand_posture == "L"),
                lean_back_prob=class_prediction_probability,
                confidence=rel["confidence"],
            )
            right_res = self.right_arm_analysis.analyze_pose(
                landmarks=landmarks,
                frame=image,
                results=self.results,
                timestamp=int(timestamp),
                elapsed_sec=t_sec,
                point_status=point_status,
                lean_back_error=(self.stand_posture == "L"),
                lean_back_prob=class_prediction_probability,
                confidence=rel["confidence"],
            )

            left_bicep_curl_angle, left_ground_upper_arm_angle, left_arm_error = left_res[0], left_res[1], left_res[2]
            left_done = left_res[3]
            left_active = left_res[4]
            left_errs = left_res[5]

            right_bicep_curl_angle, right_ground_upper_arm_angle, right_arm_error = right_res[0], right_res[1], right_res[2]
            right_done = right_res[3]
            right_active = right_res[4]
            right_errs = right_res[5]

            is_active = bool(left_active or right_active)

            # Only log lean-back snapshot when actively curling
            if self.stand_posture == "L" and is_active:
                if self.previous_stand_posture != "L":
                    lean_err = build_explainable_error(
                        code="lean_back",
                        title="Torso Lean-Back Compensation",
                        stage="lean too far back",
                        body_part="Torso / Lower Back",
                        measured_label="Posture classifier confidence",
                        measured_value=f"{class_prediction_probability * 100:.0f}%",
                        expected_range="Upright torso",
                        correction="Brace your core and keep your torso upright instead of leaning back.",
                        confidence=class_prediction_probability,
                        severity="major",
                        weight=30.0,
                        timestamp_sec=t_sec,
                    )
                    self.results.append(
                        {"stage": "lean too far back", "frame": image.copy(), "timestamp": int(timestamp), "explain": lean_err}
                    )
                self.has_error = True
            self.previous_stand_posture = self.stand_posture if is_active else "C"

            self.active_errors = list(left_errs) + list(right_errs)
            self.has_error = bool(self.has_error or left_arm_error or right_arm_error)

            self.latest_measurements = {
                "left_elbow_angle": left_bicep_curl_angle,
                "right_elbow_angle": right_bicep_curl_angle,
                "left_upper_arm_angle": left_ground_upper_arm_angle,
                "right_upper_arm_angle": right_ground_upper_arm_angle,
                "lean_back": self.stand_posture == "L",
            }
            self.current_stage = (
                self.right_arm_analysis.stage
                if right_active or not left_active
                else self.left_arm_analysis.stage
            )

            if is_active:
                self.active_frames += 1
                if self.has_error:
                    self.error_active_frames += 1

            for done in (left_done, right_done):
                if done is not None:
                    is_comp = done.get("completed", True)
                    if not is_comp:
                        self.incomplete_counter += 1
                    total_idx = self.left_arm_analysis.counter + self.right_arm_analysis.counter
                    rec = build_rep_record(
                        rep_index=total_idx if is_comp else (total_idx + self.incomplete_counter),
                        side=done["side"],
                        errors=done["errors"],
                        rom_angle=done["rom_angle"],
                        confidence=done["confidence"],
                        timestamp=done["timestamp"],
                        start_timestamp=done.get("start_timestamp"),
                        completed=is_comp,
                        measurements=done.get("measurements"),
                    )
                    self.rep_records.append(rec)
                    if rec["clean"]:
                        self.clean_counter += 1

            # Visualization
            landmark_color, connection_color = get_drawing_color(self.has_error)
            mp_drawing.draw_landmarks(
                image,
                mp_results.pose_landmarks,
                mp_pose.POSE_CONNECTIONS,
                mp_drawing.DrawingSpec(color=landmark_color, thickness=2, circle_radius=2),
                mp_drawing.DrawingSpec(color=connection_color, thickness=2, circle_radius=1),
            )

            cv2.rectangle(image, (0, 0), (350, 40), (245, 117, 16), -1)
            cv2.putText(image, "RIGHT", (15, 12), cv2.FONT_HERSHEY_COMPLEX, 0.5, (0, 0, 0), 1, cv2.LINE_AA)
            cv2.putText(
                image,
                str(self.right_arm_analysis.counter) if self.right_arm_analysis.is_visible else "UNK",
                (10, 30),
                cv2.FONT_HERSHEY_COMPLEX,
                0.5,
                (255, 255, 255),
                1,
                cv2.LINE_AA,
            )
            cv2.putText(image, "LEFT", (95, 12), cv2.FONT_HERSHEY_COMPLEX, 0.5, (0, 0, 0), 1, cv2.LINE_AA)
            cv2.putText(
                image,
                str(self.left_arm_analysis.counter) if self.left_arm_analysis.is_visible else "UNK",
                (100, 30),
                cv2.FONT_HERSHEY_COMPLEX,
                0.5,
                (255, 255, 255),
                1,
                cv2.LINE_AA,
            )
            cv2.putText(image, "Lean-Too-Far-Back", (165, 12), cv2.FONT_HERSHEY_COMPLEX, 0.5, (0, 0, 0), 1, cv2.LINE_AA)
            cv2.putText(
                image,
                f"{'ERROR' if (self.stand_posture == 'L' and is_active) else 'CORRECT'}, {predicted_class}, {class_prediction_probability}",
                (160, 30),
                cv2.FONT_HERSHEY_COMPLEX,
                0.5,
                (255, 255, 255),
                1,
                cv2.LINE_AA,
            )

            if self.left_arm_analysis.is_visible and left_bicep_curl_angle is not None:
                cv2.putText(
                    image,
                    str(left_bicep_curl_angle),
                    tuple(np.multiply(self.left_arm_analysis.elbow, video_dimensions).astype(int)),
                    cv2.FONT_HERSHEY_COMPLEX,
                    0.5,
                    (255, 255, 255),
                    1,
                    cv2.LINE_AA,
                )
                cv2.putText(
                    image,
                    str(left_ground_upper_arm_angle),
                    tuple(np.multiply(self.left_arm_analysis.shoulder, video_dimensions).astype(int)),
                    cv2.FONT_HERSHEY_COMPLEX,
                    0.5,
                    (255, 255, 255),
                    1,
                    cv2.LINE_AA,
                )

            if self.right_arm_analysis.is_visible and right_bicep_curl_angle is not None:
                cv2.putText(
                    image,
                    str(right_bicep_curl_angle),
                    tuple(np.multiply(self.right_arm_analysis.elbow, video_dimensions).astype(int)),
                    cv2.FONT_HERSHEY_COMPLEX,
                    0.5,
                    (255, 255, 0),
                    1,
                    cv2.LINE_AA,
                )
                cv2.putText(
                    image,
                    str(right_ground_upper_arm_angle),
                    tuple(np.multiply(self.right_arm_analysis.shoulder, video_dimensions).astype(int)),
                    cv2.FONT_HERSHEY_COMPLEX,
                    0.5,
                    (255, 255, 0),
                    1,
                    cv2.LINE_AA,
                )

        except Exception as e:
            traceback.print_exc()
            raise e
