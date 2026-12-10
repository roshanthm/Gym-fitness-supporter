from contextlib import asynccontextmanager
from datetime import datetime
import json
import logging
import os
from pathlib import Path
import tempfile
import threading
import time

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from engine.coach_engine import CoachEngine
from engine.detectors.utils import BACKEND_DIR, DEMO_DIR, MEDIA_DIR, STATIC_DIR
from engine.hybrid_processor import HybridProcessor
from engine.training_history import TrainingHistoryStore
from engine.workout_tracker import WorkoutTracker

logger = logging.getLogger(__name__)

processor = HybridProcessor()
tracker = WorkoutTracker()
training_history = TrainingHistoryStore()
coach_engine = CoachEngine(processor=processor, tracker=tracker, training_history=training_history)

_AXION_DIST = BACKEND_DIR.parent.parent / "axion-app" / "dist"
FRONTEND_DIST_DIR = _AXION_DIST if _AXION_DIST.exists() else (BACKEND_DIR.parent / "frontend" / "dist")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # On memory-constrained hosts like Render (512 MB), lazy-load only the requested engine
    if not os.environ.get("RENDER"):
        def _bg_preload():
            try:
                print("Preloading FitFusion-AI Hybrid Pose Engines (RTMPose ONNX + MediaPipe ML)...")
                processor.preload()
                print("FitFusion-AI engines ready.")
            except Exception as err:
                print(f"Background preload warning: {err}")

        threading.Thread(target=_bg_preload, daemon=True).start()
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
    include_frame: bool = Query(True),
    frame: UploadFile = File(...),
):
    request_start = time.perf_counter()
    try:
        raw = await frame.read()
        result = processor.process_realtime_frame(
            frame_bytes=raw,
            exercise_type=type,
            session_id=session_id,
            engine_mode=engine,
            include_frame=include_frame,
        )
        serialization_start = time.perf_counter()
        response = JSONResponse(result)
        serialization_ms = (time.perf_counter() - serialization_start) * 1000
        logger.info("Pose AI realtime request complete: type=%s session=%s bytes=%s response_serialization_ms=%.1f total_request_ms=%.1f",
                    type, session_id, len(raw), serialization_ms, (time.perf_counter() - request_start) * 1000)
        return response
    except Exception as e:
        logger.exception("Pose AI realtime request failed: type=%s session=%s total_request_ms=%.1f",
                         type, session_id, (time.perf_counter() - request_start) * 1000)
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
    request_start = time.perf_counter()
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
        try:
            training_history.record_video_analysis(
                result,
                video_source=file.filename or out_name,
                analysis_ref=out_name,
            )
        except Exception:
            pass
        response = JSONResponse(result)
        logger.info("Pose AI upload request complete: type=%s engine=%s bytes=%s total_request_ms=%.1f",
                    type, engine, os.path.getsize(temp_path), (time.perf_counter() - request_start) * 1000)
        return response
    except Exception as e:
        logger.exception("Pose AI upload request failed: type=%s engine=%s total_request_ms=%.1f",
                         type, engine, (time.perf_counter() - request_start) * 1000)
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
    request_start = time.perf_counter()
    safe_name = os.path.basename(demo_name)
    demo_path = DEMO_DIR / safe_name
    if not demo_path.exists():
        raise HTTPException(status_code=404, detail=f"Demo video not found: {safe_name}")

    stamp = datetime.now().strftime("%Y%m%d%H%M%S%f")
    out_name = f"fitfusion_{type}_{stamp}.mp4"
    try:
        result = processor.analyze_video_file(
            video_path=str(demo_path),
            video_name_to_save=out_name,
            exercise_type=type,
            engine_mode=engine,
        )
    except Exception:
        logger.exception("Pose AI demo request failed: demo=%s type=%s engine=%s total_request_ms=%.1f",
                         safe_name, type, engine, (time.perf_counter() - request_start) * 1000)
        raise
    try:
        training_history.record_video_analysis(
            result,
            video_source=safe_name,
            analysis_ref=out_name,
        )
    except Exception:
        pass
    response = JSONResponse(result)
    logger.info("Pose AI demo request complete: demo=%s type=%s engine=%s total_request_ms=%.1f",
                safe_name, type, engine, (time.perf_counter() - request_start) * 1000)
    return response


@app.get("/api/video/demo-download")
def download_demo(demo_name: str = Query(...)):
    safe_name = os.path.basename(demo_name.replace("\\", "/"))
    allowed_demos = {"squat_demo.mp4", "bc_demo.mp4", "lunge_demo.mp4", "plank_demo.mp4"}
    if safe_name not in allowed_demos:
        raise HTTPException(status_code=404, detail="Demo video not found")

    demo_path = DEMO_DIR / safe_name
    if not demo_path.is_file():
        raise HTTPException(status_code=404, detail="Demo video not found")
    return FileResponse(
        str(demo_path),
        media_type="video/mp4",
        filename=safe_name,
    )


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


@app.post("/api/coach/chat/stream")
def coach_chat_stream(req: CoachChatRequest):
    def event_generator():
        for evt in coach_engine.stream_response(
            message=req.message,
            history=req.history,
            client_context=req.client_context,
        ):
            yield f"data: {json.dumps(evt, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/coach/suggestions")
def coach_suggestions(req: CoachSuggestionsRequest):
    return {
        "suggestions": coach_engine.get_contextual_suggestions(
            mode=req.mode,
            client_context=req.client_context,
        )
    }


@app.post("/api/coach/mode-summary")
def coach_mode_summary(req: CoachSuggestionsRequest):
    return coach_engine.get_mode_intelligence(
        mode=req.mode,
        client_context=req.client_context,
    )


@app.get("/api/history/sessions")
def list_history_sessions(
    exercise: str = Query(None),
    source_type: str = Query(None),
    limit: int = Query(100),
):
    return {
        "sessions": training_history.list_sessions(
            exercise=exercise,
            source_type=source_type,
            limit=limit,
        ),
        "recurring_errors": training_history.get_recurring_errors(exercise=exercise),
        "comparison": training_history.compare_sessions(
            exercise=exercise,
            source_type=source_type,
        ),
    }


@app.post("/api/history/sessions")
def save_history_session(payload: dict):
    try:
        record, created = training_history.save_session(payload)
        return {"session": record, "created": created}
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err))


@app.get("/api/history/compare")
def compare_history_sessions(
    exercise: str = Query(None),
    source_type: str = Query(None),
):
    return training_history.compare_sessions(
        exercise=exercise,
        source_type=source_type,
    )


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
    if full_path:
        candidate = (FRONTEND_DIST_DIR / full_path).resolve()
        try:
            candidate.relative_to(FRONTEND_DIST_DIR.resolve())
            if candidate.is_file():
                return FileResponse(str(candidate))
        except ValueError:
            pass
    index_file = FRONTEND_DIST_DIR / "index.html"
    if index_file.exists():
        return FileResponse(str(index_file))
    return HTMLResponse(
        "<h2>FitFusion-AI Backend Running</h2><p>Build axion-app (npm --prefix axion-app run build) to serve the UI.</p>"
    )
