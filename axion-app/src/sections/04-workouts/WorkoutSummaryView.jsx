import { useAxion } from '../../context/AxionContext';
import { formatElapsedDuration } from '../../data/workoutsData';
import { ExerciseMediaBox, IconArrowRight, IconCheck, IconRefresh } from './WorkoutIcons';

export default function WorkoutSummaryView({ compact = false }) {
  const {
    workoutSession,
    startGuidedWorkout,
    dismissWorkoutSummary,
    setActiveScreen,
  } = useAxion();

  if (!workoutSession || workoutSession.status !== 'summary' || !workoutSession.summary) {
    return null;
  }

  const s = workoutSession.summary;
  const isFullComplete = s.completionStatus === 'completed';
  const isPartialSkip = s.completionStatus === 'completed_with_skips';
  const isEndedEarly = s.completionStatus === 'ended_early';

  const statusBadgeClass = isFullComplete
    ? 'bg-emerald-500/18 border-emerald-400/45 text-emerald-200'
    : isPartialSkip
    ? 'bg-amber-500/18 border-amber-400/45 text-amber-200'
    : 'bg-rose-500/18 border-rose-400/45 text-rose-200';

  const statusText = isFullComplete
    ? '✓ Completed'
    : isPartialSkip
    ? '✓ Finished (Exercises Skipped)'
    : '⏹ Ended Early (Incomplete)';

  const aiSetsTotal = s.exerciseResults.reduce((acc, r) => acc + r.aiTrackedSets, 0);
  const manualSetsTotal = Math.max(0, s.setsCompleted - aiSetsTotal);
  const setsRatio = Math.min(1, s.setsCompleted / Math.max(1, s.setsTotal));
  const setsPct = Math.round(setsRatio * 100);
  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - setsRatio);
  const ringColor = isFullComplete ? '#10B981' : isEndedEarly ? '#F59E0B' : '#FF6A1A';

  const aiBarPct =
    s.setsCompleted > 0 ? Math.round((aiSetsTotal / s.setsCompleted) * 100) : 0;

  return (
    <div id="workout-session-summary" className="space-y-4">
      {/* Hero Completion Storytelling Card */}
      <div className="relative rounded-[26px] bg-[#0B1622]/88 border border-white/12 overflow-hidden shadow-[0_24px_48px_rgba(4,10,18,0.45)]">
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: isFullComplete
              ? 'radial-gradient(circle at 85% 20%, rgba(16, 185, 129, 0.14) 0%, transparent 55%)'
              : 'radial-gradient(circle at 85% 20%, rgba(255, 106, 26, 0.14) 0%, transparent 55%)',
          }}
        />

        <div className="relative z-10 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2 max-w-lg">
              <span
                id="summary-completion-badge"
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[10px] font-extrabold uppercase tracking-[0.12em] ${statusBadgeClass}`}
              >
                {statusText}
              </span>
              <h3
                className={`${
                  compact ? 'text-[20px]' : 'text-[26px]'
                } font-extrabold text-white leading-tight tracking-tight`}
              >
                {s.planName}
              </h3>
              <p className="text-[11.5px] text-white/65 leading-relaxed">
                {isEndedEarly
                  ? 'Session was ended before completion. Only sets you actually finished were logged.'
                  : isPartialSkip
                  ? 'Session completed with one or more movements skipped along the way.'
                  : 'Every scheduled movement and working set in this program was completed.'}
              </p>
            </div>

            {/* Circular Completion Arc */}
            <div className="relative w-28 h-28 flex items-center justify-center flex-shrink-0">
              <svg className="w-28 h-28 -rotate-90" viewBox="0 0 104 104">
                <circle
                  cx="52"
                  cy="52"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.09)"
                  strokeWidth="7"
                />
                <circle
                  cx="52"
                  cy="52"
                  r={ringRadius}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[22px] font-extrabold text-white leading-none tabular-nums">
                  {setsPct}%
                </span>
                <span className="text-[9px] font-semibold uppercase tracking-wider text-white/50 mt-1">
                  Sets Done
                </span>
              </div>
            </div>
          </div>

          {/* Editorial Hairline Metric Strip */}
          <div
            className={`grid ${
              compact ? 'grid-cols-2 gap-y-3 gap-x-4' : 'grid-cols-4'
            } pt-4 border-t border-white/[0.09]`}
          >
            <div className={compact ? '' : 'pr-4'}>
              <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-white/45">
                Active Duration
              </p>
              <p className="text-[22px] font-extrabold text-[#FF6A1A] mt-0.5 tabular-nums">
                {formatElapsedDuration(s.durationSec)}
              </p>
            </div>

            <div className={compact ? '' : 'px-4 border-l border-white/[0.08]'}>
              <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-white/45">
                Exercises Done
              </p>
              <p className="text-[22px] font-extrabold text-white mt-0.5 tabular-nums">
                {s.exercisesCompleted}
                <span className="text-[13px] font-semibold text-white/45">
                  {' '}
                  / {s.exercisesTotal}
                </span>
              </p>
            </div>

            <div className={compact ? '' : 'px-4 border-l border-white/[0.08]'}>
              <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-white/45">
                Sets Completed
              </p>
              <p className="text-[22px] font-extrabold text-white mt-0.5 tabular-nums">
                {s.setsCompleted}
                <span className="text-[13px] font-semibold text-white/45"> / {s.setsTotal}</span>
              </p>
            </div>

            <div className={compact ? '' : 'pl-4 border-l border-white/[0.08]'}>
              <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-white/45">
                Recorded Output
              </p>
              <p className="text-[20px] font-extrabold text-white mt-0.5 tabular-nums">
                {s.totalReps > 0
                  ? `${s.totalReps} reps`
                  : s.totalHoldSec > 0
                  ? `${s.totalHoldSec}s hold`
                  : s.setsCompleted > 0
                  ? 'Manual'
                  : '0'}
              </p>
              {s.totalReps > 0 && s.totalHoldSec > 0 && (
                <p className="text-[9.5px] text-white/55 tabular-nums">+{s.totalHoldSec}s hold</p>
              )}
            </div>
          </div>

          {/* AI vs Manual Tracking Composition Bar */}
          <div className="pt-2 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
              <span className="font-semibold text-white/75 tabular-nums">
                Tracking Source: <strong className="text-emerald-300">{aiSetsTotal} AI-tracked</strong>{' '}
                · <strong className="text-white/85">{manualSetsTotal} Manual</strong>
              </span>
              <span className="text-white/50 tabular-nums">
                Form Issues Flagged: {aiSetsTotal > 0 ? s.totalErrors : 'N/A (no AI sets)'}
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden flex">
              {aiBarPct > 0 && (
                <div
                  className="h-full bg-emerald-400 transition-all duration-300"
                  style={{ width: `${aiBarPct}%` }}
                />
              )}
              {s.setsCompleted > aiSetsTotal && (
                <div
                  className="h-full bg-white/35 transition-all duration-300"
                  style={{ width: `${100 - aiBarPct}%` }}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Exercise-by-Exercise Breakdown Ledger */}
      <div className="rounded-[24px] bg-[#0B1622]/78 border border-white/10 overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <p className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-white/45">
              Detailed Log
            </p>
            <h4 className="text-[13px] font-bold text-white">Exercise Breakdown</h4>
          </div>
          <span className="text-[10px] text-white/50 tabular-nums">
            {s.exerciseResults.length} movements
          </span>
        </div>

        <div className="divide-y divide-white/[0.07]">
          {s.exerciseResults.map((ex, idx) => {
            const done = ex.status === 'completed';
            const skipped = ex.status === 'skipped';
            const unitLabel = ex.targetType === 'hold' ? 's hold' : ' reps';
            const recordedVal = ex.targetType === 'hold' ? ex.recordedHoldSec : ex.recordedReps;

            return (
              <div
                key={`${ex.poseId}-${idx}`}
                className="p-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ExerciseMediaBox
                    poseId={ex.poseId}
                    alt={ex.name}
                    className={`w-11 h-11 rounded-xl ${skipped ? 'grayscale opacity-60' : ''}`}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[12.5px] font-bold text-white">{ex.name}</span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold ${
                          done
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : skipped
                            ? 'bg-amber-500/15 text-amber-200'
                            : 'bg-white/10 text-white/60'
                        }`}
                      >
                        {done && <IconCheck className="w-2.5 h-2.5" />}
                        {done ? 'Completed' : skipped ? 'Skipped' : 'Incomplete'}
                      </span>
                    </div>
                    <p className="text-[10px] text-white/60 mt-0.5 tabular-nums">
                      Sets: {ex.setsCompleted}/{ex.targetSets}
                      {ex.aiTrackedSets > 0
                        ? ` · AI Recorded: ${recordedVal}${unitLabel}`
                        : ex.manualSets > 0
                        ? ' · Manual confirmation'
                        : ''}
                      {ex.aiTrackedSets > 0 && ` · ${ex.totalErrors} form issues`}
                    </p>
                  </div>
                </div>

                {ex.setsLog.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {ex.setsLog.map((setItem) => (
                      <span
                        key={setItem.setNum}
                        className={`px-2.5 py-0.5 rounded-full text-[9.5px] font-semibold tabular-nums ${
                          setItem.trackingMode === 'pose_ai'
                            ? 'bg-emerald-500/12 border border-emerald-400/25 text-emerald-200'
                            : 'bg-white/[0.06] border border-white/10 text-white/75'
                        }`}
                      >
                        S{setItem.setNum}:{' '}
                        {setItem.trackingMode === 'manual'
                          ? 'Manual'
                          : `${setItem.recordedCount}${setItem.targetType === 'hold' ? 's' : ''}`}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Summary Actions */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          id="summary-done-btn"
          type="button"
          onClick={dismissWorkoutSummary}
          className="flex-1 min-w-[170px] py-2.5 px-5 rounded-full orange-glow-btn text-[12px] font-extrabold text-white"
        >
          Back to Workout Plans
        </button>
        <button
          type="button"
          onClick={() => startGuidedWorkout(s.planId)}
          className="inline-flex items-center gap-1.5 py-2.5 px-4 rounded-full bg-white/[0.07] hover:bg-white/[0.13] border border-white/12 text-[11px] font-bold text-white transition"
        >
          <IconRefresh className="w-3.5 h-3.5" />
          <span>Repeat Workout</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveScreen(6)}
          className="inline-flex items-center gap-1.5 py-2.5 px-4 rounded-full bg-white/[0.07] hover:bg-white/[0.13] border border-white/12 text-[11px] font-bold text-white/85 transition"
        >
          <span>Analytics</span>
          <IconArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
