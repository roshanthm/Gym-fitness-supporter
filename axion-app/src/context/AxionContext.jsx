import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { INITIAL_SESSIONS } from '../data/analyticsData';
import { normalizeBackendExercise } from '../data/poseExercises';
import { WORKOUT_PLANS } from '../data/workoutsData';
import { poseApi, resolveBackendUrl } from '../services/api';

const AxionContext = createContext(null);
const VIEW_MODE_KEY = 'axion_view_mode';
const ACTIVE_WORKOUT_KEY = 'axion_active_workout_v1';
const WORKOUT_HISTORY_KEY = 'axion_guided_workout_history_v1';

function getInitialViewMode() {
  if (typeof window === 'undefined') return 'desktop';
  if (window.innerWidth < 768) return 'mobile';
  try {
    const saved = window.localStorage.getItem(VIEW_MODE_KEY);
    if (saved === 'desktop' || saved === 'mobile') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'desktop';
}

export function resolveCompatibleEngine(exerciseObj, preferredEngine = 'auto') {
  if (!exerciseObj) return 'auto';
  if (preferredEngine === 'hybrid' && !exerciseObj.has_form_correction) {
    return 'auto';
  }
  if (preferredEngine === 'rtmpose' && !exerciseObj.supports_rtmpose) {
    return 'auto';
  }
  return preferredEngine || 'auto';
}

function loadInitialActiveWorkout() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_WORKOUT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.exercises)) {
      return null;
    }
    if (parsed.status === 'in_progress') {
      if (parsed.phase === 'tracking') {
        parsed.phase = 'ready';
      } else if (
        parsed.phase === 'rest' &&
        parsed.restEndsAtMs &&
        parsed.restEndsAtMs <= Date.now()
      ) {
        parsed.phase = 'ready';
        parsed.restEndsAtMs = null;
        parsed.restTotalSec = 0;
      }
    }
    return parsed;
  } catch {
    return null;
  }
}

function loadInitialWorkoutHistory() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(WORKOUT_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function computeWorkoutDurationSec(session, nowMs = Date.now()) {
  if (!session || !session.startedAtMs) return 0;
  const endMs =
    session.status === 'summary' && session.finishedAtMs
      ? session.finishedAtMs
      : session.phase === 'paused' && session.pausedAtMs
      ? session.pausedAtMs
      : nowMs;
  const activeMs = Math.max(0, endMs - session.startedAtMs - (session.pausedTotalMs || 0));
  return Math.round(activeMs / 1000);
}

function buildSummaryMetrics(session, completionStatus, finishedAtMs) {
  const exerciseResults = session.exercises.map((ex) => {
    const setsCompleted = ex.setsLog.length;
    const recordedReps = ex.setsLog
      .filter((s) => s.targetType !== 'hold')
      .reduce((acc, s) => acc + Number(s.recordedCount || 0), 0);
    const recordedHoldSec = ex.setsLog
      .filter((s) => s.targetType === 'hold')
      .reduce((acc, s) => acc + Number(s.recordedCount || 0), 0);
    const totalErrors = ex.setsLog.reduce((acc, s) => acc + Number(s.errorsCount || 0), 0);
    const aiTrackedSets = ex.setsLog.filter((s) => s.trackingMode === 'pose_ai').length;
    const manualSets = ex.setsLog.filter((s) => s.trackingMode === 'manual').length;

    return {
      poseId: ex.poseId,
      name: ex.name,
      status: ex.status,
      targetSets: ex.sets,
      setsCompleted,
      targetType: ex.targetType,
      targetValue: ex.targetValue,
      recordedReps,
      recordedHoldSec,
      totalErrors,
      aiTrackedSets,
      manualSets,
      setsLog: ex.setsLog,
    };
  });

  const exercisesCompleted = exerciseResults.filter((r) => r.status === 'completed').length;
  const exercisesSkipped = exerciseResults.filter((r) => r.status === 'skipped').length;
  const setsTotal = exerciseResults.reduce((acc, r) => acc + r.targetSets, 0);
  const setsCompleted = exerciseResults.reduce((acc, r) => acc + r.setsCompleted, 0);
  const totalReps = exerciseResults.reduce((acc, r) => acc + r.recordedReps, 0);
  const totalHoldSec = exerciseResults.reduce((acc, r) => acc + r.recordedHoldSec, 0);
  const totalErrors = exerciseResults.reduce((acc, r) => acc + r.totalErrors, 0);
  const durationSec = computeWorkoutDurationSec(
    { ...session, status: 'summary', finishedAtMs },
    finishedAtMs
  );

  return {
    sessionId: session.sessionId,
    planId: session.planId,
    planName: session.planName,
    category: session.category,
    difficulty: session.difficulty,
    completionStatus,
    startedAtMs: session.startedAtMs,
    finishedAtMs,
    durationSec,
    exercisesTotal: exerciseResults.length,
    exercisesCompleted,
    exercisesSkipped,
    setsTotal,
    setsCompleted,
    totalReps,
    totalHoldSec,
    totalErrors,
    exerciseResults,
  };
}

export function AxionProvider({ children }) {
  const [activeScreen, setActiveScreen] = useState(1);
  const [viewMode, setViewMode] = useState(getInitialViewMode);
  const lastStandardModeRef = useRef(viewMode === 'mobile' ? 'mobile' : 'desktop');

  // Toast state
  const [toastMsg, setToastMsg] = useState('Notification');
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    setToastVisible(true);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastVisible(false);
    }, 2800);
  }, []);

  // Modals
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [customExerciseModalOpen, setCustomExerciseModalOpen] = useState(false);

  // Shared Athlete & Dashboard State (Screens 02, 03, 04, 05, 06, 07)
  const [userGoalSubtitle, setUserGoalSubtitle] = useState('Welcome Back!');
  const [dashRunKm, setDashRunKm] = useState('10,58');
  const [loggedKcal, setLoggedKcal] = useState(0);
  const [analyticsSessions, setAnalyticsSessions] = useState(INITIAL_SESSIONS);

  // Real Pose AI Exercise Catalog from FitFusion-AI backend
  const [poseExercises, setPoseExercises] = useState([]);
  const [exercisesLoading, setExercisesLoading] = useState(true);
  const [exercisesError, setExercisesError] = useState('');
  const [backendConnected, setBackendConnected] = useState(false);
  const [selectedPoseId, setSelectedPoseId] = useState('squat');
  const [engineMode, setEngineMode] = useState('auto'); // 'auto' | 'hybrid' | 'rtmpose'
  const [poseAudioEnabled, setPoseAudioEnabled] = useState(true);

  // Real backend stats (/api/stats) + lifted Pose AI snapshots for Axion Intelligence
  const [backendStats, setBackendStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [videoResult, setVideoResult] = useState(null);
  const [videoSource, setVideoSource] = useState('');
  const [latestRealtimeSnapshot, setLatestRealtimeSnapshot] = useState(null);
  const [trainingHistoryVersion, setTrainingHistoryVersion] = useState(0);
  const persistedHistoryKeysRef = useRef(new Set());
  const [nativeFullscreenLost, setNativeFullscreenLost] = useState(false);

  const filePickerPendingRef = useRef(false);
  const filePickerTimerRef = useRef(null);
  const fullscreenSuspendedByPickerRef = useRef(false);

  // Guided Workout Session + History
  const [workoutSession, setWorkoutSession] = useState(loadInitialActiveWorkout);
  const [guidedWorkoutHistory, setGuidedWorkoutHistory] = useState(loadInitialWorkoutHistory);
  const [restRemainingSec, setRestRemainingSec] = useState(() => {
    const initial = loadInitialActiveWorkout();
    if (initial?.status === 'in_progress' && initial.phase === 'rest' && initial.restEndsAtMs) {
      return Math.max(0, Math.ceil((initial.restEndsAtMs - Date.now()) / 1000));
    }
    return 0;
  });

  const refreshStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const data = await poseApi.getStats();
      setBackendStats(data);
      return data;
    } catch {
      return null;
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const refreshExercises = useCallback(async () => {
    setExercisesLoading(true);
    setExercisesError('');
    try {
      const data = await poseApi.getExercises();
      const rawList = Array.isArray(data?.exercises) ? data.exercises : [];
      const normalized = rawList.map(normalizeBackendExercise);
      setPoseExercises(normalized);
      setBackendConnected(true);
      setSelectedPoseId((prev) => {
        if (normalized.some((e) => e.id === prev && e.supported)) return prev;
        const firstValid = normalized.find((e) => e.supported);
        return firstValid ? firstValid.id : prev;
      });
    } catch (err) {
      setBackendConnected(false);
      setExercisesError(err.message || 'Failed to load exercises from backend.');
    } finally {
      setExercisesLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshExercises();
    refreshStats();
    return () => clearTimeout(toastTimerRef.current);
  }, [refreshExercises, refreshStats]);

  // Persist active guided workout session across refreshes / screen switches
  useEffect(() => {
    try {
      if (workoutSession) {
        window.localStorage.setItem(ACTIVE_WORKOUT_KEY, JSON.stringify(workoutSession));
      } else {
        window.localStorage.removeItem(ACTIVE_WORKOUT_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [workoutSession]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        WORKOUT_HISTORY_KEY,
        JSON.stringify(guidedWorkoutHistory.slice(0, 20))
      );
    } catch {
      // Ignore storage errors
    }
  }, [guidedWorkoutHistory]);

  // Backend already persists Pose AI video analyses; just notify Section 01 History to refresh
  useEffect(() => {
    if (!backendConnected || !videoResult || !videoResult.type) return;
    setTrainingHistoryVersion((v) => v + 1);
  }, [backendConnected, videoResult]);

  useEffect(() => {
    if (!backendConnected || !latestRealtimeSnapshot) return;
    const ex = latestRealtimeSnapshot.exercise;
    const reps = Number(latestRealtimeSnapshot.total_reps ?? latestRealtimeSnapshot.counter ?? 0);
    const hold = Number(latestRealtimeSnapshot.duration_sec ?? latestRealtimeSnapshot.hold_sec ?? 0);
    if (!ex || (reps <= 0 && hold <= 0)) return;

    const stamp = latestRealtimeSnapshot.savedAt || latestRealtimeSnapshot.session_id || `${ex}_${reps}_${Math.round(hold)}`;
    const key = `camera::${ex}::${stamp}`;
    if (persistedHistoryKeysRef.current.has(key)) return;
    persistedHistoryKeysRef.current.add(key);

    poseApi
      .saveTrainingHistory({
        source_type: 'camera',
        data_source: 'Pose AI Live Camera',
        exercise: ex,
        engine: latestRealtimeSnapshot.engine || 'unknown',
        total_reps: reps,
        duration_sec: hold || null,
        hold_sec: ex === 'plank' ? hold || null : null,
        form_score: latestRealtimeSnapshot.form_score ?? null,
        confidence: latestRealtimeSnapshot.confidence ?? null,
        total_errors: Number(latestRealtimeSnapshot.total_errors ?? 0),
        details: Array.isArray(latestRealtimeSnapshot.details)
          ? latestRealtimeSnapshot.details.slice(0, 30)
          : [],
        idempotency_key: key,
      })
      .then(() => setTrainingHistoryVersion((v) => v + 1))
      .catch(() => {});
  }, [backendConnected, latestRealtimeSnapshot]);

  const notifyFilePickerOpening = useCallback(() => {
    clearTimeout(filePickerTimerRef.current);
    filePickerPendingRef.current = true;
  }, []);

  const notifyFilePickerClosed = useCallback(() => {
    clearTimeout(filePickerTimerRef.current);
    filePickerTimerRef.current = setTimeout(() => {
      filePickerPendingRef.current = false;
    }, 800);
  }, []);

  const restorePresentationFullscreen = useCallback(async () => {
    fullscreenSuspendedByPickerRef.current = false;
    filePickerPendingRef.current = false;
    try {
      const el = document.documentElement;
      if (!document.fullscreenElement && el?.requestFullscreen) {
        await el.requestFullscreen();
      }
      setNativeFullscreenLost(false);
    } catch {
      showToast('Press F11 or allow fullscreen to re-lock native fullscreen');
    }
  }, [showToast]);

  // Sync browser Fullscreen API exit (e.g. Escape key) while ignoring OS file-picker fullscreen suspension
  useEffect(() => {
    function handleFullscreenChange() {
      if (document.fullscreenElement) {
        fullscreenSuspendedByPickerRef.current = false;
        setNativeFullscreenLost(false);
        return;
      }

      if (filePickerPendingRef.current) {
        // OS file dialog forced browser fullscreen to exit; keep Presentation Mode active
        fullscreenSuspendedByPickerRef.current = true;
        setNativeFullscreenLost(true);
        return;
      }

      if (fullscreenSuspendedByPickerRef.current) {
        return;
      }

      setViewMode((cur) => {
        if (cur === 'presentation') {
          return lastStandardModeRef.current || 'desktop';
        }
        return cur;
      });
    }

    function handleWindowFocus() {
      if (filePickerPendingRef.current) {
        notifyFilePickerClosed();
      }
    }

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('focus', handleWindowFocus);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('focus', handleWindowFocus);
      clearTimeout(filePickerTimerRef.current);
    };
  }, [notifyFilePickerClosed]);

  const switchViewMode = useCallback(
    (nextMode) => {
      const target = nextMode === 'mobile' ? 'mobile' : 'desktop';
      lastStandardModeRef.current = target;
      try {
        window.localStorage.setItem(VIEW_MODE_KEY, target);
      } catch {
        // Ignore storage errors
      }
      setViewMode(target);
    },
    []
  );

  const playPoseAudioFile = useCallback(
    (file) => {
      if (!poseAudioEnabled) return;
      try {
        const audio = new Audio(resolveBackendUrl(`/static/audio/${file}`));
        audio.volume = 0.75;
        audio.play().catch(() => {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (!AudioCtx) return;
          const ctx = new AudioCtx();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.frequency.value =
            file === 'succeed.mp3' ? 880 : file === 'milestone.mp3' ? 660 : 520;
          gain.gain.setValueAtTime(0.08, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
          osc.start();
          osc.stop(ctx.currentTime + 0.16);
        });
      } catch {
        // Ignore audio errors
      }
    },
    [poseAudioEnabled]
  );

  // Backwards-compatible alias for Screen 03
  const playPoseCue = useCallback(
    (type) => {
      const map = {
        succeed: 'succeed.mp3',
        milestone: 'milestone.mp3',
        count: 'count.mp3',
      };
      playPoseAudioFile(map[type] || 'count.mp3');
    },
    [playPoseAudioFile]
  );

  const prependAnalyticsSession = useCallback((session) => {
    setAnalyticsSessions((prev) => [
      {
        ...session,
        id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        isNew: true,
      },
      ...prev,
    ]);
  }, []);

  const syncExerciseForPose = useCallback(
    (id) => {
      const ex = poseExercises.find((e) => e.id === id) || null;
      setEngineMode((prev) => resolveCompatibleEngine(ex, prev));
      setSelectedPoseId(id);
      return ex;
    },
    [poseExercises]
  );

  const launchPoseExercise = useCallback(
    (id, options = {}) => {
      const ex = syncExerciseForPose(id);
      setActiveScreen(7);
      if (!options.silentToast) {
        showToast(`Pose AI: ${ex ? ex.name : id}`);
      }
    },
    [syncExerciseForPose, showToast]
  );

  const addCustomExercise = useCallback(
    async (payload) => {
      const data = await poseApi.createCustomExercise(payload);
      const rawList = Array.isArray(data?.exercises) ? data.exercises : [];
      const normalized = rawList.map(normalizeBackendExercise);
      setPoseExercises(normalized);
      setBackendConnected(true);
      setExercisesError('');
      const created = normalized.find((e) => e.id === payload.id) || null;
      setEngineMode((prev) => resolveCompatibleEngine(created, prev));
      setSelectedPoseId(payload.id);
      showToast(`Added custom exercise: ${payload.name}`);
      return normalized;
    },
    [showToast]
  );

  // Live rest countdown timer inside context (survives navigation between Screens 04 and 07)
  useEffect(() => {
    if (
      !workoutSession ||
      workoutSession.status !== 'in_progress' ||
      workoutSession.phase !== 'rest' ||
      !workoutSession.restEndsAtMs
    ) {
      setRestRemainingSec(0);
      return undefined;
    }

    const updateTimer = () => {
      const rem = Math.max(0, Math.ceil((workoutSession.restEndsAtMs - Date.now()) / 1000));
      setRestRemainingSec(rem);
      if (rem <= 0) {
        playPoseAudioFile('count.mp3');
        setWorkoutSession((prev) => {
          if (!prev || prev.status !== 'in_progress' || prev.phase !== 'rest') return prev;
          return {
            ...prev,
            phase: 'ready',
            restEndsAtMs: null,
            restTotalSec: 0,
          };
        });
      }
    };

    updateTimer();
    const iv = setInterval(updateTimer, 250);
    return () => clearInterval(iv);
  }, [
    workoutSession?.status,
    workoutSession?.phase,
    workoutSession?.restEndsAtMs,
    playPoseAudioFile,
  ]);

  const finalizeWorkoutSession = useCallback(
    (sessionObj, completionStatus) => {
      const finishedAtMs = Date.now();
      const summary = buildSummaryMetrics(sessionObj, completionStatus, finishedAtMs);
      const nextSession = {
        ...sessionObj,
        status: 'summary',
        completionStatus,
        phase: 'summary',
        finishedAtMs,
        restEndsAtMs: null,
        restTotalSec: 0,
        summary,
      };

      setGuidedWorkoutHistory((prev) => [summary, ...prev].slice(0, 20));
      if (summary.setsCompleted > 0 || completionStatus !== 'ended_early') {
        const parts = [];
        if (summary.totalReps > 0) parts.push(`${summary.totalReps} reps`);
        if (summary.totalHoldSec > 0) parts.push(`${summary.totalHoldSec}s hold`);
        const detail = parts.length > 0 ? parts.join(' + ') : `${summary.setsCompleted} sets`;
        const statusTag =
          completionStatus === 'ended_early'
            ? 'Ended Early'
            : completionStatus === 'completed_with_skips'
            ? `${summary.exercisesCompleted}/${summary.exercisesTotal} Done`
            : 'Completed';
        prependAnalyticsSession({
          title: `Workout • ${summary.planName}`,
          subtitle: `${summary.setsCompleted}/${summary.setsTotal} sets • ${detail} • ${statusTag}`,
          targetScreen: 4,
        });
      }

      if (completionStatus === 'ended_early') {
        showToast(`Workout ended early (${summary.setsCompleted} sets logged)`);
      } else {
        playPoseAudioFile('succeed.mp3');
        showToast(`Workout complete: ${summary.planName}!`);
      }
      refreshStats();
      return nextSession;
    },
    [playPoseAudioFile, prependAnalyticsSession, refreshStats, showToast]
  );

  const startGuidedWorkout = useCallback(
    (planId) => {
      const plan = WORKOUT_PLANS.find((p) => p.id === planId) || WORKOUT_PLANS[0];
      if (!plan || !plan.exercises.length) return null;

      const session = {
        sessionId: `wk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        planId: plan.id,
        planName: plan.name,
        category: plan.category,
        difficulty: plan.difficulty,
        status: 'in_progress',
        completionStatus: null,
        phase: 'ready',
        phaseBeforePause: null,
        startedAtMs: Date.now(),
        pausedAtMs: null,
        pausedTotalMs: 0,
        finishedAtMs: null,
        restTotalSec: 0,
        restEndsAtMs: null,
        restRemainingOnPauseSec: 0,
        currentExIdx: 0,
        currentSetNum: 1,
        exercises: plan.exercises.map((ex, idx) => ({
          index: idx,
          poseId: ex.poseId,
          name: ex.name,
          sets: ex.sets,
          targetType: ex.targetType,
          targetValue: ex.targetValue,
          restSec: ex.restSec,
          instructions: ex.instructions,
          cameraView: ex.cameraView,
          status: idx === 0 ? 'in_progress' : 'pending',
          setsLog: [],
        })),
      };

      setWorkoutSession(session);
      syncExerciseForPose(plan.exercises[0].poseId);
      showToast(`Started: ${plan.name}`);
      return session;
    },
    [syncExerciseForPose, showToast]
  );

  const launchCurrentWorkoutExerciseInPoseAi = useCallback(() => {
    if (!workoutSession || workoutSession.status !== 'in_progress') return;
    const curEx = workoutSession.exercises[workoutSession.currentExIdx];
    if (!curEx) return;

    setWorkoutSession((prev) => {
      if (!prev || prev.status !== 'in_progress') return prev;
      let pausedTotalMs = prev.pausedTotalMs || 0;
      if (prev.phase === 'paused' && prev.pausedAtMs) {
        pausedTotalMs += Math.max(0, Date.now() - prev.pausedAtMs);
      }
      return {
        ...prev,
        phase: 'tracking',
        phaseBeforePause: null,
        pausedAtMs: null,
        pausedTotalMs,
        restEndsAtMs: null,
        restTotalSec: 0,
      };
    });

    launchPoseExercise(curEx.poseId);
  }, [workoutSession, launchPoseExercise]);

  const setWorkoutPhaseTracking = useCallback(() => {
    setWorkoutSession((prev) => {
      if (!prev || prev.status !== 'in_progress') return prev;
      if (prev.phase === 'tracking') return prev;
      let pausedTotalMs = prev.pausedTotalMs || 0;
      if (prev.phase === 'paused' && prev.pausedAtMs) {
        pausedTotalMs += Math.max(0, Date.now() - prev.pausedAtMs);
      }
      return {
        ...prev,
        phase: 'tracking',
        phaseBeforePause: null,
        pausedAtMs: null,
        pausedTotalMs,
        restEndsAtMs: null,
        restTotalSec: 0,
      };
    });
  }, []);

  const completeWorkoutSet = useCallback(
    async ({ count = 0, errors = 0, formScore = null, trackingMode = 'pose_ai' } = {}) => {
      if (!workoutSession || workoutSession.status !== 'in_progress') return;
      const curIdx = workoutSession.currentExIdx;
      const curEx = workoutSession.exercises[curIdx];
      if (!curEx) return;

      const numericCount = Math.max(0, Math.round(Number(count) || 0));
      const numericErrors = Math.max(0, Math.round(Number(errors) || 0));

      const setEntry = {
        setNum: workoutSession.currentSetNum,
        targetType: curEx.targetType,
        targetValue: curEx.targetValue,
        recordedCount: numericCount,
        errorsCount: numericErrors,
        formScore: formScore != null ? Number(formScore) : null,
        trackingMode,
        completedAtMs: Date.now(),
      };

      const updatedExercises = workoutSession.exercises.map((ex, idx) => {
        if (idx !== curIdx) return ex;
        const nextLog = [...ex.setsLog, setEntry];
        const doneThisExercise = workoutSession.currentSetNum >= ex.sets;
        return {
          ...ex,
          setsLog: nextLog,
          status: doneThisExercise ? 'completed' : 'in_progress',
        };
      });

      const finishedCurrentExercise = workoutSession.currentSetNum >= curEx.sets;

      // Persist measurable AI reps/hold to existing backend /api/stats/record
      if (trackingMode === 'pose_ai' && numericCount > 0) {
        poseApi
          .recordStats({
            exercise: curEx.poseId,
            count: numericCount,
            errors: numericErrors,
            source: `guided_workout:${workoutSession.planId}`,
          })
          .then(() => refreshStats())
          .catch(() => {});
      }

      if (!finishedCurrentExercise) {
        const nextSetNum = workoutSession.currentSetNum + 1;
        const restSec = Math.max(0, Number(curEx.restSec || 0));
        const hasRest = restSec > 0;
        playPoseAudioFile('succeed.mp3');
        showToast(
          hasRest
            ? `Set ${workoutSession.currentSetNum} complete! Rest ${restSec}s`
            : `Set ${workoutSession.currentSetNum} complete! Ready for Set ${nextSetNum}`
        );
        setWorkoutSession((prev) => {
          if (!prev || prev.status !== 'in_progress') return prev;
          return {
            ...prev,
            exercises: updatedExercises,
            currentSetNum: nextSetNum,
            phase: hasRest ? 'rest' : 'ready',
            restTotalSec: hasRest ? restSec : 0,
            restEndsAtMs: hasRest ? Date.now() + restSec * 1000 : null,
          };
        });
        return;
      }

      // Finished final set of current exercise
      const nextExIdx = curIdx + 1;
      if (nextExIdx < updatedExercises.length) {
        const finalExercises = updatedExercises.map((ex, idx) =>
          idx === nextExIdx ? { ...ex, status: 'in_progress' } : ex
        );
        const nextEx = finalExercises[nextExIdx];
        const restSec = Math.max(0, Number(curEx.restSec || 0));
        const hasRest = restSec > 0;
        playPoseAudioFile('succeed.mp3');
        showToast(
          hasRest
            ? `${curEx.name} complete! Rest ${restSec}s before ${nextEx.name}`
            : `${curEx.name} complete! Up next: ${nextEx.name}`
        );
        syncExerciseForPose(nextEx.poseId);
        setWorkoutSession((prev) => {
          if (!prev || prev.status !== 'in_progress') return prev;
          return {
            ...prev,
            exercises: finalExercises,
            currentExIdx: nextExIdx,
            currentSetNum: 1,
            phase: hasRest ? 'rest' : 'ready',
            restTotalSec: hasRest ? restSec : 0,
            restEndsAtMs: hasRest ? Date.now() + restSec * 1000 : null,
          };
        });
        return;
      }

      // Completed final exercise of workout
      const hasSkipped = updatedExercises.some((ex) => ex.status === 'skipped');
      const finalState = finalizeWorkoutSession(
        { ...workoutSession, exercises: updatedExercises },
        hasSkipped ? 'completed_with_skips' : 'completed'
      );
      setWorkoutSession(finalState);
      if (viewMode !== 'presentation') {
        setActiveScreen(4);
      }
    },
    [
      workoutSession,
      playPoseAudioFile,
      showToast,
      syncExerciseForPose,
      finalizeWorkoutSession,
      refreshStats,
      viewMode,
    ]
  );

  const skipRest = useCallback(() => {
    setWorkoutSession((prev) => {
      if (!prev || prev.status !== 'in_progress' || prev.phase !== 'rest') return prev;
      return {
        ...prev,
        phase: 'ready',
        restEndsAtMs: null,
        restTotalSec: 0,
      };
    });
    showToast('Rest skipped — ready when you are');
  }, [showToast]);

  const adjustRest = useCallback((deltaSec) => {
    setWorkoutSession((prev) => {
      if (!prev || prev.status !== 'in_progress' || prev.phase !== 'rest' || !prev.restEndsAtMs) {
        return prev;
      }
      const nextEnd = Math.max(Date.now() + 1000, prev.restEndsAtMs + deltaSec * 1000);
      const nextRem = Math.max(1, Math.ceil((nextEnd - Date.now()) / 1000));
      return {
        ...prev,
        restEndsAtMs: nextEnd,
        restTotalSec: Math.max(prev.restTotalSec || 0, nextRem),
      };
    });
  }, []);

  const pauseWorkout = useCallback(() => {
    setWorkoutSession((prev) => {
      if (!prev || prev.status !== 'in_progress' || prev.phase === 'paused') return prev;
      const remSec =
        prev.phase === 'rest' && prev.restEndsAtMs
          ? Math.max(0, Math.ceil((prev.restEndsAtMs - Date.now()) / 1000))
          : 0;
      return {
        ...prev,
        phaseBeforePause: prev.phase,
        phase: 'paused',
        pausedAtMs: Date.now(),
        restRemainingOnPauseSec: remSec,
        restEndsAtMs: null,
      };
    });
    showToast('Workout paused');
  }, [showToast]);

  const resumeWorkout = useCallback(() => {
    setWorkoutSession((prev) => {
      if (!prev || prev.status !== 'in_progress' || prev.phase !== 'paused') return prev;
      const now = Date.now();
      const extraPaused = prev.pausedAtMs ? Math.max(0, now - prev.pausedAtMs) : 0;
      const targetPhase = prev.phaseBeforePause === 'rest' && prev.restRemainingOnPauseSec > 0
        ? 'rest'
        : 'ready';
      return {
        ...prev,
        phase: targetPhase,
        phaseBeforePause: null,
        pausedAtMs: null,
        pausedTotalMs: (prev.pausedTotalMs || 0) + extraPaused,
        restEndsAtMs:
          targetPhase === 'rest' ? now + prev.restRemainingOnPauseSec * 1000 : null,
        restRemainingOnPauseSec: 0,
      };
    });
    showToast('Workout resumed');
  }, [showToast]);

  const skipCurrentExercise = useCallback(() => {
    if (!workoutSession || workoutSession.status !== 'in_progress') return;
    const curIdx = workoutSession.currentExIdx;
    const curEx = workoutSession.exercises[curIdx];
    const updatedExercises = workoutSession.exercises.map((ex, idx) =>
      idx === curIdx ? { ...ex, status: 'skipped' } : ex
    );

    const nextIdx = curIdx + 1;
    if (nextIdx < updatedExercises.length) {
      const finalExercises = updatedExercises.map((ex, idx) =>
        idx === nextIdx ? { ...ex, status: 'in_progress' } : ex
      );
      const nextEx = finalExercises[nextIdx];
      syncExerciseForPose(nextEx.poseId);
      setWorkoutSession((prev) => {
        if (!prev || prev.status !== 'in_progress') return prev;
        let pausedTotalMs = prev.pausedTotalMs || 0;
        if (prev.phase === 'paused' && prev.pausedAtMs) {
          pausedTotalMs += Math.max(0, Date.now() - prev.pausedAtMs);
        }
        return {
          ...prev,
          exercises: finalExercises,
          currentExIdx: nextIdx,
          currentSetNum: 1,
          phase: 'ready',
          phaseBeforePause: null,
          pausedAtMs: null,
          pausedTotalMs,
          restEndsAtMs: null,
          restTotalSec: 0,
        };
      });
      showToast(`Skipped ${curEx?.name || 'exercise'} → Next: ${nextEx.name}`);
      return;
    }

    const hasAnyCompleted = updatedExercises.some((ex) => ex.status === 'completed');
    const completionStatus = hasAnyCompleted ? 'completed_with_skips' : 'ended_early';
    const finalState = finalizeWorkoutSession(
      { ...workoutSession, exercises: updatedExercises },
      completionStatus
    );
    setWorkoutSession(finalState);
    if (viewMode !== 'presentation') {
      setActiveScreen(4);
    }
  }, [workoutSession, syncExerciseForPose, showToast, finalizeWorkoutSession, viewMode]);

  const endWorkoutEarly = useCallback(() => {
    if (!workoutSession || workoutSession.status !== 'in_progress') return;
    const finalState = finalizeWorkoutSession(workoutSession, 'ended_early');
    setWorkoutSession(finalState);
    if (viewMode !== 'presentation') {
      setActiveScreen(4);
    }
  }, [workoutSession, finalizeWorkoutSession, viewMode]);

  const dismissWorkoutSummary = useCallback(() => {
    setWorkoutSession(null);
  }, []);

  const value = {
    activeScreen,
    setActiveScreen,
    viewMode,
    switchViewMode,
    toastMsg,
    toastVisible,
    showToast,
    profileModalOpen,
    setProfileModalOpen,
    customExerciseModalOpen,
    setCustomExerciseModalOpen,
    userGoalSubtitle,
    setUserGoalSubtitle,
    dashRunKm,
    setDashRunKm,
    loggedKcal,
    setLoggedKcal,
    analyticsSessions,
    prependAnalyticsSession,
    poseExercises,
    exercisesLoading,
    exercisesError,
    backendConnected,
    refreshExercises,
    selectedPoseId,
    setSelectedPoseId,
    engineMode,
    setEngineMode,
    poseAudioEnabled,
    setPoseAudioEnabled,
    playPoseAudioFile,
    playPoseCue,
    syncExerciseForPose,
    launchPoseExercise,
    addCustomExercise,
    backendStats,
    statsLoading,
    refreshStats,
    videoResult,
    setVideoResult,
    videoSource,
    setVideoSource,
    latestRealtimeSnapshot,
    setLatestRealtimeSnapshot,
    trainingHistoryVersion,
    nativeFullscreenLost,
    notifyFilePickerOpening,
    notifyFilePickerClosed,
    restorePresentationFullscreen,
    workoutSession,
    guidedWorkoutHistory,
    restRemainingSec,
    startGuidedWorkout,
    launchCurrentWorkoutExerciseInPoseAi,
    setWorkoutPhaseTracking,
    completeWorkoutSet,
    skipRest,
    adjustRest,
    pauseWorkout,
    resumeWorkout,
    skipCurrentExercise,
    endWorkoutEarly,
    dismissWorkoutSummary,
  };

  return <AxionContext.Provider value={value}>{children}</AxionContext.Provider>;
}

export function useAxion() {
  const ctx = useContext(AxionContext);
  if (!ctx) {
    throw new Error('useAxion must be used within an AxionProvider');
  }
  return ctx;
}
