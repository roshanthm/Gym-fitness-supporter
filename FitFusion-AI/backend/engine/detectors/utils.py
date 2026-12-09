from collections import deque
import math
from pathlib import Path
import cv2
import mediapipe as mp
import numpy as np

mp_drawing = mp.solutions.drawing_utils
mp_pose = mp.solutions.pose

BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
MODELS_SKLEARN_DIR = BACKEND_DIR / "models" / "sklearn"
MODELS_ONNX_DIR = BACKEND_DIR / "models" / "onnx"
STATIC_DIR = BACKEND_DIR / "static"
IMAGES_DIR = STATIC_DIR / "images"
MEDIA_DIR = STATIC_DIR / "media"
DEMO_DIR = STATIC_DIR / "demo"
DATA_DIR = BACKEND_DIR / "data"

for _d in (IMAGES_DIR, MEDIA_DIR, DATA_DIR):
    _d.mkdir(parents=True, exist_ok=True)


def get_static_file_url(file_name: str) -> str:
    """Resolve model/static paths inside FitFusion-AI/backend without Django dependency."""
    normalized = file_name.replace("\\", "/").lstrip("/")
    if normalized.startswith("model/"):
        target = MODELS_SKLEARN_DIR / normalized[len("model/"):]
        return str(target) if target.exists() else None
    if normalized == "images":
        IMAGES_DIR.mkdir(parents=True, exist_ok=True)
        return str(IMAGES_DIR)
    target = STATIC_DIR / normalized
    return str(target) if target.exists() else None


def calculate_angle(point1: list, point2: list, point3: list) -> float:
    """Calculate the angle (degrees) between 3 points."""
    p1 = np.array(point1, dtype=np.float64)
    p2 = np.array(point2, dtype=np.float64)
    p3 = np.array(point3, dtype=np.float64)

    ba = p1 - p2
    bc = p3 - p2
    norm_ba = np.linalg.norm(ba)
    norm_bc = np.linalg.norm(bc)
    if norm_ba < 1e-8 or norm_bc < 1e-8:
        return 180.0

    cos_val = np.clip(np.dot(ba, bc) / (norm_ba * norm_bc), -1.0, 1.0)
    return float(np.degrees(np.arccos(cos_val)))


def calculate_distance(point_x: list, point_y: list) -> float:
    """Calculate Euclidean distance between 2 points."""
    x1, y1 = point_x[0], point_x[1]
    x2, y2 = point_y[0], point_y[1]
    return math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2)


def extract_important_keypoints(results, important_landmarks: list) -> list:
    """Extract flattened [x, y, z, visibility] keypoints for the requested landmarks."""
    landmarks = results.pose_landmarks.landmark
    data = []
    for lm in important_landmarks:
        keypoint = landmarks[mp_pose.PoseLandmark[lm].value]
        data.append([keypoint.x, keypoint.y, keypoint.z, keypoint.visibility])
    return np.array(data).flatten().tolist()


def get_drawing_color(error: bool) -> tuple:
    """Return BGR landmark & connection colors based on error state."""
    light_blue = (244, 117, 66)
    light_pink = (245, 66, 230)
    light_red = (29, 62, 199)
    light_yellow = (1, 143, 241)
    return (light_yellow, light_red) if error else (light_blue, light_pink)


def rescale_frame(frame, percent=50):
    """Resize OpenCV frame by percentage."""
    width = max(1, int(frame.shape[1] * percent / 100))
    height = max(1, int(frame.shape[0] * percent / 100))
    return cv2.resize(frame, (width, height), interpolation=cv2.INTER_AREA)


class AngleSmoother:
    """Per-joint median/MAD outlier-resistant angle smoother."""

    def __init__(self, window: int = 5):
        self.history = deque(maxlen=window)

    def reset(self):
        self.history.clear()

    def update(self, angle: float | None) -> float | None:
        if angle is None or not math.isfinite(angle):
            return None
        self.history.append(float(angle))
        if len(self.history) < 3:
            return float(angle)
        arr = np.array(self.history, dtype=np.float64)
        med = float(np.median(arr))
        std = float(np.std(arr))
        filtered = arr[np.abs(arr - med) <= max(2.0 * std, 1.0)]
        return float(np.mean(filtered)) if len(filtered) > 0 else float(angle)


def build_explainable_error(
    code: str,
    title: str,
    stage: str,
    body_part: str,
    measured_label: str,
    measured_value: str,
    expected_range: str,
    correction: str,
    confidence: float = 0.0,
    severity: str = "minor",
    weight: float = 15.0,
    timestamp_sec: float = 0.0,
) -> dict:
    """Create a structured, explainable form-error record backed by real measurements."""
    return {
        "code": code,
        "title": title,
        "stage": stage,
        "body_part": body_part,
        "measured_label": measured_label,
        "measured_value": measured_value,
        "expected_range": expected_range,
        "correction": correction,
        "confidence": round(float(confidence), 3),
        "severity": severity,
        "weight": float(weight),
        "timestamp": int(timestamp_sec),
        "timestamp_sec": round(float(timestamp_sec), 2),
    }


def build_rep_record(
    rep_index: int,
    side: str,
    errors: list,
    rom_angle: float | None,
    confidence: float,
    timestamp: float,
    start_timestamp: float | None = None,
    completed: bool = True,
    measurements: dict | None = None,
    snapshot: str | None = None,
) -> dict:
    """Create a standardized per-repetition quality and evidence record."""
    deduped = []
    seen_codes = set()
    for err in errors:
        code = err.get("code") or err.get("label") or err.get("stage", "error")
        if code in seen_codes:
            continue
        seen_codes.add(code)
        deduped.append(
            {
                "code": code,
                "label": err.get("label") or err.get("stage") or code,
                "title": err.get("title") or (err.get("label") or err.get("stage") or code).title(),
                "body_part": err.get("body_part", "Full Body"),
                "measured_label": err.get("measured_label"),
                "measured_value": err.get("measured_value"),
                "expected_range": err.get("expected_range"),
                "correction": err.get("correction"),
                "confidence": round(float(err.get("confidence", confidence)), 3),
                "severity": err.get("severity", "minor"),
                "weight": float(err.get("weight", 15.0)),
                "timestamp": int(err.get("timestamp", int(timestamp))),
                "timestamp_sec": round(float(err.get("timestamp_sec", timestamp)), 2),
            }
        )

    if not completed:
        status = "incomplete"
        quality = 0.0
        severity = "minor"
    else:
        penalty = sum(e["weight"] for e in deduped)
        quality = round(max(0.0, min(100.0, 100.0 - penalty)), 1)
        if any(e["severity"] == "major" for e in deduped):
            severity = "major"
        elif deduped:
            severity = "minor"
        else:
            severity = "none"
        status = "clean" if len(deduped) == 0 else "imperfect"

    end_ts = round(float(timestamp), 2)
    start_ts = round(float(start_timestamp), 2) if start_timestamp is not None else end_ts
    return {
        "rep_index": int(rep_index),
        "side": side,
        "completed": bool(completed),
        "clean": bool(completed and len(deduped) == 0),
        "status": status,
        "errors": deduped,
        "severity": severity,
        "quality_score": quality,
        "rom_angle": round(float(rom_angle), 1) if rom_angle is not None else None,
        "confidence": round(float(confidence), 3),
        "start_timestamp": start_ts,
        "end_timestamp": end_ts,
        "timestamp": end_ts,
        "duration_sec": round(max(0.0, end_ts - start_ts), 2),
        "measurements": dict(measurements or {}),
        "snapshot": snapshot,
    }


def compute_rep_form_score(
    rep_records: list,
    detected_frames: int,
    active_frames: int,
    error_active_frames: int,
    total_frames: int = 0,
) -> int:
    """Compute a mathematically grounded [0, 100] form score without rewarding missing poses or idle frames."""
    completed = [r for r in (rep_records or []) if r.get("completed", True)]
    if detected_frames <= 0 or not completed:
        return 0
    if total_frames > 0 and (detected_frames / total_frames) < 0.25 and not completed:
        return 0
    avg_q = sum(float(r.get("quality_score", 0.0)) for r in completed) / len(completed)
    return max(0, min(100, int(round(avg_q))))


def compute_form_assessment(
    exercise_type: str,
    rep_records: list,
    detected_frames: int,
    active_frames: int,
    error_active_frames: int,
    avg_confidence: float,
    hold_sec: float = 0.0,
    correct_hold_sec: float = 0.0,
    total_frames: int = 0,
) -> dict:
    """
    Separate repetition completion, movement quality, and detection confidence
    into an explainable form assessment object.
    """
    det_conf_pct = round(max(0.0, min(100.0, float(avg_confidence) * 100.0)), 1) if detected_frames > 0 else 0.0

    if detected_frames <= 0:
        return {
            "form_score": 0,
            "insufficient_data": True,
            "status": "no_pose",
            "completed_reps": 0,
            "clean_reps": 0,
            "imperfect_reps": 0,
            "incomplete_reps": 0,
            "detection_confidence": 0.0,
            "penalty_breakdown": [],
            "summary": "No valid full-body pose detected yet.",
        }

    if exercise_type == "plank":
        if hold_sec < 1.0:
            return {
                "form_score": 0,
                "insufficient_data": True,
                "status": "insufficient_data",
                "completed_reps": 0,
                "clean_reps": 0,
                "imperfect_reps": 0,
                "incomplete_reps": 0,
                "detection_confidence": det_conf_pct,
                "hold_sec": round(hold_sec, 2),
                "correct_hold_sec": round(correct_hold_sec, 2),
                "penalty_breakdown": [],
                "summary": "Hold plank for at least 1.0s with full body visible to score alignment.",
            }
        score = max(0, min(100, int(round(100.0 * correct_hold_sec / max(1e-4, hold_sec)))))
        return {
            "form_score": score,
            "insufficient_data": False,
            "status": "evaluated",
            "completed_reps": 0,
            "clean_reps": 0,
            "imperfect_reps": 0,
            "incomplete_reps": 0,
            "detection_confidence": det_conf_pct,
            "hold_sec": round(hold_sec, 2),
            "correct_hold_sec": round(correct_hold_sec, 2),
            "penalty_breakdown": [],
            "summary": f"{correct_hold_sec:.1f}s aligned hold out of {hold_sec:.1f}s total hold.",
        }

    completed = [r for r in (rep_records or []) if r.get("completed", True)]
    incomplete = [r for r in (rep_records or []) if not r.get("completed", True)]
    clean = [r for r in completed if r.get("clean", False)]
    imperfect = [r for r in completed if not r.get("clean", False)]

    if not completed:
        summary = (
            f"{len(incomplete)} incomplete repetition(s) detected; complete a full cycle to score form."
            if incomplete
            else "Perform at least 1 full repetition to compute a form score."
        )
        return {
            "form_score": 0,
            "insufficient_data": True,
            "status": "insufficient_data",
            "completed_reps": 0,
            "clean_reps": 0,
            "imperfect_reps": 0,
            "incomplete_reps": len(incomplete),
            "detection_confidence": det_conf_pct,
            "penalty_breakdown": [],
            "summary": summary,
        }

    err_counts = {}
    for rep in completed:
        for e in rep.get("errors", []):
            code = e.get("code", "error")
            entry = err_counts.setdefault(
                code,
                {
                    "code": code,
                    "label": e.get("title") or e.get("label", code),
                    "count": 0,
                    "penalty_per_rep": float(e.get("weight", 15.0)),
                },
            )
            entry["count"] += 1

    avg_q = sum(float(r.get("quality_score", 0.0)) for r in completed) / len(completed)
    score = max(0, min(100, int(round(avg_q))))
    parts = [f"{len(completed)} completed", f"{len(clean)} clean"]
    if imperfect:
        parts.append(f"{len(imperfect)} imperfect")
    if incomplete:
        parts.append(f"{len(incomplete)} incomplete")

    return {
        "form_score": score,
        "insufficient_data": False,
        "status": "evaluated",
        "completed_reps": len(completed),
        "clean_reps": len(clean),
        "imperfect_reps": len(imperfect),
        "incomplete_reps": len(incomplete),
        "detection_confidence": det_conf_pct,
        "penalty_breakdown": list(err_counts.values()),
        "summary": " • ".join(parts) + f" • Confidence {det_conf_pct:.0f}%",
    }


def _is_dead_image_patch(image: np.ndarray, x_norm: float, y_norm: float, radius: int = 10) -> bool:
    """Return True ONLY when a local region around a landmark is a synthetic flat occlusion (blacked-out or saturated mask).

    Preserves dark clothing, low-light rooms, and uniform walls as long as pixel variance/mean are not a flat digital mask.
    """
    if image is None or image.size == 0:
        return False
    h, w = image.shape[:2]
    cx = int(round(x_norm * w))
    cy = int(round(y_norm * h))
    x0 = max(0, cx - radius)
    x1 = min(w, cx + radius)
    y0 = max(0, cy - radius)
    y1 = min(h, cy + radius)
    if x1 <= x0 or y1 <= y0:
        return True
    patch = image[y0:y1, x0:x1]
    ptp = int(patch.max()) - int(patch.min())
    std = float(patch.std())
    mean_val = float(patch.mean())
    return ptp <= 2 and std <= 0.6 and (mean_val <= 2.5 or mean_val >= 253.0)


def format_camera_guidance(missing_parts: list[str], exercise_type: str | None = None) -> str:
    """Build a concrete camera-positioning instruction from missing body parts."""
    if not missing_parts:
        return ""
    if "full body" in missing_parts:
        return "Step back 1.5–2.5m so your full body is clearly visible in frame."
    readable = [p.replace("_", " ") for p in missing_parts]
    if "geometry" in readable:
        return "Adjust camera framing so your posture and joints are unobstructed."
    joined = ", ".join(readable)
    if exercise_type == "plank":
        return f"Missing {joined} — position camera sideways to capture shoulder-to-ankle line."
    if exercise_type == "bicep_curl":
        return f"Missing {joined} — ensure active arm, shoulder, and torso are inside the frame."
    return f"Missing {joined} — step back or tilt camera to keep required joints in frame."


class LandmarkReliabilityTracker:
    """Per-session multi-signal landmark validator combining visibility, bounds, geometry, temporal consistency, and occlusion evidence."""

    def __init__(self):
        self._prev_coords = {}
        self._freeze_counts = {}

    def reset(self):
        self._prev_coords.clear()
        self._freeze_counts.clear()

    def _check_point(
        self,
        key: str,
        x_norm: float,
        y_norm: float,
        vis: float,
        image: np.ndarray,
        vis_thresh: float,
        margin: float,
        torso_moved: bool,
    ) -> tuple[bool, list[str]]:
        failures = []
        if vis < vis_thresh:
            failures.append("low_vis")
        if not (margin <= x_norm <= 1.0 - margin and margin <= y_norm <= 1.0 - margin):
            failures.append("out_of_bounds")
        elif _is_dead_image_patch(image, x_norm, y_norm):
            failures.append("occluded_patch")

        prev = self._prev_coords.get(key)
        if prev is not None:
            jump = math.hypot(x_norm - prev[0], y_norm - prev[1])
            if jump > 0.45:
                failures.append("temporal_jump")
            if torso_moved and jump < 1.5e-5:
                self._freeze_counts[key] = self._freeze_counts.get(key, 0) + 1
            else:
                self._freeze_counts[key] = 0
            if self._freeze_counts.get(key, 0) >= 6:
                failures.append("temporal_freeze")

        self._prev_coords[key] = (x_norm, y_norm)
        ok = len(failures) == 0
        return ok, failures

    def _torso_moved(self, anchor_points: list[tuple[str, float, float]]) -> bool:
        moved = False
        for key, x_norm, y_norm in anchor_points:
            prev = self._prev_coords.get(f"_anchor_{key}")
            if prev is not None and math.hypot(x_norm - prev[0], y_norm - prev[1]) > 0.008:
                moved = True
            self._prev_coords[f"_anchor_{key}"] = (x_norm, y_norm)
        return moved

    def check_mediapipe(
        self,
        mp_results,
        image: np.ndarray,
        required_groups: dict,
        vis_thresh: float = 0.50,
        margin: float = 0.012,
        check_segments: list[tuple[str, str]] | None = None,
        upright_pairs: list[tuple[str, str]] | None = None,
    ) -> dict:
        """
        Evaluate MediaPipe landmark groups with multi-signal reliability.
        required_groups maps group_name -> {"landmarks": [...], "min_valid": int}
        """
        if not mp_results or not mp_results.pose_landmarks:
            return {
                "valid": False,
                "missing_parts": ["full body"],
                "group_valid": {},
                "point_status": {},
                "confidence": 0.0,
                "reason": "No person detected in frame",
            }

        lm = mp_results.pose_landmarks.landmark
        anchors = []
        for anchor_name in ("LEFT_SHOULDER", "RIGHT_SHOULDER", "LEFT_HIP", "RIGHT_HIP"):
            pt = lm[mp_pose.PoseLandmark[anchor_name].value]
            anchors.append((anchor_name, pt.x, pt.y))
        torso_moved = self._torso_moved(anchors)

        ls = lm[mp_pose.PoseLandmark.LEFT_SHOULDER.value]
        rs = lm[mp_pose.PoseLandmark.RIGHT_SHOULDER.value]
        lh = lm[mp_pose.PoseLandmark.LEFT_HIP.value]
        rh = lm[mp_pose.PoseLandmark.RIGHT_HIP.value]
        mid_sh = ((ls.x + rs.x) * 0.5, (ls.y + rs.y) * 0.5)
        mid_hp = ((lh.x + rh.x) * 0.5, (lh.y + rh.y) * 0.5)
        torso_len = math.hypot(mid_sh[0] - mid_hp[0], mid_sh[1] - mid_hp[1])

        point_status = {}
        group_valid = {}
        missing_parts = []
        vis_values = []

        for group_name, spec in required_groups.items():
            lm_names = spec["landmarks"]
            min_valid = spec.get("min_valid", len(lm_names))
            ok_cnt = 0
            for name in lm_names:
                if name not in point_status:
                    p = lm[mp_pose.PoseLandmark[name].value]
                    ok, _ = self._check_point(
                        key=f"mp_{name}",
                        x_norm=p.x,
                        y_norm=p.y,
                        vis=p.visibility,
                        image=image,
                        vis_thresh=vis_thresh,
                        margin=margin,
                        torso_moved=torso_moved,
                    )
                    point_status[name] = ok
                    if ok:
                        vis_values.append(float(p.visibility))
                if point_status[name]:
                    ok_cnt += 1

            is_g_ok = ok_cnt >= min_valid
            group_valid[group_name] = is_g_ok
            if not is_g_ok and not spec.get("optional", False):
                missing_parts.append(group_name)

        geom_failed = []
        if check_segments and torso_len > 0.05:
            for a_name, b_name in check_segments:
                if point_status.get(a_name) and point_status.get(b_name):
                    pa = lm[mp_pose.PoseLandmark[a_name].value]
                    pb = lm[mp_pose.PoseLandmark[b_name].value]
                    seg_len = math.hypot(pa.x - pb.x, pa.y - pb.y)
                    if seg_len < 0.025 or seg_len > max(0.85, 2.8 * torso_len):
                        geom_failed.append(f"{a_name}-{b_name}")

        if upright_pairs:
            for upper_name, lower_name in upright_pairs:
                if point_status.get(upper_name) and point_status.get(lower_name):
                    pu = lm[mp_pose.PoseLandmark[upper_name].value]
                    pl = lm[mp_pose.PoseLandmark[lower_name].value]
                    if pl.y < pu.y - 0.08:
                        geom_failed.append(f"inverted_{lower_name}")

        if geom_failed:
            missing_parts.append("geometry")

        valid = len(missing_parts) == 0
        if not vis_values:
            vis_values = [float(lm[mp_pose.PoseLandmark[n].value].visibility) for n in point_status]
        conf = sum(vis_values) / len(vis_values) if vis_values else 0.0
        reason = None if valid else format_camera_guidance(missing_parts)
        return {
            "valid": valid,
            "missing_parts": missing_parts,
            "group_valid": group_valid,
            "point_status": point_status,
            "confidence": round(conf, 3),
            "reason": reason,
        }

    def check_coco17_indices(
        self,
        kps: np.ndarray,
        scs: np.ndarray,
        image: np.ndarray,
        indices: list[int],
        score_thresh: float = 0.35,
        margin: float = 0.012,
    ) -> tuple[bool, float]:
        """Validate a set of COCO-17 keypoints in pixel coordinates using confidence, bounds, image, and temporal checks."""
        if image is None or image.size == 0 or kps is None or len(kps) < 17:
            return False, 0.0
        h, w = image.shape[:2]
        anchors = []
        for idx in (5, 6, 11, 12):
            if scs[idx] > 0.25:
                anchors.append((f"c{idx}", float(kps[idx][0]) / w, float(kps[idx][1]) / h))
        torso_moved = self._torso_moved(anchors)

        confs = []
        for idx in indices:
            x_norm = float(kps[idx][0]) / max(1, w)
            y_norm = float(kps[idx][1]) / max(1, h)
            sc = float(scs[idx])
            ok, _ = self._check_point(
                key=f"rtm_{idx}",
                x_norm=x_norm,
                y_norm=y_norm,
                vis=sc,
                image=image,
                vis_thresh=score_thresh,
                margin=margin,
                torso_moved=torso_moved,
            )
            if not ok:
                return False, sc
            confs.append(sc)
        return True, (sum(confs) / len(confs) if confs else 0.0)
