import pickle
import cv2
import mediapipe as mp
import numpy as np
import pandas as pd

from .utils import (
    AngleSmoother,
    LandmarkReliabilityTracker,
    build_explainable_error,
    calculate_angle,
    extract_important_keypoints,
    format_camera_guidance,
    get_drawing_color,
    get_static_file_url,
)

mp_drawing = mp.solutions.drawing_utils
mp_pose = mp.solutions.pose


class PlankDetection:
    ML_MODEL_PATH = get_static_file_url("model/plank_model.pkl")
    INPUT_SCALER_PATH = get_static_file_url("model/plank_input_scaler.pkl")
    PREDICTION_PROBABILITY_THRESHOLD = 0.6
    VISIBILITY_THRESHOLD = 0.50
    MAX_DT_SEC = 0.5  # Never bridge dropped frames / camera pauses > 0.5s as hold duration

    def __init__(self, model=None, input_scaler=None) -> None:
        self.init_important_landmarks()
        if model is not None and input_scaler is not None:
            self.model = model
            self.input_scaler = input_scaler
        else:
            self.load_machine_learning_model()

        self.reliability = LandmarkReliabilityTracker()
        self.body_angle_smoother = AngleSmoother(window=3)
        self.clear_results()

    def init_important_landmarks(self) -> None:
        self.important_landmarks = [
            "NOSE",
            "LEFT_SHOULDER",
            "RIGHT_SHOULDER",
            "LEFT_ELBOW",
            "RIGHT_ELBOW",
            "LEFT_WRIST",
            "RIGHT_WRIST",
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
        if not self.ML_MODEL_PATH or not self.INPUT_SCALER_PATH:
            raise Exception("Cannot found plank model file or input scaler file")
        try:
            with open(self.ML_MODEL_PATH, "rb") as f:
                self.model = pickle.load(f)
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
        return self.results, self.previous_stage

    def clear_results(self) -> None:
        self.previous_stage = "unknown"
        self.current_stage = "unknown"
        self.results = []
        self.has_error = False
        self.active_errors = []
        self.pose_valid = True
        self.pose_incomplete = False
        self.missing_parts = []
        self.camera_guidance = ""
        self.last_confidence = 0.0
        self._conf_sum = 0.0
        self.detected_frames = 0
        self.correct_frames = 0
        self.hold_sec = 0.0
        self.correct_hold_sec = 0.0
        self.error_hold_sec = 0.0
        self.low_back_sec = 0.0
        self.high_back_sec = 0.0
        self.latest_measurements = {}
        self._last_valid_ts = None
        self._err_streak_stage = None
        self._err_streak_count = 0
        self._last_logged_err_stage = None
        self.reliability.reset()
        self.body_angle_smoother.reset()

    def break_continuity(self) -> None:
        """Reset timestamp continuity when pose disappears or camera pauses."""
        self._last_valid_ts = None
        self.has_error = False
        self.active_errors = []

    def detect(self, mp_results, image, timestamp, elapsed_sec: float = None) -> None:
        t_sec = float(elapsed_sec) if elapsed_sec is not None else float(timestamp)
        try:
            rel = self.reliability.check_mediapipe(
                mp_results=mp_results,
                image=image,
                required_groups={
                    "left_chain": {"landmarks": ["LEFT_SHOULDER", "LEFT_HIP", "LEFT_ANKLE"], "min_valid": 3, "optional": True},
                    "right_chain": {"landmarks": ["RIGHT_SHOULDER", "RIGHT_HIP", "RIGHT_ANKLE"], "min_valid": 3, "optional": True},
                },
                vis_thresh=min(self.VISIBILITY_THRESHOLD, 0.45),
            )

            left_ok = rel["group_valid"].get("left_chain", False)
            right_ok = rel["group_valid"].get("right_chain", False)
            if not (left_ok or right_ok):
                self.pose_valid = False
                self.pose_incomplete = True
                self.missing_parts = ["full plank body"]
                self.camera_guidance = format_camera_guidance(self.missing_parts, "plank")
                self.last_confidence = rel["confidence"]
                self.break_continuity()
                cv2.putText(
                    image,
                    "Body incomplete: show full plank body",
                    (15, 35),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.65,
                    (0, 215, 255),
                    2,
                    cv2.LINE_AA,
                )
                return

            lm = mp_results.pose_landmarks.landmark
            # Select visible side chain to measure real body-line geometry & horizontal plank orientation
            if right_ok and (not left_ok or lm[mp_pose.PoseLandmark.RIGHT_HIP.value].visibility >= lm[mp_pose.PoseLandmark.LEFT_HIP.value].visibility):
                sh = [lm[mp_pose.PoseLandmark.RIGHT_SHOULDER.value].x, lm[mp_pose.PoseLandmark.RIGHT_SHOULDER.value].y]
                hp = [lm[mp_pose.PoseLandmark.RIGHT_HIP.value].x, lm[mp_pose.PoseLandmark.RIGHT_HIP.value].y]
                ak = [lm[mp_pose.PoseLandmark.RIGHT_ANKLE.value].x, lm[mp_pose.PoseLandmark.RIGHT_ANKLE.value].y]
                side_used = "right"
            else:
                sh = [lm[mp_pose.PoseLandmark.LEFT_SHOULDER.value].x, lm[mp_pose.PoseLandmark.LEFT_SHOULDER.value].y]
                hp = [lm[mp_pose.PoseLandmark.LEFT_HIP.value].x, lm[mp_pose.PoseLandmark.LEFT_HIP.value].y]
                ak = [lm[mp_pose.PoseLandmark.LEFT_ANKLE.value].x, lm[mp_pose.PoseLandmark.LEFT_ANKLE.value].y]
                side_used = "left"

            dx = abs(sh[0] - ak[0])
            dy = abs(sh[1] - ak[1])
            body_line_angle = self.body_angle_smoother.update(calculate_angle(sh, hp, ak))
            is_horizontal_plank = dx > dy * 1.15

            self.pose_valid = True
            self.pose_incomplete = False
            self.missing_parts = []
            self.camera_guidance = "" if is_horizontal_plank else "Assume horizontal plank posture sideways to the camera."
            self.last_confidence = rel["confidence"]
            self._conf_sum += rel["confidence"]
            self.detected_frames += 1

            self.latest_measurements = {
                "body_line_angle": round(body_line_angle, 1) if body_line_angle is not None else None,
                "side": side_used,
                "horizontal": is_horizontal_plank,
            }

            if not is_horizontal_plank:
                # User is standing / not in horizontal plank position -> do not count hold time
                self.current_stage = "get into plank"
                self.break_continuity()
                cv2.putText(
                    image,
                    "Get into horizontal plank position",
                    (15, 35),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.65,
                    (0, 215, 255),
                    2,
                    cv2.LINE_AA,
                )
                return

            row = extract_important_keypoints(mp_results, self.important_landmarks)
            X = pd.DataFrame([row], columns=self.headers[1:])
            X_scaled = pd.DataFrame(self.input_scaler.transform(X))

            predicted_class = self.model.predict(X_scaled)[0]
            prediction_probability = self.model.predict_proba(X_scaled)[0]
            max_prob = float(prediction_probability[prediction_probability.argmax()])

            if predicted_class == "C" and max_prob >= self.PREDICTION_PROBABILITY_THRESHOLD:
                current_stage = "correct"
            elif predicted_class == "L" and max_prob >= self.PREDICTION_PROBABILITY_THRESHOLD:
                current_stage = "low back"
            elif predicted_class == "H" and max_prob >= self.PREDICTION_PROBABILITY_THRESHOLD:
                current_stage = "high back"
            else:
                current_stage = "unknown"

            self.current_stage = current_stage

            # Safe hold-duration timing using real elapsed timestamps
            if self._last_valid_ts is not None:
                dt = t_sec - self._last_valid_ts
                if 0.0 < dt <= self.MAX_DT_SEC:
                    self.hold_sec += dt
                    if current_stage == "correct":
                        self.correct_hold_sec += dt
                    elif current_stage == "low back":
                        self.error_hold_sec += dt
                        self.low_back_sec += dt
                    elif current_stage == "high back":
                        self.error_hold_sec += dt
                        self.high_back_sec += dt
            self._last_valid_ts = t_sec

            if current_stage == "correct":
                self.correct_frames += 1

            current_active_errors = []
            if current_stage in ("low back", "high back"):
                if self._err_streak_stage == current_stage:
                    self._err_streak_count += 1
                else:
                    self._err_streak_stage = current_stage
                    self._err_streak_count = 1

                if self._err_streak_count >= 3:
                    self.has_error = True
                    is_low = current_stage == "low back"
                    err_obj = build_explainable_error(
                        code="low_back" if is_low else "high_back",
                        title="Low-Back Sag Warning" if is_low else "High-Back Pike Warning",
                        stage=current_stage,
                        body_part="Core / Hips",
                        measured_label="Shoulder-hip-ankle angle",
                        measured_value=f"{body_line_angle:.1f}°" if body_line_angle is not None else "N/A",
                        expected_range="155° – 180°",
                        correction=(
                            "Brace your glutes and abs to lift sagging hips in line with shoulders and ankles."
                            if is_low
                            else "Lower your hips slightly so your back forms a straight line from shoulders to ankles."
                        ),
                        confidence=max_prob,
                        severity="major",
                        weight=25.0,
                        timestamp_sec=t_sec,
                    )
                    current_active_errors.append(err_obj)
                    if self._last_logged_err_stage != current_stage:
                        self.results.append(
                            {"stage": current_stage, "frame": image.copy(), "timestamp": int(timestamp), "explain": err_obj}
                        )
                        self._last_logged_err_stage = current_stage
            elif current_stage == "correct":
                self._err_streak_stage = None
                self._err_streak_count = 0
                self._last_logged_err_stage = None
                self.has_error = False
            else:
                self._err_streak_stage = None
                self._err_streak_count = 0
                self.has_error = False

            self.active_errors = current_active_errors
            self.previous_stage = current_stage

            landmark_color, connection_color = get_drawing_color(self.has_error)
            mp_drawing.draw_landmarks(
                image,
                mp_results.pose_landmarks,
                mp_pose.POSE_CONNECTIONS,
                mp_drawing.DrawingSpec(color=landmark_color, thickness=2, circle_radius=2),
                mp_drawing.DrawingSpec(color=connection_color, thickness=2, circle_radius=1),
            )

            cv2.rectangle(image, (0, 0), (320, 60), (245, 117, 16), -1)
            cv2.putText(image, "HOLD", (12, 14), cv2.FONT_HERSHEY_COMPLEX, 0.45, (0, 0, 0), 1, cv2.LINE_AA)
            cv2.putText(
                image,
                f"{self.correct_hold_sec:.1f}s / {self.hold_sec:.1f}s",
                (10, 42),
                cv2.FONT_HERSHEY_COMPLEX,
                0.65,
                (255, 255, 255),
                2,
                cv2.LINE_AA,
            )
            cv2.putText(image, "CLASS", (185, 14), cv2.FONT_HERSHEY_COMPLEX, 0.45, (0, 0, 0), 1, cv2.LINE_AA)
            cv2.putText(
                image,
                current_stage,
                (180, 42),
                cv2.FONT_HERSHEY_COMPLEX,
                0.68,
                (255, 255, 255),
                2,
                cv2.LINE_AA,
            )

        except Exception as e:
            raise Exception(f"Error while detecting plank errors: {e}")
