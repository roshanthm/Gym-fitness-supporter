import { useAxion } from '../../context/AxionContext';
import { formatElapsedDuration } from '../../data/workoutsData';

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
    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
    : 'bg-amber-500/20 border-amber-400/50 text-amber-200';

  const statusText = isFullComplete
    ? '✓ Completed'
    : isPartialSkip
    ? '✓ Finished (Exercises Skipped)'
    : '⏹ Ended Early (Incomplete)';

  const aiSetsTotal = s.exerciseResults.reduce((acc, r) => acc + r.aiTrackedSets, 0);

  return (
    <div id="workout-session-summary" className="space-y-3">
      {/* Completion Status Hero */}
      <div className="glass-card-main rounded-[24px] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <span
              id="summary-completion-badge"
              className={`inline-block px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold uppercase tracking-wider ${statusBadgeClass}`}
            >
              {statusText}
            </span>
            <h3 className="text-[20px] font-extrabold text-white mt-1.5 leading-tight">
              {s.planName}
            </h3>
            <p className="text-[11px] text-white/65 mt-0.5">
              {isEndedEarly
                ? 'Session was stopped early. Only actually completed sets were recorded.'
                : isPartialSkip
                ? 'Session finished with one or more exercises skipped.'
                : 'All scheduled exercises in this workout were completed.'}
            </p>
          </div>

          <div className="text-right">
            <p className="text-[10px] font-bold uppercase tracking-wider text-white/55">
              Duration
            </p>
            <p className="text-[22px] font-extrabold text-[#FF6A1A] tabular-nums leading-tight">
              {formatElapsedDuration(s.durationSec)}
            </p>
          </div>
        </div>

        {/* Real Metrics Grid */}
        <div className={`grid ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'} gap-2`}>
          <div className="rounded-2xl bg-[#0B1622]/75 border border-white/10 p-3">
            <p className="text-[9.5px] font-semibold uppercase text-white/55">
              Exercises Done
            </p>
            <p className="text-[18px] font-extrabold text-white mt-0.5 tabular-nums">
              {s.exercisesCompleted} / {s.exercisesTotal}
            </p>
          </div>

          <div className="rounded-2xl bg-[#0B1622]/75 border border-white/10 p-3">
            <p className="text-[9.5px] font-semibold uppercase text-white/55">
              Sets Completed
            </p>
            <p className="text-[18px] font-extrabold text-white mt-0.5 tabular-nums">
              {s.setsCompleted} / {s.setsTotal}
            </p>
          </div>

          <div className="rounded-2xl bg-[#0B1622]/75 border border-white/10 p-3">
            <p className="text-[9.5px] font-semibold uppercase text-white/55">
              Reps Recorded
            </p>
            <p className="text-[18px] font-extrabold text-[#FF6A1A] mt-0.5 tabular-nums">
              {s.totalReps > 0 ? s.totalReps : aiSetsTotal === 0 && s.setsCompleted > 0 ? 'Manual' : 0}
            </p>
          </div>

          <div className="rounded-2xl bg-[#0B1622]/75 border border-white/10 p-3">
            <p className="text-[9.5px] font-semibold uppercase text-white/55">
              Hold / Errors
            </p>
            <p className="text-[14px] font-extrabold text-white mt-1 tabular-nums">
              {s.totalHoldSec > 0 ? `${s.totalHoldSec}s hold` : 'No hold'} •{' '}
              {aiSetsTotal > 0 ? `${s.totalErrors} err` : 'N/A'}
            </p>
          </div>
        </div>
      </div>

      {/* Exercise-by-Exercise Breakdown */}
      <div className="glass-subcard rounded-[24px] p-3.5 sm:p-4 space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-[12.5px] font-bold text-white">Exercise Breakdown</h4>
          <span className="text-[10px] text-white/60">
            {aiSetsTotal} AI-tracked • {s.setsCompleted - aiSetsTotal} Manual sets
          </span>
        </div>

        <div className="space-y-2">
          {s.exerciseResults.map((ex, idx) => {
            const done = ex.status === 'completed';
            const skipped = ex.status === 'skipped';
            const unitLabel = ex.targetType === 'hold' ? 's hold' : ' reps';
            const recordedVal = ex.targetType === 'hold' ? ex.recordedHoldSec : ex.recordedReps;

            return (
              <div
                key={`${ex.poseId}-${idx}`}
                className="rounded-2xl bg-[#0B1622]/65 border border-white/10 p-3 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] font-bold text-white">{ex.name}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                        done
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : skipped
                          ? 'bg-amber-500/15 text-amber-200'
                          : 'bg-white/10 text-white/60'
                      }`}
                    >
                      {done ? 'Completed' : skipped ? 'Skipped' : 'Incomplete'}
                    </span>
                  </div>
                  <p className="text-[10px] text-white/65 mt-0.5 tabular-nums">
                    Sets: {ex.setsCompleted}/{ex.targetSets}
                    {ex.aiTrackedSets > 0
                      ? ` • AI Recorded: ${recordedVal}${unitLabel}`
                      : ex.manualSets > 0
                      ? ' • Manual completion'
                      : ''}
                    {ex.aiTrackedSets > 0 && ` • ${ex.totalErrors} form issues`}
                  </p>
                </div>

                {ex.setsLog.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {ex.setsLog.map((setItem) => (
                      <span
                        key={setItem.setNum}
                        className="px-2 py-0.5 rounded-full bg-white/8 text-[9px] text-white/80 tabular-nums"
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
      <div className="flex flex-wrap items-center gap-2">
        <button
          id="summary-done-btn"
          type="button"
          onClick={dismissWorkoutSummary}
          className="flex-1 min-w-[160px] py-2.5 px-4 rounded-full orange-glow-btn text-[11.5px] font-extrabold text-white"
        >
          Back to Workout Plans
        </button>
        <button
          type="button"
          onClick={() => startGuidedWorkout(s.planId)}
          className="py-2.5 px-4 rounded-full glass-btn text-[11px] font-bold text-white"
        >
          ↻ Repeat Workout
        </button>
        <button
          type="button"
          onClick={() => setActiveScreen(6)}
          className="py-2.5 px-4 rounded-full glass-btn text-[11px] font-bold text-white/85"
        >
          Analytics →
        </button>
      </div>
    </div>
  );
}
