import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import StatusBar from '../../components/common/StatusBar';
import { resolveCompatibleEngine, useAxion } from '../../context/AxionContext';
import { POSE_CATEGORIES } from '../../data/poseExercises';
import { poseApi, getApiBaseUrl, setApiBaseUrl } from '../../services/api';
import PoseGuidedBar from './PoseGuidedBar';
import PoseReliabilityPanel from './PoseReliabilityPanel';
import PoseTelemetryHud from './PoseTelemetryHud';
import PoseVideoReview from './PoseVideoReview';
import PoseViewport from './PoseViewport';

const EMPTY_STATS = {
  engine: 'hybrid',
  pose_detected: false,
  pose_incomplete: false,
  missing_parts: [],
  camera_guidance: '',
  has_error: false,
  active_errors: [],
  counter: 0,
  total_reps: 0,
  clean_reps: 0,
  incomplete_reps: 0,
  form_score: 0,
  form_assessment: { insufficient_data: true, status: 'no_pose' },
  stage: null,
  errors: [],
  total_errors: 0,
  hold_sec: 0,
  correct_hold_sec: 0,
  diagnostics: {},
};

function createSessionId() {
  return `axion_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function PoseAiScreen() {
  const {
    activeScreen,
    setActiveScreen,
    viewMode,
    switchViewMode,
    poseExercises,
    exercisesLoading,
    exercisesError,
    backendConnected,
    refreshExercises,
    refreshStats,
    selectedPoseId,
    engineMode,
    setEngineMode,
    syncExerciseForPose,
    setCustomExerciseModalOpen,
    poseAudioEnabled,
    setPoseAudioEnabled,
    playPoseAudioFile,
    prependAnalyticsSession,
    videoResult,
    setVideoResult,
    videoSource,
    setVideoSource,
    setLatestRealtimeSnapshot,
    nativeFullscreenLost,
    restorePresentationFullscreen,
    workoutSession,
    setWorkoutPhaseTracking,
    completeWorkoutSet,
    pauseWorkout,
    skipCurrentExercise,
    endWorkoutEarly,
    showToast,
  } = useAxion();

  const [category, setCategory] = useState('All');
  const [cameraSource, setCameraSource] = useState('browser'); // 'browser' | 'pc_stream'

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [inferenceUnavailable, setInferenceUnavailable] = useState(false);
  const [activeMode, setActiveMode] = useState(null); // 'browser' | 'local' | null
  const [annotatedFrame, setAnnotatedFrame] = useState('');
  const [localStreamUrl, setLocalStreamUrl] = useState('');
  const [hasBackendFrame, setHasBackendFrame] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [viewportError, setViewportError] = useState('');

  const [mirror, setMirror] = useState(true);
  const [voice, setVoice] = useState(true);

  const [stats, setStats] = useState(EMPTY_STATS);
  const [savingSet, setSavingSet] = useState(false);
  const [showBackendInput, setShowBackendInput] = useState(false);
  const [backendUrlInput, setBackendUrlInput] = useState(() => getApiBaseUrl());
  const [presentationPane, setPresentationPane] = useState('live'); // 'live' | 'video'
  const [retainedError, setRetainedError] = useState(null);
  const [liveSessionSummary, setLiveSessionSummary] = useState(null);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const loopActiveRef = useRef(false);
  const frameTimerRef = useRef(null);
  const pollTimerRef = useRef(null);
  const abortCtrlRef = useRef(null);
  const sessionIdRef = useRef(createSessionId());
  const requestSeqRef = useRef(0);
  const inFlightRef = useRef(false);
  const consecutiveErrRef = useRef(0);
  const retainedErrUntilRef = useRef(0);
  const cameraStartingRef = useRef(false);

  const prevRepsRef = useRef(0);
  const prevPoseIdRef = useRef(selectedPoseId);
  const completedSetKeyRef = useRef('');
  const lastSpokenErrRef = useRef('');
  const lastSpeakAtRef = useRef(0);

  const selectedRef = useRef({ selectedPoseId, engineMode, mirror, voice, activeMode });
  selectedRef.current = { selectedPoseId, engineMode, mirror, voice, activeMode };

  const currentExercise = useMemo(
    () => poseExercises.find((e) => e.id === selectedPoseId) || null,
    [poseExercises, selectedPoseId]
  );

  const speakCorrection = useCallback((text) => {
    if (!selectedRef.current.voice || !('speechSynthesis' in window) || !text) return;
    const now = Date.now();
    if (text === lastSpokenErrRef.current && now - lastSpeakAtRef.current < 4000) return;
    if (now - lastSpeakAtRef.current < 2500) return;
    lastSpokenErrRef.current = text;
    lastSpeakAtRef.current = now;
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.rate = 1.05;
      window.speechSynthesis.speak(utt);
    } catch {
      // Ignore speech synthesis failures
    }
  }, []);

  const stopPoseCamera = useCallback(async () => {
    loopActiveRef.current = false;
    inFlightRef.current = false;
    consecutiveErrRef.current = 0;
    requestSeqRef.current += 1;

    clearTimeout(frameTimerRef.current);
    clearInterval(pollTimerRef.current);

    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
      abortCtrlRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    const prevMode = selectedRef.current.activeMode;
    const prevSid = sessionIdRef.current;
    setCameraActive(false);
    setActiveMode(null);
    setInferenceUnavailable(false);
    setReconnecting(false);
    setLocalStreamUrl('');

    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }

    if (prevMode === 'local') {
      try {
        await poseApi.stopLocalCamera();
      } catch {
        // Ignore stop cleanup failure if backend is already down
      }
    }
    if (prevSid) {
      poseApi.closeRealtime(prevSid).catch(() => {});
    }
  }, []);

  // Audio feedback when real backend reps increment
  useEffect(() => {
    const newVal = Number(stats.total_reps || 0);
    const oldVal = prevRepsRef.current;
    prevRepsRef.current = newVal;

    if (cameraActive && newVal > oldVal) {
      if (newVal % 10 === 0) {
        playPoseAudioFile('milestone.mp3');
      } else {
        playPoseAudioFile('count.mp3');
      }
    }
  }, [stats.total_reps, cameraActive, playPoseAudioFile]);

  // Voice cue when real backend form error triggers (speaks explainable correction)
  useEffect(() => {
    if (!cameraActive || !stats.has_error) return;
    const activeErr = Array.isArray(stats.active_errors) && stats.active_errors[0];
    const fallbackErr = Array.isArray(stats.errors) && stats.errors[0];
    const cue = activeErr?.correction || (fallbackErr ? `Fix ${fallbackErr.stage}` : '');
    if (cue) speakCorrection(cue);
  }, [cameraActive, stats.has_error, stats.active_errors, stats.errors, speakCorrection]);

  const startBrowserWebcam = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Browser webcam API is unavailable in this environment.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false,
    });
    streamRef.current = stream;
    stream.getVideoTracks().forEach((track) => {
      track.addEventListener('ended', () => {
        setViewportError('Camera disconnected. Check the device connection and restart the camera.');
        stopPoseCamera();
      }, { once: true });
    });

    const videoEl = videoRef.current;
    if (!videoEl) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('Video viewport not ready.');
    }

    setAnnotatedFrame('');
    setHasBackendFrame(false);
    setReconnecting(false);
    videoEl.srcObject = stream;
    try {
      await videoEl.play();
    } catch (playErr) {
      if (playErr?.name !== 'AbortError') {
        throw playErr;
      }
    }

    // Do not announce a working camera or start inference until real frames exist.
    if (!videoEl.videoWidth || !videoEl.videoHeight) {
      await new Promise((resolve, reject) => {
        const deadline = window.setTimeout(() => {
          cleanup();
          reject(new Error('Camera permission was granted, but no video frames arrived. Check that the camera is not in use by another app.'));
        }, 5000);
        const onReady = () => {
          if (videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
            window.clearTimeout(deadline);
            cleanup();
            resolve();
          }
        };
        const cleanup = () => {
          window.clearTimeout(deadline);
          videoEl.removeEventListener('loadedmetadata', onReady);
          videoEl.removeEventListener('loadeddata', onReady);
          videoEl.removeEventListener('playing', onReady);
        };
        videoEl.addEventListener('loadedmetadata', onReady);
        videoEl.addEventListener('loadeddata', onReady);
        videoEl.addEventListener('playing', onReady);
        onReady();
      });
    }

    // Publish the active preview only after the video element has real frames.
    setActiveMode('browser');
    setCameraActive(true);
    setInferenceUnavailable(false);

    loopActiveRef.current = true;
    consecutiveErrRef.current = 0;
    const seqAtStart = ++requestSeqRef.current;

    const tick = async () => {
      if (!loopActiveRef.current || seqAtStart !== requestSeqRef.current) return;
      if (inFlightRef.current) {
        frameTimerRef.current = setTimeout(tick, 40);
        return;
      }

      const v = videoRef.current;
      const canvas = canvasRef.current;
      if (!v || !canvas) return;

      const w = v.videoWidth || 0;
      const h = v.videoHeight || 0;
      if (w > 0 && h > 0) {
        const capW = Math.min(w, 480);
        const capH = Math.max(1, Math.round((h / w) * capW));
        if (canvas.width !== capW || canvas.height !== capH) {
          canvas.width = capW;
          canvas.height = capH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          // Keep backend landmarks in camera-native left/right coordinates.
          ctx.drawImage(v, 0, 0, capW, capH);

          const blob = await new Promise((resolve) =>
            canvas.toBlob(resolve, 'image/jpeg', 0.72)
          );

          if (blob && loopActiveRef.current && seqAtStart === requestSeqRef.current) {
            inFlightRef.current = true;
            const ctrl = new AbortController();
            abortCtrlRef.current = ctrl;

            try {
              const data = await poseApi.sendRealtimeFrame({
                type: selectedRef.current.selectedPoseId,
                sessionId: sessionIdRef.current,
                engine: selectedRef.current.engineMode,
                frameBlob: blob,
                includeFrame: false,
                signal: ctrl.signal,
              });

              if (loopActiveRef.current && seqAtStart === requestSeqRef.current) {
                consecutiveErrRef.current = 0;
                setReconnecting(false);
                setInferenceUnavailable(false);
                if (data.frame) setAnnotatedFrame(data.frame);
                setHasBackendFrame(true);
                setStats(data);
                setViewportError('');

                // Retain detected active error for 3.2s so feedback never flickers away mid-rep
                const nowMs = Date.now();
                if (!data.pose_detected || data.pose_incomplete) {
                  setRetainedError(null);
                  retainedErrUntilRef.current = 0;
                } else if (Array.isArray(data.active_errors) && data.active_errors.length > 0) {
                  setRetainedError({
                    ...data.active_errors[0],
                    rep: data.total_reps != null ? Number(data.total_reps) + 1 : undefined,
                    phase: data.stage || undefined,
                  });
                  retainedErrUntilRef.current = nowMs + 3200;
                } else if (nowMs > retainedErrUntilRef.current) {
                  setRetainedError(null);
                }
              }
            } catch (err) {
              if (err?.name !== 'AbortError' && loopActiveRef.current) {
                consecutiveErrRef.current += 1;
                setReconnecting(true);
                if (consecutiveErrRef.current >= 3) {
                  setInferenceUnavailable(true);
                  setHasBackendFrame(false);
                  setRetainedError(null);
                  setStats((previous) => ({ ...previous, pose_detected: false, pose_incomplete: true, skeleton: null, has_error: false, active_errors: [] }));
                  setViewportError(err.message || 'Backend pose analysis reconnecting...');
                }
              }
            } finally {
              inFlightRef.current = false;
            }
          }
        }
      }

      if (loopActiveRef.current && seqAtStart === requestSeqRef.current) {
        const backoff = consecutiveErrRef.current >= 3 ? 1200 : consecutiveErrRef.current > 0 ? 400 : 35;
        frameTimerRef.current = setTimeout(tick, backoff);
      }
    };

    tick();
  }, [stopPoseCamera]);

  const startLocalStream = useCallback(() => {
    const url = poseApi.getLocalCameraStreamUrl({
      type: selectedRef.current.selectedPoseId,
      sessionId: sessionIdRef.current,
      engine: selectedRef.current.engineMode,
    });
    setAnnotatedFrame('');
    setHasBackendFrame(false);
    setReconnecting(false);
    setLocalStreamUrl(url);
    setActiveMode('local');
    setCameraActive(true);

    pollTimerRef.current = setInterval(async () => {
      try {
        const data = await poseApi.getRealtimeStatus({
          type: selectedRef.current.selectedPoseId,
          sessionId: sessionIdRef.current,
          engine: selectedRef.current.engineMode,
        });
        setStats(data);
        setHasBackendFrame(true);
        setReconnecting(false);
      } catch (err) {
        setViewportError(err.message || 'Lost connection to PC Stream status.');
        stopPoseCamera();
      }
    }, 400);
  }, [stopPoseCamera]);

  const startPoseCamera = useCallback(async () => {
    if (cameraStartingRef.current) return;
    setViewportError('');
    const knownBackendExercise = ['squat', 'bicep_curl', 'lunge', 'plank', 'pushup', 'situp', 'lateral_raise', 'overhead_press', 'leg_raise', 'knee_raise', 'knee_press', 'crunch', 'pullup'].includes(selectedPoseId);
    if ((!currentExercise && !knownBackendExercise) || currentExercise?.supported === false) {
      setViewportError('Selected exercise is unavailable or has an invalid config.');
      return;
    }

    cameraStartingRef.current = true;
    setCameraStarting(true);
    try {
      if (streamRef.current || loopActiveRef.current || activeMode === 'local') {
        await stopPoseCamera();
      }
      sessionIdRef.current = createSessionId();
      prevRepsRef.current = 0;

      if (
        workoutSession?.status === 'in_progress' &&
        workoutSession.exercises?.[workoutSession.currentExIdx]?.poseId === selectedPoseId
      ) setWorkoutPhaseTracking();

      if (cameraSource === 'pc_stream') {
        startLocalStream();
        return;
      }

      await startBrowserWebcam();
    } catch (err) {
        setViewportError(err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow webcam access or switch to PC Stream.'
          : err.message || 'Failed to start browser webcam.');
        await stopPoseCamera();
    } finally {
      cameraStartingRef.current = false;
      setCameraStarting(false);
    }
  }, [
    activeMode,
    cameraSource,
    currentExercise,
    selectedPoseId,
    setWorkoutPhaseTracking,
    startBrowserWebcam,
    startLocalStream,
    stopPoseCamera,
    workoutSession,
  ]);

  // Keep engineMode compatible whenever exercise catalog resolves or selectedPoseId changes
  useEffect(() => {
    if (!currentExercise) return;
    setEngineMode((prev) => resolveCompatibleEngine(currentExercise, prev));
  }, [currentExercise, setEngineMode]);

  // Reset local Pose AI session stats when selectedPoseId changes externally (e.g. from Workouts)
  useEffect(() => {
    if (prevPoseIdRef.current === selectedPoseId) return;
    prevPoseIdRef.current = selectedPoseId;
    // Changing exercise invalidates the current inference request, but must not
    // tear down a healthy browser camera preview. The existing frame loop will
    // continue with selectedRef's new exercise on its next tick.
    if (cameraActive && activeMode === 'browser') {
      abortCtrlRef.current?.abort();
    } else {
      stopPoseCamera();
    }
    sessionIdRef.current = createSessionId();
    setViewportError('');
    setAnnotatedFrame('');
    setHasBackendFrame(false);
    setInferenceUnavailable(false);
    prevRepsRef.current = 0;
    setStats({
      ...EMPTY_STATS,
      engine: currentExercise?.default_engine || 'hybrid',
      counter: selectedPoseId === 'bicep_curl' ? { left_counter: 0, right_counter: 0 } : 0,
    });
  }, [selectedPoseId, currentExercise, stopPoseCamera, cameraActive, activeMode]);

  // Guided workout automatic set completion when real Pose AI count reaches target
  useEffect(() => {
    if (!cameraActive || !workoutSession || workoutSession.status !== 'in_progress') return;
    if (workoutSession.phase !== 'tracking' && workoutSession.phase !== 'ready') return;

    const activeEx = workoutSession.exercises?.[workoutSession.currentExIdx];
    if (!activeEx || activeEx.poseId !== selectedPoseId) return;

    const currentCount =
      activeEx.targetType === 'hold'
        ? Number(stats.hold_sec || 0)
        : Number(stats.total_reps || 0);
    if (currentCount < activeEx.targetValue) return;

    const setKey = `${workoutSession.sessionId}:${workoutSession.currentExIdx}:${workoutSession.currentSetNum}`;
    if (completedSetKeyRef.current === setKey) return;
    completedSetKeyRef.current = setKey;

    const finalCount = Math.round(currentCount);
    const finalErrors = Number(stats.total_errors || 0);
    const finalScore = stats.form_assessment?.insufficient_data ? null : stats.form_score;

    stopPoseCamera().then(() => {
      prevRepsRef.current = 0;
      setStats({
        ...EMPTY_STATS,
        engine: currentExercise?.default_engine || 'hybrid',
        counter: selectedPoseId === 'bicep_curl' ? { left_counter: 0, right_counter: 0 } : 0,
      });
      completeWorkoutSet({
        count: finalCount,
        errors: finalErrors,
        formScore: finalScore,
        trackingMode: 'pose_ai',
      });
    });
  }, [
    cameraActive,
    completeWorkoutSet,
    currentExercise,
    selectedPoseId,
    stats.form_assessment,
    stats.form_score,
    stats.hold_sec,
    stats.total_errors,
    stats.total_reps,
    stopPoseCamera,
    workoutSession,
  ]);

  const roundedHoldSec = Math.floor(Number(stats.hold_sec || 0));
  useEffect(() => {
    if (
      Number(stats.total_reps || 0) <= 0 &&
      roundedHoldSec <= 0 &&
      Number(stats.total_errors || 0) <= 0
    ) {
      return;
    }
    setLatestRealtimeSnapshot({
      session_id: sessionIdRef.current,
      exercise: selectedPoseId,
      exercise_name: currentExercise?.name || selectedPoseId,
      engine: stats.engine,
      total_reps: Number(stats.total_reps || 0),
      clean_reps: Number(stats.clean_reps || 0),
      incomplete_reps: Number(stats.incomplete_reps || 0),
      hold_sec: Number(stats.hold_sec || 0),
      correct_hold_sec: Number(stats.correct_hold_sec || 0),
      form_score: Number(stats.form_score || 0),
      form_assessment: stats.form_assessment || null,
      confidence: stats.form_assessment?.detection_confidence ?? stats.diagnostics?.landmark_confidence ?? null,
      total_errors: Number(stats.total_errors || 0),
      errors: Array.isArray(stats.errors) ? stats.errors.slice(0, 15) : [],
      rep_records: Array.isArray(stats.rep_records) ? stats.rep_records.slice(-20) : [],
      active_errors: Array.isArray(stats.active_errors) ? stats.active_errors : [],
      updated_at: new Date().toISOString(),
    });
  }, [
    selectedPoseId,
    currentExercise,
    stats.engine,
    stats.total_reps,
    stats.clean_reps,
    stats.incomplete_reps,
    stats.hold_sec,
    stats.correct_hold_sec,
    roundedHoldSec,
    stats.form_score,
    stats.form_assessment,
    stats.total_errors,
    stats.errors,
    stats.active_errors,
    setLatestRealtimeSnapshot,
  ]);

  // Automatically release camera & backend stream when leaving Screen 07
  useEffect(() => {
    if (activeScreen !== 7 && cameraActive) {
      stopPoseCamera();
    }
  }, [activeScreen, cameraActive, stopPoseCamera]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopPoseCamera();
    };
  }, [stopPoseCamera]);

  function handleToggleCamera() {
    if (cameraActive) {
      stopPoseCamera();
    } else {
      startPoseCamera();
    }
  }

  function handleStreamError() {
    setViewportError('PC camera stream disconnected or unavailable on backend.');
    stopPoseCamera();
  }

  function handleToggleFlag(flag) {
    if (flag === 'mirror') setMirror((v) => !v);
    if (flag === 'audio') setPoseAudioEnabled((v) => !v);
    if (flag === 'voice') setVoice((v) => !v);
  }

  async function resetPoseSession(silent = false) {
    prevRepsRef.current = 0;
    setStats({
      ...EMPTY_STATS,
      counter: selectedPoseId === 'bicep_curl' ? { left_counter: 0, right_counter: 0 } : 0,
    });
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    try {
      await poseApi.resetRealtime({
        type: selectedPoseId,
        sessionId: sessionIdRef.current,
        engine: engineMode,
      });
      if (!silent) showToast('Session reset');
    } catch (err) {
      if (!silent) showToast(`Reset warning: ${err.message}`);
    }
  }

  async function handleSelectExercise(ex) {
    if (!ex.supported) {
      showToast(`${ex.name} has an invalid backend config.`);
      return;
    }
    if (cameraActive && activeMode === 'local') {
      await stopPoseCamera();
    }
    prevPoseIdRef.current = ex.id;
    syncExerciseForPose(ex.id);
    sessionIdRef.current = createSessionId();
    setViewportError('');
    setAnnotatedFrame('');
    setHasBackendFrame(false);
    setRetainedError(null);
    prevRepsRef.current = 0;
    setStats({
      ...EMPTY_STATS,
      engine: ex.default_engine || 'hybrid',
      counter: ex.id === 'bicep_curl' ? { left_counter: 0, right_counter: 0 } : 0,
    });
    showToast(`Pose AI: ${ex.name}`);
  }

  async function handlePauseGuided() {
    if (cameraActive) {
      await stopPoseCamera();
    }
    pauseWorkout();
  }

  async function handleFinishSetEarly(actualCount) {
    if (cameraActive) {
      await stopPoseCamera();
    }
    const finalCount = Math.max(0, Math.round(Number(actualCount) || 0));
    const finalErrors = Number(stats.total_errors || 0);
    const finalScore = stats.form_assessment?.insufficient_data ? null : stats.form_score;
    await resetPoseSession(true);
    await completeWorkoutSet({
      count: finalCount,
      errors: finalErrors,
      formScore: finalScore,
      trackingMode: 'pose_ai',
    });
  }

  async function handleCompleteManualSet() {
    if (cameraActive) {
      await stopPoseCamera();
    }
    await resetPoseSession(true);
    await completeWorkoutSet({
      count: 0,
      errors: 0,
      formScore: null,
      trackingMode: 'manual',
    });
  }

  async function handleSkipGuidedExercise() {
    if (cameraActive) {
      await stopPoseCamera();
    }
    skipCurrentExercise();
  }

  async function handleEndGuidedEarly() {
    if (cameraActive) {
      await stopPoseCamera();
    }
    endWorkoutEarly();
  }

  async function savePoseSet() {
    const count =
      selectedPoseId === 'plank'
        ? Math.round(Number(stats.hold_sec || 0))
        : Number(stats.total_reps || 0);
    if (count <= 0) {
      showToast(
        selectedPoseId === 'plank'
          ? 'Hold plank for at least 1s before saving.'
          : 'Complete at least 1 rep before saving.'
      );
      return;
    }

    setSavingSet(true);
    setViewportError('');
    try {
      const saved = await poseApi.recordStats({
        exercise: selectedPoseId,
        count,
        errors: Number(stats.total_errors || 0),
        source: 'realtime',
      });

      if (saved?.goal_reached) {
        playPoseAudioFile('succeed.mp3');
      } else {
        playPoseAudioFile('count.mp3');
      }

      prependAnalyticsSession({
        title: `Pose AI • ${currentExercise?.name || selectedPoseId}`,
        subtitle: `${count} ${selectedPoseId === 'plank' ? 'sec' : 'reps'} • ${
          stats.total_errors || 0
        } form errors`,
        targetScreen: 7,
      });

      // Build post-session summary and persist final camera snapshot before resetting
      const errList = Array.isArray(stats.errors) ? stats.errors : [];
      const mistakeMap = {};
      for (const e of errList) {
        const exp = e?.explain || e || {};
        const title = exp.title || e?.stage || 'Form issue';
        if (!mistakeMap[title]) {
          mistakeMap[title] = {
            title,
            count: 0,
            bodyPart: exp.body_part || '',
            correction: exp.correction || '',
          };
        }
        mistakeMap[title].count += 1;
      }
      const cleanR = Number(stats.clean_reps ?? 0);
      const totalR = Number(stats.total_reps ?? count);
      setLiveSessionSummary({
        exerciseName: currentExercise?.name || selectedPoseId,
        isPlank: selectedPoseId === 'plank',
        holdSec: Number(stats.hold_sec ?? count),
        totalReps: totalR,
        cleanReps: cleanR,
        imperfectReps: Math.max(0, totalR - cleanR),
        formScore: Number(stats.form_assessment?.form_score ?? stats.form_score ?? 0),
        topMistakes: Object.values(mistakeMap).sort((a, b) => b.count - a.count),
      });

      setLatestRealtimeSnapshot({
        session_id: sessionIdRef.current,
        savedAt: new Date().toISOString(),
        exercise: selectedPoseId,
        exercise_name: currentExercise?.name || selectedPoseId,
        engine: stats.engine,
        total_reps: totalR,
        clean_reps: cleanR,
        incomplete_reps: Number(stats.incomplete_reps || 0),
        hold_sec: Number(stats.hold_sec || 0),
        correct_hold_sec: Number(stats.correct_hold_sec || 0),
        form_score: Number(stats.form_assessment?.form_score ?? stats.form_score ?? 0),
        form_assessment: stats.form_assessment || null,
        confidence: stats.form_assessment?.detection_confidence ?? stats.diagnostics?.landmark_confidence ?? null,
        total_errors: Number(stats.total_errors || errList.length),
        errors: errList.slice(0, 20),
        rep_records: Array.isArray(stats.rep_records) ? stats.rep_records.slice(-20) : [],
      });

      refreshStats();

      showToast(
        `Saved ${count} ${selectedPoseId === 'plank' ? 'sec' : 'reps'} (${
          saved?.goal_percentage ?? 0
        }% daily goal)!`
      );
      setRetainedError(null);
      await resetPoseSession(true);
    } catch (err) {
      setViewportError(err.message || 'Failed to record set to backend.');
    } finally {
      setSavingSet(false);
    }
  }

  const filteredExercises = poseExercises.filter(
    (ex) => category === 'All' || ex.cat === category
  );

  const backendBadge = (
    <span
      id="pose-backend-badge"
      className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
        backendConnected
          ? 'bg-emerald-500/20 text-emerald-300'
          : 'bg-rose-500/20 text-rose-300'
      }`}
    >
      {exercisesLoading
        ? 'CONNECTING...'
        : backendConnected
        ? 'AI ENGINE LIVE'
        : 'BACKEND OFFLINE'}
    </span>
  );

  const errorBanner = exercisesError && (
    <div className="rounded-2xl bg-rose-500/15 border border-rose-400/50 px-3 py-2 text-[10px] text-rose-200 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span>⚠ {exercisesError}</span>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            type="button"
            onClick={() => setShowBackendInput((v) => !v)}
            className="px-2 py-1 rounded-full bg-white/15 font-bold text-white"
          >
            URL
          </button>
          <button
            type="button"
            onClick={refreshExercises}
            className="px-2 py-1 rounded-full bg-rose-500/30 font-bold text-white"
          >
            Retry
          </button>
        </div>
      </div>
      {showBackendInput && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setApiBaseUrl(backendUrlInput);
            refreshExercises();
          }}
          className="flex items-center gap-1.5 pt-0.5"
        >
          <input
            type="url"
            value={backendUrlInput}
            onChange={(e) => setBackendUrlInput(e.target.value)}
            placeholder="https://your-fastapi-tunnel.trycloudflare.com"
            className="flex-1 rounded-xl bg-[#0B1622]/90 border border-white/20 px-2.5 py-1 text-[10px] text-white focus:outline-none"
          />
          <button
            type="submit"
            className="px-2.5 py-1 rounded-xl bg-[#FF6A1A] font-bold text-white flex-shrink-0"
          >
            Connect
          </button>
        </form>
      )}
    </div>
  );

  const viewportEl = (
    <PoseViewport
      videoRef={videoRef}
      canvasRef={canvasRef}
      cameraActive={cameraActive}
      cameraStarting={cameraStarting}
      cameraStream={streamRef.current}
      inferenceUnavailable={inferenceUnavailable}
      activeMode={activeMode}
      cameraSource={cameraSource}
      setCameraSource={setCameraSource}
      engineMode={engineMode}
      setEngineMode={setEngineMode}
      currentExercise={currentExercise}
      annotatedFrame={annotatedFrame}
      localStreamUrl={localStreamUrl}
      onStreamError={handleStreamError}
      onToggleCamera={handleToggleCamera}
      poseDetected={Boolean(stats.pose_detected)}
      hasBackendFrame={hasBackendFrame}
      viewportError={viewportError}
      flags={{ mirror, audio: poseAudioEnabled, voice, skeleton: true }}
      onToggleFlag={handleToggleFlag}
      stats={stats}
      retainedError={retainedError}
      isPresentation={viewMode === 'presentation'}
    />
  );

  const telemetryEl = (
    <PoseTelemetryHud
      selectedId={selectedPoseId}
      stats={stats}
      plankHoldSec={Number(stats.hold_sec || 0)}
      cameraActive={cameraActive}
      savingSet={savingSet}
      retainedError={retainedError}
      liveSessionSummary={liveSessionSummary}
      onDismissSummary={() => setLiveSessionSummary(null)}
      onReset={() => {
        setRetainedError(null);
        resetPoseSession(false);
      }}
      onSaveSet={savePoseSet}
    />
  );

  const reliabilityEl = (
    <PoseReliabilityPanel
      backendConnected={backendConnected}
      exercisesLoading={exercisesLoading}
      cameraActive={cameraActive}
      reconnecting={reconnecting}
      stats={stats}
      currentExercise={currentExercise}
      compact={viewMode === 'mobile'}
    />
  );

  const guidanceCard = currentExercise?.camera_guidance && (
    <div className="glass-subcard rounded-[20px] p-3 space-y-1.5 text-[10.5px]">
      <div className="flex items-center justify-between">
        <span className="font-bold text-white">Camera Setup Guide</span>
        <span className="px-2 py-0.5 rounded-full bg-[#FF6A1A]/15 text-[#FF6A1A] text-[9px] font-bold">
          {currentExercise.camera_guidance.preferred_view}
        </span>
      </div>
      <p className="text-[10px] text-white/70 leading-relaxed">
        {currentExercise.camera_guidance.tip}
      </p>
      <div className="flex flex-wrap gap-1 pt-0.5">
        {(currentExercise.camera_guidance.required_parts || []).map((p) => (
          <span
            key={p}
            className="px-2 py-0.5 rounded-full bg-white/8 border border-white/10 text-[9px] text-white/80"
          >
            ✓ {p}
          </span>
        ))}
      </div>
    </div>
  );

  const videoReviewEl = (
    <PoseVideoReview
      selectedId={selectedPoseId}
      engineMode={engineMode}
      currentExercise={currentExercise}
      persistedResult={videoResult}
      setPersistedResult={setVideoResult}
      persistedSource={videoSource}
      setPersistedSource={setVideoSource}
      compact={viewMode === 'mobile'}
    />
  );

  const guidedBarEl = (
    <PoseGuidedBar
      selectedPoseId={selectedPoseId}
      currentExercise={currentExercise}
      cameraActive={cameraActive}
      stats={stats}
      onStartGuidedCamera={startPoseCamera}
      onPauseGuided={handlePauseGuided}
      onFinishSetEarly={handleFinishSetEarly}
      onCompleteManualSet={handleCompleteManualSet}
      onSkipGuidedExercise={handleSkipGuidedExercise}
      onEndGuidedEarly={handleEndGuidedEarly}
      onBackToWorkoutRunner={() => setActiveScreen(4)}
    />
  );

  const isDesktop = viewMode === 'desktop';
  const isPresentation = viewMode === 'presentation';

  return (
    <section
      id="phone-7"
      className={`phone-frame${activeScreen === 7 ? ' active-highlight' : ''}`}
      aria-label="Screen 07: Pose AI"
    >
      <div className="phone-screen screen-7-bg">
        {/* PRESENTATION MODE (Maximized Fullscreen Hackathon Stage) */}
        {isPresentation ? (
          <div className="flex flex-col h-full p-4 gap-3 min-h-0">
            <div className="flex items-center justify-between gap-3 flex-wrap flex-shrink-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="px-3.5 py-1.5 rounded-full glass-btn text-[12px] font-extrabold text-white">
                  FitFusion AI • Pose Coach
                </span>
                <select
                  aria-label="Select Exercise"
                  value={selectedPoseId}
                  onChange={(e) => {
                    const ex = poseExercises.find((item) => item.id === e.target.value);
                    if (ex) handleSelectExercise(ex);
                  }}
                  className="px-3 py-1.5 rounded-full glass-btn text-[11px] font-bold text-white bg-[#0B1622] focus:outline-none"
                >
                  {poseExercises
                    .filter((e) => e.supported)
                    .map((ex) => (
                      <option key={ex.id} value={ex.id} className="bg-[#0B1622]">
                        {ex.name} ({ex.mode})
                      </option>
                    ))}
                </select>
                <div className="flex items-center gap-1 p-1 rounded-full glass-subcard">
                  <button
                    type="button"
                    onClick={() => setPresentationPane('live')}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold transition ${
                      presentationPane === 'live'
                        ? 'bg-[#FF6A1A] text-white'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    Live Camera
                  </button>
                  <button
                    type="button"
                    onClick={() => setPresentationPane('video')}
                    className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold transition ${
                      presentationPane === 'video'
                        ? 'bg-[#FF6A1A] text-white'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    Video Report{videoResult ? ' • Ready' : ''}
                  </button>
                </div>
                {backendBadge}
              </div>

              <div className="flex items-center gap-2">
                {nativeFullscreenLost && (
                  <button
                    id="restore-fullscreen-btn"
                    type="button"
                    onClick={restorePresentationFullscreen}
                    className="px-3 py-1.5 rounded-full bg-[#FF6A1A]/20 hover:bg-[#FF6A1A]/30 border border-[#FF6A1A]/50 text-[10.5px] font-bold text-[#FF6A1A] transition"
                  >
                    ⛶ Restore Fullscreen
                  </button>
                )}
                <button
                  id="exit-presentation-btn"
                  type="button"
                  onClick={() => switchViewMode('desktop')}
                  className="px-3.5 py-1.5 rounded-full bg-white/12 hover:bg-white/20 border border-white/25 text-[11px] font-bold text-white transition"
                >
                  ✕ Exit Presentation (Esc)
                </button>
              </div>
            </div>

            {errorBanner}
            {guidedBarEl}

            {presentationPane === 'video' ? (
              <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar pr-0.5">
                {videoReviewEl}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_310px] lg:grid-cols-[minmax(0,1fr)_360px] gap-3.5 flex-1 min-h-0 overflow-y-auto md:overflow-hidden">
                <div className="flex flex-col min-h-0 min-w-0">{viewportEl}</div>
                <div className="flex flex-col gap-3 md:overflow-y-auto no-scrollbar min-h-0">
                  {telemetryEl}
                  {reliabilityEl}
                </div>
              </div>
            )}
          </div>
        ) : isDesktop ? (
          /* DESKTOP MODE (Responsive 3-Column Live Row + Full-Width AI Workout Report Below) */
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
                      Pose AI Coach
                    </h2>
                    {backendBadge}
                  </div>
                  <p className="text-[10.5px] text-white/60">
                    Real-time computer vision form coaching &amp; rep-by-rep analysis
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCustomExerciseModalOpen(true)}
                  className="px-3 py-1.5 rounded-full bg-[#FF6A1A] text-white text-[11px] font-extrabold shadow"
                >
                  + Custom Exercise
                </button>
              </div>
            </div>

            <div className="p-4 space-y-4 flex-1 overflow-y-auto no-scrollbar">
              {guidedBarEl}
              <div className="grid grid-cols-1 md:grid-cols-[205px_minmax(0,1fr)_245px] lg:grid-cols-[225px_minmax(0,1fr)_290px] xl:grid-cols-[270px_minmax(0,1fr)_350px] gap-3.5 lg:gap-4 items-start">
                {/* LEFT COLUMN: Navigation, Category Filter, Exercise Selector, Adaptive Guidance */}
                <aside className="space-y-3 min-w-0">
                  {errorBanner}

                  <div className="glass-subcard rounded-[22px] p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-white">Exercises</span>
                      <span className="text-[9.5px] text-white/55">{filteredExercises.length} available</span>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {POSE_CATEGORIES.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategory(cat)}
                          className={
                            category === cat
                              ? 'pose-cat-btn px-2.5 py-1 rounded-full bg-[#FF6A1A] text-white text-[10px] font-bold'
                              : 'pose-cat-btn px-2.5 py-1 rounded-full glass-btn text-white/80 text-[10px] font-semibold'
                          }
                        >
                          {cat === 'All' ? `All (${poseExercises.length})` : cat}
                        </button>
                      ))}
                    </div>

                    <div
                      id="pose-exercise-strip"
                      className="grid grid-cols-2 md:grid-cols-1 gap-1.5 max-h-[340px] overflow-y-auto no-scrollbar pr-0.5"
                    >
                      {filteredExercises.map((ex) => {
                        const active = ex.id === selectedPoseId;
                        return (
                          <button
                            key={ex.id}
                            type="button"
                            onClick={() => handleSelectExercise(ex)}
                            className={`px-3 py-2 rounded-2xl border text-left transition-all flex items-center justify-between gap-2 ${
                              !ex.supported
                                ? 'bg-white/5 border-rose-400/40 text-white/45'
                                : active
                                ? 'bg-[#FF6A1A]/20 border-[#FF6A1A] text-white'
                                : 'glass-subcard border-white/12 text-white/80 hover:border-white/30'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-[11.5px] font-bold leading-tight truncate">{ex.name}</div>
                              <div
                                className={`text-[9.5px] ${
                                  !ex.supported
                                    ? 'text-rose-300'
                                    : active
                                    ? 'text-[#FF6A1A]'
                                    : 'text-white/55'
                                } font-semibold`}
                              >
                                {ex.supported ? ex.mode : 'Invalid Config'}
                              </div>
                            </div>
                            {ex.has_form_correction && (
                              <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[8.5px] font-bold flex-shrink-0">
                                ML
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {guidanceCard}
                </aside>

                {/* CENTER COLUMN: Dominant Live Camera Viewport */}
                <div className="space-y-3 min-w-0">
                  {viewportEl}
                </div>

                {/* RIGHT COLUMN: Rep Counter, Form Score, Explainable Feedback, AI Reliability */}
                <div className="space-y-3 min-w-0">
                  {telemetryEl}
                  {reliabilityEl}
                </div>
              </div>

              {/* FULL-WIDTH VIDEO UPLOAD & AI WORKOUT ANALYSIS REPORT BELOW CAMERA */}
              <div className="w-full min-w-0">{videoReviewEl}</div>
            </div>
          </div>
        ) : (
          /* MOBILE PREVIEW / ACTUAL PHONE MODE (Preserves Original Compact Frame) */
          <>
            <div className="px-4 pt-3">
              <StatusBar showWifi={false} rightBadge={backendBadge} />

              <div className="header-row">
                <button
                  type="button"
                  onClick={() => setActiveScreen(2)}
                  className="w-9 h-9 rounded-full glass-btn flex items-center justify-center text-white/90"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <div className="px-3.5 py-1.5 rounded-full glass-btn text-[11px] font-bold text-white">
                  Pose AI Coach
                </div>
                <button
                  type="button"
                  onClick={() => setCustomExerciseModalOpen(true)}
                  className="px-2.5 py-1.5 rounded-full bg-[#FF6A1A] text-white text-[10px] font-extrabold shadow"
                >
                  + Custom
                </button>
              </div>
            </div>

            <div className="scroll-area w-full min-w-0 px-4 mt-2 space-y-2 pb-2">
              {errorBanner}
              {guidedBarEl}

              <div className="space-y-1.5">
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  {POSE_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={
                        category === cat
                          ? 'pose-cat-btn px-2.5 py-1 rounded-full bg-[#FF6A1A] text-white text-[10px] font-bold'
                          : 'pose-cat-btn px-2.5 py-1 rounded-full glass-btn text-white/80 text-[10px] font-semibold'
                      }
                    >
                      {cat === 'All' ? `All (${poseExercises.length})` : cat}
                    </button>
                  ))}
                </div>
                <div
                  id="pose-exercise-strip"
                  className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
                >
                  {filteredExercises.map((ex) => {
                    const active = ex.id === selectedPoseId;
                    return (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => handleSelectExercise(ex)}
                        className={`px-2.5 py-1.5 rounded-2xl border text-left flex-shrink-0 transition-all ${
                          !ex.supported
                            ? 'bg-white/5 border-rose-400/40 text-white/45'
                            : active
                            ? 'bg-[#FF6A1A]/20 border-[#FF6A1A] text-white'
                            : 'glass-subcard border-white/12 text-white/80 hover:border-white/30'
                        }`}
                      >
                        <div className="text-[11px] font-bold leading-tight">{ex.name}</div>
                        <div
                          className={`text-[9px] ${
                            !ex.supported
                              ? 'text-rose-300'
                              : active
                              ? 'text-[#FF6A1A]'
                              : 'text-white/55'
                          } font-semibold`}
                        >
                          {ex.supported ? ex.mode : 'Invalid Config'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {viewportEl}
              {telemetryEl}
              {reliabilityEl}
              {videoReviewEl}
            </div>

            <div className="px-4 pb-2.5 pt-1 mt-auto">
              <div className="home-indicator" />
            </div>
          </>
        )}
      </div>
    </section>
  );
}
