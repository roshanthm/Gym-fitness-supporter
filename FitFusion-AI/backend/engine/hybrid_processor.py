import base64
import gc
import logging
import math
import os
import pickle
import subprocess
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
from .detectors.utils import (
    DEMO_DIR,
    IMAGES_DIR,
    MEDIA_DIR,
    compute_form_assessment,
    compute_rep_form_score,
    format_camera_guidance,
    get_static_file_url,
)
from .rtmpose_engine import (
    SKELETON_CONNECTIONS,
    AngleExerciseCounter,
    RTMPoseEngine,
    load_exercises_config,
    save_exercises_config,
)

mp_pose = mp.solutions.pose
logger = logging.getLogger(__name__)
MP_BODY_EDGES = [
    [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
    [11, 23], [12, 24], [23, 24],
    [23, 25], [25, 27], [27, 29], [27, 31],
    [24, 26], [26, 28], [28, 30], [28, 32],
]

FORM_DETECTOR_CLASSES = {
    "squat": SquatDetection,
    "bicep_curl": BicepCurlDetection,
    "lunge": LungeDetection,
    "plank": PlankDetection,
}

CAMERA_GUIDANCE_BY_EXERCISE = {
    "squat": {
        "preferred_view": "Front view (45°–90° facing camera)",
        "required_parts": ["Shoulders", "Hips", "Both knees & ankles"],
        "tip": "Stand 1.8–2.5m back so your head-to-toe stance and feet are visible.",
    },
    "bicep_curl": {
        "preferred_view": "Side or 45° angled view",
        "required_parts": ["Shoulders", "Active elbow & wrist", "Hips"],
        "tip": "Keep your full torso and curling arm in frame to check elbow drift & lean-back.",
    },
    "lunge": {
        "preferred_view": "Side or 45° angled view",
        "required_parts": ["Shoulders", "Hips", "Front & trailing legs"],
        "tip": "Step sideways to the camera so both front and back knee angles stay unobstructed.",
    },
    "plank": {
        "preferred_view": "Side view",
        "required_parts": ["Shoulder", "Hip", "Knee & ankle"],
        "tip": "Place camera low and sideways so your full shoulder-to-ankle line fits in frame.",
    },
}

EXTRA_EXERCISE_META = {
    "plank": {
        "name_en": "Plank",
        "description": "Core hold stability with ML low-back & high-back posture correction and valid hold timer.",
        "demo_video": "plank_demo.mp4",
    },
    "lunge": {
        "name_en": "Lunge",
        "description": "Full-cycle rep counting with ML knee-over-toe & front/back knee angle checks.",
        "demo_video": "lunge_demo.mp4",
    },
    "squat": {
        "name_en": "Squat",
        "description": "Full-cycle L/R knee-angle rep counting with decoupled stance & knee-valgus checks.",
        "demo_video": "squat_demo.mp4",
    },
    "bicep_curl": {
        "name_en": "Bicep Curl",
        "description": "Independent Left/Right rep counter with lean-back, upper-arm & contraction checks.",
        "demo_video": "bc_demo.mp4",
    },
}


def _load_pickle(path_str: str):
    if not path_str:
        return None
    with open(path_str, "rb") as f:
        return pickle.load(f)


class HybridProcessor:
    """Coordinates MediaPipe ML form-correction detectors and RTMPose ONNX rep counters with shared read-only weights and per-session isolation."""

    MAX_SESSIONS = 32
    SESSION_TTL_SEC = 900

    def __init__(self):
        self._sessions = {}
        self._sessions_lock = threading.Lock()
        self._local_cam_stop = threading.Event()
        self._rtmpose_engine = None
        self._rtmpose_lock = threading.Lock()
        self._assets_lock = threading.Lock()
        self._shared_assets = {}
        self._warmed_up = False

    def _ensure_shared_assets(self) -> dict:
        with self._assets_lock:
            if self._shared_assets:
                return self._shared_assets
            self._shared_assets = {
                "squat": {"model": _load_pickle(get_static_file_url("model/squat_model.pkl"))},
                "bicep_curl": {
                    "model": _load_pickle(get_static_file_url("model/bicep_curl_model.pkl")),
                    "input_scaler": _load_pickle(get_static_file_url("model/bicep_curl_input_scaler.pkl")),
                },
                "lunge": {
                    "stage_model": _load_pickle(get_static_file_url("model/lunge_stage_model.pkl")),
                    "err_model": _load_pickle(get_static_file_url("model/lunge_err_model.pkl")),
                    "input_scaler": _load_pickle(get_static_file_url("model/lunge_input_scaler.pkl")),
                },
                "plank": {
                    "model": _load_pickle(get_static_file_url("model/plank_model.pkl")),
                    "input_scaler": _load_pickle(get_static_file_url("model/plank_input_scaler.pkl")),
                },
            }
            return self._shared_assets

    def _create_detector(self, exercise_type: str):
        assets = self._ensure_shared_assets()
        cls = FORM_DETECTOR_CLASSES[exercise_type]
        kwargs = assets.get(exercise_type, {})
        return cls(**kwargs)

    def preload(self):
        self._get_rtmpose()
        self._ensure_shared_assets()
        if not self._warmed_up:
            try:
                dummy = np.zeros((240, 320, 3), dtype=np.uint8)
                complexity = 0 if os.environ.get("RENDER") else 1
                with mp_pose.Pose(
                    model_complexity=complexity,
                    min_detection_confidence=0.6,
                    min_tracking_confidence=0.6,
                ) as pose:
                    pose.process(dummy)
                self._warmed_up = True
            except Exception:
                pass

    def _get_rtmpose(self) -> RTMPoseEngine:
        with self._rtmpose_lock:
            if self._rtmpose_engine is None:
                self._rtmpose_engine = RTMPoseEngine(mode="balanced")
            return self._rtmpose_engine

    def get_catalog(self) -> list:
        rtm_configs = load_exercises_config()
        seen = set()
        catalog = []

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
            default_guidance = {
                "preferred_view": "Front or angled view",
                "required_parts": ["Full upper & lower body joints"],
                "tip": "Stand 1.8–2.5m from the camera so target joints remain visible.",
            }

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
                    "camera_guidance": CAMERA_GUIDANCE_BY_EXERCISE.get(ex_id, default_guidance),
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
            stale = [k for k, v in self._sessions.items() if now - v["last_seen"] > self.SESSION_TTL_SEC]
            for k in stale:
                sess = self._sessions.pop(k)
                if sess.get("pose"):
                    try:
                        sess["pose"].close()
                    except Exception:
                        pass

            max_sess = 2 if os.environ.get("RENDER") else self.MAX_SESSIONS
            while len(self._sessions) >= max_sess and key not in self._sessions:
                oldest_k = min(self._sessions.keys(), key=lambda k: self._sessions[k]["last_seen"])
                sess = self._sessions.pop(oldest_k)
                if sess.get("pose"):
                    try:
                        sess["pose"].close()
                    except Exception:
                        pass
                gc.collect()

            if key not in self._sessions:
                if resolved == "hybrid":
                    self._ensure_shared_assets()
                    complexity = 0 if os.environ.get("RENDER") else 1
                    self._sessions[key] = {
                        "engine": "hybrid",
                        "detector": self._create_detector(exercise_type),
                        "pose": mp_pose.Pose(
                            model_complexity=complexity,
                            min_detection_confidence=0.6,
                            min_tracking_confidence=0.6,
                        ),
                        "start_time": now,
                        "last_seen": now,
                        "last_latency_ms": None,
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
                        "last_latency_ms": None,
                        "lock": threading.Lock(),
                    }
            sess = self._sessions[key]
            sess["last_seen"] = now
            return sess

    @staticmethod
    def _compute_session_assessment(obj, exercise_type: str, total_frames: int = 0) -> dict:
        detected = int(getattr(obj, "detected_frames", 0))
        conf_sum = float(getattr(obj, "_conf_sum", 0.0))
        avg_conf = (conf_sum / detected) if detected > 0 else float(getattr(obj, "last_confidence", 0.0))
        return compute_form_assessment(
            exercise_type=exercise_type,
            rep_records=getattr(obj, "rep_records", []),
            detected_frames=detected,
            active_frames=int(getattr(obj, "active_frames", 0)),
            error_active_frames=int(getattr(obj, "error_active_frames", 0)),
            avg_confidence=avg_conf,
            hold_sec=float(getattr(obj, "hold_sec", 0.0)),
            correct_hold_sec=float(getattr(obj, "correct_hold_sec", 0.0)),
            total_frames=total_frames,
        )

    @staticmethod
    def _compute_session_score(obj, exercise_type: str, total_frames: int = 0) -> int:
        assessment = HybridProcessor._compute_session_assessment(obj, exercise_type, total_frames=total_frames)
        return int(assessment["form_score"])

    @staticmethod
    def _tracking_state(pose_detected: bool, pose_incomplete: bool, confidence: float) -> str:
        if pose_incomplete:
            return "body_incomplete"
        if not pose_detected:
            return "no_pose"
        if confidence < 0.60:
            return "low_confidence"
        return "tracking"

    @staticmethod
    def _extract_stats(sess: dict, exercise_type: str, pose_detected: bool) -> dict:
        latency_ms = sess.get("last_latency_ms")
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
                {
                    "stage": e.get("stage", ""),
                    "timestamp": e.get("timestamp", 0),
                    "explain": e.get("explain"),
                }
                for e in det.results[-8:]
            ]
            rep_records = getattr(det, "rep_records", [])
            assessment = HybridProcessor._compute_session_assessment(det, exercise_type)
            last_conf = float(getattr(det, "last_confidence", 0.0))
            pose_inc = bool(getattr(det, "pose_incomplete", False))
            missing = list(getattr(det, "missing_parts", []))
            payload = {
                "engine": "hybrid",
                "pose_detected": bool(pose_detected and getattr(det, "pose_valid", True)),
                "pose_incomplete": pose_inc,
                "missing_parts": missing,
                "camera_guidance": getattr(det, "camera_guidance", "") or format_camera_guidance(missing, exercise_type),
                "has_error": bool(getattr(det, "has_error", False)),
                "active_errors": list(getattr(det, "active_errors", [])),
                "counter": counter,
                "total_reps": total_reps,
                "clean_reps": int(getattr(det, "clean_counter", 0)),
                "incomplete_reps": int(getattr(det, "incomplete_counter", 0)),
                "form_score": int(assessment["form_score"]),
                "form_assessment": assessment,
                "stage": getattr(det, "current_stage", None),
                "errors": list(reversed(recent_errors)),
                "total_errors": len(det.results),
                "rep_records": rep_records[-20:],
                "skeleton": sess.get("last_skeleton"),
                "diagnostics": {
                    "engine": "mediapipe_hybrid",
                    "tracking_state": HybridProcessor._tracking_state(bool(pose_detected and getattr(det, "pose_valid", True)), pose_inc, last_conf),
                    "pose_detected": bool(pose_detected and getattr(det, "pose_valid", True)),
                    "body_visible": not pose_inc and bool(pose_detected),
                    "landmark_confidence": round(last_conf * 100.0, 1) if last_conf > 0 else None,
                    "inference_latency_ms": round(latency_ms, 1) if latency_ms is not None else None,
                    "measurements": dict(getattr(det, "latest_measurements", {})),
                },
            }
            if exercise_type == "plank":
                payload["hold_sec"] = round(float(getattr(det, "hold_sec", 0.0)), 2)
                payload["correct_hold_sec"] = round(float(getattr(det, "correct_hold_sec", 0.0)), 2)
                payload["error_hold_sec"] = round(float(getattr(det, "error_hold_sec", 0.0)), 2)
                payload["low_back_sec"] = round(float(getattr(det, "low_back_sec", 0.0)), 2)
                payload["high_back_sec"] = round(float(getattr(det, "high_back_sec", 0.0)), 2)
            return payload

        cnt = sess["counter"]
        recent_errors = [
            {
                "stage": e.get("stage", ""),
                "timestamp": e.get("timestamp", 0),
                "explain": e.get("explain"),
            }
            for e in cnt.results[-8:]
        ]
        rep_records = getattr(cnt, "rep_records", [])
        assessment = HybridProcessor._compute_session_assessment(cnt, exercise_type)
        last_conf = float(getattr(cnt, "last_confidence", 0.0))
        pose_inc = bool(getattr(cnt, "pose_incomplete", False))
        missing = list(getattr(cnt, "missing_parts", []))
        pose_ok_final = bool(pose_detected and not pose_inc)
        return {
            "engine": "rtmpose",
            "pose_detected": pose_ok_final,
            "pose_incomplete": pose_inc,
            "missing_parts": missing,
            "camera_guidance": getattr(cnt, "camera_guidance", "") or format_camera_guidance(missing, exercise_type),
            "has_error": bool(cnt.has_error),
            "active_errors": list(getattr(cnt, "active_errors", [])),
            "counter": cnt.get_counter_payload(),
            "total_reps": cnt.counter,
            "clean_reps": int(getattr(cnt, "clean_counter", 0)),
            "incomplete_reps": int(getattr(cnt, "incomplete_counter", 0)),
            "form_score": int(assessment["form_score"]),
            "form_assessment": assessment,
            "stage": cnt.stage,
            "errors": list(reversed(recent_errors)),
            "total_errors": len(cnt.results),
            "rep_records": rep_records[-20:],
            "skeleton": sess.get("last_skeleton"),
            "diagnostics": {
                "engine": "rtmpose_onnx",
                "tracking_state": HybridProcessor._tracking_state(pose_ok_final, pose_inc, last_conf),
                "pose_detected": pose_ok_final,
                "body_visible": not pose_inc and pose_ok_final,
                "landmark_confidence": round(last_conf * 100.0, 1) if last_conf > 0 else None,
                "inference_latency_ms": round(latency_ms, 1) if latency_ms is not None else None,
                "measurements": dict(getattr(cnt, "latest_measurements", {})),
            },
        }

    def _run_frame(self, sess: dict, exercise_type: str, bgr_frame: np.ndarray, draw_frame: bool = True, stage_timings: dict | None = None):
        with sess["lock"]:
            t_start = time.perf_counter()
            elapsed = time.time() - sess["start_time"]
            if sess["engine"] == "hybrid":
                rgb = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2RGB)
                rgb.flags.writeable = False
                stage_start = time.perf_counter()
                results = sess["pose"].process(rgb)
                if stage_timings is not None:
                    stage_timings["pose_inference_ms"] = (time.perf_counter() - stage_start) * 1000
                rgb.flags.writeable = True
                annotated = bgr_frame if not draw_frame else cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
                pose_ok = bool(results.pose_landmarks)
                det = sess["detector"]
                if pose_ok:
                    sess["last_skeleton"] = {
                        "points": [
                            [round(lm.x, 4), round(lm.y, 4), round(lm.visibility, 3)]
                            for lm in results.pose_landmarks.landmark
                        ],
                        "edges": MP_BODY_EDGES,
                    }
                    stage_start = time.perf_counter()
                    det.detect(
                        mp_results=results,
                        image=annotated,
                        timestamp=int(elapsed),
                        elapsed_sec=elapsed,
                    )
                    if stage_timings is not None:
                        stage_timings["form_error_processing_ms"] = (time.perf_counter() - stage_start) * 1000
                    pose_valid = bool(getattr(det, "pose_valid", True))
                else:
                    sess["last_skeleton"] = None
                    det.pose_valid = False
                    det.pose_incomplete = True
                    det.missing_parts = ["full body"]
                    det.camera_guidance = format_camera_guidance(["full body"], exercise_type)
                    det.last_confidence = 0.0
                    if hasattr(det, "break_continuity"):
                        det.break_continuity()
                    pose_valid = False
                    if draw_frame:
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
                sess["last_latency_ms"] = (time.perf_counter() - t_start) * 1000.0
                return annotated, self._extract_stats(sess, exercise_type, pose_valid)

            rtmpose = self._get_rtmpose()
            stage_start = time.perf_counter()
            annotated, pose_ok, _ = rtmpose.infer_and_draw(
                bgr_frame, sess["counter"], sess["config"], elapsed
            )
            if stage_timings is not None:
                stage_timings["pose_inference_ms"] = (time.perf_counter() - stage_start) * 1000
                stage_timings["form_error_processing_ms"] = "included_in_pose_inference"
            if pose_ok:
                sess["last_skeleton"] = {
                    "points": list(getattr(sess["counter"], "last_norm_kps", [])),
                    "edges": [list(edge) for edge in SKELETON_CONNECTIONS],
                }
            else:
                sess["last_skeleton"] = None
            sess["last_latency_ms"] = (time.perf_counter() - t_start) * 1000.0
            return annotated, self._extract_stats(sess, exercise_type, pose_ok)

    def process_realtime_frame(
        self,
        frame_bytes: bytes,
        exercise_type: str,
        session_id: str,
        engine_mode: str = "auto",
        include_frame: bool = True,
    ) -> dict:
        timings = {}
        request_start = time.perf_counter()
        stage_start = time.perf_counter()
        arr = np.frombuffer(frame_bytes, dtype=np.uint8)
        image = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        timings["frame_preprocessing_ms"] = (time.perf_counter() - stage_start) * 1000
        if image is None:
            raise ValueError("Invalid image frame")
        stage_start = time.perf_counter()
        sess = self._get_or_create_session(session_id, exercise_type, engine_mode)
        timings["model_loading_ms"] = (time.perf_counter() - stage_start) * 1000
        annotated, stats = self._run_frame(sess, exercise_type, image, draw_frame=include_frame, stage_timings=timings)
        stage_start = time.perf_counter()
        if include_frame:
            ok, encoded = cv2.imencode(".jpg", annotated, [cv2.IMWRITE_JPEG_QUALITY, 80])
            if not ok:
                raise RuntimeError("Failed to encode frame")
            stats["frame"] = "data:image/jpeg;base64," + base64.b64encode(encoded.tobytes()).decode("ascii")
        timings["response_serialization_ms"] = (time.perf_counter() - stage_start) * 1000
        timings["total_processor_ms"] = (time.perf_counter() - request_start) * 1000
        logger.info("Pose AI realtime stages: %s", {
            k: round(v, 1) if isinstance(v, (int, float)) else v for k, v in timings.items()
        })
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

    def close_session(self, session_id: str) -> dict:
        closed = 0
        prefix = f"{session_id}:"
        with self._sessions_lock:
            keys = [k for k in self._sessions if k.startswith(prefix)]
            for k in keys:
                sess = self._sessions.pop(k)
                if sess.get("pose"):
                    try:
                        sess["pose"].close()
                    except Exception:
                        pass
                closed += 1
        return {"closed": closed}

    def get_health_info(self) -> dict:
        with self._sessions_lock:
            active_sessions = len(self._sessions)
        return {
            "status": "ok",
            "app": "FitFusion AI",
            "engines_ready": bool(self._warmed_up and self._rtmpose_engine is not None),
            "active_sessions": active_sessions,
        }

    def get_status(self, session_id: str, exercise_type: str, engine_mode: str = "auto") -> dict:
        resolved = self._resolve_engine(exercise_type, engine_mode)
        key = f"{session_id}:{exercise_type}:{resolved}"
        with self._sessions_lock:
            sess = self._sessions.get(key)
        if not sess:
            return {
                "engine": resolved,
                "pose_detected": False,
                "pose_incomplete": False,
                "missing_parts": [],
                "camera_guidance": "",
                "has_error": False,
                "active_errors": [],
                "counter": {"left_counter": 0, "right_counter": 0} if exercise_type == "bicep_curl" else (0 if exercise_type != "plank" else None),
                "total_reps": 0,
                "clean_reps": 0,
                "incomplete_reps": 0,
                "form_score": 0,
                "form_assessment": compute_form_assessment(exercise_type, [], 0, 0, 0, 0.0),
                "stage": None,
                "errors": [],
                "total_errors": 0,
                "rep_records": [],
                "diagnostics": {
                    "engine": "mediapipe_hybrid" if resolved == "hybrid" else "rtmpose_onnx",
                    "tracking_state": "no_pose",
                    "pose_detected": False,
                    "body_visible": False,
                    "landmark_confidence": None,
                    "inference_latency_ms": None,
                    "measurements": {},
                },
            }
        with sess["lock"]:
            pose_ok = getattr(sess.get("detector"), "pose_valid", True) if sess["engine"] == "hybrid" else not getattr(sess.get("counter"), "pose_incomplete", False)
            return self._extract_stats(sess, exercise_type, bool(pose_ok))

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
                return writer, codec
            writer.release()
        raise RuntimeError(f"Could not initialize VideoWriter for {save_path}")

    @staticmethod
    def _transcode_to_h264(video_path: Path) -> bool:
        """Replace an OpenCV MPEG-4 fallback with a broadly playable H.264 MP4."""
        temp_path = video_path.with_name(f"{video_path.stem}.h264.tmp.mp4")
        try:
            import imageio_ffmpeg

            ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
            subprocess.run(
                [
                    ffmpeg_exe,
                    "-y",
                    "-i",
                    str(video_path),
                    "-map",
                    "0:v:0",
                    "-c:v",
                    "libx264",
                    "-preset",
                    "ultrafast",
                    "-pix_fmt",
                    "yuv420p",
                    "-movflags",
                    "+faststart",
                    str(temp_path),
                ],
                check=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            if not temp_path.exists() or temp_path.stat().st_size == 0:
                return False
            temp_path.replace(video_path)
            return True
        except Exception as exc:
            print(f"H.264 transcode unavailable; retaining OpenCV output: {exc}")
            return False
        finally:
            try:
                temp_path.unlink(missing_ok=True)
            except OSError:
                pass

    def analyze_video_file(self, video_path: str, video_name_to_save: str, exercise_type: str, engine_mode: str = "auto") -> dict:
        request_start = time.perf_counter()
        timings = {"model_loading_ms": 0.0, "video_decoding_ms": 0.0, "pose_inference_ms": 0.0,
                   "form_error_processing_ms": 0.0, "video_writing_ms": 0.0, "h264_transcoding_ms": 0.0}
        resolved = self._resolve_engine(exercise_type, engine_mode)
        cap = cv2.VideoCapture(video_path)
        if not cap.isOpened():
            raise ValueError("Could not open uploaded video")

        orig_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)) or 640
        orig_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)) or 480
        src_fps = float(cap.get(cv2.CAP_PROP_FPS))
        if not math.isfinite(src_fps) or src_fps <= 0:
            src_fps = 30.0
        frame_stride = max(1, int(round(src_fps / 12.0))) if src_fps >= 20 else 1
        output_fps = max(1.0, src_fps / frame_stride)

        scale = min(1.0, 480.0 / orig_w)
        out_w = max(2, int(orig_w * scale) // 2 * 2)
        out_h = max(2, int(orig_h * scale) // 2 * 2)

        save_path = MEDIA_DIR / video_name_to_save
        writer, writer_codec = self._create_video_writer(save_path, output_fps, (out_w, out_h))

        frame_count = 0
        processed_frame_count = 0
        extra_meta = {}
        file_stem = Path(video_name_to_save).stem
        t_analyze_start = time.perf_counter()

        try:
            if resolved == "hybrid":
                stage_start = time.perf_counter()
                detector = self._create_detector(exercise_type)
                timings["model_loading_ms"] += (time.perf_counter() - stage_start) * 1000
                seen_rep_len = 0
                stage_start = time.perf_counter()
                complexity = 0 if os.environ.get("RENDER") else 1
                with mp_pose.Pose(
                    model_complexity=complexity,
                    min_detection_confidence=0.6,
                    min_tracking_confidence=0.6,
                ) as pose:
                    timings["model_loading_ms"] += (time.perf_counter() - stage_start) * 1000
                    while cap.isOpened():
                        stage_start = time.perf_counter()
                        grabbed = cap.grab()
                        if not grabbed:
                            timings["video_decoding_ms"] += (time.perf_counter() - stage_start) * 1000
                            break
                        frame_idx = frame_count
                        frame_count += 1
                        if frame_idx % frame_stride:
                            timings["video_decoding_ms"] += (time.perf_counter() - stage_start) * 1000
                            continue
                        ret, frame = cap.retrieve()
                        timings["video_decoding_ms"] += (time.perf_counter() - stage_start) * 1000
                        if not ret or frame is None:
                            break
                        processed_frame_count += 1
                        ts_sec = frame_idx / src_fps
                        ts = int(ts_sec)
                        if (frame.shape[1], frame.shape[0]) != (out_w, out_h):
                            frame = cv2.resize(frame, (out_w, out_h), interpolation=cv2.INTER_AREA)

                        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                        rgb.flags.writeable = False
                        stage_start = time.perf_counter()
                        results = pose.process(rgb)
                        timings["pose_inference_ms"] += (time.perf_counter() - stage_start) * 1000
                        rgb.flags.writeable = True
                        annotated = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)

                        if results.pose_landmarks:
                            stage_start = time.perf_counter()
                            detector.detect(mp_results=results, image=annotated, timestamp=ts, elapsed_sec=ts_sec)
                            timings["form_error_processing_ms"] += (time.perf_counter() - stage_start) * 1000
                        else:
                            if hasattr(detector, "break_continuity"):
                                detector.break_continuity()

                        # Save genuine frame snapshot when a repetition record completes
                        cur_recs = getattr(detector, "rep_records", [])
                        while seen_rep_len < len(cur_recs):
                            rec = cur_recs[seen_rep_len]
                            snap_name = f"{file_stem}_rep_{seen_rep_len + 1}.jpg"
                            try:
                                cv2.imwrite(str(IMAGES_DIR / snap_name), annotated)
                                rec["snapshot"] = f"/static/images/{snap_name}"
                            except Exception:
                                pass
                            seen_rep_len += 1

                        stage_start = time.perf_counter()
                        writer.write(annotated)
                        timings["video_writing_ms"] += (time.perf_counter() - stage_start) * 1000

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

                assessment = self._compute_session_assessment(
                    detector, exercise_type, total_frames=processed_frame_count
                )
                form_score = int(assessment["form_score"])
                clean_reps = int(getattr(detector, "clean_counter", 0))
                incomplete_reps = int(getattr(detector, "incomplete_counter", 0))
                rep_records = list(getattr(detector, "rep_records", []))
                if exercise_type == "plank":
                    extra_meta["hold_sec"] = round(float(getattr(detector, "hold_sec", 0.0)), 2)
                    extra_meta["correct_hold_sec"] = round(float(getattr(detector, "correct_hold_sec", 0.0)), 2)
                    extra_meta["error_hold_sec"] = round(float(getattr(detector, "error_hold_sec", 0.0)), 2)
                    extra_meta["low_back_sec"] = round(float(getattr(detector, "low_back_sec", 0.0)), 2)
                    extra_meta["high_back_sec"] = round(float(getattr(detector, "high_back_sec", 0.0)), 2)
            else:
                stage_start = time.perf_counter()
                cfg = load_exercises_config()[exercise_type]
                counter_obj = AngleExerciseCounter(exercise_type, cfg)
                rtmpose = self._get_rtmpose()
                timings["model_loading_ms"] += (time.perf_counter() - stage_start) * 1000
                seen_rep_len = 0
                while cap.isOpened():
                    stage_start = time.perf_counter()
                    grabbed = cap.grab()
                    if not grabbed:
                        timings["video_decoding_ms"] += (time.perf_counter() - stage_start) * 1000
                        break
                    frame_idx = frame_count
                    frame_count += 1
                    if frame_idx % frame_stride:
                        timings["video_decoding_ms"] += (time.perf_counter() - stage_start) * 1000
                        continue
                    ret, frame = cap.retrieve()
                    timings["video_decoding_ms"] += (time.perf_counter() - stage_start) * 1000
                    if not ret or frame is None:
                        break
                    processed_frame_count += 1
                    ts_sec = frame_idx / src_fps
                    if (frame.shape[1], frame.shape[0]) != (out_w, out_h):
                        frame = cv2.resize(frame, (out_w, out_h), interpolation=cv2.INTER_AREA)

                    stage_start = time.perf_counter()
                    annotated, _, _ = rtmpose.infer_and_draw(frame, counter_obj, cfg, ts_sec)
                    timings["pose_inference_ms"] += (time.perf_counter() - stage_start) * 1000

                    while seen_rep_len < len(counter_obj.rep_records):
                        rec = counter_obj.rep_records[seen_rep_len]
                        snap_name = f"{file_stem}_rep_{seen_rep_len + 1}.jpg"
                        try:
                            cv2.imwrite(str(IMAGES_DIR / snap_name), annotated)
                            rec["snapshot"] = f"/static/images/{snap_name}"
                        except Exception:
                            pass
                        seen_rep_len += 1

                    stage_start = time.perf_counter()
                    writer.write(annotated)
                    timings["video_writing_ms"] += (time.perf_counter() - stage_start) * 1000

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
                            "explain": err.get("explain"),
                        }
                    )
                counter = counter_obj.get_counter_payload()
                total_reps = counter_obj.counter
                clean_reps = counter_obj.clean_counter
                incomplete_reps = counter_obj.incomplete_counter
                rep_records = list(counter_obj.rep_records)
                assessment = self._compute_session_assessment(
                    counter_obj, exercise_type, total_frames=processed_frame_count
                )
                form_score = int(assessment["form_score"])
        finally:
            cap.release()
            writer.release()

        transcode_ok = None
        if writer_codec != "avc1":
            stage_start = time.perf_counter()
            transcode_ok = self._transcode_to_h264(save_path)
            timings["h264_transcoding_ms"] = (time.perf_counter() - stage_start) * 1000

        stage_start = time.perf_counter()
        check_cap = cv2.VideoCapture(str(save_path))
        output_valid = check_cap.isOpened()
        if output_valid:
            output_valid, _ = check_cap.read()
            output_valid = bool(output_valid)
        check_cap.release()
        timings["output_validation_ms"] = (time.perf_counter() - stage_start) * 1000

        formatted_details = [
            {
                "stage": d.get("stage"),
                "timestamp": d.get("timestamp", 0),
                "frame": f"/static/images/{d['frame']}" if d.get("frame") else None,
                "explain": d.get("explain"),
            }
            for d in details
        ]

        avg_ms = ((time.perf_counter() - t_analyze_start) * 1000.0 / max(1, processed_frame_count))
        res = {
            "type": exercise_type,
            "engine": resolved,
            "engine_used": resolved,
            "processed": True,
            "file_name": video_name_to_save,
            "video_url": f"/api/video/stream?video_name={video_name_to_save}",
            "counter": counter,
            "total_reps": total_reps,
            "clean_reps": clean_reps,
            "incomplete_reps": incomplete_reps,
            "form_score": form_score,
            "form_assessment": assessment,
            "avg_inference_ms": round(avg_ms, 1),
            "duration_sec": round(frame_count / src_fps, 1),
            "details": formatted_details,
            "rep_records": rep_records,
        }
        res.update(extra_meta)
        timings["total_request_ms"] = (time.perf_counter() - request_start) * 1000
        if resolved == "rtmpose":
            timings["form_error_processing_ms"] = "included_in_pose_inference"
        logger.info("Pose AI video stages: %s", {
            "engine": resolved, "writer_codec": writer_codec,
            "transcode_attempted": writer_codec != "avc1", "transcode_succeeded": transcode_ok,
            "output_valid": output_valid, "decoded_frames": frame_count,
            "processed_frames": processed_frame_count,
            **{k: round(v, 1) if isinstance(v, (int, float)) else v for k, v in timings.items()},
        })
        return res
