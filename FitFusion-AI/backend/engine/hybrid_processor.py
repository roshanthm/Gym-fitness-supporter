import base64
import threading
import time
from pathlib import Path
import cv2
import mediapipe as mp
import numpy as np

from .detectors.bicep_curl import BicepCurlDetection
from .detectors.lunge import LungeDetection
from .detectors.plank import PlankDetection
from .detectors.squat import SquatDetection
from .detectors.utils import DEMO_DIR, IMAGES_DIR, MEDIA_DIR
from .rtmpose_engine import (
    AngleExerciseCounter,
    RTMPoseEngine,
    load_exercises_config,
    save_exercises_config,
)

mp_pose = mp.solutions.pose

FORM_DETECTOR_CLASSES = {
    "squat": SquatDetection,
    "bicep_curl": BicepCurlDetection,
    "lunge": LungeDetection,
    "plank": PlankDetection,
}

EXTRA_EXERCISE_META = {
    "plank": {
        "name_en": "Plank",
        "description": "Core hold stability with ML low-back & high-back posture correction.",
        "demo_video": "plank_demo.mp4",
    },
    "lunge": {
        "name_en": "Lunge",
        "description": "Rep counting with ML knee-over-toe & knee angle form correction.",
        "demo_video": "lunge_demo.mp4",
    },
    "squat": {
        "name_en": "Squat",
        "description": "Rep counting with stance width & knee placement form correction.",
        "demo_video": "squat_demo.mp4",
    },
    "bicep_curl": {
        "name_en": "Bicep Curl",
        "description": "Left/Right rep counter with lean-back, upper-arm & contraction checks.",
        "demo_video": "bc_demo.mp4",
    },
}


class HybridProcessor:
    """Coordinates MediaPipe ML form-correction detectors and RTMPose ONNX rep counters."""

    def __init__(self):
        self._sessions = {}
        self._sessions_lock = threading.Lock()
        self._local_cam_stop = threading.Event()
        self._rtmpose_engine = None
        self._rtmpose_lock = threading.Lock()

    def preload(self):
        # Warm up both engines on startup so first frame has zero delay
        self._get_rtmpose()
        for ex in FORM_DETECTOR_CLASSES:
            FORM_DETECTOR_CLASSES[ex]()

    def _get_rtmpose(self) -> RTMPoseEngine:
        with self._rtmpose_lock:
            if self._rtmpose_engine is None:
                self._rtmpose_engine = RTMPoseEngine(mode="balanced")
            return self._rtmpose_engine

    def get_catalog(self) -> list:
        rtm_configs = load_exercises_config()
        seen = set()
        catalog = []

        # Put form-corrected exercises first
        ordered_ids = ["squat", "bicep_curl", "lunge", "plank"] + [
            k for k in rtm_configs.keys() if k not in ("squat", "bicep_curl", "lunge", "plank")
        ]

        for ex_id in ordered_ids:
            if ex_id in seen:
                continue
            seen.add(ex_id)
            rtm_cfg = rtm_configs.get(ex_id)
            extra = EXTRA_EXERCISE_META.get(ex_id, {})
            has_form = ex_id in FORM_DETECTOR_CLASSES
            has_rtm = rtm_cfg is not None
            demo_name = extra.get("demo_video")
            demo_exists = bool(demo_name and (DEMO_DIR / demo_name).exists())

            catalog.append(
                {
                    "id": ex_id,
                    "name": extra.get("name_en") or (rtm_cfg or {}).get("name_en") or ex_id.replace("_", " ").title(),
                    "has_form_correction": has_form,
                    "supports_rtmpose": has_rtm,
                    "default_engine": "hybrid" if has_form else "rtmpose",
                    "description": extra.get("description")
                    or f"RTMPose live angle tracking ({rtm_cfg.get('down_angle')}° ↔ {rtm_cfg.get('up_angle')}°).",
                    "demo_video": demo_name if demo_exists else None,
                    "config": rtm_cfg,
                }
            )
        return catalog

    def add_custom_exercise(self, exercise_id: str, payload: dict) -> list:
        clean_id = exercise_id.strip().lower().replace(" ", "_")
        configs = load_exercises_config()
        configs[clean_id] = {
            "name_zh": payload.get("name", clean_id),
            "name_en": payload.get("name", clean_id.replace("_", " ").title()),
            "down_angle": int(payload["down_angle"]),
            "up_angle": int(payload["up_angle"]),
            "angle_direction": payload.get("angle_direction")
            or ("decreasing" if int(payload["up_angle"]) < int(payload["down_angle"]) else "increasing"),
            "keypoints": payload["keypoints"],
            "is_leg_exercise": bool(payload.get("is_leg_exercise", False)),
            "angle_point": payload.get("angle_point") or payload["keypoints"]["right"],
        }
        save_exercises_config(configs)
        return self.get_catalog()

    def _resolve_engine(self, exercise_type: str, engine_mode: str) -> str:
        rtm_configs = load_exercises_config()
        if engine_mode == "rtmpose" and exercise_type in rtm_configs:
            return "rtmpose"
        if engine_mode == "hybrid" and exercise_type in FORM_DETECTOR_CLASSES:
            return "hybrid"
        if exercise_type in FORM_DETECTOR_CLASSES:
            return "hybrid"
        if exercise_type in rtm_configs:
            return "rtmpose"
        raise ValueError(f"Unsupported exercise: {exercise_type}")

    def _get_or_create_session(self, session_id: str, exercise_type: str, engine_mode: str) -> dict:
        resolved = self._resolve_engine(exercise_type, engine_mode)
        key = f"{session_id}:{exercise_type}:{resolved}"
        with self._sessions_lock:
            now = time.time()
            stale = [k for k, v in self._sessions.items() if now - v["last_seen"] > 900]
            for k in stale:
                sess = self._sessions.pop(k)
                if sess.get("pose"):
                    try:
                        sess["pose"].close()
                    except Exception:
                        pass

            if key not in self._sessions:
                if resolved == "hybrid":
                    self._sessions[key] = {
                        "engine": "hybrid",
                        "detector": FORM_DETECTOR_CLASSES[exercise_type](),
                        "pose": mp_pose.Pose(min_detection_confidence=0.6, min_tracking_confidence=0.6),
                        "start_time": now,
                        "last_seen": now,
                        "lock": threading.Lock(),
                    }
                else:
                    cfg = load_exercises_config()[exercise_type]
                    self._sessions[key] = {
                        "engine": "rtmpose",
                        "counter": AngleExerciseCounter(exercise_type, cfg),
                        "config": cfg,
                        "start_time": now,
                        "last_seen": now,
                        "lock": threading.Lock(),
                    }
            sess = self._sessions[key]
            sess["last_seen"] = now
            return sess

    @staticmethod
    def _extract_stats(sess: dict, exercise_type: str, pose_detected: bool) -> dict:
        if sess["engine"] == "hybrid":
            det = sess["detector"]
            if exercise_type == "bicep_curl":
                left_c = det.left_arm_analysis.get_counter()
                right_c = det.right_arm_analysis.get_counter()
                counter = {"left_counter": left_c, "right_counter": right_c}
                total_reps = left_c + right_c
            elif exercise_type in ("squat", "lunge"):
                counter = det.counter
                total_reps = det.counter
            else:
                counter = None
                total_reps = 0

            recent_errors = [
                {"stage": e.get("stage", ""), "timestamp": e.get("timestamp", 0)}
                for e in det.results[-8:]
            ]
            return {
                "engine": "hybrid",
                "pose_detected": pose_detected,
                "has_error": bool(getattr(det, "has_error", False)),
                "counter": counter,
                "total_reps": total_reps,
                "stage": getattr(det, "current_stage", None) or getattr(det, "previous_stage", None),
                "errors": list(reversed(recent_errors)),
                "total_errors": len(det.results),
            }

        cnt = sess["counter"]
        recent_errors = [
            {"stage": e.get("stage", ""), "timestamp": e.get("timestamp", 0)}
            for e in cnt.results[-8:]
        ]
        return {
            "engine": "rtmpose",
            "pose_detected": pose_detected,
            "has_error": bool(cnt.has_error),
            "counter": cnt.counter,
            "total_reps": cnt.counter,
            "stage": cnt.stage,
            "errors": list(reversed(recent_errors)),
            "total_errors": len(cnt.results),
        }

    def _run_frame(self, sess: dict, exercise_type: str, bgr_frame: np.ndarray):
        with sess["lock"]:
            elapsed = time.time() - sess["start_time"]
            if sess["engine"] == "hybrid":
                rgb = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2RGB)
                rgb.flags.writeable = False
                results = sess["pose"].process(rgb)
                rgb.flags.writeable = True
                annotated = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
                pose_ok = bool(results.pose_landmarks)
                if pose_ok:
                    sess["detector"].detect(mp_results=results, image=annotated, timestamp=int(elapsed))
                else:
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
                return annotated, self._extract_stats(sess, exercise_type, pose_ok)

            rtmpose = self._get_rtmpose()
            annotated, pose_ok, _ = rtmpose.infer_and_draw(
                bgr_frame, sess["counter"], sess["config"], elapsed
            )
            return annotated, self._extract_stats(sess, exercise_type, pose_ok)

    def process_realtime_frame(self, frame_bytes: bytes, exercise_type: str, session_id: str, engine_mode: str = "auto") -> dict:
        arr = np.frombuffer(frame_bytes, dtype=np.uint8)
        image = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("Invalid image frame")
        sess = self._get_or_create_session(session_id, exercise_type, engine_mode)
        annotated, stats = self._run_frame(sess, exercise_type, image)
        ok, encoded = cv2.imencode(".jpg", annotated, [cv2.IMWRITE_JPEG_QUALITY, 80])
        if not ok:
            raise RuntimeError("Failed to encode frame")
        stats["frame"] = "data:image/jpeg;base64," + base64.b64encode(encoded.tobytes()).decode("ascii")
        return stats

    def reset_session(self, session_id: str, exercise_type: str, engine_mode: str = "auto") -> dict:
        resolved = self._resolve_engine(exercise_type, engine_mode)
        key = f"{session_id}:{exercise_type}:{resolved}"
        with self._sessions_lock:
            sess = self._sessions.get(key)
        if sess:
            with sess["lock"]:
                sess["start_time"] = time.time()
                if sess["engine"] == "hybrid":
                    sess["detector"].clear_results()
                else:
                    sess["counter"].reset()
        return {"reset": True}

    def get_status(self, session_id: str, exercise_type: str, engine_mode: str = "auto") -> dict:
        resolved = self._resolve_engine(exercise_type, engine_mode)
        key = f"{session_id}:{exercise_type}:{resolved}"
        with self._sessions_lock:
            sess = self._sessions.get(key)
        if not sess:
            return {
                "engine": resolved,
                "pose_detected": False,
                "has_error": False,
                "counter": {"left_counter": 0, "right_counter": 0} if exercise_type == "bicep_curl" else (0 if exercise_type != "plank" else None),
                "total_reps": 0,
                "stage": None,
                "errors": [],
                "total_errors": 0,
            }
        with sess["lock"]:
            return self._extract_stats(sess, exercise_type, True)

    @staticmethod
    def _open_local_camera(camera_id: int = 0):
        candidates = [
            (cv2.CAP_DSHOW, "YUY2", 640, 480),
            (cv2.CAP_MSMF, "YUY2", 640, 480),
            (cv2.CAP_DSHOW, None, 0, 0),
            (0, None, 0, 0),
        ]
        for backend, fourcc, w, h in candidates:
            cap = cv2.VideoCapture(camera_id, backend) if backend else cv2.VideoCapture(camera_id)
            if not cap.isOpened():
                cap.release()
                continue
            if fourcc:
                cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*fourcc))
            if w > 0 and h > 0:
                cap.set(cv2.CAP_PROP_FRAME_WIDTH, w)
                cap.set(cv2.CAP_PROP_FRAME_HEIGHT, h)
            last = None
            for _ in range(5):
                ret, frm = cap.read()
                if ret and frm is not None and frm.size > 0:
                    last = frm
            if last is not None and float(last.mean()) > 10.0:
                return cap
            cap.release()
        return cv2.VideoCapture(camera_id)

    def stop_local_camera(self):
        self._local_cam_stop.set()

    def generate_local_camera_frames(self, exercise_type: str, session_id: str, engine_mode: str = "auto"):
        self._local_cam_stop.set()
        time.sleep(0.15)
        self._local_cam_stop.clear()

        sess = self._get_or_create_session(session_id, exercise_type, engine_mode)
        cap = self._open_local_camera(0)
        try:
            while not self._local_cam_stop.is_set() and cap.isOpened():
                ret, frame = cap.read()
                if not ret or frame is None:
                    time.sleep(0.03)
                    continue
                frame = cv2.flip(frame, 1)
                annotated, _ = self._run_frame(sess, exercise_type, frame)
                ok, encoded = cv2.imencode(".jpg", annotated, [cv2.IMWRITE_JPEG_QUALITY, 80])
                if not ok:
                    continue
                yield b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + encoded.tobytes() + b"\r\n"
        finally:
            cap.release()

    @staticmethod
    def _create_video_writer(save_path: Path, fps: int, size: tuple):
        save_path.parent.mkdir(parents=True, exist_ok=True)
        for codec in ("avc1", "mp4v"):
            writer = cv2.VideoWriter(str(save_path), cv2.VideoWriter_fourcc(*codec), fps, size)
            if writer.isOpened():
                return writer
            writer.release()
        raise RuntimeError(f"Could not initialize VideoWriter for {save_path}")

    def analyze_video_file(self, video_path: str, video_name_to_save: str, exercise_type: str, engine_mode: str = "auto") -> dict:
        resolved = self._resolve_engine(exercise_type, engine_mode)
        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            raise ValueError("Could not open uploaded video")

        orig_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)) or 640
        orig_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)) or 480
        fps = int(cap.get(cv2.CAP_PROP_FPS)) or 30

        # Normalize resolution to max 640px wide for fast processing and crisp browser playback
        scale = min(1.0, 640.0 / orig_w)
        out_w = max(2, int(orig_w * scale) // 2 * 2)
        out_h = max(2, int(orig_h * scale) // 2 * 2)

        save_path = MEDIA_DIR / video_name_to_save
        writer = self._create_video_writer(save_path, fps, (out_w, out_h))

        frame_count = 0
        error_frames = 0

        try:
            if resolved == "hybrid":
                detector = FORM_DETECTOR_CLASSES[exercise_type]()
                with mp_pose.Pose(min_detection_confidence=0.75, min_tracking_confidence=0.75) as pose:
                    while cap.isOpened():
                        ret, frame = cap.read()
                        if not ret:
                            break
                        frame_count += 1
                        ts = int(frame_count / fps)
                        if (frame.shape[1], frame.shape[0]) != (out_w, out_h):
                            frame = cv2.resize(frame, (out_w, out_h), interpolation=cv2.INTER_AREA)

                        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                        rgb.flags.writeable = False
                        results = pose.process(rgb)
                        rgb.flags.writeable = True
                        annotated = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)

                        if results.pose_landmarks:
                            detector.detect(mp_results=results, image=annotated, timestamp=ts)
                            if getattr(detector, "has_error", False):
                                error_frames += 1

                        writer.write(annotated)

                handled = detector.handle_detected_results(video_name=video_name_to_save)
                details = handled[0] if isinstance(handled, tuple) else handled
                counter = handled[1] if isinstance(handled, tuple) and len(handled) > 1 else None
                if exercise_type == "plank":
                    counter = None
                    total_reps = 0
                elif exercise_type == "bicep_curl":
                    total_reps = counter["left_counter"] + counter["right_counter"]
                else:
                    total_reps = int(counter or 0)
            else:
                cfg = load_exercises_config()[exercise_type]
                counter_obj = AngleExerciseCounter(exercise_type, cfg)
                rtmpose = self._get_rtmpose()
                while cap.isOpened():
                    ret, frame = cap.read()
                    if not ret:
                        break
                    frame_count += 1
                    ts_sec = frame_count / fps
                    if (frame.shape[1], frame.shape[0]) != (out_w, out_h):
                        frame = cv2.resize(frame, (out_w, out_h), interpolation=cv2.INTER_AREA)

                    annotated, _, _ = rtmpose.infer_and_draw(frame, counter_obj, cfg, ts_sec)
                    if counter_obj.has_error:
                        error_frames += 1
                    writer.write(annotated)

                file_stem = Path(video_name_to_save).stem
                details = []
                for idx, err in enumerate(counter_obj.results):
                    img_name = None
                    if err.get("frame") is not None:
                        img_name = f"{file_stem}_{idx}.jpg"
                        cv2.imwrite(str(IMAGES_DIR / img_name), err["frame"])
                    details.append(
                        {
                            "stage": err["stage"],
                            "timestamp": err["timestamp"],
                            "frame": img_name,
                        }
                    )
                counter = counter_obj.counter
                total_reps = counter_obj.counter
        finally:
            cap.release()
            writer.release()

        formatted_details = [
            {
                "stage": d.get("stage"),
                "timestamp": d.get("timestamp", 0),
                "frame": f"/static/images/{d['frame']}" if d.get("frame") else None,
            }
            for d in details
        ]
        form_score = max(0, min(100, int(round(100 * (1 - error_frames / max(1, frame_count))))))

        return {
            "type": exercise_type,
            "engine_used": resolved,
            "processed": True,
            "file_name": video_name_to_save,
            "video_url": f"/api/video/stream?video_name={video_name_to_save}",
            "counter": counter,
            "total_reps": total_reps,
            "form_score": form_score,
            "duration_sec": round(frame_count / fps, 1),
            "details": formatted_details,
        }
