import { useMemo, useState } from 'react';
import BottomDock from '../../components/common/BottomDock';
import StatusBar from '../../components/common/StatusBar';
import { useAxion } from '../../context/AxionContext';
import { WORKOUT_PLANS, formatElapsedDuration } from '../../data/workoutsData';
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
  const weeklyGoalDays = Number(backendStats?.goals?.weekly?.total_workouts ?? 5);
  const weekTotalReps = Number(backendStats?.week?.total_reps ?? 0);
  const recentBackendSets = Array.isArray(backendStats?.recent_sessions)
    ? backendStats.recent_sessions.slice(0, 4)
    : [];

  const statsAndHistorySidebar = (
    <aside className="space-y-3 min-w-0">
      {/* Real Backend Workout Stats Card (/api/stats) */}
      <div className="glass-subcard rounded-[22px] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-[12px] font-bold text-white">Training Stats</h4>
            <p className="text-[9.5px] text-white/55">
              {backendConnected ? 'Synced with FitFusion /api/stats' : 'Backend offline'}
            </p>
          </div>
          <button
            type="button"
            onClick={refreshStats}
            disabled={statsLoading}
            className="px-2 py-1 rounded-full glass-btn text-[9.5px] font-bold text-white/85 disabled:opacity-50"
          >
            {statsLoading ? '...' : '↻ Sync'}
          </button>
        </div>

        {backendStats ? (
          <>
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-xl bg-[#0B1622]/75 border border-white/10 p-2.5">
                <p className="text-[9px] text-white/55 uppercase font-semibold">Today Logged</p>
                <p className="text-[18px] font-extrabold text-[#FF6A1A] tabular-nums mt-0.5">
                  {todayTotalReps}
                </p>
                <p className="text-[9px] text-white/55">reps / hold sec</p>
              </div>
              <div className="rounded-xl bg-[#0B1622]/75 border border-white/10 p-2.5">
                <p className="text-[9px] text-white/55 uppercase font-semibold">Weekly Days</p>
                <p className="text-[18px] font-extrabold text-white tabular-nums mt-0.5">
                  {weekDaysWorked} / {weeklyGoalDays}
                </p>
                <p className="text-[9px] text-white/55 tabular-nums">{weekTotalReps} this week</p>
              </div>
            </div>

            {recentBackendSets.length > 0 && (
              <div className="space-y-1 pt-0.5">
                <p className="text-[9.5px] font-bold uppercase tracking-wider text-white/55">
                  Latest Saved Sets
                </p>
                {recentBackendSets.map((item, idx) => (
                  <div
                    key={`${item.timestamp}-${item.exercise}-${idx}`}
                    className="rounded-xl bg-white/5 px-2.5 py-1.5 flex items-center justify-between text-[10px]"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">
                        {String(item.exercise || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                      </p>
                      <p className="text-[9px] text-white/50 truncate">{item.timestamp}</p>
                    </div>
                    <span className="font-extrabold text-[#FF6A1A] tabular-nums flex-shrink-0">
                      {item.count} {item.exercise === 'plank' ? 'sec' : 'reps'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <p className="text-[10.5px] text-white/60">
            Start FastAPI backend to load daily targets and saved workout set totals.
          </p>
        )}
      </div>

      {/* Recent Guided Workout Sessions (Completed vs Ended Early) */}
      <div className="glass-subcard rounded-[22px] p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-[12px] font-bold text-white">Recent Guided Workouts</h4>
          <span className="text-[9.5px] text-white/55">{guidedWorkoutHistory.length} logged</span>
        </div>

        {guidedWorkoutHistory.length === 0 ? (
          <p className="text-[10.5px] text-white/60">
            Complete a guided workout to see session duration, completed sets, and form totals here.
          </p>
        ) : (
          <div className="space-y-1.5">
            {guidedWorkoutHistory.slice(0, 4).map((hist) => {
              const endedEarly = hist.completionStatus === 'ended_early';
              const skippedSome = hist.completionStatus === 'completed_with_skips';
              return (
                <div
                  key={hist.sessionId}
                  className="rounded-xl bg-[#0B1622]/65 border border-white/10 px-2.5 py-2 space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-white truncate">
                      {hist.planName}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[8.5px] font-bold flex-shrink-0 ${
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
                  <p className="text-[9.5px] text-white/65 tabular-nums">
                    {hist.setsCompleted}/{hist.setsTotal} sets • {formatElapsedDuration(hist.durationSec)}
                    {hist.totalReps > 0 ? ` • ${hist.totalReps} reps` : ''}
                    {hist.totalHoldSec > 0 ? ` • ${hist.totalHoldSec}s hold` : ''}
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
    <div className={isDesktop ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_330px] gap-4 items-start' : 'space-y-2.5'}>
      <div className="space-y-3 min-w-0">
        {/* Category Filter + Plan Selector */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[12px] font-bold text-white">Choose a Workout Plan</span>
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {WORKOUT_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={
                    categoryFilter === cat
                      ? 'px-2.5 py-1 rounded-full bg-[#FF6A1A] text-white text-[10px] font-bold whitespace-nowrap'
                      : 'px-2.5 py-1 rounded-full glass-btn text-white/80 text-[10px] font-semibold whitespace-nowrap'
                  }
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
                ? 'grid grid-cols-2 sm:grid-cols-4 gap-2'
                : 'flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5'
            }
          >
            {filteredPlans.map((plan) => {
              const active = plan.id === selectedPlan.id;
              return (
                <button
                  key={plan.id}
                  id={`select-plan-${plan.id}`}
                  type="button"
                  onClick={() => setSelectedPlanId(plan.id)}
                  className={`rounded-2xl p-2.5 border text-left transition-all ${
                    isDesktop ? 'w-full' : 'min-w-[168px] flex-shrink-0'
                  } ${
                    active
                      ? 'bg-[#FF6A1A]/20 border-[#FF6A1A] text-white shadow'
                      : 'glass-subcard border-white/12 text-white/80 hover:border-white/30'
                  }`}
                >
                  <span
                    className={`inline-block px-1.5 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wider ${
                      active ? 'bg-[#FF6A1A] text-white' : 'bg-white/10 text-white/75'
                    }`}
                  >
                    {plan.category}
                  </span>
                  <p className="text-[12px] font-extrabold text-white mt-1 truncate">
                    {plan.name}
                  </p>
                  <p className="text-[9.5px] text-white/65 mt-0.5 tabular-nums">
                    ~{plan.estimatedMinutes} min • {plan.exercises.length} exercises
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Workout Hero Banner */}
        <div
          className={`relative rounded-[24px] overflow-hidden border border-white/16 ${
            isDesktop ? 'h-[190px] p-5' : 'h-[152px] p-4'
          } flex flex-col justify-end shadow-lg`}
        >
          <img
            src={selectedPlan.bannerImage}
            alt={selectedPlan.name}
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = selectedPlan.bannerFallback;
            }}
            className="absolute inset-0 w-full h-full object-cover brightness-[0.62]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B1622] via-[#0B1622]/45 to-transparent" />
          <div className="relative z-10 flex flex-wrap items-end justify-between gap-3">
            <div>
              <span className="px-2 py-0.5 rounded bg-[#FF6A1A] text-[9px] font-extrabold uppercase tracking-wider text-white">
                {selectedPlan.badge}
              </span>
              <h3 className={`${isDesktop ? 'text-[22px]' : 'text-[19px]'} font-extrabold text-white mt-1 leading-tight`}>
                {selectedPlan.name}
              </h3>
              <p className="text-[11px] text-white/85 mt-0.5">
                ⏱ ~{selectedPlan.estimatedMinutes} min • 📊 {selectedPlan.difficulty} •{' '}
                {selectedPlan.exercises.length} Exercises
              </p>
            </div>

            {isDesktop && (
              <button
                id="start-guided-workout-btn"
                type="button"
                onClick={() => startGuidedWorkout(selectedPlan.id)}
                className="px-5 py-2.5 rounded-full orange-glow-btn text-[12px] font-extrabold text-white flex items-center gap-2 flex-shrink-0"
              >
                <span>▶ Start Guided Workout</span>
              </button>
            )}
          </div>
        </div>

        {!isDesktop && (
          <button
            id="start-guided-workout-btn"
            type="button"
            onClick={() => startGuidedWorkout(selectedPlan.id)}
            className="w-full py-3 rounded-full orange-glow-btn text-xs font-extrabold text-white flex items-center justify-center gap-2"
          >
            <span>▶ Start Guided Workout</span>
          </button>
        )}

        {/* Workout Metadata: About, Target Muscles, Equipment */}
        <div className="glass-subcard rounded-[20px] p-3.5 space-y-2.5">
          <div>
            <h4 className="text-[12px] font-bold text-white">About This Workout</h4>
            <p className="text-[10.5px] text-white/70 leading-relaxed mt-1">
              {selectedPlan.description}
            </p>
          </div>
          <div className={isDesktop ? 'grid grid-cols-2 gap-3' : 'space-y-2'}>
            <div>
              <p className="text-[9.5px] font-bold uppercase tracking-wider text-white/55 mb-1">
                Target Muscles
              </p>
              <div className="flex flex-wrap gap-1">
                {selectedPlan.targetMuscles.map((m) => (
                  <span
                    key={m}
                    className="px-2 py-0.5 rounded-full bg-white/8 border border-white/12 text-[9.5px] font-semibold text-white/90"
                  >
                    {m}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[9.5px] font-bold uppercase tracking-wider text-white/55 mb-1">
                Equipment
              </p>
              <div className="flex flex-wrap gap-1">
                {selectedPlan.equipment.map((eq) => (
                  <span
                    key={eq}
                    className="px-2 py-0.5 rounded-full bg-[#FF6A1A]/15 border border-[#FF6A1A]/35 text-[9.5px] font-semibold text-[#FF6A1A]"
                  >
                    {eq}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Structured Exercise Sequence */}
        <div>
          <div className="flex items-center justify-between px-0.5 mb-1.5">
            <span className="text-[12px] font-bold text-white">Exercise Sequence</span>
            <span className="text-[10px] font-semibold text-[#FF6A1A]">
              {selectedPlan.exercises.reduce((acc, ex) => acc + ex.sets, 0)} total sets
            </span>
          </div>
          <div className="space-y-2">
            {selectedPlan.exercises.map((ex, idx) => {
              const meta = poseMetaMap[ex.poseId];
              const aiStatus = !backendConnected
                ? 'Backend Offline'
                : meta?.has_form_correction
                ? 'ML Form Coach'
                : meta?.supports_rtmpose
                ? 'RTMPose AI'
                : 'Manual Only';

              return (
                <div
                  key={`${ex.poseId}-${idx}`}
                  className="glass-subcard rounded-2xl p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-[#FF6A1A]/20 text-[#FF6A1A] text-[11px] font-extrabold flex items-center justify-center flex-shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-[12px] font-bold text-white">{ex.name}</p>
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[8.5px] font-bold ${
                              meta?.has_form_correction
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : meta?.supports_rtmpose
                                ? 'bg-sky-500/15 text-sky-200'
                                : 'bg-white/10 text-white/60'
                            }`}
                          >
                            {aiStatus}
                          </span>
                        </div>
                        <p className="text-[10px] text-white/70 tabular-nums">
                          {ex.sets} sets •{' '}
                          {ex.targetType === 'hold'
                            ? `${ex.targetValue} sec hold`
                            : `${ex.targetValue} reps`}{' '}
                          • Rest {ex.restSec}s • {ex.cameraView}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => launchPoseExercise(ex.poseId)}
                      title={`Practice ${ex.name} individually in Pose AI`}
                      className="px-2.5 py-1 rounded-full glass-btn text-[9.5px] font-bold text-[#FF6A1A] flex-shrink-0"
                    >
                      Solo AI ›
                    </button>
                  </div>
                  <p className="text-[10px] text-white/60 leading-snug pl-8">{ex.instructions}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {statsAndHistorySidebar}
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
            <div className="px-5 pt-4 pb-3 border-b border-white/10 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveScreen(2)}
                  className="w-9 h-9 rounded-full glass-btn flex items-center justify-center text-white/90"
                  title="Back to Activity"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-[15px] font-extrabold text-white tracking-tight">
                      Guided Workouts
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                        inProgress
                          ? 'bg-[#FF6A1A]/20 text-[#FF6A1A]'
                          : inSummary
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-white/10 text-white/75'
                      }`}
                    >
                      {inProgress ? 'SESSION IN PROGRESS' : inSummary ? 'SUMMARY' : 'PLANS'}
                    </span>
                  </div>
                  <p className="text-[10.5px] text-white/60">
                    Structured sets, Pose AI tracking, rest timers &amp; synced training history
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveScreen(7)}
                  className="px-3.5 py-1.5 rounded-full glass-btn text-[11px] font-bold text-[#FF6A1A]"
                >
                  Open Pose AI →
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 flex-1 overflow-y-auto no-scrollbar">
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
                <div className="px-4 py-2 rounded-full glass-btn text-[11px] font-semibold text-white/95">
                  {inProgress ? 'Active Workout' : inSummary ? 'Workout Summary' : 'Workouts'}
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
