import math
import os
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
    p1 = np.array(point1)
    p2 = np.array(point2)
    p3 = np.array(point3)

    angle_in_rad = np.arctan2(p3[1] - p2[1], p3[0] - p2[0]) - np.arctan2(
        p1[1] - p2[1], p1[0] - p2[0]
    )
    angle_in_deg = np.abs(angle_in_rad * 180.0 / np.pi)
    return angle_in_deg if angle_in_deg <= 180 else 360 - angle_in_deg


def calculate_distance(point_x: list, point_y: list) -> float:
    """Calculate Euclidean distance between 2 points."""
    x1, y1 = point_x
    x2, y2 = point_y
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
