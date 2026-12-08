import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { INITIAL_SESSIONS } from '../data/analyticsData';
import { normalizeBackendExercise } from '../data/poseExercises';
import { poseApi, resolveBackendUrl } from '../services/api';

const AxionContext = createContext(null);

export function AxionProvider({ children }) {
  const [activeScreen, setActiveScreen] = useState(2);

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

  // Shared Athlete & Dashboard State (Screens 02, 03, 05, 06, 07)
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
  const [poseAudioEnabled, setPoseAudioEnabled] = useState(true);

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
    return () => clearTimeout(toastTimerRef.current);
  }, [refreshExercises]);

  const playPoseAudioFile = useCallback(
    (file) => {
      if (!poseAudioEnabled) return;
      try {
        const audio = new Audio(resolveBackendUrl(`/static/audio/${file}`));
        audio.volume = 0.75;
        audio.play().catch(() => {
          // Fallback to Web Audio beep if browser blocks media file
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

  const launchPoseExercise = useCallback(
    (id) => {
      setSelectedPoseId(id);
      setActiveScreen(7);
      const ex = poseExercises.find((e) => e.id === id);
      showToast(`Pose AI: ${ex ? ex.name : id}`);
    },
    [poseExercises, showToast]
  );

  const addCustomExercise = useCallback(
    async (payload) => {
      const data = await poseApi.createCustomExercise(payload);
      const rawList = Array.isArray(data?.exercises) ? data.exercises : [];
      const normalized = rawList.map(normalizeBackendExercise);
      setPoseExercises(normalized);
      setBackendConnected(true);
      setExercisesError('');
      setSelectedPoseId(payload.id);
      showToast(`Added custom exercise: ${payload.name}`);
      return normalized;
    },
    [showToast]
  );

  const value = {
    activeScreen,
    setActiveScreen,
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
    poseAudioEnabled,
    setPoseAudioEnabled,
    playPoseAudioFile,
    playPoseCue,
    launchPoseExercise,
    addCustomExercise,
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
