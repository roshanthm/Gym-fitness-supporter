import { useAxion } from '../../context/AxionContext';
import { formatRestDuration } from '../../data/workoutsData';

export default function PoseGuidedBar({
  selectedPoseId,
  currentExercise,
  cameraActive,
  stats,
  onStartGuidedCamera,
  onPauseGuided,
  onFinishSetEarly,
  onCompleteManualSet,
  onSkipGuidedExercise,
  onEndGuidedEarly,
  onBackToWorkoutRunner,
}) {
  const {
    backendConnected,
    workoutSession,
    restRemainingSec,
    skipRest,
    adjustRest,
    resumeWorkout,
    syncExerciseForPose,
    dismissWorkoutSummary,
    setActiveScreen,
    switchViewMode,
    viewMode,
  } = useAxion();

  if (!workoutSession) return null;

  // Presentation fallback summary banner if workout completes while in fullscreen Pose AI
  if (workoutSession.status === 'summary' && workoutSession.summary) {
    const sum = workoutSession.summary;
    return (
      <div
        id="pose-guided-summary-banner"
        className="glass-drawer rounded-[22px] p-3.5 border border-[#FF6A1A]/50 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#FF6A1A]">
              Guided Workout {sum.completionStatus === 'ended_early' ? 'Ended Early' : 'Complete'}
            </span>
            <h3 className="text-[14px] font-extrabold text-white">{sum.planName}</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                if (viewMode === 'presentation') {
                  await switchViewMode('desktop');
                }
                setActiveScreen(4);
              }}
              className="px-3 py-1.5 rounded-full orange-glow-btn text-[10.5px] font-extrabold text-white"
            >
              View Full Summary
            </button>
            <button
              type="button"
              onClick={dismissWorkoutSummary}
              className="px-2.5 py-1.5 rounded-full glass-btn text-[10px] font-bold text-white/80"
            >
              Dismiss
            </button>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
          <div className="rounded-xl bg-white/5 py-1.5 px-2">
            <p className="font-extrabold text-white tabular-nums">
              {sum.exercisesCompleted}/{sum.exercisesTotal}
            </p>
            <p className="text-white/60">Exercises</p>
          </div>
          <div className="rounded-xl bg-white/5 py-1.5 px-2">
            <p className="font-extrabold text-white tabular-nums">
              {sum.setsCompleted}/{sum.setsTotal}
            </p>
            <p className="text-white/60">Sets</p>
          </div>
          <div className="rounded-xl bg-white/5 py-1.5 px-2">
            <p className="font-extrabold text-[#FF6A1A] tabular-nums">
              {sum.totalReps > 0 ? `${sum.totalReps} reps` : `${sum.totalHoldSec}s hold`}
            </p>
            <p className="text-white/60">Recorded</p>
          </div>
        </div>
      </div>
    );
  }

  if (workoutSession.status !== 'in_progress') return null;

  const curEx = workoutSession.exercises[workoutSession.currentExIdx];
  if (!curEx) return null;

  const totalExercises = workoutSession.exercises.length;
  const exNumber = workoutSession.currentExIdx + 1;
  const nextEx = workoutSession.exercises[workoutSession.currentExIdx + 1] || null;
  const isHold = curEx.targetType === 'hold';
  const isMatching = curEx.poseId === selectedPoseId;
  const autoTrackingAvailable =
    backendConnected && currentExercise?.supported !== false && isMatching;

  const actualCount = isHold
    ? Number(stats?.hold_sec || 0)
    : Number(stats?.total_reps || 0);
  const displayActual = isHold ? `${actualCount.toFixed(1)}s` : `${Math.round(actualCount)}`;
  const displayTarget = isHold ? `${curEx.targetValue}s` : `${curEx.targetValue} reps`;
  const progressPct = Math.min(100, Math.round((actualCount / Math.max(1, curEx.targetValue)) * 100));

  const nextStepLabel =
    workoutSession.currentSetNum <= curEx.sets && workoutSession.phase === 'rest'
      ? `${curEx.name} • Set ${workoutSession.currentSetNum} of ${curEx.sets}`
      : nextEx
      ? `${nextEx.name} • Set 1 of ${nextEx.sets}`
      : 'Final Set';

  return (
    <div
      id="pose-guided-session-bar"
      className="glass-drawer rounded-[22px] p-3 border border-[#FF6A1A]/45 space-y-2.5"
    >
      {/* Top Row: Workout Title + Progress + Action Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2 py-0.5 rounded-full bg-[#FF6A1A] text-white text-[9px] font-extrabold uppercase tracking-wider flex-shrink-0">
            Guided Session
          </span>
          <div className="min-w-0">
            <p className="text-[12px] font-extrabold text-white truncate">
              {workoutSession.planName} — {curEx.name}
            </p>
            <p className="text-[10px] text-white/70 tabular-nums">
              Exercise {exNumber}/{totalExercises} • Set {workoutSession.currentSetNum}/{curEx.sets} •
              Target: <strong className="text-white">{displayTarget}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onBackToWorkoutRunner}
            className="px-2.5 py-1 rounded-full glass-btn text-[10px] font-bold text-white/90"
          >
            Workout View
          </button>

          {workoutSession.phase === 'paused' ? (
            <button
              id="pose-guided-resume-btn"
              type="button"
              onClick={resumeWorkout}
              className="px-2.5 py-1 rounded-full bg-emerald-500/25 border border-emerald-400/50 text-[10px] font-extrabold text-emerald-200"
            >
              ▶ Resume
            </button>
          ) : (
            <button
              id="pose-guided-pause-btn"
              type="button"
              onClick={onPauseGuided}
              className="px-2.5 py-1 rounded-full glass-btn text-[10px] font-bold text-white/90"
            >
              ❚❚ Pause
            </button>
          )}

          <button
            id="pose-guided-skip-btn"
            type="button"
            onClick={onSkipGuidedExercise}
            className="px-2.5 py-1 rounded-full glass-btn text-[10px] font-bold text-amber-200"
          >
            Skip Exercise ⏭
          </button>

          <button
            id="pose-guided-end-btn"
            type="button"
            onClick={onEndGuidedEarly}
            className="px-2.5 py-1 rounded-full bg-rose-500/20 border border-rose-400/45 text-[10px] font-bold text-rose-200"
          >
            End Early
          </button>
        </div>
      </div>

      {/* Mismatch Warning if user browsed away to another exercise inside Pose AI */}
      {!isMatching && (
        <div className="rounded-xl bg-amber-500/15 border border-amber-400/45 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
          <span className="text-amber-100">
            Pose AI is viewing <strong>{currentExercise?.name || selectedPoseId}</strong>, while your
            active guided exercise is <strong>{curEx.name}</strong>.
          </span>
          <button
            type="button"
            onClick={() => syncExerciseForPose(curEx.poseId)}
            className="px-2.5 py-1 rounded-full bg-[#FF6A1A] text-white text-[10px] font-bold"
          >
            Switch Back to {curEx.name}
          </button>
        </div>
      )}

      {/* Phase Body */}
      {isMatching && workoutSession.phase === 'rest' && (
        <div
          id="pose-guided-rest-panel"
          className="rounded-xl bg-[#0B1622]/85 border border-white/15 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
        >
          <div className="flex items-center gap-3">
            <div className="px-3 py-1 rounded-xl bg-[#FF6A1A]/20 border border-[#FF6A1A]/50 text-center">
              <p className="text-[9px] font-bold uppercase text-[#FF6A1A]">Rest</p>
              <p className="text-[18px] font-extrabold text-white leading-tight tabular-nums">
                {formatRestDuration(restRemainingSec)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-bold text-white">Up Next: {nextStepLabel}</p>
              <p className="text-[10px] text-white/65">
                Recover before starting. Camera stays off during rest.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => adjustRest(15)}
              className="px-2.5 py-1 rounded-full glass-btn text-[10px] font-bold text-white"
            >
              +15s
            </button>
            <button
              id="pose-guided-skip-rest-btn"
              type="button"
              onClick={skipRest}
              className="px-3 py-1 rounded-full orange-glow-btn text-[10.5px] font-extrabold text-white"
            >
              Skip Rest &amp; Continue →
            </button>
          </div>
        </div>
      )}

      {isMatching && workoutSession.phase === 'paused' && (
        <div className="rounded-xl bg-[#0B1622]/85 border border-white/15 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
          <span className="text-white/85">
            Session paused on <strong>{curEx.name}</strong> (Set {workoutSession.currentSetNum}/{curEx.sets}).
          </span>
          <button
            type="button"
            onClick={resumeWorkout}
            className="px-3 py-1 rounded-full orange-glow-btn text-[10px] font-extrabold text-white"
          >
            ▶ Resume Workout
          </button>
        </div>
      )}

      {isMatching &&
        (workoutSession.phase === 'ready' || workoutSession.phase === 'tracking') && (
          <div className="rounded-xl bg-[#0B1622]/80 border border-white/12 px-3 py-2 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[10.5px]">
                <span className="font-bold text-white tabular-nums">
                  Set Progress: {displayActual} / {curEx.targetValue}
                  {isHold ? '' : ' reps'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                    autoTrackingAvailable
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-200'
                  }`}
                >
                  {autoTrackingAvailable
                    ? currentExercise?.has_form_correction
                      ? 'Pose AI Form Coach Active'
                      : 'Pose AI Angle Counter Active'
                    : 'Auto-Tracking Unavailable'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {!cameraActive && autoTrackingAvailable && (
                  <button
                    id="pose-guided-start-cam-btn"
                    type="button"
                    onClick={onStartGuidedCamera}
                    className="px-3 py-1 rounded-full orange-glow-btn text-[10px] font-extrabold text-white"
                  >
                    ▶ Start Cam for Set {workoutSession.currentSetNum}
                  </button>
                )}

                {actualCount > 0 && actualCount < curEx.targetValue && (
                  <button
                    id="pose-guided-finish-early-set-btn"
                    type="button"
                    onClick={() => onFinishSetEarly(actualCount)}
                    className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-[10px] font-bold text-emerald-200"
                  >
                    Complete Set ({displayActual}) ✓
                  </button>
                )}

                {(actualCount === 0 || !autoTrackingAvailable) && (
                  <button
                    id="pose-guided-manual-set-btn"
                    type="button"
                    onClick={onCompleteManualSet}
                    className="px-2.5 py-1 rounded-full glass-btn text-[10px] font-bold text-white/90"
                  >
                    {autoTrackingAvailable
                      ? 'Confirm Manual Set'
                      : 'Mark Set Done (Manual)'}
                  </button>
                )}
              </div>
            </div>

            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#FF6A1A] transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <p className="text-[9.5px] text-white/65 leading-snug">{curEx.instructions}</p>
          </div>
        )}
    </div>
  );
}
