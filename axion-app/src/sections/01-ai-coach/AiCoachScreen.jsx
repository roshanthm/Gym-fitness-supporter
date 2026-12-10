import { useEffect, useMemo, useRef, useState } from 'react';
import StatusBar from '../../components/common/StatusBar';
import { useAxion } from '../../context/AxionContext';
import {
  BASE_SUGGESTED_QUESTIONS,
  COACH_MODES,
  MODE_DESCRIPTIONS,
} from '../../data/coachData';
import { WORKOUT_PLANS } from '../../data/workoutsData';
import { poseApi } from '../../services/api';

const COACH_HISTORY_KEY = 'axion_coach_messages_v1';

function loadInitialMessages() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(COACH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-30) : [];
  } catch {
    return [];
  }
}

export default function AiCoachScreen() {
  const {
    activeScreen,
    setActiveScreen,
    viewMode,
    showToast,
    backendConnected,
    backendStats,
    poseExercises,
    videoResult,
    videoSource,
    latestRealtimeSnapshot,
    guidedWorkoutHistory,
    workoutSession,
    userGoalSubtitle,
    loggedKcal,
    dashRunKm,
    launchPoseExercise,
    startGuidedWorkout,
  } = useAxion();

  const [coachMode, setCoachMode] = useState('Power');
  const [query, setQuery] = useState('');
  const [messages, setMessages] = useState(loadInitialMessages);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [showQuickMenu, setShowQuickMenu] = useState(false);
  const [coachStatus, setCoachStatus] = useState(null);
  const [proactiveBrief, setProactiveBrief] = useState(null);

  const chatEndRef = useRef(null);
  const recognitionRef = useRef(null);

  const isDesktop = viewMode === 'desktop';

  useEffect(() => {
    try {
      window.localStorage.setItem(COACH_HISTORY_KEY, JSON.stringify(messages.slice(-30)));
    } catch {
      // Ignore storage errors
    }
  }, [messages]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isLoading]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  useEffect(() => {
    poseApi
      .getCoachStatus()
      .then((st) => setCoachStatus(st))
      .catch(() => setCoachStatus(null));
  }, [backendConnected]);

  useEffect(() => {
    if (!backendConnected) return;
    poseApi
      .getProactiveBrief({
        mode: coachMode,
        clientContext: buildClientContext(),
      })
      .then((brief) => setProactiveBrief(brief))
      .catch(() => {});
  }, [backendConnected, videoResult, latestRealtimeSnapshot, coachMode]);

  const contextualSuggestions = useMemo(() => {
    const list = [];
    if (videoResult) {
      const exLabel = String(videoResult.type || 'exercise')
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
      list.push(`Explain the mistakes in my last ${exLabel} video analysis`);
    }
    BASE_SUGGESTED_QUESTIONS.forEach((q) => {
      if (!list.includes(q)) list.push(q);
    });
    return list.slice(0, 6);
  }, [videoResult]);

  function buildClientContext() {
    return {
      athlete_goal: userGoalSubtitle,
      logged_kcal: loggedKcal,
      run_km: dashRunKm,
      last_video_analysis: videoResult
        ? {
            type: videoResult.type,
            form_score: videoResult.form_score,
            total_reps: videoResult.total_reps,
            clean_reps: videoResult.clean_reps,
            incomplete_reps: videoResult.incomplete_reps,
            hold_sec: videoResult.hold_sec,
            correct_hold_sec: videoResult.correct_hold_sec,
            form_assessment: videoResult.form_assessment,
            details: Array.isArray(videoResult.details) ? videoResult.details.slice(0, 12) : [],
          }
        : null,
      last_video_source: videoSource || '',
      last_realtime_stats: latestRealtimeSnapshot || null,
      guided_workout_history: guidedWorkoutHistory.slice(0, 8),
      active_workout: workoutSession
        ? {
            planId: workoutSession.planId,
            planName: workoutSession.planName,
            status: workoutSession.status,
            phase: workoutSession.phase,
            currentExIdx: workoutSession.currentExIdx,
            currentSetNum: workoutSession.currentSetNum,
          }
        : null,
      workout_plans: WORKOUT_PLANS.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        difficulty: p.difficulty,
        estimatedMinutes: p.estimatedMinutes,
        exercises: p.exercises.map((e) => ({
          poseId: e.poseId,
          name: e.name,
          sets: e.sets,
          targetType: e.targetType,
          targetValue: e.targetValue,
          restSec: e.restSec,
          cameraView: e.cameraView,
          instructions: e.instructions,
        })),
      })),
    };
  }

  function handleSelectMode(mode) {
    setCoachMode(mode);
    showToast(`Axion Intelligence • ${mode} mode`);
  }

  async function submitPrompt(overrideText) {
    const text = (typeof overrideText === 'string' ? overrideText : query).trim();
    if (!text || isLoading) return;

    const userMsg = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      mode: coachMode,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg].slice(-20);
    setMessages(nextHistory);
    if (typeof overrideText !== 'string') {
      setQuery('');
    }
    setShowQuickMenu(false);
    setErrorMsg('');
    setIsLoading(true);

    try {
      const historyPayload = nextHistory.slice(-8).map((m) => ({
        role: m.role,
        content: m.role === 'assistant' ? `${m.title || ''}: ${m.content}` : m.content,
        intent: m.intent || null,
      }));

      const data = await poseApi.askCoach({
        message: text,
        mode: coachMode,
        history: historyPayload,
        clientContext: buildClientContext(),
      });

      const assistantMsg = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        title: data.title || 'Axion Intelligence',
        content: data.answer || '',
        mode: data.mode || coachMode,
        intent: data.intent || null,
        insights: Array.isArray(data.insights) ? data.insights : [],
        sections: Array.isArray(data.sections) ? data.sections : [],
        actions: Array.isArray(data.actions) ? data.actions : [],
        follow_ups: Array.isArray(data.follow_ups) ? data.follow_ups : [],
        data_sources: Array.isArray(data.data_sources) ? data.data_sources : [],
        provider: data.provider || 'deterministic_fallback',
        model: data.model || data.engine || 'axion_diagnostic_v2',
        fallback_used: Boolean(data.fallback_used),
        fallback_reason: data.fallback_reason || null,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, assistantMsg].slice(-30));
    } catch (err) {
      setErrorMsg(
        err?.message || 'Unable to reach Axion Intelligence backend. Ensure FastAPI is running.'
      );
    } finally {
      setIsLoading(false);
    }
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    submitPrompt();
  }

  function handleExecuteAction(action) {
    if (!action) return;
    if (action.type === 'launch_pose' && action.poseId) {
      launchPoseExercise(action.poseId);
      return;
    }
    if (action.type === 'start_workout' && action.planId) {
      startGuidedWorkout(action.planId);
      setActiveScreen(4);
      return;
    }
    if (action.type === 'navigate' && action.screen) {
      setActiveScreen(Number(action.screen));
    }
  }

  function handleVoiceInput() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Voice dictation unavailable in this browser — inserted sample question');
      setQuery(contextualSuggestions[0]);
      document.getElementById('axion-input')?.focus();
      return;
    }

    if (isListening) {
      recognitionRef.current?.stop?.();
      setIsListening(false);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;
      setIsListening(true);

      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript;
        setIsListening(false);
        if (transcript) {
          submitPrompt(transcript);
        }
      };
      rec.onerror = () => {
        setIsListening(false);
        showToast('Microphone unavailable or permission denied');
      };
      rec.onend = () => {
        setIsListening(false);
      };
      rec.start();
    } catch {
      setIsListening(false);
      showToast('Unable to start voice recognition');
    }
  }

  function handleClearHistory() {
    setMessages([]);
    setErrorMsg('');
    try {
      window.localStorage.removeItem(COACH_HISTORY_KEY);
    } catch {
      // Ignore
    }
    showToast('Conversation cleared');
  }

  const weekDays = Number(backendStats?.week?.days_worked_out ?? 0);
  const weeklyGoal = Number(backendStats?.goals?.weekly?.total_workouts ?? 5);
  const weekReps = Number(backendStats?.week?.total_reps ?? 0);

  const renderMessageBubble = (msg, idx) => {
    if (msg.role === 'user') {
      return (
        <div key={msg.id} className="flex justify-end">
          <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#FF6A1A] text-white px-3.5 py-2 text-[11.5px] font-medium shadow">
            <p>{msg.content}</p>
          </div>
        </div>
      );
    }

    const isLatest = idx === messages.length - 1;
    return (
      <div
        key={msg.id}
        id={isLatest ? 'axion-reply-box' : undefined}
        className="rounded-2xl rounded-bl-sm bg-[#0B1622]/88 border border-white/14 p-3.5 space-y-2.5 text-white shadow-lg"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-[#FF6A1A]">
                Axion Intelligence · {msg.mode}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold ${
                  msg.provider === 'google_gemini'
                    ? 'bg-sky-500/15 text-sky-200'
                    : 'bg-white/10 text-white/60'
                }`}
              >
                {msg.provider === 'google_gemini'
                  ? `Gemini (${msg.model})`
                  : 'Diagnostic Engine'}
              </span>
            </div>
            {msg.title && (
              <h4 className="text-[13.5px] font-extrabold text-white mt-0.5 leading-snug">
                {msg.title}
              </h4>
            )}
          </div>
          <span className="text-[9px] text-white/45 tabular-nums flex-shrink-0">
            {msg.timestamp}
          </span>
        </div>

        <p className="text-[11.5px] text-white/85 leading-relaxed">{msg.content}</p>

        {Array.isArray(msg.insights) && msg.insights.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {msg.insights.map((ins, i) => (
              <div
                key={`${ins.label}-${i}`}
                className={`px-2.5 py-1 rounded-xl border text-[10px] tabular-nums ${
                  ins.kind === 'observed'
                    ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-100'
                    : 'bg-white/[0.05] border-white/12 text-white/85'
                }`}
              >
                <span className="text-white/55 mr-1">{ins.label}:</span>
                <strong className="font-bold">{ins.value}</strong>
              </div>
            ))}
          </div>
        )}

        {Array.isArray(msg.sections) &&
          msg.sections.map((sec, sIdx) => {
            const tag = sec.tag || '';
            const tagClass =
              tag === 'Observed'
                ? 'bg-emerald-500/15 text-emerald-300'
                : tag === 'Interpretation'
                ? 'bg-amber-500/15 text-amber-200'
                : tag === 'Target'
                ? 'bg-[#FF6A1A]/20 text-[#FF6A1A]'
                : 'bg-sky-500/15 text-sky-200';
            return (
              <div
                key={`${sec.heading}-${sIdx}`}
                className="rounded-xl bg-white/[0.035] border border-white/[0.08] p-2.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[9.5px] font-bold uppercase tracking-[0.12em] text-white/60">
                    {sec.heading}
                  </p>
                  {tag && (
                    <span className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold ${tagClass}`}>
                      {tag}
                    </span>
                  )}
                </div>
                <ul className="space-y-1">
                  {(sec.items || []).map((item, itIdx) => (
                    <li key={itIdx} className="text-[10.5px] text-white/80 leading-snug flex gap-1.5">
                      <span className="text-[#FF6A1A] font-bold flex-shrink-0">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}

        {Array.isArray(msg.actions) && msg.actions.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {msg.actions.map((act, aIdx) => (
              <button
                key={`${act.label}-${aIdx}`}
                type="button"
                onClick={() => handleExecuteAction(act)}
                className="px-3 py-1.5 rounded-full bg-[#FF6A1A]/20 hover:bg-[#FF6A1A] border border-[#FF6A1A]/50 text-[10px] font-bold text-white transition"
              >
                {act.label} →
              </button>
            ))}
          </div>
        )}

        {isLatest && Array.isArray(msg.follow_ups) && msg.follow_ups.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1 border-t border-white/[0.08]">
            {msg.follow_ups.map((fq) => (
              <button
                key={fq}
                type="button"
                onClick={() => submitPrompt(fq)}
                className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[9.5px] font-semibold text-white/75 transition"
              >
                {fq}
              </button>
            ))}
          </div>
        )}

        {Array.isArray(msg.data_sources) && msg.data_sources.length > 0 && (
          <p className="text-[9px] text-white/40 truncate">
            Grounded in: {msg.data_sources.join(' · ')}
          </p>
        )}
      </div>
    );
  };

  const modeSelectorRow = (
    <div className="grid grid-cols-3 gap-1.5">
      {COACH_MODES.map((m) => {
        const active = coachMode === m;
        return (
          <button
            key={m}
            type="button"
            onClick={() => handleSelectMode(m)}
            className={`coach-chip flex items-center justify-center gap-1.5 py-2 px-2 rounded-full transition-all ${
              active
                ? 'active bg-white/18 border border-white/30 text-[11px] font-semibold text-white shadow-sm'
                : 'bg-white/5 border border-white/12 text-[11px] font-medium text-white/75 hover:bg-white/12'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-[#FF6A1A]' : 'bg-white/35'}`}
            />
            <span>{m}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <section
      id="phone-1"
      className={`phone-frame${activeScreen === 1 ? ' active-highlight' : ''}`}
      aria-label="Screen 01: Axion Intelligence"
    >
      <div className="phone-screen screen-1-bg">
        {isDesktop ? (
          <div className="flex flex-col h-full min-h-0">
            {/* Desktop Top Bar */}
            <div className="px-6 pt-4 pb-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveScreen(2)}
                  title="Back to Activity"
                  className="circle-icon-btn glass-btn"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-[16px] font-extrabold tracking-tight text-white">
                      AXION INTELLIGENCE
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                        backendConnected
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {backendConnected ? 'Telemetry Connected' : 'Backend Offline'}
                    </span>
                    {coachStatus && (
                      <span
                        id="axion-provider-badge"
                        className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                          coachStatus.gemini_configured
                            ? 'bg-sky-500/20 text-sky-200'
                            : 'bg-white/10 text-white/65'
                        }`}
                      >
                        {coachStatus.gemini_configured
                          ? `Gemini (${coachStatus.model})`
                          : 'Diagnostic Fallback'}
                      </span>
                    )}
                  </div>
                  <p className="text-[10.5px] text-white/60">
                    Your intelligent training companion · {MODE_DESCRIPTIONS[coachMode]}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    className="px-3 py-1.5 rounded-full glass-btn text-[10.5px] font-bold text-white/80 hover:text-white"
                  >
                    Clear Chat
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveScreen(7)}
                  className="px-3.5 py-1.5 rounded-full bg-[#FF6A1A] text-white text-[11px] font-extrabold shadow"
                >
                  Open Pose AI →
                </button>
              </div>
            </div>

            {/* Desktop 2-Column Intelligence Workspace */}
            <div className="p-5 lg:p-6 flex-1 min-h-0 overflow-y-auto no-scrollbar">
              <div className="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-5 items-stretch">
                {/* Left Column: Hero Identity + Connected Data Snapshot + Suggested Questions */}
                <aside className="space-y-4 min-w-0 flex flex-col">
                  {/* Editorial Athlete Banner */}
                  <div className="relative rounded-[24px] overflow-hidden border border-white/14 p-5 min-h-[205px] flex flex-col justify-between shadow-lg">
                    <img
                      src="https://images.unsplash.com/photo-1552674605-db6ffd4facb5?auto=format&fit=crop&w=900&q=85"
                      alt="Athletic runner"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = 'https://placehold.co/600x360/132c44/ffffff?text=Axion+Intelligence';
                      }}
                      className="absolute inset-0 w-full h-full object-cover object-[58%_25%] brightness-[0.65] contrast-[1.08]"
                    />
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(10,24,40,0.65) 0%, rgba(10,22,34,0.88) 100%)',
                      }}
                    />
                    <div className="relative z-10">
                      <span className="text-[9.5px] font-extrabold uppercase tracking-[0.16em] text-[#FF6A1A]">
                        Axion 2.5 Intelligence
                      </span>
                      <h3 className="text-[24px] font-extrabold text-white leading-tight mt-1">
                        Train Smart.{' '}
                        <span className="bg-[#FF6A1A] px-2 py-0.5 rounded text-white">
                          Stay Strong
                        </span>
                      </h3>
                      <p className="text-[11px] text-white/75 mt-1.5 leading-relaxed">
                        Context-aware diagnostics grounded in your live Pose AI reports, workout
                        history, and form telemetry.
                      </p>
                    </div>
                    <div className="relative z-10 pt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveScreen(7)}
                        className="px-3.5 py-1.5 rounded-full glass-btn text-[10px] font-bold uppercase tracking-wider text-white flex items-center gap-1.5"
                      >
                        <span>Pose AI Trainer</span>
                        <span className="text-[#FF6A1A]">▶</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveScreen(4)}
                        className="px-3.5 py-1.5 rounded-full glass-btn text-[10px] font-bold uppercase tracking-wider text-white/85"
                      >
                        Workouts
                      </button>
                    </div>
                  </div>

                  {/* Live Data Grounding Snapshot */}
                  <div className="rounded-[22px] bg-[#0B1622]/78 border border-white/10 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/45">
                        Connected Context
                      </span>
                      <span className="text-[10px] font-semibold text-[#FF6A1A] tabular-nums">
                        {poseExercises.length} exercises
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                      <div className="rounded-xl bg-white/[0.04] p-2.5">
                        <p className="text-white/50 text-[9.5px]">Weekly Progress</p>
                        <p className="font-extrabold text-white tabular-nums mt-0.5">
                          {weekDays}/{weeklyGoal} days · {weekReps} reps/s
                        </p>
                      </div>
                      <div className="rounded-xl bg-white/[0.04] p-2.5">
                        <p className="text-white/50 text-[9.5px]">Last Video Score</p>
                        <p className="font-extrabold text-[#FF6A1A] tabular-nums mt-0.5">
                          {videoResult
                            ? `${videoResult.form_score}/100 (${String(videoResult.type || '').replace(/_/g, ' ')})`
                            : 'No clip analyzed'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Suggested Prompts */}
                  <div className="rounded-[22px] bg-[#0B1622]/78 border border-white/10 p-4 space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/45">
                      Ask Axion Intelligence
                    </p>
                    <div className="space-y-1.5">
                      {contextualSuggestions.map((q) => (
                        <button
                          key={q}
                          type="button"
                          disabled={isLoading}
                          onClick={() => submitPrompt(q)}
                          className="w-full text-left px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-[#FF6A1A]/15 border border-white/[0.07] hover:border-[#FF6A1A]/45 text-[11px] font-medium text-white/85 transition disabled:opacity-50"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                </aside>

                {/* Right Column: Conversational Intelligence Stage */}
                <div className="rounded-[26px] bg-[#0B1622]/75 border border-white/12 flex flex-col min-h-[540px] max-h-[680px] overflow-hidden">
                  <div className="px-4 py-3 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-extrabold text-white">Coaching Session</p>
                      <p className="text-[9.5px] text-white/50">
                        Reads live stats, Pose AI video diagnostics, and workout history
                      </p>
                    </div>
                    <div className="w-60">{modeSelectorRow}</div>
                  </div>

                  {/* Scrollable Thread */}
                  <div
                    id="axion-chat-thread"
                    className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-3"
                  >
                    {proactiveBrief && (
                      <div
                        id="axion-proactive-brief"
                        className={`rounded-2xl border p-3.5 space-y-2 ${
                          proactiveBrief.has_observation
                            ? 'bg-[#FF6A1A]/10 border-[#FF6A1A]/40'
                            : 'bg-white/[0.035] border-white/10'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-full bg-[#FF6A1A] text-white text-[9px] font-extrabold uppercase tracking-wider">
                              Proactive Insight
                            </span>
                            <span className="text-[11px] font-bold text-white">
                              {proactiveBrief.source_label}
                            </span>
                          </div>
                          {proactiveBrief.score_label && (
                            <span className="text-[10.5px] font-extrabold text-[#FF6A1A] tabular-nums">
                              {proactiveBrief.score_label} · {proactiveBrief.metric_summary}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10.5px]">
                          <div className="rounded-xl bg-[#0B1622]/70 p-2.5">
                            <p className="text-[9px] font-bold uppercase tracking-wider text-white/50">
                              Most Important Issue
                            </p>
                            <p className="text-white/90 font-semibold mt-0.5">
                              {proactiveBrief.priority_issue}
                            </p>
                          </div>
                          <div className="rounded-xl bg-[#0B1622]/70 p-2.5">
                            <p className="text-[9px] font-bold uppercase tracking-wider text-white/50">
                              Improvement Priority
                            </p>
                            <p className="text-white/85 mt-0.5">
                              {proactiveBrief.improvement_priority}
                            </p>
                          </div>
                        </div>

                        <p className="text-[10.5px] text-white/75 leading-snug">
                          <strong className="text-white">Practice Focus:</strong>{' '}
                          {proactiveBrief.practice_focus}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {proactiveBrief.follow_up_question && (
                            <button
                              id="proactive-followup-btn"
                              type="button"
                              onClick={() => submitPrompt(proactiveBrief.follow_up_question)}
                              className="px-3 py-1.5 rounded-full orange-glow-btn text-[10px] font-extrabold text-white"
                            >
                              Ask: {proactiveBrief.follow_up_question}
                            </button>
                          )}
                          {(proactiveBrief.actions || []).map((act, i) => (
                            <button
                              key={`${act.label}-${i}`}
                              type="button"
                              onClick={() => handleExecuteAction(act)}
                              className="px-2.5 py-1.5 rounded-full glass-btn text-[10px] font-bold text-white/85"
                            >
                              {act.label} →
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {messages.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-center px-6 py-8 space-y-2.5">
                        <div className="w-12 h-12 rounded-2xl bg-[#FF6A1A]/15 border border-[#FF6A1A]/40 flex items-center justify-center text-[#FF6A1A] font-extrabold text-lg">
                          AI
                        </div>
                        <h4 className="text-[15px] font-extrabold text-white">
                          AXION INTELLIGENCE
                        </h4>
                        <p className="text-[11.5px] text-white/65 max-w-md leading-relaxed">
                          Ask about your technique, errors from your latest Pose AI video analysis,
                          custom workout planning, or weekly training progress.
                        </p>
                      </div>
                    ) : (
                      messages.map((m, idx) => renderMessageBubble(m, idx))
                    )}

                    {isLoading && (
                      <div className="rounded-2xl bg-[#0B1622]/85 border border-[#FF6A1A]/40 p-3 flex items-center gap-2.5 text-[11px] text-white/85">
                        <span className="w-2 h-2 rounded-full bg-[#FF6A1A] animate-ping" />
                        <span>Analyzing your training telemetry &amp; Pose AI records...</span>
                      </div>
                    )}

                    {errorMsg && (
                      <div className="rounded-2xl bg-rose-500/15 border border-rose-400/45 p-3 text-[11px] text-rose-200 flex items-center justify-between gap-2">
                        <span>{errorMsg}</span>
                        <button
                          type="button"
                          onClick={() => setErrorMsg('')}
                          className="text-xs font-bold text-white/75 hover:text-white"
                        >
                          ×
                        </button>
                      </div>
                    )}

                    <div ref={chatEndRef} />
                  </div>

                  {/* Composer */}
                  <form
                    onSubmit={handleFormSubmit}
                    className="p-3 border-t border-white/[0.08] bg-[#08101a]/75 flex items-center gap-2"
                  >
                    <button
                      type="button"
                      onClick={handleVoiceInput}
                      title={isListening ? 'Stop Voice Input' : 'Voice Prompt'}
                      className={`w-9 h-9 rounded-full glass-btn flex items-center justify-center flex-shrink-0 ${
                        isListening ? 'border-[#FF6A1A] text-[#FF6A1A]' : 'text-white/85'
                      }`}
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" />
                      </svg>
                    </button>

                    <input
                      id="axion-input"
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Ask Axion Intelligence about your form, video report, or next workout..."
                      className="flex-1 rounded-full bg-white/[0.06] border border-white/12 px-4 py-2 text-[12px] text-white placeholder-white/55 focus:outline-none focus:border-[#FF6A1A]"
                    />

                    <button
                      id="axion-send-btn"
                      type="submit"
                      disabled={isLoading || !query.trim()}
                      className="px-4 py-2 rounded-full orange-glow-btn text-[11.5px] font-extrabold text-white disabled:opacity-45 flex items-center gap-1.5 flex-shrink-0"
                    >
                      <span>Ask</span>
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* MOBILE PREVIEW / PHONE MODE */
          <>
            <div className="absolute inset-0 w-full h-full pointer-events-none overflow-hidden">
              <img
                src="https://images.unsplash.com/photo-1552674605-db6ffd4facb5?auto=format&fit=crop&w=900&q=85"
                alt="Athletic man sprinting mid-stride"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = 'https://placehold.co/364x764/132c44/ffffff?text=Axion+Runner';
                }}
                className="w-full h-full object-cover object-[58%_26%] scale-[1.06] contrast-[1.08] saturate-[1.12] brightness-[0.88]"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(13, 34, 54, 0.84) 0%, rgba(16, 42, 66, 0.34) 32%, rgba(11, 22, 34, 0.08) 54%, rgba(9, 19, 30, 0.90) 100%)',
                }}
              />
            </div>

            <div className="relative z-10 px-6 pt-3.5">
              <StatusBar />

              <div className="header-row">
                <button
                  type="button"
                  onClick={() => setActiveScreen(2)}
                  title="Back to Activity"
                  className="circle-icon-btn glass-btn"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>

                <div className="px-3.5 py-1.5 rounded-full glass-btn text-[10px] font-bold text-white/95 tracking-wider uppercase">
                  Axion Intelligence
                </div>

                <button
                  type="button"
                  onClick={() => setActiveScreen(7)}
                  title="Open Pose AI"
                  className="circle-icon-btn glass-btn"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 8h16M4 12h16M4 16h16" />
                  </svg>
                </button>
              </div>

              <div className="mt-3">
                <h2 className="text-[24px] font-extrabold leading-[1.14] tracking-tight text-white">
                  Train Smart
                  <br />
                  <span className="inline-flex items-center gap-1.5 mt-0.5">
                    <span>Stay</span>
                    <span className="bg-[#FF6A1A] text-white px-2 py-0.5 rounded-[4px]">
                      Strong
                    </span>
                  </span>
                </h2>
                <p className="text-[10.5px] text-white/75 mt-1.5">
                  Your intelligent training companion.
                </p>
              </div>
            </div>

            {/* Bottom Frosted AI Intelligence Drawer */}
            <div className="relative z-10 px-3 pb-2.5 mt-auto flex flex-col min-h-0 max-h-[58%]">
              <div className="glass-drawer rounded-[28px] p-3 flex flex-col gap-2 min-h-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex-1">{modeSelectorRow}</div>
                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearHistory}
                      className="text-[9.5px] font-bold text-white/60 hover:text-white px-1.5"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {/* Compact Scrollable Conversation */}
                {messages.length > 0 || isLoading || errorMsg ? (
                  <div
                    id="axion-chat-thread"
                    className="max-h-[210px] overflow-y-auto no-scrollbar space-y-2 pr-0.5"
                  >
                    {messages.map((m, idx) => renderMessageBubble(m, idx))}
                    {isLoading && (
                      <p className="text-[10.5px] text-white/80 px-2 py-1">
                        Analyzing your training telemetry...
                      </p>
                    )}
                    {errorMsg && (
                      <p className="text-[10px] text-rose-200 px-2 py-1">{errorMsg}</p>
                    )}
                    <div ref={chatEndRef} />
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {proactiveBrief?.has_observation && (
                      <div
                        id="axion-proactive-brief"
                        className="rounded-xl bg-[#FF6A1A]/15 border border-[#FF6A1A]/40 p-2 text-[10px] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-extrabold text-[#FF6A1A] uppercase tracking-wider text-[8.5px]">
                            Proactive Brief · {proactiveBrief.score_label}
                          </span>
                          <button
                            id="proactive-followup-btn"
                            type="button"
                            onClick={() => submitPrompt(proactiveBrief.follow_up_question)}
                            className="text-[9px] font-bold text-white underline"
                          >
                            Explain →
                          </button>
                        </div>
                        <p className="text-white/90 font-semibold truncate">
                          {proactiveBrief.priority_issue}
                        </p>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                      {contextualSuggestions.slice(0, 3).map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => submitPrompt(q)}
                          className="px-2.5 py-1.5 rounded-full bg-white/10 border border-white/15 text-[9.5px] font-semibold text-white whitespace-nowrap"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {showQuickMenu && (
                  <div className="space-y-1 max-h-28 overflow-y-auto no-scrollbar">
                    {contextualSuggestions.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => submitPrompt(q)}
                        className="w-full text-left px-2.5 py-1.5 rounded-xl bg-[#0B1622]/75 text-[10px] text-white/85 truncate"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                )}

                <form onSubmit={handleFormSubmit} className="flex items-center gap-1.5 px-1">
                  <input
                    id="axion-input"
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Ask Axion Intelligence..."
                    className="w-full bg-transparent text-xs text-white placeholder-white/70 focus:outline-none"
                  />
                </form>

                <div className="flex items-center justify-between pt-0.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowQuickMenu((v) => !v)}
                      title="Suggested Questions"
                      className="w-8 h-8 rounded-full glass-btn flex items-center justify-center text-white/90"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={handleVoiceInput}
                      title="Voice Prompt"
                      className={`w-8 h-8 rounded-full glass-btn flex items-center justify-center ${
                        isListening ? 'text-[#FF6A1A] border-[#FF6A1A]' : 'text-white/90'
                      }`}
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" />
                      </svg>
                    </button>
                  </div>

                  <button
                    id="axion-send-btn"
                    type="button"
                    disabled={isLoading || !query.trim()}
                    onClick={() => submitPrompt()}
                    title="Send Prompt"
                    className="w-9 h-9 rounded-full orange-glow-btn flex items-center justify-center text-white disabled:opacity-45"
                  >
                    <svg className="w-4 h-4 -rotate-12 translate-x-[0.5px]" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
                    </svg>
                  </button>
                </div>
              </div>

              <div className="home-indicator" />
            </div>
          </>
        )}
      </div>
    </section>
  );
}
