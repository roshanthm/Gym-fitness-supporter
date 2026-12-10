import { useEffect, useState } from 'react';
import { computeWorkoutDurationSec, useAxion } from '../../context/AxionContext';
import { formatElapsedDuration, formatRestDuration } from '../../data/workoutsData';
import {
  ExerciseMediaBox,
  IconCamera,
  IconCheck,
  IconClock,
  IconPause,
  IconPlay,
  IconSkip,
} from './WorkoutIcons';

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

  const restTotal = Math.max(1, Number(workoutSession.restTotalSec || 1));
  const restRatio =
    workoutSession.phase === 'rest'
      ? Math.max(0, Math.min(1, restRemainingSec / restTotal))
      : 0;
  const restRingRadius = 58;
  const restRingCircumference = 2 * Math.PI * restRingRadius;
  const restRingOffset = restRingCircumference * (1 - restRatio);

  const nextAfterRest =
    curEx && workoutSession.currentSetNum <= curEx.sets
      ? `${curEx.name} — Set ${workoutSession.currentSetNum} of ${curEx.sets}`
      : nextEx
      ? `${nextEx.name} — Set 1 of ${nextEx.sets}`
      : 'Workout Complete';

  return (
    <div id="workout-guided-runner" className="space-y-4">
      {/* Slim Top Session Telemetry Rail */}
      <div className="rounded-[22px] bg-[#0B1622]/85 border border-white/10 overflow-hidden">
        {/* Continuous Overall Progress Bar */}
        <div className="w-full h-1 bg-white/[0.08]">
          <div
            className="h-full bg-[#FF6A1A] transition-all duration-300"
            style={{ width: `${overallPct}%` }}
          />
        </div>

        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 text-[10px] font-bold uppercase tracking-[0.14em]">
              <span className="text-[#FF6A1A]">
                {workoutSession.phase === 'paused'
                  ? 'Paused'
                  : workoutSession.phase === 'rest'
                  ? 'Recovery'
                  : 'In Session'}
              </span>
              <span className="text-white/25">·</span>
              <span className="inline-flex items-center gap-1 text-white/75 tabular-nums">
                <IconClock className="w-3 h-3 text-white/55" />
                {formatElapsedDuration(elapsedSec)}
              </span>
              <span className="text-white/25">·</span>
              <span className="text-white/60 tabular-nums">
                {completedSets}/{totalSets} sets ({doneExercises}/{workoutSession.exercises.length})
              </span>
            </div>
            <h3 className="text-[17px] font-extrabold text-white mt-0.5 leading-tight truncate">
              {workoutSession.planName}
            </h3>
          </div>

          <div className="flex items-center gap-2">
            {workoutSession.phase === 'paused' ? (
              <button
                id="runner-resume-btn"
                type="button"
                onClick={resumeWorkout}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/45 text-[11px] font-bold text-emerald-200 transition hover:bg-emerald-500/30"
              >
                <IconPlay className="w-3 h-3" />
                <span>Resume</span>
              </button>
            ) : (
              <button
                id="runner-pause-btn"
                type="button"
                onClick={pauseWorkout}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.13] border border-white/12 text-[11px] font-bold text-white transition"
              >
                <IconPause className="w-3 h-3" />
                <span>Pause</span>
              </button>
            )}

            <button
              id="runner-end-btn"
              type="button"
              onClick={endWorkoutEarly}
              className="px-3.5 py-1.5 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-[11px] font-bold text-rose-200 transition"
            >
              End Workout
            </button>
          </div>
        </div>
      </div>

      {/* Main Split Stage: Active Exercise Focal View + Sequence Timeline */}
      <div
        className={
          compact
            ? 'space-y-3'
            : 'grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_330px] gap-4 items-start'
        }
      >
        {/* Active Phase Visual Stage */}
        <div className="rounded-[26px] bg-[#0B1622]/85 border border-white/12 overflow-hidden shadow-[0_24px_48px_rgba(4,10,18,0.42)]">
          {workoutSession.phase === 'rest' ? (
            <div id="runner-rest-card" className="p-5 sm:p-6 space-y-5 text-center">
              <div className="space-y-1">
                <span className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#FF6A1A]">
                  Rest &amp; Recovery
                </span>
                <p className="text-[12px] text-white/60">
                  Catch your breath before the next working set
                </p>
              </div>

              {/* Circular SVG Countdown Gauge */}
              <div className="relative w-36 h-36 mx-auto flex items-center justify-center">
                <svg className="w-36 h-36 -rotate-90" viewBox="0 0 140 140">
                  <circle
                    cx="70"
                    cy="70"
                    r={restRingRadius}
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="7"
                  />
                  <circle
                    cx="70"
                    cy="70"
                    r={restRingRadius}
                    fill="none"
                    stroke="#FF6A1A"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={restRingCircumference}
                    strokeDashoffset={restRingOffset}
                    style={{ transition: 'stroke-dashoffset 0.25s linear' }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[36px] font-extrabold text-white leading-none tabular-nums tracking-tight">
                    {formatRestDuration(restRemainingSec)}
                  </span>
                  <span className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/45 mt-1">
                    Remaining
                  </span>
                </div>
              </div>

              {/* Up Next Preview with Exercise Visual */}
              {curEx && (
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 flex items-center gap-3 text-left max-w-md mx-auto">
                  <ExerciseMediaBox
                    poseId={curEx.poseId}
                    alt={curEx.name}
                    className="w-12 h-12 rounded-xl"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-white/45">
                      Up Next
                    </p>
                    <p className="text-[13px] font-bold text-white truncate">{nextAfterRest}</p>
                    <p className="text-[10.5px] text-white/65 tabular-nums">
                      Target: {targetLabel} · {curEx.cameraView}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => adjustRest(15)}
                  className="px-4 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.13] border border-white/12 text-[11px] font-bold text-white transition"
                >
                  +15s Rest
                </button>
                <button
                  id="runner-skip-rest-btn"
                  type="button"
                  onClick={skipRest}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full orange-glow-btn text-[11.5px] font-extrabold text-white"
                >
                  <span>Skip Rest &amp; Continue</span>
                  <IconSkip className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : workoutSession.phase === 'paused' ? (
            <div id="runner-paused-card" className="p-6 sm:p-8 space-y-4 text-center">
              <div className="w-14 h-14 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-200 flex items-center justify-center mx-auto">
                <IconPause className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-200">
                  Workout Paused
                </p>
                <h4 className="text-[20px] font-extrabold text-white">
                  {curEx?.name} — Set {workoutSession.currentSetNum} of {curEx?.sets}
                </h4>
                <p className="text-[11.5px] text-white/60 max-w-md mx-auto leading-relaxed">
                  Elapsed timer and Pose AI camera tracking are paused. Resume whenever you are
                  ready to continue.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={resumeWorkout}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full orange-glow-btn text-[12px] font-extrabold text-white"
                >
                  <IconPlay className="w-3.5 h-3.5" />
                  <span>Resume Workout</span>
                </button>
                <button
                  type="button"
                  onClick={skipCurrentExercise}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white/[0.07] hover:bg-white/[0.12] border border-white/12 text-[11px] font-bold text-amber-200 transition"
                >
                  <IconSkip className="w-3.5 h-3.5" />
                  <span>Skip Exercise</span>
                </button>
              </div>
            </div>
          ) : (
            curEx && (
              <div id="runner-current-exercise-card">
                {/* Large Current-Exercise Visual Header */}
                <div
                  className={`relative w-full overflow-hidden ${
                    compact ? 'h-[132px]' : 'h-[188px]'
                  }`}
                >
                  <ExerciseMediaBox
                    poseId={curEx.poseId}
                    alt={curEx.name}
                    className="w-full h-full rounded-none"
                    overlayClassName=""
                  />
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(8,15,24,0.35) 0%, rgba(10,19,30,0.65) 55%, rgba(11,22,34,0.98) 100%)',
                    }}
                  />

                  <div className="absolute top-3.5 inset-x-4 flex items-center justify-between gap-2">
                    <span className="px-2.5 py-1 rounded-full bg-[#0B1622]/80 backdrop-blur-md border border-white/15 text-[9.5px] font-bold uppercase tracking-[0.12em] text-white/90">
                      Movement {workoutSession.currentExIdx + 1} of{' '}
                      {workoutSession.exercises.length}
                    </span>

                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0B1622]/80 backdrop-blur-md border text-[9.5px] font-bold ${
                        autoSupported
                          ? backendMeta?.has_form_correction
                            ? 'border-emerald-400/40 text-emerald-300'
                            : 'border-sky-400/40 text-sky-200'
                          : 'border-amber-400/40 text-amber-200'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          autoSupported
                            ? backendMeta?.has_form_correction
                              ? 'bg-emerald-400'
                              : 'bg-sky-400'
                            : 'bg-amber-300'
                        }`}
                      />
                      {autoSupported
                        ? backendMeta?.has_form_correction
                          ? 'ML Form Coach Ready'
                          : 'RTMPose Counter Ready'
                        : 'Auto-Tracking Offline'}
                    </span>
                  </div>

                  <div className="absolute bottom-3 inset-x-4 sm:inset-x-5 flex items-end justify-between gap-3">
                    <div>
                      <h4
                        className={`${
                          compact ? 'text-[20px]' : 'text-[26px]'
                        } font-extrabold text-white leading-tight tracking-tight`}
                      >
                        {curEx.name}
                      </h4>
                      <p className="text-[11px] font-semibold text-white/70 inline-flex items-center gap-1.5 mt-0.5">
                        <IconCamera className="w-3.5 h-3.5 text-[#FF6A1A]" />
                        <span>{curEx.cameraView}</span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Focused Set Prescription & Controls */}
                <div className="p-4 sm:p-5 space-y-4">
                  {/* Current Set Pips + Target Prescription Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-white/[0.08]">
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/45">
                        Current Set
                      </p>
                      <div className="flex items-center gap-3">
                        <span className="text-[22px] font-extrabold text-white leading-none tabular-nums">
                          Set {workoutSession.currentSetNum}
                          <span className="text-white/45 text-[14px] font-bold">
                            {' '}
                            / {curEx.sets}
                          </span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          {Array.from({ length: curEx.sets }).map((_, i) => {
                            const setIdx = i + 1;
                            const isSetDone = setIdx <= curEx.setsLog.length;
                            const isSetNow = setIdx === workoutSession.currentSetNum;
                            return (
                              <span
                                key={setIdx}
                                className={`h-2 rounded-full transition-all ${
                                  isSetDone
                                    ? 'w-4 bg-emerald-400'
                                    : isSetNow
                                    ? 'w-6 bg-[#FF6A1A]'
                                    : 'w-2 bg-white/15'
                                }`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-5">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/45">
                          Target
                        </p>
                        <p className="text-[22px] font-extrabold text-[#FF6A1A] leading-none tabular-nums mt-1">
                          {curEx.targetValue}
                          <span className="text-[12px] font-bold text-white/75 ml-1">
                            {curEx.targetType === 'hold' ? 'sec' : 'reps'}
                          </span>
                        </p>
                      </div>
                      <div className="pl-4 border-l border-white/10">
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/45">
                          Rest
                        </p>
                        <p className="text-[18px] font-extrabold text-white leading-none tabular-nums mt-1">
                          {curEx.restSec}s
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Form Cue */}
                  <p className="text-[11.5px] text-white/75 leading-relaxed">
                    {curEx.instructions}
                  </p>

                  {/* Logged Set History Pills */}
                  {curEx.setsLog.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {curEx.setsLog.map((s) => (
                        <span
                          key={s.setNum}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/12 border border-emerald-400/30 text-[10px] font-bold text-emerald-200 tabular-nums"
                        >
                          <IconCheck className="w-3 h-3 text-emerald-300" />
                          <span>
                            Set {s.setNum}:{' '}
                            {s.trackingMode === 'manual'
                              ? 'Manual'
                              : s.targetType === 'hold'
                              ? `${s.recordedCount}s`
                              : `${s.recordedCount} reps`}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Focused Action Controls */}
                  <div className="space-y-2.5 pt-1">
                    <button
                      id="runner-launch-pose-btn"
                      type="button"
                      onClick={launchCurrentWorkoutExerciseInPoseAi}
                      className="w-full py-3 rounded-full orange-glow-btn text-[12.5px] font-extrabold text-white flex items-center justify-center gap-2"
                    >
                      <IconPlay className="w-4 h-4" />
                      <span>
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
                        className="py-2 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-[10.5px] font-bold text-white/90 transition"
                      >
                        {autoSupported ? 'Complete Set Manually' : 'Mark Done (Manual)'}
                      </button>

                      <button
                        id="runner-skip-ex-btn"
                        type="button"
                        onClick={skipCurrentExercise}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-[10.5px] font-bold text-amber-200 transition"
                      >
                        <IconSkip className="w-3.5 h-3.5" />
                        <span>Skip Exercise</span>
                      </button>
                    </div>

                    {!autoSupported && (
                      <p className="text-[10px] text-amber-200/80 text-center">
                        Automatic Pose AI tracking is currently unavailable for this session. Manual
                        completion records honestly without inventing AI rep counts.
                      </p>
                    )}
                  </div>

                  {nextEx && (
                    <div className="pt-2.5 border-t border-white/[0.08] flex items-center justify-between text-[10.5px] text-white/55">
                      <span>Up Next</span>
                      <span className="font-bold text-white/90">
                        {nextEx.name} · {nextEx.sets} ×{' '}
                        {nextEx.targetType === 'hold'
                          ? `${nextEx.targetValue}s`
                          : `${nextEx.targetValue} reps`}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )
          )}
        </div>

        {/* Right Column: Connected Sequence Timeline */}
        <div className="rounded-[24px] bg-[#0B1622]/78 border border-white/10 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-white/45">
                Workout Roadmap
              </p>
              <h4 className="text-[13px] font-bold text-white mt-0.5">Session Sequence</h4>
            </div>
            <span className="text-[10px] font-semibold text-white/50 tabular-nums">
              {doneExercises}/{workoutSession.exercises.length} done
            </span>
          </div>

          <div className="space-y-2">
            {workoutSession.exercises.map((ex, idx) => {
              const isCurrent = idx === workoutSession.currentExIdx;
              const isDone = ex.status === 'completed';
              const isSkipped = ex.status === 'skipped';

              return (
                <div
                  key={`${ex.poseId}-${idx}`}
                  className={`rounded-2xl p-2.5 flex items-center gap-2.5 transition-all ${
                    isCurrent
                      ? 'bg-[#122436] ring-1 ring-[#FF6A1A]/80 shadow-[0_8px_20px_rgba(255,106,26,0.12)]'
                      : isDone
                      ? 'bg-emerald-500/[0.08] ring-1 ring-emerald-400/25'
                      : isSkipped
                      ? 'bg-white/[0.02] opacity-50'
                      : 'bg-white/[0.035] ring-1 ring-white/[0.06]'
                  }`}
                >
                  <div className="relative flex-shrink-0">
                    <ExerciseMediaBox
                      poseId={ex.poseId}
                      alt={ex.name}
                      className={`w-10 h-10 rounded-xl ${isSkipped ? 'grayscale' : ''}`}
                    />
                    <span
                      className={`absolute -top-1 -left-1 w-4 h-4 rounded-full text-[8.5px] font-extrabold flex items-center justify-center ${
                        isDone
                          ? 'bg-emerald-500 text-white'
                          : isCurrent
                          ? 'bg-[#FF6A1A] text-white'
                          : 'bg-[#0B1622] border border-white/25 text-white/75'
                      }`}
                    >
                      {isDone ? (
                        <IconCheck className="w-2.5 h-2.5" />
                      ) : isSkipped ? (
                        '–'
                      ) : (
                        idx + 1
                      )}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-[11.5px] font-bold truncate ${
                        isSkipped ? 'line-through text-white/60' : 'text-white'
                      }`}
                    >
                      {ex.name}
                    </p>
                    <p className="text-[9.5px] text-white/55 tabular-nums">
                      {ex.sets} ×{' '}
                      {ex.targetType === 'hold' ? `${ex.targetValue}s` : `${ex.targetValue} reps`} ·{' '}
                      {ex.restSec}s rest
                    </p>
                  </div>

                  <span
                    className={`text-[9.5px] font-bold flex-shrink-0 tabular-nums ${
                      isDone
                        ? 'text-emerald-300'
                        : isCurrent
                        ? 'text-[#FF6A1A]'
                        : isSkipped
                        ? 'text-amber-200'
                        : 'text-white/40'
                    }`}
                  >
                    {isDone
                      ? `${ex.setsLog.length}/${ex.sets}`
                      : isCurrent
                      ? `Set ${workoutSession.currentSetNum}/${ex.sets}`
                      : isSkipped
                      ? 'Skipped'
                      : 'Upcoming'}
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
