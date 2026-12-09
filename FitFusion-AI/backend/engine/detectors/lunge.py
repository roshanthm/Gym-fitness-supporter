import pickle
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
    extract_important_keypoints,
    format_camera_guidance,
    get_drawing_color,
    get_static_file_url,
)

mp_drawing = mp.solutions.drawing_utils
mp_pose = mp.solutions.pose


def analyze_knee_angle(
    mp_results,
    stage: str,
    front_angle_thresholds: list,
    back_angle_thresholds: list,
    draw_to_image: tuple = None,
    left_angle_override: float = None,
    right_angle_override: float = None,
) -> dict:
    """
    Evaluate front-knee and trailing-knee angles independently at the bottom of a lunge.
    Distinguishes front knee (deeper flexion / forward ankle) from trailing knee so natural
    back-leg geometry doesn't false-trigger tight front-knee thresholds.
    """
    results = {
        "error": False,
        "front_side": None,
        "front_angle": None,
        "back_angle": None,
        "right": {"error": False, "angle": None},
        "left": {"error": False, "angle": None},
    }

    landmarks = mp_results.pose_landmarks.landmark

    right_hip = [landmarks[mp_pose.PoseLandmark.RIGHT_HIP.value].x, landmarks[mp_pose.PoseLandmark.RIGHT_HIP.value].y]
    right_knee = [landmarks[mp_pose.PoseLandmark.RIGHT_KNEE.value].x, landmarks[mp_pose.PoseLandmark.RIGHT_KNEE.value].y]
    right_ankle = [landmarks[mp_pose.PoseLandmark.RIGHT_ANKLE.value].x, landmarks[mp_pose.PoseLandmark.RIGHT_ANKLE.value].y]
    r_ang = right_angle_override if right_angle_override is not None else calculate_angle(right_hip, right_knee, right_ankle)
    results["right"]["angle"] = r_ang

    left_hip = [landmarks[mp_pose.PoseLandmark.LEFT_HIP.value].x, landmarks[mp_pose.PoseLandmark.LEFT_HIP.value].y]
    left_knee = [landmarks[mp_pose.PoseLandmark.LEFT_KNEE.value].x, landmarks[mp_pose.PoseLandmark.LEFT_KNEE.value].y]
    left_ankle = [landmarks[mp_pose.PoseLandmark.LEFT_ANKLE.value].x, landmarks[mp_pose.PoseLandmark.LEFT_ANKLE.value].y]
    l_ang = left_angle_override if left_angle_override is not None else calculate_angle(left_hip, left_knee, left_ankle)
    results["left"]["angle"] = l_ang

    if draw_to_image is not None and stage != "bottom":
        image, video_dimensions = draw_to_image
        cv2.putText(
            image, str(int(r_ang)), tuple(np.multiply(right_knee, video_dimensions).astype(int)),
            cv2.FONT_HERSHEY_COMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA,
        )
        cv2.putText(
            image, str(int(l_ang)), tuple(np.multiply(left_knee, video_dimensions).astype(int)),
            cv2.FONT_HERSHEY_COMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA,
        )

    if stage != "bottom":
        return results

    # Identify front knee: in a lunge, the front knee has higher knee y (or ankle planted forward while back knee drops)
    # Combining deeper flexion and ankle-vs-knee elevation avoids confusing back knee drops with front knee
    front_side = "left" if l_ang <= r_ang else "right"
    if abs(l_ang - r_ang) < 12.0:
        # When both knees have similar angles, the leg with ankle closer to hip level vertically (non-trailing) is front
        front_side = "left" if left_ankle[1] <= right_ankle[1] else "right"
    results["front_side"] = front_side

    front_ang = l_ang if front_side == "left" else r_ang
    back_ang = r_ang if front_side == "left" else l_ang
    results["front_angle"] = round(float(front_ang), 1)
    results["back_angle"] = round(float(back_ang), 1)

    front_err = not (front_angle_thresholds[0] <= front_ang <= front_angle_thresholds[1])
    back_err = not (back_angle_thresholds[0] <= back_ang <= back_angle_thresholds[1])

    results[front_side]["error"] = front_err
    other_side = "right" if front_side == "left" else "left"
    results[other_side]["error"] = back_err
    results["error"] = bool(front_err or back_err)

    if draw_to_image is not None:
        image, video_dimensions = draw_to_image
        if results["error"]:
            cv2.rectangle(image, (0, 50), (140, 100), (245, 117, 16), -1)
            cv2.putText(image, "KNEE ANGLE ERROR", (8, 64), cv2.FONT_HERSHEY_COMPLEX, 0.3, (0, 0, 0), 1, cv2.LINE_AA)
            cv2.putText(
                image,
                "LEFT KNEE" if results["left"]["error"] else "RIGHT KNEE",
                (8, 84),
                cv2.FONT_HERSHEY_COMPLEX,
                0.3,
                (255, 255, 255),
                1,
                cv2.LINE_AA,
            )

        right_color = (0, 0, 255) if results["right"]["error"] else (255, 255, 255)
        left_color = (0, 0, 255) if results["left"]["error"] else (255, 255, 255)
        cv2.putText(
            image, str(int(r_ang)), tuple(np.multiply(right_knee, video_dimensions).astype(int)),
            cv2.FONT_HERSHEY_COMPLEX, 0.5, right_color, 1, cv2.LINE_AA,
        )
        cv2.putText(
            image, str(int(l_ang)), tuple(np.multiply(left_knee, video_dimensions).astype(int)),
            cv2.FONT_HERSHEY_COMPLEX, 0.5, left_color, 1, cv2.LINE_AA,
        )

    return results


class LungeDetection:
    STAGE_ML_MODEL_PATH = get_static_file_url("model/lunge_stage_model.pkl")
    ERR_ML_MODEL_PATH = get_static_file_url("model/lunge_err_model.pkl")
    INPUT_SCALER_PATH = get_static_file_url("model/lunge_input_scaler.pkl")

    VISIBILITY_THRESHOLD = 0.50
    PREDICTION_PROB_THRESHOLD = 0.75
    FRONT_KNEE_ANGLE_THRESHOLD = [55, 125]
    BACK_KNEE_ANGLE_THRESHOLD = [55, 150]
    STANDING_KNEE_ANGLE = 148.0
    DESCENT_ENTRY_ANGLE = 140.0
    BOTTOM_KNEE_ANGLE = 118.0
    MIN_ROM_DELTA = 25.0
    MIN_REP_DURATION_SEC = 0.35
    MIN_REP_INTERVAL_SEC = 0.35
    OCCLUSION_GRACE_SEC = 0.8

    def __init__(self, stage_model=None, err_model=None, input_scaler=None) -> None:
        self.init_important_landmarks()
        if stage_model is not None and err_model is not None and input_scaler is not None:
            self.stage_model = stage_model
            self.err_model = err_model
            self.input_scaler = input_scaler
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
            "LEFT_HEEL",
            "RIGHT_HEEL",
            "LEFT_FOOT_INDEX",
            "RIGHT_FOOT_INDEX",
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
        if not self.STAGE_ML_MODEL_PATH or not self.INPUT_SCALER_PATH or not self.ERR_ML_MODEL_PATH:
            raise Exception("Cannot found lunge files for prediction")
        try:
            with open(self.ERR_ML_MODEL_PATH, "rb") as f:
                self.err_model = pickle.load(f)
            with open(self.STAGE_ML_MODEL_PATH, "rb") as f:
                self.stage_model = pickle.load(f)
            with open(self.INPUT_SCALER_PATH, "rb") as f2:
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
        return self.results, self.counter

    def clear_results(self) -> None:
        self.results = []
        self.rep_records = []
        self.counter = 0
        self.clean_counter = 0
        self.incomplete_counter = 0
        self.current_stage = "standing"
        self.has_error = False
        self.active_errors = []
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

        self._reset_cycle()
        self._last_rep_time = -10.0
        self._last_valid_sec = None
        self._last_eval_sec = 0.0
        self._kot_streak = 0
        self._angle_streak = 0
        self.reliability.reset()
        self.left_smoother.reset()
        self.right_smoother.reset()

    def _reset_cycle(self) -> None:
        self._cycle_state = "standing"
        self._rep_start_sec = None
        self._start_min_angle = None
        self._reached_bottom = False
        self._min_front_angle = 180.0
        self._front_side = None
        self._current_rep_errors = []
        self._kot_logged_in_rep = False
        self._angle_logged_in_rep = False

    def break_continuity(self) -> None:
        if self._last_valid_sec is not None and (self._last_eval_sec - self._last_valid_sec) > self.OCCLUSION_GRACE_SEC:
            self._reset_cycle()
            self.current_stage = "standing"
        self.has_error = False
        self.active_errors = []

    def detect(self, mp_results, image, timestamp, elapsed_sec: float = None) -> None:
        t_sec = float(elapsed_sec) if elapsed_sec is not None else float(timestamp)
        self._last_eval_sec = t_sec
        try:
            rel = self.reliability.check_mediapipe(
                mp_results=mp_results,
                image=image,
                required_groups={
                    "shoulders": {"landmarks": ["LEFT_SHOULDER", "RIGHT_SHOULDER"], "min_valid": 1},
                    "hips": {"landmarks": ["LEFT_HIP", "RIGHT_HIP"], "min_valid": 2},
                    "left_leg": {"landmarks": ["LEFT_KNEE", "LEFT_ANKLE"], "min_valid": 2},
                    "right_leg": {"landmarks": ["RIGHT_KNEE", "RIGHT_ANKLE"], "min_valid": 2},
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

            if not rel["valid"]:
                self.pose_valid = False
                self.pose_incomplete = True
                self.missing_parts = rel["missing_parts"]
                self.camera_guidance = format_camera_guidance(self.missing_parts, "lunge")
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

            video_dimensions = [image.shape[1], image.shape[0]]
            lm = mp_results.pose_landmarks.landmark

            l_ang_raw = calculate_angle(
                [lm[mp_pose.PoseLandmark.LEFT_HIP.value].x, lm[mp_pose.PoseLandmark.LEFT_HIP.value].y],
                [lm[mp_pose.PoseLandmark.LEFT_KNEE.value].x, lm[mp_pose.PoseLandmark.LEFT_KNEE.value].y],
                [lm[mp_pose.PoseLandmark.LEFT_ANKLE.value].x, lm[mp_pose.PoseLandmark.LEFT_ANKLE.value].y],
            )
            r_ang_raw = calculate_angle(
                [lm[mp_pose.PoseLandmark.RIGHT_HIP.value].x, lm[mp_pose.PoseLandmark.RIGHT_HIP.value].y],
                [lm[mp_pose.PoseLandmark.RIGHT_KNEE.value].x, lm[mp_pose.PoseLandmark.RIGHT_KNEE.value].y],
                [lm[mp_pose.PoseLandmark.RIGHT_ANKLE.value].x, lm[mp_pose.PoseLandmark.RIGHT_ANKLE.value].y],
            )
            l_ang = self.left_smoother.update(l_ang_raw)
            r_ang = self.right_smoother.update(r_ang_raw)
            min_knee = min(l_ang, r_ang)

            row = extract_important_keypoints(mp_results, self.important_landmarks)
            X = pd.DataFrame([row], columns=self.headers[1:])
            X_scaled = pd.DataFrame(self.input_scaler.transform(X))

            stage_predicted_class = self.stage_model.predict(X_scaled)[0]
            stage_probs = self.stage_model.predict_proba(X_scaled)[0]
            stage_prob = round(float(stage_probs[stage_probs.argmax()]), 2)

            is_standing_now = l_ang >= self.STANDING_KNEE_ANGLE and r_ang >= self.STANDING_KNEE_ANGLE
            at_bottom_now = min_knee <= self.BOTTOM_KNEE_ANGLE or (
                stage_predicted_class == "D" and stage_prob >= self.PREDICTION_PROB_THRESHOLD and min_knee <= 128.0
            )
            in_descent_zone = min_knee <= self.DESCENT_ENTRY_ANGLE

            # 4-phase full-cycle state machine
            if self._cycle_state == "standing":
                if in_descent_zone:
                    self._cycle_state = "bottom" if at_bottom_now else "descending"
                    self._rep_start_sec = t_sec
                    self._start_min_angle = min_knee
            elif self._cycle_state == "descending":
                if at_bottom_now:
                    self._cycle_state = "bottom"
                    self._reached_bottom = True
                elif is_standing_now:
                    rom = (self._start_min_angle - self._min_front_angle) if self._start_min_angle else 0.0
                    if rom >= 15.0 and self._rep_start_sec is not None and (t_sec - self._rep_start_sec) >= 0.30:
                        self.incomplete_counter += 1
                        self.rep_records.append(
                            build_rep_record(
                                rep_index=self.counter + self.incomplete_counter,
                                side=self._front_side or "both",
                                errors=[],
                                rom_angle=self._min_front_angle,
                                confidence=rel["confidence"],
                                timestamp=t_sec,
                                start_timestamp=self._rep_start_sec,
                                completed=False,
                                measurements={"min_front_knee_angle": round(self._min_front_angle, 1), "reason": "Incomplete lunge depth"},
                            )
                        )
                    self._reset_cycle()
            elif self._cycle_state == "bottom":
                self._reached_bottom = True
                if is_standing_now:
                    self._complete_lunge_rep(t_sec, rel["confidence"])
                elif not at_bottom_now and min_knee > self._min_front_angle + 14.0:
                    self._cycle_state = "ascending"
            elif self._cycle_state == "ascending":
                if at_bottom_now:
                    self._cycle_state = "bottom"
                elif is_standing_now:
                    self._complete_lunge_rep(t_sec, rel["confidence"])

            self.current_stage = self._cycle_state
            is_active = self._cycle_state != "standing"
            if is_active:
                self.active_frames += 1
                if min_knee < self._min_front_angle:
                    self._min_front_angle = min_knee

            self.latest_measurements = {
                "left_knee_angle": round(l_ang, 1),
                "right_knee_angle": round(r_ang, 1),
                "front_side": self._front_side,
            }

            k_o_t_error = None
            err_predicted_class = None
            err_prediction_probability = None
            kot_err_active = False
            current_active_errors = []

            if self.current_stage == "bottom":
                err_predicted_class = self.err_model.predict(X_scaled)[0]
                err_probs = self.err_model.predict_proba(X_scaled)[0]
                err_prediction_probability = round(float(err_probs[err_probs.argmax()]), 2)

                if err_predicted_class == "L" and err_prediction_probability >= self.PREDICTION_PROB_THRESHOLD:
                    self._kot_streak += 1
                    k_o_t_error = "Incorrect"
                    if self._kot_streak >= 2:
                        kot_err_active = True
                        err_obj = build_explainable_error(
                            code="knee_over_toe",
                            title="Front Knee Forward Drift",
                            stage="knee over toe",
                            body_part="Front Knee / Ankle",
                            measured_label="Lunge posture classifier confidence",
                            measured_value=f"{err_prediction_probability * 100:.0f}%",
                            expected_range="Shin stacked near vertical",
                            correction="Step slightly longer so your front knee stays behind or above your toes.",
                            confidence=err_prediction_probability,
                            severity="major",
                            weight=30.0,
                            timestamp_sec=t_sec,
                        )
                        current_active_errors.append(err_obj)
                        if not self._kot_logged_in_rep:
                            self._kot_logged_in_rep = True
                            self.results.append(
                                {
                                    "stage": "knee over toe",
                                    "frame": image.copy(),
                                    "timestamp": int(timestamp),
                                    "counter": self.counter,
                                    "explain": err_obj,
                                }
                            )
                            self._current_rep_errors.append(err_obj)
                else:
                    self._kot_streak = 0
                    if err_predicted_class == "C" and err_prediction_probability >= self.PREDICTION_PROB_THRESHOLD:
                        k_o_t_error = "Correct"
            else:
                self._kot_streak = 0

            analyzed_results = analyze_knee_angle(
                mp_results=mp_results,
                stage=self.current_stage,
                front_angle_thresholds=self.FRONT_KNEE_ANGLE_THRESHOLD,
                back_angle_thresholds=self.BACK_KNEE_ANGLE_THRESHOLD,
                draw_to_image=(image, video_dimensions),
                left_angle_override=l_ang,
                right_angle_override=r_ang,
            )
            if analyzed_results["front_side"]:
                self._front_side = analyzed_results["front_side"]
                self.latest_measurements["front_side"] = self._front_side

            angle_err_active = False
            if analyzed_results["error"]:
                self._angle_streak += 1
                if self._angle_streak >= 2:
                    angle_err_active = True
                    f_ang = analyzed_results.get("front_angle")
                    b_ang = analyzed_results.get("back_angle")
                    err_obj = build_explainable_error(
                        code="knee_angle",
                        title="Lunge Knee Angle Out of Range",
                        stage="knee angle",
                        body_part=f"{(analyzed_results['front_side'] or 'Front').title()} / Trailing Knee",
                        measured_label="Front / trailing knee angles",
                        measured_value=f"{f_ang}° / {b_ang}°" if f_ang is not None else f"{min_knee:.0f}°",
                        expected_range=f"Front {self.FRONT_KNEE_ANGLE_THRESHOLD[0]}–{self.FRONT_KNEE_ANGLE_THRESHOLD[1]}°",
                        correction="Lower straight down until both knees bend near 90° without collapsing forward.",
                        confidence=rel["confidence"],
                        severity="minor",
                        weight=15.0,
                        timestamp_sec=t_sec,
                    )
                    current_active_errors.append(err_obj)
                    if not self._angle_logged_in_rep:
                        self._angle_logged_in_rep = True
                        self.results.append(
                            {
                                "stage": "knee angle",
                                "frame": image.copy(),
                                "timestamp": int(timestamp),
                                "counter": self.counter,
                                "explain": err_obj,
                            }
                        )
                        self._current_rep_errors.append(err_obj)
            else:
                self._angle_streak = 0

            self.active_errors = current_active_errors
            self.has_error = bool(kot_err_active or angle_err_active)
            if is_active and self.has_error:
                self.error_active_frames += 1

            # Visualization
            landmark_color, connection_color = get_drawing_color(self.has_error)
            mp_drawing.draw_landmarks(
                image,
                mp_results.pose_landmarks,
                mp_pose.POSE_CONNECTIONS,
                mp_drawing.DrawingSpec(color=landmark_color, thickness=2, circle_radius=2),
                mp_drawing.DrawingSpec(color=connection_color, thickness=2, circle_radius=1),
            )

            cv2.rectangle(image, (0, 0), (360, 40), (245, 117, 16), -1)
            cv2.putText(image, "COUNT", (10, 12), cv2.FONT_HERSHEY_COMPLEX, 0.42, (0, 0, 0), 1, cv2.LINE_AA)
            cv2.putText(
                image,
                f"{self.counter} ({self.clean_counter} clean), {self.current_stage}",
                (5, 30),
                cv2.FONT_HERSHEY_COMPLEX,
                0.42,
                (255, 255, 255),
                1,
                cv2.LINE_AA,
            )
            cv2.putText(image, "KNEE_OVER_TOE", (190, 12), cv2.FONT_HERSHEY_COMPLEX, 0.42, (0, 0, 0), 1, cv2.LINE_AA)
            cv2.putText(
                image,
                f"{err_predicted_class}, {err_prediction_probability}, {k_o_t_error}",
                (185, 30),
                cv2.FONT_HERSHEY_COMPLEX,
                0.42,
                (255, 255, 255),
                1,
                cv2.LINE_AA,
            )

        except Exception as e:
            print(f"Error while detecting lunge errors: {e}")

    def _complete_lunge_rep(self, t_sec: float, confidence: float):
        duration = (t_sec - self._rep_start_sec) if self._rep_start_sec is not None else 0.0
        rom_delta = (self._start_min_angle - self._min_front_angle) if self._start_min_angle else (self.STANDING_KNEE_ANGLE - self._min_front_angle)
        if self._reached_bottom and rom_delta >= self.MIN_ROM_DELTA and duration >= self.MIN_REP_DURATION_SEC and (t_sec - self._last_rep_time) >= self.MIN_REP_INTERVAL_SEC:
            self.counter += 1
            self._last_rep_time = t_sec
            rec = build_rep_record(
                rep_index=self.counter,
                side=self._front_side or "both",
                errors=self._current_rep_errors,
                rom_angle=self._min_front_angle,
                confidence=confidence,
                timestamp=t_sec,
                start_timestamp=self._rep_start_sec,
                completed=True,
                measurements={
                    "min_front_knee_angle": round(self._min_front_angle, 1),
                    "front_side": self._front_side,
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
                    side=self._front_side or "both",
                    errors=[],
                    rom_angle=self._min_front_angle,
                    confidence=confidence,
                    timestamp=t_sec,
                    start_timestamp=self._rep_start_sec,
                    completed=False,
                    measurements={"min_front_knee_angle": round(self._min_front_angle, 1), "reason": "Insufficient lunge ROM"},
                )
            )
        self._reset_cycle()
