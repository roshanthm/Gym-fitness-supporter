import { useEffect, useMemo, useRef, useState } from 'react';
import { useAxion } from '../../context/AxionContext';
import { BASE_SUGGESTED_QUESTIONS } from '../../data/coachData';
import { WORKOUT_PLANS } from '../../data/workoutsData';
import { poseApi } from '../../services/api';
import MarkdownRenderer from './MarkdownRenderer';
import TrainingHistoryPanel from './TrainingHistoryPanel';

const THREADS_STORAGE_KEY = 'axion_coach_threads_v2';
const ACTIVE_THREAD_KEY = 'axion_coach_active_thread_v2';

function createEmptyThread() {
  return {
    id: `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: 'New conversation',
    updatedAt: new Date().toISOString(),
    messages: [],
  };
}

function loadThreads() {
  if (typeof window === 'undefined') return [createEmptyThread()];
  try {
    const raw = window.localStorage.getItem(THREADS_STORAGE_KEY);
    if (!raw) return [createEmptyThread()];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.slice(0, 25);
    }
  } catch {
    // Ignore storage errors
  }
  return [createEmptyThread()];
}

function loadActiveThreadId(threads) {
  if (typeof window === 'undefined') return threads[0]?.id;
  try {
    const saved = window.localStorage.getItem(ACTIVE_THREAD_KEY);
    if (saved && threads.some((t) => t.id === saved)) return saved;
  } catch {
    // Ignore storage errors
  }
  return threads[0]?.id;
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
    trainingHistoryVersion,
    guidedWorkoutHistory,
    workoutSession,
    userGoalSubtitle,
    loggedKcal,
    dashRunKm,
    launchPoseExercise,
    startGuidedWorkout,
  } = useAxion();

  const [threads, setThreads] = useState(loadThreads);
  const [activeThreadId, setActiveThreadId] = useState(() => loadActiveThreadId(loadThreads()));
  const [query, setQuery] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [waitingFirstToken, setWaitingFirstToken] = useState(false);
  const [errorState, setErrorState] = useState(null); // { message, failedPrompt }
  const [isListening, setIsListening] = useState(false);
  const [coachStatus, setCoachStatus] = useState(null);
  const [proactiveBrief, setProactiveBrief] = useState(null);
  const [mainView, setMainView] = useState('chat'); // 'chat' | 'training_history'
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileDrawerTab, setMobileDrawerTab] = useState('chats'); // 'chats' | 'training'
  const [copiedId, setCopiedId] = useState(null);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [isNarrowViewport, setIsNarrowViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  const chatEndRef = useRef(null);
  const textareaRef = useRef(null);
  const abortRef = useRef(null);
  const recognitionRef = useRef(null);

  const isDesktop = viewMode === 'desktop' && !isNarrowViewport;

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = () => setIsNarrowViewport(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || threads[0] || createEmptyThread(),
    [threads, activeThreadId]
  );
  const messages = activeThread?.messages || [];

  useEffect(() => {
    try {
      window.localStorage.setItem(THREADS_STORAGE_KEY, JSON.stringify(threads.slice(0, 25)));
      if (activeThreadId) {
        window.localStorage.setItem(ACTIVE_THREAD_KEY, activeThreadId);
      }
    } catch {
      // Ignore storage errors
    }
  }, [threads, activeThreadId]);

  // Keyboard-aware bottom offset on mobile devices using visualViewport
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return undefined;
    const vv = window.visualViewport;
    const handleResize = () => {
      const diff = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardOffset(diff > 80 ? diff : 0);
    };
    vv.addEventListener('resize', handleResize);
    vv.addEventListener('scroll', handleResize);
    return () => {
      vv.removeEventListener('resize', handleResize);
      vv.removeEventListener('scroll', handleResize);
    };
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth', block: 'end' });
  }, [messages.length, isStreaming, waitingFirstToken]);

  useEffect(() => {
    return () => {
      try {
        abortRef.current?.abort?.();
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
        mode: 'Unified',
        clientContext: buildClientContext(),
      })
      .then((brief) => setProactiveBrief(brief))
      .catch(() => {});
  }, [backendConnected, videoResult, latestRealtimeSnapshot, trainingHistoryVersion]);

  // Auto-resize multiline composer
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [query]);

  const contextualSuggestions = useMemo(() => {
    const list = [];
    if (videoResult) {
      const exLabel = String(videoResult.type || 'exercise')
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
      list.push(`Explain my last ${exLabel} analysis`);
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

  function updateThreadMessages(threadId, updater) {
    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== threadId) return t;
        const nextMessages = updater(t.messages || []);
        const firstUser = nextMessages.find((m) => m.role === 'user');
        const nextTitle = firstUser
          ? firstUser.content.slice(0, 42) + (firstUser.content.length > 42 ? '…' : '')
          : 'New conversation';
        return {
          ...t,
          title: nextTitle,
          updatedAt: new Date().toISOString(),
          messages: nextMessages.slice(-40),
        };
      })
    );
  }

  function handleNewChat() {
    if (isStreaming) abortRef.current?.abort?.();
    const emptyExisting = threads.find((t) => (t.messages || []).length === 0);
    if (emptyExisting) {
      setActiveThreadId(emptyExisting.id);
    } else {
      const fresh = createEmptyThread();
      setThreads((prev) => [fresh, ...prev].slice(0, 25));
      setActiveThreadId(fresh.id);
    }
    setMainView('chat');
    setMobileDrawerOpen(false);
    setErrorState(null);
  }

  function handleClearCurrentChat() {
    if (isStreaming) abortRef.current?.abort?.();
    updateThreadMessages(activeThread.id, () => []);
    setErrorState(null);
    showToast('Conversation cleared (training history preserved)');
  }

  function handleSelectThread(threadId) {
    if (isStreaming) abortRef.current?.abort?.();
    setActiveThreadId(threadId);
    setMainView('chat');
    setMobileDrawerOpen(false);
    setErrorState(null);
  }

  function handleDeleteThread(threadId, e) {
    e?.stopPropagation?.();
    setThreads((prev) => {
      const filtered = prev.filter((t) => t.id !== threadId);
      if (filtered.length === 0) {
        const fresh = createEmptyThread();
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (threadId === activeThreadId) {
        setActiveThreadId(filtered[0].id);
      }
      return filtered;
    });
  }

  function handleStopStreaming() {
    abortRef.current?.abort?.();
    setIsStreaming(false);
    setWaitingFirstToken(false);
  }

  async function submitPrompt(overrideText) {
    const text = (typeof overrideText === 'string' ? overrideText : query).trim();
    if (!text || isStreaming) return;

    setMainView('chat');
    setMobileDrawerOpen(false);
    setErrorState(null);

    const targetThreadId = activeThread.id;
    const userMsg = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const assistantMsgId = `a_${Date.now() + 1}`;
    const placeholderMsg = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      provider: coachStatus?.gemini_configured ? 'google_gemini' : 'deterministic_fallback',
      model: coachStatus?.model || 'axion_diagnostic_v2',
      fallback_used: false,
      fallback_reason: null,
      actions: [],
      follow_ups: [],
      data_sources: [],
      streaming: true,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const historyPayload = [...messages, userMsg].slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
      intent: m.intent || null,
    }));

    updateThreadMessages(targetThreadId, (prev) => [...prev, userMsg, placeholderMsg]);
    if (typeof overrideText !== 'string') {
      setQuery('');
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);
    setWaitingFirstToken(true);

    let accumulated = '';
    try {
      await poseApi.streamCoachChat({
        message: text,
        history: historyPayload,
        clientContext: buildClientContext(),
        signal: controller.signal,
        onDelta: (delta) => {
          setWaitingFirstToken(false);
          accumulated += delta;
          updateThreadMessages(targetThreadId, (prev) =>
            prev.map((m) => (m.id === assistantMsgId ? { ...m, content: accumulated } : m))
          );
        },
        onDone: (meta) => {
          const finalContent =
            accumulated.trim() ||
            'Unable to generate a response for that request. Please tap Retry or ask again.';
          updateThreadMessages(targetThreadId, (prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: finalContent,
                    intent: meta?.intent || null,
                    provider: meta?.provider || 'deterministic_fallback',
                    model: meta?.model || 'axion_diagnostic_v2',
                    fallback_used: Boolean(meta?.fallback_used),
                    fallback_reason: meta?.fallback_reason || null,
                    actions: Array.isArray(meta?.actions) ? meta.actions : [],
                    follow_ups: Array.isArray(meta?.follow_ups) ? meta.follow_ups : [],
                    data_sources: Array.isArray(meta?.data_sources) ? meta.data_sources : [],
                    streaming: false,
                  }
                : m
            )
          );
        },
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        updateThreadMessages(targetThreadId, (prev) =>
          prev
            .map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: accumulated || '_Generation stopped._',
                    streaming: false,
                  }
                : m
            )
            .filter((m) => !(m.id === assistantMsgId && !m.content))
        );
      } else {
        updateThreadMessages(targetThreadId, (prev) =>
          prev.filter((m) => m.id !== assistantMsgId)
        );
        setErrorState({
          message:
            err?.message ||
            'Unable to reach Axion Intelligence backend. Ensure FastAPI is running.',
          failedPrompt: text,
        });
      }
    } finally {
      setIsStreaming(false);
      setWaitingFirstToken(false);
      abortRef.current = null;
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitPrompt();
    }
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

  function handleCopyMessage(msg) {
    if (!msg?.content || !navigator?.clipboard) return;
    navigator.clipboard
      .writeText(msg.content)
      .then(() => {
        setCopiedId(msg.id);
        setTimeout(() => setCopiedId(null), 1600);
      })
      .catch(() => {});
  }

  function handleVoiceInput() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Voice dictation unavailable in this browser — inserted sample question');
      setQuery('Which foods are healthy?');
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
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript;
        if (transcript) setQuery((prev) => (prev ? `${prev} ${transcript}` : transcript));
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
    }
  }

  const latestAssistantMsg = [...messages].reverse().find((m) => m.role === 'assistant');
  const activeProviderIsGemini =
    coachStatus?.gemini_configured &&
    !(latestAssistantMsg && !latestAssistantMsg.streaming && latestAssistantMsg.fallback_used);
  const headerModelLabel =
    latestAssistantMsg &&
    !latestAssistantMsg.streaming &&
    latestAssistantMsg.provider === 'google_gemini' &&
    latestAssistantMsg.model
      ? latestAssistantMsg.model
      : coachStatus?.model;

  const weekDays = Number(backendStats?.week?.days_worked_out ?? 0);
  const weeklyGoal = Number(backendStats?.goals?.weekly?.total_workouts ?? 5);
  const weekReps = Number(backendStats?.week?.total_reps ?? 0);

  const renderMessage = (msg, idx) => {
    if (msg.role === 'user') {
      return (
        <div key={msg.id} className="flex justify-end">
          <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-br-sm bg-[#FF6A1A] text-white px-4 py-2.5 text-[13.5px] leading-relaxed font-medium shadow-md break-words whitespace-pre-wrap select-text">
            {msg.content}
          </div>
        </div>
      );
    }

    const isLatest = idx === messages.length - 1;
    return (
      <div
        key={msg.id}
        id={isLatest ? 'axion-reply-box' : undefined}
        className="w-full rounded-2xl bg-[#0c1a28]/90 border border-white/10 px-4 py-3.5 space-y-3 text-white shadow-sm select-text"
      >
        {/* Subtle AI Message Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-5 h-5 rounded-full bg-[#FF6A1A]/20 border border-[#FF6A1A]/50 flex items-center justify-center text-[9px] font-extrabold text-[#FF6A1A] flex-shrink-0">
              AI
            </span>
            <span className="text-[11px] font-bold text-white/85 truncate">
              Axion Intelligence
            </span>
            {!msg.streaming && (
              <span
                title={msg.model || ''}
                className={`px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                  msg.provider === 'google_gemini' && !msg.fallback_used
                    ? 'bg-sky-500/15 text-sky-200'
                    : 'bg-white/10 text-white/60'
                }`}
              >
                {msg.provider === 'google_gemini' && !msg.fallback_used
                  ? `Gemini · ${msg.model}`
                  : 'Using backup response'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {!msg.streaming && msg.content && (
              <button
                type="button"
                onClick={() => handleCopyMessage(msg)}
                className="text-[10px] font-semibold text-white/45 hover:text-white transition"
              >
                {copiedId === msg.id ? 'Copied' : 'Copy'}
              </button>
            )}
            <span className="text-[9.5px] text-white/40 tabular-nums">{msg.timestamp}</span>
          </div>
        </div>

        {/* Content: Typing dots or live Markdown */}
        {msg.streaming && waitingFirstToken && !msg.content ? (
          <div className="flex items-center gap-1.5 py-1 text-white/70 text-[12.5px]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF6A1A] animate-bounce" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF6A1A] animate-bounce [animation-delay:120ms]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF6A1A] animate-bounce [animation-delay:240ms]" />
            <span className="ml-1 text-[11.5px] text-white/60">Thinking...</span>
          </div>
        ) : (
          <MarkdownRenderer content={msg.content} />
        )}

        {/* Contextual Action Buttons (when applicable) */}
        {!msg.streaming && Array.isArray(msg.actions) && msg.actions.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {msg.actions.map((act, aIdx) => (
              <button
                key={`${act.label}-${aIdx}`}
                type="button"
                onClick={() => handleExecuteAction(act)}
                className="px-3 py-1.5 rounded-full bg-[#FF6A1A]/18 hover:bg-[#FF6A1A] border border-[#FF6A1A]/45 text-[10.5px] font-bold text-white transition"
              >
                {act.label} →
              </button>
            ))}
          </div>
        )}

        {/* Follow-up Suggestions */}
        {!msg.streaming &&
          isLatest &&
          Array.isArray(msg.follow_ups) &&
          msg.follow_ups.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/[0.07]">
              {msg.follow_ups.map((fq) => (
                <button
                  key={fq}
                  type="button"
                  disabled={isStreaming}
                  onClick={() => submitPrompt(fq)}
                  className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] font-medium text-white/80 transition disabled:opacity-45"
                >
                  {fq}
                </button>
              ))}
            </div>
          )}

        {!msg.streaming && Array.isArray(msg.data_sources) && msg.data_sources.length > 0 && (
          <p className="text-[9.5px] text-white/40 truncate">
            Sources: {msg.data_sources.join(' · ')}
          </p>
        )}
      </div>
    );
  };

  const renderComposer = (compact = false) => (
    <div
      className={`flex-shrink-0 border-t border-white/[0.08] bg-[#08121d]/95 ${
        compact ? 'px-3 pt-2 pb-[max(0.65rem,env(safe-area-inset-bottom))]' : 'px-4 py-3'
      }`}
      style={compact && keyboardOffset > 0 ? { paddingBottom: `${keyboardOffset + 8}px` } : undefined}
    >
      <div
        className={`${
          isDesktop ? 'max-w-3xl mx-auto' : 'w-full'
        } rounded-2xl bg-[#0f1f30] border border-white/14 focus-within:border-[#FF6A1A]/70 transition px-3 py-2 flex items-end gap-2 shadow-lg`}
      >
        <button
          type="button"
          onClick={handleVoiceInput}
          title={isListening ? 'Stop Voice Input' : 'Voice Input'}
          className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 transition ${
            isListening
              ? 'bg-[#FF6A1A]/20 text-[#FF6A1A]'
              : 'text-white/65 hover:text-white hover:bg-white/10'
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" />
          </svg>
        </button>

        <textarea
          ref={textareaRef}
          id="axion-input"
          rows={1}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Message Axion Intelligence..."
          className="flex-1 bg-transparent text-[13px] sm:text-[13.5px] leading-relaxed text-white placeholder-white/50 focus:outline-none resize-none max-h-32 py-1"
        />

        {isStreaming ? (
          <button
            id="axion-stop-btn"
            type="button"
            onClick={handleStopStreaming}
            title="Stop generating"
            className="h-8 px-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1.5 flex-shrink-0 transition"
          >
            <span className="w-2.5 h-2.5 rounded-sm bg-white" />
            <span>Stop</span>
          </button>
        ) : (
          <button
            id="axion-send-btn"
            type="button"
            disabled={!query.trim()}
            onClick={() => submitPrompt()}
            title="Send message"
            className="w-8 h-8 rounded-xl bg-[#FF6A1A] hover:bg-[#ff7d38] text-white flex items-center justify-center flex-shrink-0 disabled:opacity-35 transition"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M12 5l7 7-7 7" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );

  const renderEmptyState = (compact = false) => (
    <div className="flex flex-col items-center justify-center text-center py-6 sm:py-10 px-3 space-y-4">
      <div className="w-11 h-11 rounded-2xl bg-[#FF6A1A]/18 border border-[#FF6A1A]/45 flex items-center justify-center text-[#FF6A1A] font-extrabold text-base">
        AX
      </div>
      <div className="space-y-1 max-w-md">
        <h3 className="text-[17px] sm:text-[19px] font-extrabold text-white tracking-tight">
          How can I help your training today?
        </h3>
        <p className="text-[12px] text-white/60 leading-relaxed">
          Ask about nutrition, stamina, recovery, exercise technique, or your saved Pose AI reports.
        </p>
      </div>

      {proactiveBrief?.has_observation && (
        <div
          id="axion-proactive-brief"
          className="w-full max-w-xl rounded-2xl bg-[#FF6A1A]/10 border border-[#FF6A1A]/35 p-3 text-left space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#FF6A1A]">
              Latest Pose AI Insight · {proactiveBrief.score_label}
            </span>
            {proactiveBrief.follow_up_question && (
              <button
                id="proactive-followup-btn"
                type="button"
                onClick={() => submitPrompt(proactiveBrief.follow_up_question)}
                className="text-[10.5px] font-bold text-white underline"
              >
                Explain →
              </button>
            )}
          </div>
          <p className="text-[12px] font-semibold text-white/90">
            {proactiveBrief.priority_issue}
          </p>
        </div>
      )}

      <div
        className={`w-full max-w-xl grid gap-2 ${
          compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
        }`}
      >
        {contextualSuggestions.slice(0, compact ? 4 : 6).map((q) => (
          <button
            key={q}
            type="button"
            disabled={isStreaming}
            onClick={() => submitPrompt(q)}
            className="text-left px-3.5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] hover:border-[#FF6A1A]/45 text-[12px] font-medium text-white/85 transition"
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <section
      id="phone-1"
      className={`phone-frame${activeScreen === 1 ? ' active-highlight' : ''}`}
      aria-label="Screen 01: Axion Intelligence"
    >
      <div className="phone-screen screen-1-bg !bg-[#08121d]">
        {isDesktop ? (
          /* DESKTOP CHATGPT-STYLE WORKSPACE */
          <div className="flex flex-1 min-h-0 h-[calc(100vh-58px)] bg-[#08121d]">
            {/* Left Chat & History Sidebar */}
            <aside className="w-[268px] flex-shrink-0 border-r border-white/[0.08] bg-[#060e17] flex flex-col min-h-0">
              <div className="p-3.5 border-b border-white/[0.08] space-y-2">
                <div className="flex items-center gap-2">
                  <button
                    id="axion-new-chat-btn"
                    type="button"
                    onClick={handleNewChat}
                    className="flex-1 px-3 py-2 rounded-xl bg-[#FF6A1A] hover:bg-[#ff7d38] text-white text-[12px] font-extrabold flex items-center justify-center gap-1.5 transition"
                  >
                    <span>+ New Chat</span>
                  </button>
                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearCurrentChat}
                      title="Clear current conversation"
                      className="px-2.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-white/75 text-[11px] font-bold transition"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    id="axion-tab-chat"
                    onClick={() => setMainView('chat')}
                    className={`py-1.5 rounded-lg text-[11px] font-bold transition ${
                      mainView === 'chat'
                        ? 'bg-white/14 text-white'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    Conversations
                  </button>
                  <button
                    type="button"
                    id="axion-tab-history"
                    onClick={() => setMainView('training_history')}
                    className={`py-1.5 rounded-lg text-[11px] font-bold transition ${
                      mainView === 'training_history'
                        ? 'bg-white/14 text-white'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    Training Log
                  </button>
                </div>
              </div>

              {/* Saved Chat Threads */}
              <div className="flex-1 overflow-y-auto no-scrollbar p-2.5 space-y-1">
                <p className="px-2 py-1 text-[9.5px] font-bold uppercase tracking-[0.14em] text-white/40">
                  Chat History
                </p>
                {threads.map((t) => {
                  const isActive = t.id === activeThread.id && mainView === 'chat';
                  return (
                    <div
                      key={t.id}
                      onClick={() => handleSelectThread(t.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && handleSelectThread(t.id)}
                      className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-[11.5px] cursor-pointer transition ${
                        isActive
                          ? 'bg-white/[0.10] text-white font-semibold'
                          : 'text-white/65 hover:bg-white/[0.05] hover:text-white'
                      }`}
                    >
                      <span className="truncate">{t.title}</span>
                      {threads.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => handleDeleteThread(t.id, e)}
                          title="Delete conversation"
                          className="opacity-0 group-hover:opacity-100 text-white/45 hover:text-rose-300 text-xs px-1"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Compact Grounding Footer */}
              <div className="p-3 border-t border-white/[0.08] space-y-2 text-[10.5px]">
                <div className="flex items-center justify-between text-white/55">
                  <span>Weekly Activity</span>
                  <strong className="text-white tabular-nums">
                    {weekDays}/{weeklyGoal}d · {weekReps} reps/s
                  </strong>
                </div>
                <div className="flex items-center justify-between text-white/55">
                  <span>Last Video</span>
                  <strong className="text-[#FF6A1A] tabular-nums truncate max-w-[130px]">
                    {videoResult
                      ? `${videoResult.form_score}/100 ${String(videoResult.type || '').replace(/_/g, ' ')}`
                      : 'None'}
                  </strong>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveScreen(7)}
                  className="w-full py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-white/85 font-bold text-[11px] transition"
                >
                  Open Pose AI →
                </button>
              </div>
            </aside>

            {/* Right Main Conversation Column */}
            <div className="flex-1 flex flex-col min-w-0 min-h-0">
              {/* Top Header */}
              <header className="px-5 py-3 border-b border-white/[0.08] flex items-center justify-between gap-3 flex-shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveScreen(4)}
                    title="Go to Workouts"
                    className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-white/85"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                  <h2 className="text-[14px] font-extrabold tracking-tight text-white truncate">
                    AXION INTELLIGENCE
                  </h2>
                  {coachStatus && (
                    <span
                      id="axion-provider-badge"
                      title={headerModelLabel || ''}
                      className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                        activeProviderIsGemini
                          ? 'bg-sky-500/20 text-sky-200'
                          : 'bg-white/10 text-white/65'
                      }`}
                    >
                      {activeProviderIsGemini ? 'Gemini Live' : 'Backup Mode'}
                    </span>
                  )}
                </div>

                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${
                    backendConnected
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {backendConnected ? 'Connected' : 'Offline'}
                </span>
              </header>

              {mainView === 'training_history' ? (
                <div className="flex-1 overflow-y-auto p-5">
                  <div className="max-w-3xl mx-auto">
                    <TrainingHistoryPanel
                      backendConnected={backendConnected}
                      refreshToken={trainingHistoryVersion}
                      onAskCoach={(prompt) => submitPrompt(prompt)}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div
                    id="axion-chat-thread"
                    className="flex-1 min-h-0 overflow-y-auto px-5 py-4"
                  >
                    <div className="max-w-3xl mx-auto space-y-4">
                      {messages.length === 0
                        ? renderEmptyState(false)
                        : messages.map((m, idx) => renderMessage(m, idx))}

                      {errorState && (
                        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/40 p-3.5 text-[12px] text-rose-100 flex items-center justify-between gap-3">
                          <span>{errorState.message}</span>
                          {errorState.failedPrompt && (
                            <button
                              type="button"
                              onClick={() => submitPrompt(errorState.failedPrompt)}
                              className="px-3 py-1 rounded-full bg-rose-500/30 hover:bg-rose-500/50 text-white font-bold text-[11px] flex-shrink-0"
                            >
                              Retry
                            </button>
                          )}
                        </div>
                      )}
                      <div ref={chatEndRef} />
                    </div>
                  </div>
                  {renderComposer(false)}
                </>
              )}
            </div>
          </div>
        ) : (
          /* FULL-SCREEN MOBILE CHAT APPLICATION */
          <div className="flex flex-col h-full min-h-0 bg-[#08121d] relative">
            {/* Compact Mobile Header */}
            <header className="flex-shrink-0 px-3 pt-2.5 pb-2 border-b border-white/[0.08] flex items-center justify-between gap-2 bg-[#08121d]">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveScreen(4)}
                  title="Go to Workouts"
                  className="w-8 h-8 rounded-full bg-white/[0.07] flex items-center justify-center text-white/90 flex-shrink-0"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <div className="min-w-0">
                  <h2 className="text-[12.5px] font-extrabold tracking-tight text-white truncate">
                    AXION INTELLIGENCE
                  </h2>
                  {coachStatus && (
                    <span
                      id="axion-provider-badge"
                      title={headerModelLabel || ''}
                      className={`inline-block text-[8.5px] font-bold uppercase tracking-wider ${
                        activeProviderIsGemini ? 'text-sky-300' : 'text-white/55'
                      }`}
                    >
                      {activeProviderIsGemini ? 'Gemini Live' : 'Backup Mode'}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  id="axion-history-toggle-btn"
                  type="button"
                  onClick={() => setMobileDrawerOpen((v) => !v)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition ${
                    mobileDrawerOpen
                      ? 'bg-[#FF6A1A] text-white'
                      : 'bg-white/[0.08] text-white/85'
                  }`}
                >
                  History
                </button>
                <button
                  id="axion-new-chat-btn"
                  type="button"
                  onClick={handleNewChat}
                  title="New Chat"
                  className="px-2.5 py-1 rounded-full bg-white/[0.08] text-white/90 text-[10px] font-bold"
                >
                  + New
                </button>
              </div>
            </header>

            {/* Mobile History Overlay Drawer (Chat Threads + Training History) */}
            {mobileDrawerOpen ? (
              <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 bg-[#08121d]">
                <div className="flex items-center justify-between gap-2">
                  <div className="grid grid-cols-2 gap-1.5 flex-1">
                    <button
                      type="button"
                      onClick={() => setMobileDrawerTab('chats')}
                      className={`py-1.5 rounded-xl text-[11px] font-bold ${
                        mobileDrawerTab === 'chats'
                          ? 'bg-[#FF6A1A] text-white'
                          : 'bg-white/[0.06] text-white/70'
                      }`}
                    >
                      Chats ({threads.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setMobileDrawerTab('training')}
                      className={`py-1.5 rounded-xl text-[11px] font-bold ${
                        mobileDrawerTab === 'training'
                          ? 'bg-[#FF6A1A] text-white'
                          : 'bg-white/[0.06] text-white/70'
                      }`}
                    >
                      Training Log
                    </button>
                  </div>
                  {messages.length > 0 && mobileDrawerTab === 'chats' && (
                    <button
                      type="button"
                      onClick={handleClearCurrentChat}
                      className="px-2.5 py-1.5 rounded-xl bg-white/[0.06] text-[10px] font-bold text-white/75"
                    >
                      Clear Chat
                    </button>
                  )}
                </div>

                {mobileDrawerTab === 'chats' ? (
                  <div className="space-y-1.5">
                    {threads.map((t) => (
                      <div
                        key={t.id}
                        onClick={() => handleSelectThread(t.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => e.key === 'Enter' && handleSelectThread(t.id)}
                        className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-[12px] cursor-pointer ${
                          t.id === activeThread.id
                            ? 'bg-[#FF6A1A]/15 border-[#FF6A1A]/50 text-white font-semibold'
                            : 'bg-white/[0.04] border-white/[0.08] text-white/80'
                        }`}
                      >
                        <span className="truncate">{t.title}</span>
                        {threads.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => handleDeleteThread(t.id, e)}
                            className="text-white/50 hover:text-rose-300 text-xs px-1"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <TrainingHistoryPanel
                    backendConnected={backendConnected}
                    refreshToken={trainingHistoryVersion}
                    onAskCoach={(prompt) => submitPrompt(prompt)}
                    compact
                  />
                )}
              </div>
            ) : (
              <>
                {/* Full-Height Mobile Conversation Thread */}
                <div
                  id="axion-chat-thread"
                  className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3"
                >
                  {messages.length === 0
                    ? renderEmptyState(true)
                    : messages.map((m, idx) => renderMessage(m, idx))}

                  {errorState && (
                    <div className="rounded-2xl bg-rose-500/15 border border-rose-400/40 p-3 text-[11.5px] text-rose-100 flex items-center justify-between gap-2">
                      <span>{errorState.message}</span>
                      {errorState.failedPrompt && (
                        <button
                          type="button"
                          onClick={() => submitPrompt(errorState.failedPrompt)}
                          className="px-2.5 py-1 rounded-full bg-rose-500/30 text-white font-bold text-[10.5px] flex-shrink-0"
                        >
                          Retry
                        </button>
                      )}
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                {renderComposer(true)}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
