import { useEffect, useRef } from 'react';

export default function PoseViewport({
  videoRef,
  canvasRef,
  cameraActive,
  cameraStarting = false,
  cameraStream = null,
  inferenceUnavailable = false,
  activeMode,
  cameraSource,
  setCameraSource,
  engineMode,
  setEngineMode,
  currentExercise,
  annotatedFrame,
  localStreamUrl,
  onStreamError,
  onToggleCamera,
  poseDetected,
  hasBackendFrame,
  viewportError,
  flags,
  onToggleFlag,
  stats,
  retainedError = null,
  isPresentation = false,
}) {
  const overlayCanvasRef = useRef(null);

  const showLocalImg =
    cameraActive && activeMode === 'local' && Boolean(localStreamUrl);
  // The native webcam preview never depends on inference response state.
  const showLiveVideo = cameraActive && activeMode === 'browser';

  const isUnsupported = currentExercise && currentExercise.supported === false;
  const guidance = currentExercise?.camera_guidance;
  const missingList = Array.isArray(stats?.missing_parts) ? stats.missing_parts : [];
  const activeErrs = Array.isArray(stats?.active_errors) ? stats.active_errors : [];
  const primaryError = activeErrs[0] || retainedError;
  const liveGuidanceText =
    stats?.camera_guidance ||
    (missingList.length > 0
      ? `Missing ${missingList.join(', ')} — step back to fit required joints.`
      : 'Ensure full-body head-to-toe visibility');

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !cameraStream || !cameraActive || activeMode !== 'browser') return;
    if (video.srcObject !== cameraStream) video.srcObject = cameraStream;
    video.play().catch(() => {});
  }, [cameraStream, cameraActive, activeMode, videoRef]);

  const trackingLabel = inferenceUnavailable
    ? 'TRACKING UNAVAILABLE'
    : !hasBackendFrame
      ? 'CAMERA READY'
      : poseDetected && !stats?.pose_incomplete
        ? 'TRACKING BODY'
        : 'DETECTING BODY';

  // Draw lightweight 60fps skeleton overlay directly over the native <video> element
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Backend landmarks are normalized against the captured frame. Keep the
    // overlay's intrinsic aspect ratio identical to that same camera frame.
    const video = videoRef.current;
    const capture = canvasRef.current;
    const sourceWidth = video?.videoWidth || capture?.width || 640;
    const sourceHeight = video?.videoHeight || capture?.height || 480;
    const overlayWidth = Math.min(sourceWidth, 960);
    const overlayHeight = Math.max(1, Math.round(sourceHeight * overlayWidth / sourceWidth));
    if (canvas.width !== overlayWidth || canvas.height !== overlayHeight) {
      canvas.width = overlayWidth;
      canvas.height = overlayHeight;
    }

    const skel = stats?.skeleton;
    if (!cameraActive || activeMode !== 'browser' || !flags?.skeleton || !skel?.points?.length) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const pts = skel.points;
    const edges = skel.edges || [];
    const hasErr = Boolean(stats?.has_error);
    const strokeCol = hasErr ? '#FF6A1A' : '#38D6B2';
    const jointCol = hasErr ? '#FFB380' : '#FFFFFF';

    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.strokeStyle = strokeCol;

    for (const [i, j] of edges) {
      const p1 = pts[i];
      const p2 = pts[j];
      if (!p1 || !p2) continue;
      if ((p1[2] ?? 1) < 0.35 || (p2[2] ?? 1) < 0.35) continue;
      ctx.beginPath();
      ctx.moveTo(p1[0] * w, p1[1] * h);
      ctx.lineTo(p2[0] * w, p2[1] * h);
      ctx.stroke();
    }

    for (let idx = 0; idx < pts.length; idx += 1) {
      const pt = pts[idx];
      if (!pt || (pt[2] ?? 1) < 0.35) continue;
      ctx.beginPath();
      ctx.arc(pt[0] * w, pt[1] * h, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = jointCol;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = strokeCol;
      ctx.stroke();
    }
  }, [cameraActive, activeMode, flags?.skeleton, stats?.skeleton, stats?.has_error, videoRef, canvasRef]);

  return (
    <div
      className={`glass-card-main rounded-[22px] p-2.5 flex flex-col gap-2 ${
        isPresentation ? 'flex-1 min-h-0 h-full' : ''
      }`}
    >
      <div className={`pose-viewport ${isPresentation ? 'flex-1 min-h-0' : ''}`}>
        {/* Smooth native 30-60fps browser webcam preview (always visible during Browser Cam) */}
        <video
          ref={videoRef}
          id="pose-webcam-video"
          autoPlay
          playsInline
          muted
          className={`${showLiveVideo ? 'z-10 ' : 'opacity-0 pointer-events-none '}${
            flags.mirror ? 'mirrored' : ''
          }`}
        />

        {/* Transparent 60fps skeleton overlay canvas (drawn from backend landmarks) */}
        <canvas
          ref={overlayCanvasRef}
          id="pose-overlay-canvas"
          width={640}
          height={480}
          className={`absolute inset-0 w-full h-full object-contain pointer-events-none z-20 ${
            flags.mirror ? 'mirrored ' : ''
          }${showLiveVideo && flags?.skeleton ? '' : 'hidden'}`}
        />

        {cameraActive && activeMode === 'browser' && (
          <div className="absolute left-2.5 top-2.5 z-30 flex flex-wrap items-center gap-1.5 pointer-events-none">
            <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold tracking-wide backdrop-blur-md border ${poseDetected && !stats?.pose_incomplete ? 'bg-emerald-950/85 border-emerald-400/50 text-emerald-200' : 'bg-amber-950/85 border-amber-400/50 text-amber-200'}`}>
              {inferenceUnavailable ? '● TRACKING UNAVAILABLE' : `● ${trackingLabel}`}
            </span>
            {hasBackendFrame && <span className="px-2.5 py-1 rounded-full bg-[#0B1622]/85 border border-white/20 text-[10px] font-bold text-white backdrop-blur-md">
              {currentExercise?.name || 'Exercise'} · {typeof stats?.counter === 'object' ? (Number(stats.counter.left_counter || 0) + Number(stats.counter.right_counter || 0)) : Number(stats?.total_reps || 0)} reps
            </span>}
            {stats?.diagnostics?.inference_latency_ms != null && <span className="px-2.5 py-1 rounded-full bg-[#0B1622]/85 border border-white/20 text-[10px] font-semibold text-white/85 backdrop-blur-md">{Math.round(1000 / Math.max(1, stats.diagnostics.inference_latency_ms))} AI fps</span>}
          </div>
        )}

        {/* Offscreen frame-capture canvas (used only for JPEG capture) */}
        <canvas
          ref={canvasRef}
          id="pose-skeleton-canvas"
          width={480}
          height={360}
          className="opacity-0 pointer-events-none"
        />

        {/* Real MJPEG stream (PC Stream) */}
        {showLocalImg && (
          <img
            src={localStreamUrl}
            alt="Backend PC camera MJPEG stream"
            onError={onStreamError}
            className="z-20"
          />
        )}

        {/* Live Stage & Active/Retained Form Correction Overlay on Camera */}
        {cameraActive && hasBackendFrame && poseDetected && (
          <div className="absolute top-2.5 right-2.5 z-30 flex flex-col items-end gap-1 pointer-events-none max-w-[75%]">
            <span className="px-2.5 py-0.5 rounded-full bg-[#0B1622]/85 border border-white/20 text-[10px] font-extrabold text-white tracking-wider uppercase backdrop-blur-md">
              {stats?.stage || 'TRACKING'}
            </span>
            {primaryError && (
              <div className="px-2.5 py-1 rounded-xl bg-[#0B1622]/90 border border-[#FF6A1A] text-right shadow-lg backdrop-blur-md">
                <p className="text-[10px] font-extrabold text-[#FF6A1A]">
                  ⚠ {primaryError.title || primaryError.stage}
                  {primaryError.body_part ? ` · ${primaryError.body_part}` : ''}
                </p>
                {primaryError.correction && (
                  <p className="text-[9.5px] text-white/90 leading-tight mt-0.5">
                    {primaryError.correction}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Idle Placeholder with Adaptive Camera Guidance when Camera is off */}
        {!cameraActive && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center text-center p-4 bg-[#060d14]/90">
            <div className="w-11 h-11 rounded-full glass-subcard flex items-center justify-center text-lg mb-2">
              🎥
            </div>
            <p className="text-[12px] font-bold text-white">
              {cameraStarting ? 'Connecting to camera…' : isUnsupported
                ? 'Exercise config invalid or unsupported'
                : currentExercise
                ? `Ready: ${currentExercise.name}`
                : 'Waiting for backend exercise catalog...'}
            </p>
            <p className="text-[10.5px] text-white/70 mt-1 max-w-[320px]">
              {guidance?.tip ||
                currentExercise?.description ||
                'Stand 1.5–2.5m from camera for full-body head-to-toe detection.'}
            </p>
            {guidance && (
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 max-w-[340px]">
                <span className="px-2 py-0.5 rounded-full bg-[#FF6A1A]/20 border border-[#FF6A1A]/45 text-[9.5px] font-semibold text-[#FF6A1A]">
                  {guidance.preferred_view}
                </span>
                {(guidance.required_parts || []).map((part) => (
                  <span
                    key={part}
                    className="px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-[9.5px] text-white/80"
                  >
                    {part}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Real pose_detected === false / Incomplete Body Warning Overlay */}
        {cameraActive && hasBackendFrame && (!poseDetected || stats?.pose_incomplete) && (
          <div
            id="pose-not-detected-banner"
            className="absolute inset-x-2.5 bottom-2.5 z-30 rounded-xl bg-[#0B1622]/92 border border-[#FF6A1A]/75 px-3 py-2 flex items-center gap-2.5 text-left backdrop-blur-md"
          >
            <span className="text-base">🧍</span>
            <div className="min-w-0">
              <p className="text-[10.5px] font-extrabold text-[#FF6A1A]">
                {missingList.length > 0
                  ? `Body incomplete: ${missingList.join(', ')}`
                  : 'Step back — body not in frame'}
              </p>
              <p className="text-[9.5px] text-white/80 truncate">{liveGuidanceText}</p>
            </div>
          </div>
        )}
      </div>

      {/* Real Error Banner (Camera permission denied / Backend disconnected / Stream failure) */}
      {viewportError && (
        <div
          id="pose-error-banner"
          className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/50 text-[10px] font-semibold text-rose-200 flex items-center justify-between gap-2"
        >
          <span>⚠ {viewportError}</span>
        </div>
      )}

      {/* Camera, Engine & Audio/Voice Controls */}
      <div className="flex flex-wrap items-center justify-between gap-1">
        <div className="flex items-center gap-1 flex-wrap">
          <button
            id="pose-cam-toggle"
            type="button"
            disabled={isUnsupported || cameraStarting}
            onClick={onToggleCamera}
            className={
              cameraActive
                ? 'px-2.5 py-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold'
                : 'px-2.5 py-1 rounded-full bg-[#FF6A1A] text-white text-[10px] font-extrabold disabled:opacity-45'
            }
          >
            {cameraActive ? '⏹ Stop Cam' : cameraStarting ? 'Connecting…' : '▶ Start Cam'}
          </button>

          <select
            id="pose-cam-source"
            value={cameraSource}
            disabled={cameraActive}
            onChange={(e) => setCameraSource(e.target.value)}
            className="px-2 py-1 rounded-full glass-btn text-[9.5px] font-semibold text-white bg-[#0B1622] focus:outline-none disabled:opacity-60"
          >
            <option value="browser" className="bg-[#0B1622]">
              Browser Cam
            </option>
            <option value="pc_stream" className="bg-[#0B1622]">
              PC Stream
            </option>
          </select>

          <select
            id="pose-engine-select"
            value={engineMode}
            disabled={cameraActive}
            onChange={(e) => setEngineMode(e.target.value)}
            className="px-2 py-1 rounded-full glass-btn text-[9.5px] font-semibold text-white bg-[#0B1622] focus:outline-none disabled:opacity-60"
          >
            <option value="auto" className="bg-[#0B1622]">
              Auto AI
            </option>
            <option
              value="hybrid"
              disabled={!currentExercise?.has_form_correction}
              className="bg-[#0B1622]"
            >
              Form Coach
            </option>
            <option
              value="rtmpose"
              disabled={!currentExercise?.supports_rtmpose}
              className="bg-[#0B1622]"
            >
              RTMPose
            </option>
          </select>
        </div>

        <div className="flex items-center gap-1">
          <button
            id="toggle-mirror-btn"
            type="button"
            onClick={() => onToggleFlag('mirror')}
            className={
              flags.mirror
                ? 'px-2 py-1 rounded-full bg-white/18 text-white text-[9.5px] font-bold'
                : 'px-2 py-1 rounded-full bg-white/5 text-white/40 text-[9.5px] font-bold'
            }
          >
            Mirror
          </button>
          <button
            id="toggle-audio-btn"
            type="button"
            onClick={() => onToggleFlag('audio')}
            className={
              flags.audio
                ? 'px-2 py-1 rounded-full bg-white/18 text-white text-[9.5px] font-bold'
                : 'px-2 py-1 rounded-full bg-white/5 text-white/40 text-[9.5px] font-bold'
            }
          >
            🔊
          </button>
          <button
            id="toggle-voice-btn"
            type="button"
            onClick={() => onToggleFlag('voice')}
            className={
              flags.voice
                ? 'px-2 py-1 rounded-full bg-white/18 text-white text-[9.5px] font-bold'
                : 'px-2 py-1 rounded-full bg-white/5 text-white/40 text-[9.5px] font-bold'
            }
          >
            🗣️
          </button>
        </div>
      </div>
    </div>
  );
}
