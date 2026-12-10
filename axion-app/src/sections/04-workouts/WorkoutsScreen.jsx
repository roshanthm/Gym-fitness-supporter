import { useMemo, useState } from 'react';
import BottomDock from '../../components/common/BottomDock';
import StatusBar from '../../components/common/StatusBar';
import { useAxion } from '../../context/AxionContext';
import { WORKOUT_PLANS, formatElapsedDuration } from '../../data/workoutsData';
import {
  ExerciseMediaBox,
  IconArrowRight,
  IconCamera,
  IconClock,
  IconDumbbell,
  IconPlay,
  IconRefresh,
} from './WorkoutIcons';
import WorkoutRunnerView from './WorkoutRunnerView';
import WorkoutSummaryView from './WorkoutSummaryView';

const WORKOUT_CATEGORIES = ['All', 'Full Body', 'Strength', 'Core'];

export default function WorkoutsScreen() {
  const {
    activeScreen,
    setActiveScreen,
    viewMode,
    poseExercises,
    backendConnected,
    backendStats,
    statsLoading,
    refreshStats,
    workoutSession,
    guidedWorkoutHistory,
    startGuidedWorkout,
    launchPoseExercise,
  } = useAxion();

  const [categoryFilter, setCategoryFilter] = useState('All');
  const [selectedPlanId, setSelectedPlanId] = useState(WORKOUT_PLANS[0].id);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const filteredPlans = useMemo(() => {
    if (categoryFilter === 'All') return WORKOUT_PLANS;
    return WORKOUT_PLANS.filter((p) => p.category === categoryFilter);
  }, [categoryFilter]);

  const selectedPlan = useMemo(
    () =>
      filteredPlans.find((p) => p.id === selectedPlanId) ||
      filteredPlans[0] ||
      WORKOUT_PLANS[0],
    [filteredPlans, selectedPlanId]
  );

  const poseMetaMap = useMemo(() => {
    const map = {};
    poseExercises.forEach((ex) => {
      map[ex.id] = ex;
    });
    return map;
  }, [poseExercises]);

  const isDesktop = viewMode === 'desktop';
  const compact = !isDesktop;
  const inProgress = workoutSession?.status === 'in_progress';
  const inSummary = workoutSession?.status === 'summary';

  const dockItems = [
    {
      key: 'home',
      title: 'Home Dashboard',
      target: 2,
      variantClass: 'glass-btn',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z" />
        </svg>
      ),
    },
    {
      key: 'workouts',
      title: 'Workouts',
      target: 4,
      variantClass: 'active',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M6.5 9.5v5M17.5 9.5v5M4 10.5v3M20 10.5v3M6.5 12h11" />
        </svg>
      ),
    },
    {
      key: 'diet',
      title: 'Diet Plan',
      target: 5,
      variantClass: 'glass-btn',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
          />
        </svg>
      ),
    },
    {
      key: 'pose',
      title: 'Pose AI Trainer',
      target: 7,
      variantClass: 'orange-glow-btn',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
        </svg>
      ),
    },
  ];

  const todayTotalReps = Number(backendStats?.today?.total_reps ?? 0);
  const weekDaysWorked = Number(backendStats?.week?.days_worked_out ?? 0);
  const weeklyGoalDays = Math.max(1, Number(backendStats?.goals?.weekly?.total_workouts ?? 5));
  const weekTotalReps = Number(backendStats?.week?.total_reps ?? 0);
  const recentBackendSets = Array.isArray(backendStats?.recent_sessions)
    ? backendStats.recent_sessions.slice(0, 4)
    : [];

  const totalPlanSets = selectedPlan.exercises.reduce((acc, ex) => acc + ex.sets, 0);
  const weekRingRatio = Math.min(1, weekDaysWorked / weeklyGoalDays);
  const ringCircumference = 2 * Math.PI * 22;
  const ringOffset = ringCircumference * (1 - weekRingRatio);

  function handleSelectPlan(planId) {
    setSelectedPlanId(planId);
    setHeroImgFailed(false);
  }

  const trainingLedgerRail = (
    <aside className="rounded-[24px] bg-[#0B1622]/78 border border-white/10 overflow-hidden divide-y divide-white/[0.08] min-w-0">
      {/* Training Statistics Section (/api/stats) */}
      <div className="p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/45">
              Telemetry Ledger
            </p>
            <h4 className="text-[13.5px] font-bold text-white mt-0.5">Training Statistics</h4>
          </div>
          <button
            type="button"
            onClick={refreshStats}
            disabled={statsLoading}
            title="Sync with FitFusion backend"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[10px] font-semibold text-white/80 transition disabled:opacity-45"
          >
            <IconRefresh className={`w-3 h-3 ${statsLoading ? 'animate-spin' : ''}`} />
            <span>{statsLoading ? 'Syncing' : 'Sync'}</span>
          </button>
        </div>

        {backendStats ? (
          <div className="flex items-center gap-3.5 pt-0.5">
            {/* Weekly Consistency Circular Ring */}
            <div className="relative w-14 h-14 flex items-center justify-center flex-shrink-0">
              <svg className="w-14 h-14 -rotate-90" viewBox="0 0 56 56">
                <circle
                  cx="28"
                  cy="28"
                  r="22"
                  fill="none"
                  stroke="rgba(255,255,255,0.09)"
                  strokeWidth="4.5"
                />
                <circle
                  cx="28"
                  cy="28"
                  r="22"
                  fill="none"
                  stroke="#FF6A1A"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <span className="absolute text-[11px] font-extrabold text-white tabular-nums">
                {weekDaysWorked}/{weeklyGoalDays}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 flex-1 min-w-0">
              <div>
                <p className="text-[9.5px] uppercase tracking-wider text-white/50 font-semibold">
                  Today Logged
                </p>
                <p className="text-[22px] font-extrabold text-[#FF6A1A] leading-tight tabular-nums mt-0.5">
                  {todayTotalReps}
                </p>
                <p className="text-[9.5px] text-white/45">reps / hold sec</p>
              </div>
              <div>
                <p className="text-[9.5px] uppercase tracking-wider text-white/50 font-semibold">
                  Week Volume
                </p>
                <p className="text-[22px] font-extrabold text-white leading-tight tabular-nums mt-0.5">
                  {weekTotalReps}
                </p>
                <p className="text-[9.5px] text-white/45">active days: {weekDaysWorked}</p>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-white/55 leading-relaxed">
            {backendConnected
              ? 'No workout sets recorded on backend yet.'
              : 'Connect FastAPI backend to load daily training volume and weekly consistency.'}
          </p>
        )}

        {recentBackendSets.length > 0 && (
          <div className="pt-1 space-y-1.5">
            <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-white/40">
              Latest Pose AI Sets
            </p>
            <div className="divide-y divide-white/[0.06]">
              {recentBackendSets.map((item, idx) => (
                <div
                  key={`${item.timestamp}-${item.exercise}-${idx}`}
                  className="py-1.5 flex items-center justify-between gap-2 text-[10.5px]"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">
                      {String(item.exercise || '')
                        .replace(/_/g, ' ')
                        .replace(/\b\w/g, (c) => c.toUpperCase())}
                    </p>
                    <p className="text-[9px] text-white/45 truncate tabular-nums">
                      {item.timestamp}
                    </p>
                  </div>
                  <span className="font-bold text-white/90 tabular-nums flex-shrink-0">
                    {item.count} {item.exercise === 'plank' ? 's' : 'reps'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Training History Section (Guided Workouts) */}
      <div className="p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/45">
              Session History
            </p>
            <h4 className="text-[13.5px] font-bold text-white mt-0.5">
              Recent Guided Workouts
            </h4>
          </div>
          <span className="text-[10px] font-semibold text-white/45 tabular-nums">
            {guidedWorkoutHistory.length} total
          </span>
        </div>

        {guidedWorkoutHistory.length === 0 ? (
          <p className="text-[11px] text-white/50 leading-relaxed">
            Finish or log a guided workout to view session duration, set completion, and recorded
            reps here.
          </p>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {guidedWorkoutHistory.slice(0, 4).map((hist) => {
              const endedEarly = hist.completionStatus === 'ended_early';
              const skippedSome = hist.completionStatus === 'completed_with_skips';
              return (
                <div key={hist.sessionId} className="py-2 first:pt-0.5 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-white truncate">
                      {hist.planName}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[8.5px] font-bold uppercase tracking-wide flex-shrink-0 ${
                        endedEarly
                          ? 'bg-rose-500/15 text-rose-200'
                          : skippedSome
                          ? 'bg-amber-500/15 text-amber-200'
                          : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {endedEarly
                        ? 'Ended Early'
                        : skippedSome
                        ? `Partial (${hist.exercisesCompleted}/${hist.exercisesTotal})`
                        : 'Completed'}
                    </span>
                  </div>
                  <p className="text-[10px] text-white/55 tabular-nums">
                    {hist.setsCompleted}/{hist.setsTotal} sets ·{' '}
                    {formatElapsedDuration(hist.durationSec)}
                    {hist.totalReps > 0 ? ` · ${hist.totalReps} reps` : ''}
                    {hist.totalHoldSec > 0 ? ` · ${hist.totalHoldSec}s hold` : ''}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );

  const overviewBody = (
    <div
      className={
        isDesktop
          ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_325px] gap-5 items-start'
          : 'space-y-4'
      }
    >
      <div className="space-y-5 min-w-0">
        {/* A. Editorial Hero Stage */}
        <div
          className={`relative rounded-[26px] overflow-hidden border border-white/12 shadow-[0_24px_48px_rgba(4,10,18,0.45)] ${
            isDesktop ? 'min-h-[250px] p-6' : 'min-h-[214px] p-4'
          } flex flex-col justify-between`}
        >
          {selectedPlan.bannerImage && !heroImgFailed ? (
            <img
              src={selectedPlan.bannerImage}
              alt={selectedPlan.name}
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover object-center scale-[1.02] brightness-[0.58] contrast-[1.08]"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#162d44] via-[#0e1e2e] to-[#08111b]" />
          )}

          {/* Directional Slate Vignette */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: isDesktop
                ? 'linear-gradient(95deg, rgba(8,15,24,0.96) 0%, rgba(11,22,34,0.84) 48%, rgba(11,22,34,0.32) 100%)'
                : 'linear-gradient(180deg, rgba(8,15,24,0.52) 0%, rgba(10,19,30,0.88) 58%, rgba(8,15,24,0.98) 100%)',
            }}
          />

          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#FF6A1A]">
              {selectedPlan.badge} · {selectedPlan.difficulty}
            </span>
            <span className="text-[10px] font-semibold text-white/65 tabular-nums">
              {selectedPlan.exercises.length} Movements
            </span>
          </div>

          <div className="relative z-10 mt-4 max-w-[540px] space-y-2.5">
            <div>
              <h3
                className={`${
                  isDesktop ? 'text-[28px]' : 'text-[21px]'
                } font-extrabold text-white leading-[1.12] tracking-tight`}
              >
                {selectedPlan.name}
              </h3>
              <p className="text-[12px] text-white/75 leading-relaxed mt-1.5">
                {selectedPlan.tagline} {isDesktop ? selectedPlan.description : ''}
              </p>
            </div>

            {/* Clean Typographic Metadata Strip */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 text-[11px] font-semibold text-white/85">
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <IconClock className="w-3.5 h-3.5 text-[#FF6A1A]" />
                ~{selectedPlan.estimatedMinutes} min
              </span>
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <IconDumbbell className="w-3.5 h-3.5 text-[#FF6A1A]" />
                {totalPlanSets} total sets
              </span>
              <span className="text-white/65">{selectedPlan.equipment.join(' · ')}</span>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                id="start-guided-workout-btn"
                type="button"
                onClick={() => startGuidedWorkout(selectedPlan.id)}
                className={`${
                  isDesktop ? 'px-5 py-2.5 text-[12px]' : 'w-full justify-center py-2.5 text-[11.5px]'
                } rounded-full orange-glow-btn font-extrabold text-white inline-flex items-center gap-2`}
              >
                <IconPlay className="w-3.5 h-3.5" />
                <span>Start Guided Workout</span>
              </button>

              {isDesktop && (
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-white/65">
                  <span className="uppercase tracking-wider text-white/40 font-bold">Focus:</span>
                  <span>{selectedPlan.targetMuscles.join(' · ')}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mobile Metadata Summary (kept clean without extra boxed clutter) */}
        {!isDesktop && (
          <div className="px-0.5 space-y-1.5">
            <p className="text-[11px] text-white/65 leading-relaxed">{selectedPlan.description}</p>
            <div className="flex flex-wrap gap-1.5">
              {selectedPlan.targetMuscles.map((m) => (
                <span
                  key={m}
                  className="px-2 py-0.5 rounded-full bg-white/[0.06] text-[9.5px] font-medium text-white/80"
                >
                  {m}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* B. Workout Discovery Section */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap px-0.5">
            <h4 className="text-[13px] font-bold text-white tracking-tight">
              Training Programs
            </h4>
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {WORKOUT_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-full text-[10.5px] font-semibold transition-colors whitespace-nowrap ${
                    categoryFilter === cat
                      ? 'bg-white text-[#0B1622] font-bold'
                      : 'text-white/60 hover:text-white hover:bg-white/[0.07]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div
            id="workout-plan-selector"
            className={
              isDesktop
                ? 'grid grid-cols-2 sm:grid-cols-4 gap-2.5'
                : 'flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1'
            }
          >
            {filteredPlans.map((plan) => {
              const active = plan.id === selectedPlan.id;
              return (
                <button
                  key={plan.id}
                  id={`select-plan-${plan.id}`}
                  type="button"
                  onClick={() => handleSelectPlan(plan.id)}
                  className={`group relative rounded-2xl overflow-hidden text-left transition-all ${
                    isDesktop ? 'w-full' : 'min-w-[162px] flex-shrink-0'
                  } ${
                    active
                      ? 'bg-[#122436] ring-1 ring-[#FF6A1A] shadow-[0_10px_24px_rgba(255,106,26,0.16)]'
                      : 'bg-[#0B1622]/75 ring-1 ring-white/10 hover:ring-white/25'
                  }`}
                >
                  {/* Cropped Program Thumbnail Header */}
                  <div className="relative h-16 w-full overflow-hidden bg-[#102132]">
                    <img
                      src={plan.bannerImage}
                      alt={plan.name}
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="w-full h-full object-cover brightness-[0.65] group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B1622] via-[#0B1622]/30 to-transparent" />
                    <span
                      className={`absolute top-2 left-2.5 text-[8.5px] font-extrabold uppercase tracking-[0.12em] ${
                        active ? 'text-[#FF6A1A]' : 'text-white/75'
                      }`}
                    >
                      {plan.category}
                    </span>
                  </div>

                  <div className="p-2.5 pt-1.5 space-y-1">
                    <p className="text-[12px] font-bold text-white leading-snug truncate">
                      {plan.name}
                    </p>
                    <p className="text-[9.5px] text-white/55 tabular-nums">
                      ~{plan.estimatedMinutes} min · {plan.exercises.length} exercises
                    </p>
                  </div>

                  {/* Active bottom bar accent */}
                  {active && (
                    <div className="absolute inset-x-0 bottom-0 h-[2.5px] bg-[#FF6A1A]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* C. Structured Exercise Sequence (Unified Editorial List) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-0.5">
            <h4 className="text-[13px] font-bold text-white tracking-tight">
              Movement Sequence
            </h4>
            <span className="text-[10.5px] text-white/55 tabular-nums">
              {selectedPlan.exercises.length} movements · {totalPlanSets} sets
            </span>
          </div>

          <div className="rounded-[24px] bg-[#0B1622]/78 border border-white/10 divide-y divide-white/[0.07]">
            {selectedPlan.exercises.map((ex, idx) => {
              const meta = poseMetaMap[ex.poseId];
              const isMl = Boolean(backendConnected && meta?.has_form_correction);
              const isRtm = Boolean(backendConnected && !isMl && meta?.supports_rtmpose);
              const aiLabel = !backendConnected
                ? 'Backend Offline'
                : isMl
                ? 'ML Form Coach'
                : isRtm
                ? 'RTMPose AI'
                : 'Manual Only';

              return (
                <div
                  key={`${ex.poseId}-${idx}`}
                  className="p-3 sm:p-3.5 flex items-start gap-3 hover:bg-white/[0.025] transition-colors"
                >
                  {/* Visual Identifier Thumbnail + Step Number */}
                  <div className="relative flex-shrink-0">
                    <ExerciseMediaBox
                      poseId={ex.poseId}
                      alt={ex.name}
                      className={isDesktop ? 'w-14 h-14 rounded-xl' : 'w-11 h-11 rounded-xl'}
                    />
                    <span className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-[#0B1622] border border-white/20 text-[9.5px] font-extrabold text-white flex items-center justify-center tabular-nums shadow">
                      {idx + 1}
                    </span>
                  </div>

                  {/* Exercise Prescription & Instructions */}
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <p className="text-[13px] font-bold text-white leading-tight">
                          {ex.name}
                        </p>
                        <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-white/65">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isMl
                                ? 'bg-emerald-400'
                                : isRtm
                                ? 'bg-sky-400'
                                : 'bg-white/30'
                            }`}
                          />
                          {aiLabel}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => launchPoseExercise(ex.poseId)}
                        title={`Practice ${ex.name} individually in Pose AI`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-[#FF6A1A]/20 text-[10px] font-bold text-[#FF6A1A] transition flex-shrink-0"
                      >
                        <span>Solo AI</span>
                        <IconArrowRight className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] font-semibold text-white/80 tabular-nums">
                      <span>
                        {ex.sets} sets ×{' '}
                        {ex.targetType === 'hold'
                          ? `${ex.targetValue}s hold`
                          : `${ex.targetValue} reps`}
                      </span>
                      <span className="text-white/30">·</span>
                      <span className="text-white/60">Rest {ex.restSec}s</span>
                      <span className="text-white/30">·</span>
                      <span className="inline-flex items-center gap-1 text-white/60">
                        <IconCamera className="w-3 h-3" />
                        {ex.cameraView}
                      </span>
                    </div>

                    <p className="text-[10.5px] text-white/55 leading-relaxed">
                      {ex.instructions}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {trainingLedgerRail}
    </div>
  );

  const activeContent = inProgress ? (
    <WorkoutRunnerView compact={compact} />
  ) : inSummary ? (
    <WorkoutSummaryView compact={compact} />
  ) : (
    overviewBody
  );

  return (
    <section
      id="phone-4"
      className={`phone-frame${activeScreen === 4 ? ' active-highlight' : ''}`}
      aria-label="Screen 04: Workouts"
    >
      <div className="phone-screen screen-4-bg">
        {isDesktop ? (
          <div className="flex flex-col h-full min-h-0">
            <div className="px-6 pt-4 pb-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveScreen(2)}
                  className="w-9 h-9 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 flex items-center justify-center text-white/90 transition"
                  title="Back to Activity"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-[16px] font-extrabold text-white tracking-tight">
                      Workouts
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                        inProgress
                          ? 'bg-[#FF6A1A]/20 text-[#FF6A1A]'
                          : inSummary
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-white/[0.08] text-white/65'
                      }`}
                    >
                      {inProgress ? 'In Session' : inSummary ? 'Session Report' : 'Guided Programs'}
                    </span>
                  </div>
                  <p className="text-[10.5px] text-white/50">
                    Structured sets, Pose AI tracking, recovery timers, and backend stats
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveScreen(7)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/12 text-[11px] font-bold text-[#FF6A1A] transition"
              >
                <span>Open Pose AI</span>
                <IconArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-5 lg:p-6 flex-1 overflow-y-auto no-scrollbar">
              {activeContent}
            </div>
          </div>
        ) : (
          <>
            <div className="px-5 pt-3.5">
              <StatusBar showWifi={false} />

              <div className="header-row">
                <button
                  type="button"
                  onClick={() => setActiveScreen(2)}
                  className="circle-icon-btn glass-btn"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <div className="px-4 py-1.5 rounded-full glass-btn text-[11px] font-semibold text-white/95">
                  {inProgress ? 'Active Session' : inSummary ? 'Workout Report' : 'Workouts'}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveScreen(7)}
                  className="circle-icon-btn glass-btn text-[#FF6A1A] font-bold text-xs"
                >
                  AI
                </button>
              </div>
            </div>

            <div className="scroll-area px-4 mt-2.5 pb-2">
              {activeContent}
            </div>

            <BottomDock items={dockItems} />
          </>
        )}
      </div>
    </section>
  );
}
