import { useEffect, useState } from 'react';
import { computeWorkoutDurationSec, useAxion } from '../../context/AxionContext';
import { formatElapsedDuration, formatRestDuration } from '../../data/workoutsData';

export default function WorkoutRunnerView({ compact = false }) {
  const {
    workoutSession,
    restRemainingSec,
    poseExercises,
    backendConnected,
    launchCurrentWorkoutExerciseInPoseAi,
    completeWorkoutSet,
    skipRest,
    adjustRest,
    pauseWorkout,
    resumeWorkout,
    skipCurrentExercise,
    endWorkoutEarly,
  } = useAxion();

  const [elapsedSec, setElapsedSec] = useState(() =>
    computeWorkoutDurationSec(workoutSession)
  );

  useEffect(() => {
    if (!workoutSession || workoutSession.status !== 'in_progress') return undefined;
    setElapsedSec(computeWorkoutDurationSec(workoutSession));
    if (workoutSession.phase === 'paused') return undefined;

    const iv = setInterval(() => {
      setElapsedSec(computeWorkoutDurationSec(workoutSession));
    }, 1000);
    return () => clearInterval(iv);
  }, [workoutSession]);

  if (!workoutSession || workoutSession.status !== 'in_progress') return null;

  const curEx = workoutSession.exercises[workoutSession.currentExIdx];
  const nextEx = workoutSession.exercises[workoutSession.currentExIdx + 1] || null;
  const backendMeta = poseExercises.find((e) => e.id === curEx?.poseId) || null;
  const autoSupported = backendConnected && backendMeta?.supported !== false;

  const totalSets = workoutSession.exercises.reduce((acc, ex) => acc + ex.sets, 0);
  const completedSets = workoutSession.exercises.reduce((acc, ex) => acc + ex.setsLog.length, 0);
  const doneExercises = workoutSession.exercises.filter(
    (ex) => ex.status === 'completed' || ex.status === 'skipped'
  ).length;
  const overallPct = Math.min(100, Math.round((completedSets / Math.max(1, totalSets)) * 100));

  const targetLabel = curEx
    ? curEx.targetType === 'hold'
      ? `${curEx.targetValue} sec hold`
      : `${curEx.targetValue} reps`
    : '';

  const restPct =
    workoutSession.phase === 'rest' && workoutSession.restTotalSec > 0
      ? Math.max(
          0,
          Math.min(100, Math.round((restRemainingSec / workoutSession.restTotalSec) * 100))
        )
      : 0;

  const nextAfterRest =
    curEx && workoutSession.currentSetNum <= curEx.sets
      ? `${curEx.name} • Set ${workoutSession.currentSetNum} of ${curEx.sets}`
      : nextEx
      ? `${nextEx.name} • Set 1 of ${nextEx.sets}`
      : 'Workout Complete';

  return (
    <div id="workout-guided-runner" className="space-y-3">
      {/* Overall Workout Progress Header Card */}
      <div className="glass-card-main rounded-[24px] p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-full bg-[#FF6A1A] text-[9px] font-extrabold uppercase tracking-wider text-white">
                Active Session
              </span>
              <span className="text-[10.5px] font-semibold text-white/70 tabular-nums">
                ⏱ {formatElapsedDuration(elapsedSec)}
              </span>
            </div>
            <h3 className="text-[17px] font-extrabold text-white mt-1 leading-tight">
              {workoutSession.planName}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {workoutSession.phase === 'paused' ? (
              <button
                id="runner-resume-btn"
                type="button"
                onClick={resumeWorkout}
                className="px-3 py-1.5 rounded-full bg-emerald-500/25 border border-emerald-400/50 text-[10.5px] font-extrabold text-emerald-200"
              >
                ▶ Resume
              </button>
            ) : (
              <button
                id="runner-pause-btn"
                type="button"
                onClick={pauseWorkout}
                className="px-3 py-1.5 rounded-full glass-btn text-[10.5px] font-bold text-white"
              >
                ❚❚ Pause
              </button>
            )}

            <button
              id="runner-end-btn"
              type="button"
              onClick={endWorkoutEarly}
              className="px-3 py-1.5 rounded-full bg-rose-500/20 border border-rose-400/45 text-[10.5px] font-bold text-rose-200"
            >
              End Workout
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[10.5px] text-white/75 tabular-nums">
            <span>
              Overall Progress: {completedSets}/{totalSets} sets ({doneExercises}/
              {workoutSession.exercises.length} exercises)
            </span>
            <span className="font-bold text-[#FF6A1A]">{overallPct}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-[#FF6A1A] transition-all duration-300"
              style={{ width: `${overallPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Main Layout: Active Step Card + Sequence Tracker */}
      <div className={compact ? 'space-y-2.5' : 'grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)] gap-3.5 items-start'}>
        {/* Active Phase Card */}
        <div className="glass-subcard rounded-[24px] p-3.5 sm:p-4 space-y-3">
          {workoutSession.phase === 'rest' ? (
            <div id="runner-rest-card" className="space-y-3 text-center py-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#FF6A1A]/20 border border-[#FF6A1A]/45 text-[10px] font-extrabold uppercase tracking-wider text-[#FF6A1A]">
                Rest &amp; Recovery
              </span>
              <div className="text-[42px] font-extrabold text-white leading-none tabular-nums">
                {formatRestDuration(restRemainingSec)}
              </div>
              <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden max-w-sm mx-auto">
                <div
                  className="h-full bg-[#FF6A1A] transition-all duration-200"
                  style={{ width: `${restPct}%` }}
                />
              </div>
              <div className="rounded-2xl bg-[#0B1622]/75 border border-white/12 p-3 text-left">
                <p className="text-[10px] font-bold uppercase tracking-wider text-white/55">
                  Up Next
                </p>
                <p className="text-[13px] font-extrabold text-white mt-0.5">{nextAfterRest}</p>
                {curEx && (
                  <p className="text-[10.5px] text-white/70 mt-0.5">
                    Target: {targetLabel} • {curEx.cameraView}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => adjustRest(15)}
                  className="px-3.5 py-2 rounded-full glass-btn text-[11px] font-bold text-white"
                >
                  +15s Rest
                </button>
                <button
                  id="runner-skip-rest-btn"
                  type="button"
                  onClick={skipRest}
                  className="px-4 py-2 rounded-full orange-glow-btn text-[11.5px] font-extrabold text-white"
                >
                  Skip Rest &amp; Continue →
                </button>
              </div>
            </div>
          ) : workoutSession.phase === 'paused' ? (
            <div id="runner-paused-card" className="space-y-3 py-3 text-center">
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/45 text-[10px] font-extrabold uppercase tracking-wider text-amber-200">
                Workout Paused
              </span>
              <h4 className="text-[18px] font-extrabold text-white">
                {curEx?.name} — Set {workoutSession.currentSetNum} of {curEx?.sets}
              </h4>
              <p className="text-[11px] text-white/70 max-w-md mx-auto">
                Timer is paused and camera tracking is stopped. Resume whenever you are ready to
                continue.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={resumeWorkout}
                  className="px-5 py-2.5 rounded-full orange-glow-btn text-[12px] font-extrabold text-white"
                >
                  ▶ Resume Workout
                </button>
                <button
                  type="button"
                  onClick={skipCurrentExercise}
                  className="px-3.5 py-2 rounded-full glass-btn text-[11px] font-bold text-amber-200"
                >
                  Skip Exercise ⏭
                </button>
              </div>
            </div>
          ) : (
            curEx && (
              <div id="runner-current-exercise-card" className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#FF6A1A]">
                      Exercise {workoutSession.currentExIdx + 1} of{' '}
                      {workoutSession.exercises.length}
                    </span>
                    <h4 className="text-[20px] font-extrabold text-white leading-tight mt-0.5">
                      {curEx.name}
                    </h4>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-full text-[9.5px] font-bold ${
                      autoSupported
                        ? backendMeta?.has_form_correction
                          ? 'bg-emerald-500/15 border border-emerald-400/40 text-emerald-300'
                          : 'bg-sky-500/15 border border-sky-400/40 text-sky-200'
                        : 'bg-amber-500/15 border border-amber-400/40 text-amber-200'
                    }`}
                  >
                    {autoSupported
                      ? backendMeta?.has_form_correction
                        ? 'ML Form Coach Ready'
                        : 'RTMPose Counter Ready'
                      : 'Auto-Tracking Offline'}
                  </span>
                </div>

                {/* Current Set & Target Metrics */}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-2xl bg-[#0B1622]/75 border border-white/10 p-2.5">
                    <p className="text-[9.5px] text-white/60 uppercase font-semibold">Current Set</p>
                    <p className="text-[17px] font-extrabold text-white mt-0.5 tabular-nums">
                      {workoutSession.currentSetNum} / {curEx.sets}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#0B1622]/75 border border-white/10 p-2.5">
                    <p className="text-[9.5px] text-white/60 uppercase font-semibold">Target</p>
                    <p className="text-[17px] font-extrabold text-[#FF6A1A] mt-0.5 tabular-nums">
                      {curEx.targetType === 'hold'
                        ? `${curEx.targetValue}s`
                        : `${curEx.targetValue} reps`}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#0B1622]/75 border border-white/10 p-2.5">
                    <p className="text-[9.5px] text-white/60 uppercase font-semibold">Rest</p>
                    <p className="text-[17px] font-extrabold text-white mt-0.5 tabular-nums">
                      {curEx.restSec}s
                    </p>
                  </div>
                </div>

                {/* Instructions & Camera Guidance */}
                <div className="rounded-2xl bg-white/5 border border-white/10 p-3 space-y-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-bold text-white/85">Form &amp; Setup Cue</span>
                    <span className="text-[#FF6A1A] font-semibold">{curEx.cameraView}</span>
                  </div>
                  <p className="text-[11px] text-white/75 leading-relaxed">{curEx.instructions}</p>
                </div>

                {/* Completed Sets Chips for Current Exercise */}
                {curEx.setsLog.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {curEx.setsLog.map((s) => (
                      <span
                        key={s.setNum}
                        className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[9.5px] font-bold text-emerald-200 tabular-nums"
                      >
                        ✓ Set {s.setNum}:{' '}
                        {s.trackingMode === 'manual'
                          ? 'Manual'
                          : s.targetType === 'hold'
                          ? `${s.recordedCount}s`
                          : `${s.recordedCount} reps`}
                      </span>
                    ))}
                  </div>
                )}

                {/* Primary & Fallback Actions */}
                <div className="space-y-2 pt-0.5">
                  <button
                    id="runner-launch-pose-btn"
                    type="button"
                    onClick={launchCurrentWorkoutExerciseInPoseAi}
                    className="w-full py-3 rounded-full orange-glow-btn text-[12px] font-extrabold text-white flex items-center justify-center gap-2"
                  >
                    <span>
                      ▶{' '}
                      {autoSupported
                        ? `Start Set ${workoutSession.currentSetNum} with Pose AI`
                        : `Open ${curEx.name} in Pose AI`}
                    </span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      id="runner-manual-complete-btn"
                      type="button"
                      onClick={() =>
                        completeWorkoutSet({
                          count: 0,
                          errors: 0,
                          formScore: null,
                          trackingMode: 'manual',
                        })
                      }
                      className="py-2 px-3 rounded-full glass-btn text-[10.5px] font-bold text-white/90"
                    >
                      {autoSupported ? 'Complete Set Manually' : 'Mark Done (Manual)'}
                    </button>

                    <button
                      id="runner-skip-ex-btn"
                      type="button"
                      onClick={skipCurrentExercise}
                      className="py-2 px-3 rounded-full glass-btn text-[10.5px] font-bold text-amber-200"
                    >
                      Skip Exercise ⏭
                    </button>
                  </div>

                  {!autoSupported && (
                    <p className="text-[10px] text-amber-200/85 text-center">
                      Automatic Pose AI tracking is currently unavailable for this exercise/session.
                      You can mark sets done manually without faking AI counts.
                    </p>
                  )}
                </div>

                {nextEx && (
                  <div className="pt-1 border-t border-white/10 flex items-center justify-between text-[10.5px] text-white/65">
                    <span>Next Exercise</span>
                    <span className="font-bold text-white">
                      {nextEx.name} ({nextEx.sets} ×{' '}
                      {nextEx.targetType === 'hold'
                        ? `${nextEx.targetValue}s`
                        : `${nextEx.targetValue} reps`}
                      )
                    </span>
                  </div>
                )}
              </div>
            )
          )}
        </div>

        {/* Full Sequence Checklist */}
        <div className="glass-subcard rounded-[24px] p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-[12px] font-bold text-white">Session Sequence</h4>
            <span className="text-[10px] text-white/60">
              {workoutSession.exercises.length} exercises
            </span>
          </div>

          <div className="space-y-1.5">
            {workoutSession.exercises.map((ex, idx) => {
              const isCurrent = idx === workoutSession.currentExIdx;
              const isDone = ex.status === 'completed';
              const isSkipped = ex.status === 'skipped';

              return (
                <div
                  key={`${ex.poseId}-${idx}`}
                  className={`rounded-2xl p-2.5 border flex items-center justify-between gap-2 ${
                    isCurrent
                      ? 'bg-[#FF6A1A]/15 border-[#FF6A1A]'
                      : isDone
                      ? 'bg-emerald-500/10 border-emerald-400/35'
                      : isSkipped
                      ? 'bg-white/5 border-white/10 opacity-60'
                      : 'bg-[#0B1622]/55 border-white/10'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-full text-[10.5px] font-extrabold flex items-center justify-center flex-shrink-0 ${
                        isDone
                          ? 'bg-emerald-500 text-white'
                          : isCurrent
                          ? 'bg-[#FF6A1A] text-white'
                          : 'bg-white/10 text-white/70'
                      }`}
                    >
                      {isDone ? '✓' : isSkipped ? '–' : idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11.5px] font-bold text-white truncate">{ex.name}</p>
                      <p className="text-[9.5px] text-white/65 tabular-nums">
                        {ex.sets} sets ×{' '}
                        {ex.targetType === 'hold'
                          ? `${ex.targetValue}s`
                          : `${ex.targetValue} reps`}{' '}
                        • Rest {ex.restSec}s
                      </p>
                    </div>
                  </div>

                  <span
                    className={`text-[9.5px] font-bold flex-shrink-0 tabular-nums ${
                      isDone
                        ? 'text-emerald-300'
                        : isCurrent
                        ? 'text-[#FF6A1A]'
                        : isSkipped
                        ? 'text-amber-200'
                        : 'text-white/45'
                    }`}
                  >
                    {isDone
                      ? `${ex.setsLog.length}/${ex.sets}`
                      : isCurrent
                      ? `Set ${workoutSession.currentSetNum}/${ex.sets}`
                      : isSkipped
                      ? 'Skipped'
                      : 'Queued'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
