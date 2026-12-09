export default function PoseReliabilityPanel({
  backendConnected,
  exercisesLoading,
  cameraActive,
  reconnecting,
  stats,
  currentExercise,
  compact = false,
}) {
  const diag = stats?.diagnostics || {};
  const trackingState = diag.tracking_state || 'no_pose';
  const engineRaw = diag.engine || stats?.engine || currentExercise?.default_engine;
  const engineLabel =
    engineRaw === 'rtmpose_onnx' || engineRaw === 'rtmpose'
      ? 'RTMPose ONNX'
      : engineRaw === 'mediapipe_hybrid' || engineRaw === 'hybrid'
      ? 'MediaPipe Hybrid'
      : 'N/A';

  let statusLabel = 'Standby';
  let statusCls = 'bg-white/10 text-white/75 border-white/15';

  if (!backendConnected && !exercisesLoading) {
    statusLabel = 'Backend Unavailable';
    statusCls = 'bg-rose-500/20 text-rose-300 border-rose-400/45';
  } else if (reconnecting) {
    statusLabel = 'Reconnecting';
    statusCls = 'bg-amber-500/20 text-amber-200 border-amber-400/45';
  } else if (cameraActive) {
    if (stats?.pose_incomplete || trackingState === 'body_incomplete') {
      statusLabel = 'Body Incomplete';
      statusCls = 'bg-amber-500/20 text-amber-200 border-amber-400/45';
    } else if (trackingState === 'low_confidence') {
      statusLabel = 'Low Confidence';
      statusCls = 'bg-amber-500/20 text-amber-200 border-amber-400/45';
    } else if (trackingState === 'tracking' && stats?.pose_detected) {
      statusLabel = 'Tracking';
      statusCls = 'bg-emerald-500/20 text-emerald-300 border-emerald-400/45';
    } else {
      statusLabel = 'Searching Pose';
      statusCls = 'bg-white/10 text-white/75 border-white/20';
    }
  }

  const bodyVisText = !cameraActive
    ? 'N/A'
    : stats?.pose_incomplete
    ? `Incomplete (${(stats.missing_parts || []).join(', ') || 'partial'})`
    : stats?.pose_detected
    ? 'Full Required'
    : 'Not Detected';

  const confVal =
    cameraActive && diag.landmark_confidence != null
      ? `${Number(diag.landmark_confidence).toFixed(1)}%`
      : 'N/A';

  const latencyVal =
    cameraActive && diag.inference_latency_ms != null
      ? `${Number(diag.inference_latency_ms).toFixed(0)} ms`
      : 'N/A';

  const measurements = diag.measurements || {};
  const measPairs = Object.entries(measurements).filter(
    ([, v]) => v !== null && v !== undefined && v !== ''
  );

  return (
    <div
      id="pose-reliability-panel"
      className="glass-subcard rounded-[20px] p-2.5 space-y-2 text-[10px]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-bold text-white/90 tracking-tight">
          AI Reliability &amp; Diagnostics
        </span>
        <span
          id="pose-tracking-status"
          className={`px-2 py-0.5 rounded-full border text-[9px] font-extrabold ${statusCls}`}
        >
          {statusLabel}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <div className="rounded-xl bg-[#0B1622]/70 border border-white/8 px-2 py-1.5">
          <p className="text-[8.5px] text-white/50 uppercase font-semibold">Engine</p>
          <p className="text-[10px] font-bold text-white truncate">{engineLabel}</p>
        </div>
        <div className="rounded-xl bg-[#0B1622]/70 border border-white/8 px-2 py-1.5">
          <p className="text-[8.5px] text-white/50 uppercase font-semibold">Latency</p>
          <p className="text-[10px] font-bold text-white tabular-nums">{latencyVal}</p>
        </div>
        <div className="rounded-xl bg-[#0B1622]/70 border border-white/8 px-2 py-1.5">
          <p className="text-[8.5px] text-white/50 uppercase font-semibold">Confidence</p>
          <p className="text-[10px] font-bold text-white tabular-nums">{confVal}</p>
        </div>
        <div className="rounded-xl bg-[#0B1622]/70 border border-white/8 px-2 py-1.5">
          <p className="text-[8.5px] text-white/50 uppercase font-semibold">Visibility</p>
          <p className="text-[10px] font-bold text-white truncate" title={bodyVisText}>
            {bodyVisText}
          </p>
        </div>
      </div>

      {cameraActive && measPairs.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {measPairs.slice(0, 4).map(([k, v]) => (
            <span
              key={k}
              className="px-2 py-0.5 rounded-full bg-white/8 border border-white/10 text-[9px] text-white/80 tabular-nums"
            >
              {k.replace(/_/g, ' ')}: <strong className="text-white">{String(v)}</strong>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
