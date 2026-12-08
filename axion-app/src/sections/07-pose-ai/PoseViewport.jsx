export default function PoseViewport({
  videoRef,
  canvasRef,
  cameraActive,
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
}) {
  const showAnnotatedImg =
    cameraActive && activeMode === 'browser' && Boolean(annotatedFrame);
  const showLocalImg =
    cameraActive && activeMode === 'local' && Boolean(localStreamUrl);
  const showRawPreview =
    cameraActive && activeMode === 'browser' && !annotatedFrame;

  const isUnsupported = currentExercise && currentExercise.supported === false;

  return (
    <div className="glass-card-main rounded-[22px] p-2.5 space-y-2">
      <div className="pose-viewport">
        {/* Raw browser webcam element (used as capture source; visible only until first annotated frame arrives) */}
        <video
          ref={videoRef}
          id="pose-webcam-video"
          autoPlay
          playsInline
          muted
          className={`${showRawPreview ? 'z-10 ' : 'opacity-0 pointer-events-none '}${
            flags.mirror ? 'mirrored' : ''
          }`}
        />

        {/* Offscreen frame-capture canvas (kept inside layered container, never pushed out of viewport) */}
        <canvas
          ref={canvasRef}
          id="pose-skeleton-canvas"
          width={640}
          height={480}
          className="opacity-0 pointer-events-none"
        />

        {/* Real backend-annotated frame (Browser Cam) */}
        {showAnnotatedImg && (
          <img
            src={annotatedFrame}
            alt="Backend AI pose analysis stream"
            className="z-20"
          />
        )}

        {/* Real MJPEG stream (PC Stream) */}
        {showLocalImg && (
          <img
            src={localStreamUrl}
            alt="Backend PC camera MJPEG stream"
            onError={onStreamError}
            className="z-20"
          />
        )}

        {/* Idle Placeholder when Camera is off */}
        {!cameraActive && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center text-center p-4 bg-[#060d14]/90">
            <div className="w-11 h-11 rounded-full glass-subcard flex items-center justify-center text-lg mb-2">
              🎥
            </div>
            <p className="text-[11.5px] font-bold text-white">
              {isUnsupported
                ? 'Exercise config invalid or unsupported'
                : currentExercise
                ? `Ready: ${currentExercise.name}`
                : 'Waiting for backend exercise catalog...'}
            </p>
            <p className="text-[10px] text-white/65 mt-1 max-w-[240px]">
              {currentExercise?.description ||
                'Stand 1.5–2.5m from camera for full-body head-to-toe detection.'}
            </p>
          </div>
        )}

        {/* Real pose_detected === false Warning Overlay */}
        {cameraActive && hasBackendFrame && !poseDetected && (
          <div
            id="pose-not-detected-banner"
            className="absolute inset-x-2 bottom-2 z-30 rounded-xl bg-[#0B1622]/90 border border-[#FF6A1A]/70 px-3 py-2 flex items-center gap-2 text-left"
          >
            <span className="text-base">🧍</span>
            <div>
              <p className="text-[10.5px] font-extrabold text-[#FF6A1A]">
                Step back — body not in frame
              </p>
              <p className="text-[9.5px] text-white/75">
                Ensure full-body head-to-toe visibility
              </p>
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
            disabled={isUnsupported}
            onClick={onToggleCamera}
            className={
              cameraActive
                ? 'px-2.5 py-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold'
                : 'px-2.5 py-1 rounded-full bg-[#FF6A1A] text-white text-[10px] font-extrabold disabled:opacity-45'
            }
          >
            {cameraActive ? '⏹ Stop Cam' : '▶ Start Cam'}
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
