from contextlib import asynccontextmanager
from datetime import datetime
import os
from pathlib import Path
import tempfile

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from engine.coach_engine import CoachEngine
from engine.detectors.utils import BACKEND_DIR, DEMO_DIR, MEDIA_DIR, STATIC_DIR
from engine.hybrid_processor import HybridProcessor
from engine.workout_tracker import WorkoutTracker

processor = HybridProcessor()
tracker = WorkoutTracker()
coach_engine = CoachEngine(processor=processor, tracker=tracker)

FRONTEND_DIST_DIR = BACKEND_DIR.parent / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI):
    print("Preloading FitFusion-AI Hybrid Pose Engines (RTMPose ONNX + MediaPipe ML)...")
    processor.preload()
    print("FitFusion-AI engines ready.")
    yield
    processor.stop_local_camera()


app = FastAPI(title="FitFusion AI", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class RecordRequest(BaseModel):
    exercise: str
    count: int
    errors: int = 0
    source: str = "realtime"


class GoalRequest(BaseModel):
    exercise: str
    count: int


class WeeklyGoalRequest(BaseModel):
    count: int


class CoachChatRequest(BaseModel):
    message: str
    mode: str = "Power"
    history: list = []
    client_context: dict = {}


class CoachSuggestionsRequest(BaseModel):
    mode: str = "Power"
    client_context: dict = {}


class CustomExerciseRequest(BaseModel):
    id: str
    name: str
    down_angle: int
    up_angle: int
    keypoints: dict
    is_leg_exercise: bool = False


@app.get("/api/health")
def health():
    return processor.get_health_info()


@app.get("/api/exercises")
def list_exercises():
    return {"exercises": processor.get_catalog()}


@app.post("/api/exercises")
def create_custom_exercise(payload: CustomExerciseRequest):
    try:
        catalog = processor.add_custom_exercise(payload.id, payload.model_dump())
        return {"exercises": catalog}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/realtime/frame")
async def realtime_frame(
    type: str = Query(...),
    session_id: str = Query("default"),
    engine: str = Query("auto"),
    frame: UploadFile = File(...),
):
    try:
        raw = await frame.read()
        result = processor.process_realtime_frame(
            frame_bytes=raw,
            exercise_type=type,
            session_id=session_id,
            engine_mode=engine,
        )
        return JSONResponse(result)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/realtime/reset")
def realtime_reset(
    type: str = Query("squat"),
    session_id: str = Query("default"),
    engine: str = Query("auto"),
):
    return processor.reset_session(session_id=session_id, exercise_type=type, engine_mode=engine)


@app.post("/api/realtime/close")
def realtime_close(session_id: str = Query("default")):
    return processor.close_session(session_id=session_id)


@app.get("/api/realtime/status")
def realtime_status(
    type: str = Query("squat"),
    session_id: str = Query("default"),
    engine: str = Query("auto"),
):
    return processor.get_status(session_id=session_id, exercise_type=type, engine_mode=engine)


@app.get("/api/realtime/local-camera")
def realtime_local_camera(
    type: str = Query("squat"),
    session_id: str = Query("local"),
    engine: str = Query("auto"),
):
    return StreamingResponse(
        processor.generate_local_camera_frames(
            exercise_type=type, session_id=session_id, engine_mode=engine
        ),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
    )


@app.post("/api/realtime/stop-local-camera")
def realtime_stop_local_camera():
    processor.stop_local_camera()
    return {"stopped": True}


@app.post("/api/video/upload")
async def upload_video(
    type: str = Query(...),
    engine: str = Query("auto"),
    file: UploadFile = File(...),
):
    temp_path = None
    try:
        _, ext = os.path.splitext(file.filename or "video.mp4")
        with tempfile.NamedTemporaryFile(delete=False, suffix=ext or ".mp4") as tmp:
            content = await file.read()
            tmp.write(content)
            temp_path = tmp.name

        stamp = datetime.now().strftime("%Y%m%d%H%M%S%f")
        out_name = f"fitfusion_{type}_{stamp}.mp4"
        result = processor.analyze_video_file(
            video_path=temp_path,
            video_name_to_save=out_name,
            exercise_type=type,
            engine_mode=engine,
        )
        return JSONResponse(result)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
    finally:
        if temp_path and os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass


@app.post("/api/video/analyze-demo")
def analyze_demo(
    demo_name: str = Query(...),
    type: str = Query(...),
    engine: str = Query("auto"),
):
    safe_name = os.path.basename(demo_name)
    demo_path = DEMO_DIR / safe_name
    if not demo_path.exists():
        raise HTTPException(status_code=404, detail=f"Demo video not found: {safe_name}")

    stamp = datetime.now().strftime("%Y%m%d%H%M%S%f")
    out_name = f"fitfusion_{type}_{stamp}.mp4"
    result = processor.analyze_video_file(
        video_path=str(demo_path),
        video_name_to_save=out_name,
        exercise_type=type,
        engine_mode=engine,
    )
    return JSONResponse(result)


@app.get("/api/video/stream")
def stream_video(video_name: str = Query(...)):
    safe_name = os.path.basename(video_name)
    target = MEDIA_DIR / safe_name
    if not target.exists():
        raise HTTPException(status_code=404, detail="Video not found")
    return FileResponse(str(target), media_type="video/mp4")


@app.get("/api/stats")
def get_stats(year: int = Query(None), month: int = Query(None)):
    return tracker.get_dashboard(year=year, month=month)


@app.post("/api/stats/record")
def add_record(req: RecordRequest):
    if req.count <= 0:
        raise HTTPException(status_code=400, detail="Count must be greater than 0")
    return tracker.add_workout_record(
        exercise_type=req.exercise,
        count=req.count,
        errors_count=req.errors,
        source=req.source,
    )


@app.post("/api/stats/goal")
def update_goal(req: GoalRequest):
    return {"goals": tracker.update_goal(req.exercise, req.count)}


@app.post("/api/stats/weekly-goal")
def update_weekly_goal(req: WeeklyGoalRequest):
    return {"goals": tracker.update_weekly_goal(req.count)}


@app.get("/api/coach/status")
def coach_status():
    return coach_engine.get_provider_status()


@app.post("/api/coach/proactive")
def coach_proactive(req: CoachSuggestionsRequest):
    return coach_engine.generate_proactive_brief(
        mode=req.mode,
        client_context=req.client_context,
    )


@app.post("/api/coach/chat")
def coach_chat(req: CoachChatRequest):
    return coach_engine.generate_response(
        message=req.message,
        mode=req.mode,
        history=req.history,
        client_context=req.client_context,
    )


@app.post("/api/coach/suggestions")
def coach_suggestions(req: CoachSuggestionsRequest):
    return {
        "suggestions": coach_engine.get_contextual_suggestions(
            mode=req.mode,
            client_context=req.client_context,
        )
    }


# Serve built Vue SPA if present
if (FRONTEND_DIST_DIR / "assets").exists():
    app.mount(
        "/assets",
        StaticFiles(directory=str(FRONTEND_DIST_DIR / "assets")),
        name="frontend_assets",
    )


@app.get("/{full_path:path}")
def serve_spa(full_path: str):
    if full_path.startswith("api/") or full_path.startswith("static/"):
        raise HTTPException(status_code=404, detail="Not found")
    index_file = FRONTEND_DIST_DIR / "index.html"
    if index_file.exists():
        return FileResponse(str(index_file))
    return HTMLResponse(
        "<h2>FitFusion-AI Backend Running</h2><p>Build the frontend in frontend/ to serve the UI.</p>"
    )
