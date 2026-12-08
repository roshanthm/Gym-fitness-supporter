import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import StatusBar from '../../components/common/StatusBar';
import { useAxion } from '../../context/AxionContext';
import { POSE_CATEGORIES } from '../../data/poseExercises';
import { poseApi, getApiBaseUrl, setApiBaseUrl } from '../../services/api';
import PoseTelemetryHud from './PoseTelemetryHud';
import PoseVideoReview from './PoseVideoReview';
import PoseViewport from './PoseViewport';

const EMPTY_STATS = {
  engine: 'hybrid',
  pose_detected: false,
  has_error: false,
  counter: 0,
  total_reps: 0,
  stage: null,
  errors: [],
  total_errors: 0,
};

function createSessionId() {
  return `axion_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function PoseAiScreen() {
  const {
    activeScreen,
    setActiveScreen,
    poseExercises,
    exercisesLoading,
    exercisesError,
    backendConnected,
    refreshExercises,
    selectedPoseId,
    setSelectedPoseId,
    setCustomExerciseModalOpen,
    poseAudioEnabled,
    setPoseAudioEnabled,
    playPoseAudioFile,
    prependAnalyticsSession,
    showToast,
  } = useAxion();

  const [category, setCategory] = useState('All');
  const [cameraSource, setCameraSource] = useState('browser'); // 'browser' | 'pc_stream'
  const [engineMode, setEngineMode] = useState('auto'); // 'auto' | 'hybrid' | 'rtmpose'

  const [cameraActive, setCameraActive] = useState(false);
  const [activeMode, setActiveMode] = useState(null); // 'browser' | 'local' | null
  const [annotatedFrame, setAnnotatedFrame] = useState('');
  const [localStreamUrl, setLocalStreamUrl] = useState('');
  const [hasBackendFrame, setHasBackendFrame] = useState(false);
  const [viewportError, setViewportError] = useState('');

  const [mirror, setMirror] = useState(true);
  const [voice, setVoice] = useState(true);

  const [stats, setStats] = useState(EMPTY_STATS);
  const [plankHoldSec, setPlankHoldSec] = useState(0);
  const [savingSet, setSavingSet] = useState(false);
  const [showBackendInput, setShowBackendInput] = useState(false);
  const [backendUrlInput, setBackendUrlInput] = useState(() => getApiBaseUrl());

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

  const prevRepsRef = useRef(0);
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
    setCameraActive(false);
    setActiveMode(null);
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

  // Voice cue when real backend form error triggers
  useEffect(() => {
    if (
      cameraActive &&
      stats.has_error &&
      Array.isArray(stats.errors) &&
      stats.errors.length > 0
    ) {
      speakCorrection(`Fix ${stats.errors[0].stage}`);
    }
  }, [cameraActive, stats.has_error, stats.errors, speakCorrection]);

  // Plank real hold-time ticker (only advances while backend confirms pose_detected during active camera)
  useEffect(() => {
    if (!cameraActive || selectedPoseId !== 'plank' || !stats.pose_detected) {
      return undefined;
    }
    const iv = setInterval(() => {
      setPlankHoldSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(iv);
  }, [cameraActive, selectedPoseId, stats.pose_detected]);

  const startBrowserWebcam = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Browser webcam API is unavailable in this environment.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false,
    });
    streamRef.current = stream;

    const videoEl = videoRef.current;
    if (!videoEl) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('Video viewport not ready.');
    }

    videoEl.srcObject = stream;
    await videoEl.play();

    setAnnotatedFrame('');
    setHasBackendFrame(false);
    setActiveMode('browser');
    setCameraActive(true);
    loopActiveRef.current = true;
    const seqAtStart = ++requestSeqRef.current;

    const tick = async () => {
      if (!loopActiveRef.current || seqAtStart !== requestSeqRef.current) return;
      if (inFlightRef.current) {
        frameTimerRef.current = setTimeout(tick, 45);
        return;
      }

      const v = videoRef.current;
      const canvas = canvasRef.current;
      if (!v || !canvas) return;

      const w = v.videoWidth || 640;
      const h = v.videoHeight || 480;
      if (w > 0 && h > 0) {
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          if (selectedRef.current.mirror) {
            ctx.scale(-1, 1);
            ctx.drawImage(v, -w, 0, w, h);
          } else {
            ctx.drawImage(v, 0, 0, w, h);
          }
          ctx.restore();

          const blob = await new Promise((resolve) =>
            canvas.toBlob(resolve, 'image/jpeg', 0.78)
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
                signal: ctrl.signal,
              });

              if (loopActiveRef.current && seqAtStart === requestSeqRef.current) {
                if (data.frame) setAnnotatedFrame(data.frame);
                setHasBackendFrame(true);
                setStats(data);
                setViewportError('');
              }
            } catch (err) {
              if (err?.name !== 'AbortError' && loopActiveRef.current) {
                setViewportError(err.message || 'Backend pose analysis failed.');
                await stopPoseCamera();
                return;
              }
            } finally {
              inFlightRef.current = false;
            }
          }
        }
      }

      if (loopActiveRef.current && seqAtStart === requestSeqRef.current) {
        frameTimerRef.current = setTimeout(tick, 35);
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
      } catch (err) {
        setViewportError(err.message || 'Lost connection to PC Stream status.');
        stopPoseCamera();
      }
    }, 450);
  }, [stopPoseCamera]);

  const startPoseCamera = useCallback(async () => {
    setViewportError('');
    if (!currentExercise || currentExercise.supported === false) {
      setViewportError('Selected exercise is unavailable or has an invalid config.');
      return;
    }

    await stopPoseCamera();
    sessionIdRef.current = createSessionId();
    prevRepsRef.current = 0;

    if (cameraSource === 'pc_stream') {
      startLocalStream();
      return;
    }

    try {
      await startBrowserWebcam();
    } catch (err) {
      setViewportError(
        err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow webcam access or switch to PC Stream.'
          : err.message || 'Failed to start browser webcam.'
      );
      await stopPoseCamera();
    }
  }, [cameraSource, currentExercise, startBrowserWebcam, startLocalStream, stopPoseCamera]);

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
    setPlankHoldSec(0);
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
    const wasActive = cameraActive;
    if (wasActive) {
      await stopPoseCamera();
    }
    setSelectedPoseId(ex.id);
    setViewportError('');
    setAnnotatedFrame('');
    setHasBackendFrame(false);
    setPlankHoldSec(0);
    prevRepsRef.current = 0;
    setStats({
      ...EMPTY_STATS,
      engine: ex.default_engine || 'hybrid',
      counter: ex.id === 'bicep_curl' ? { left_counter: 0, right_counter: 0 } : 0,
    });
    if (engineMode === 'hybrid' && !ex.has_form_correction) {
      setEngineMode('auto');
    } else if (engineMode === 'rtmpose' && !ex.supports_rtmpose) {
      setEngineMode('auto');
    }
    showToast(`Pose AI: ${ex.name}`);
  }

  async function savePoseSet() {
    const count =
      selectedPoseId === 'plank' ? plankHoldSec : Number(stats.total_reps || 0);
    if (count <= 0) {
      showToast('Complete at least 1 rep before saving.');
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

      showToast(
        `Saved ${count} ${selectedPoseId === 'plank' ? 'sec' : 'reps'} (${
          saved?.goal_percentage ?? 0
        }% daily goal)!`
      );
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

  return (
    <section
      id="phone-7"
      className={`phone-frame${activeScreen === 7 ? ' active-highlight' : ''}`}
      aria-label="Screen 07: Pose AI"
    >
      <div className="phone-screen screen-7-bg">
        {/* Header */}
        <div className="px-4 pt-3">
          <StatusBar
            showWifi={false}
            rightBadge={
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
            }
          />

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

        {/* Scrollable Pose AI Trainer & Video Review */}
        <div className="scroll-area px-4 mt-2 space-y-2 pb-2">
          {/* Backend Disconnected Error Banner + Optional Remote URL Config for Vercel/Mobile */}
          {exercisesError && (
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
          )}

          {/* A. Exercise Selector Bar */}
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

          {/* B. Live Camera Trainer Container */}
          <PoseViewport
            videoRef={videoRef}
            canvasRef={canvasRef}
            cameraActive={cameraActive}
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
            flags={{ mirror, audio: poseAudioEnabled, voice }}
            onToggleFlag={handleToggleFlag}
          />

          {/* C. Live Telemetry & Glanceable HUD Card */}
          <PoseTelemetryHud
            selectedId={selectedPoseId}
            stats={stats}
            plankHoldSec={plankHoldSec}
            cameraActive={cameraActive}
            savingSet={savingSet}
            onReset={() => resetPoseSession(false)}
            onSaveSet={savePoseSet}
          />

          {/* D. Video Upload & Review Container */}
          <PoseVideoReview
            selectedId={selectedPoseId}
            engineMode={engineMode}
            currentExercise={currentExercise}
          />
        </div>

        <div className="px-4 pb-2.5 pt-1 mt-auto">
          <div className="home-indicator" />
        </div>
      </div>
    </section>
  );
}
