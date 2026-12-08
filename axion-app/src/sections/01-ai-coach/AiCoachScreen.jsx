import { useState } from 'react';
import StatusBar from '../../components/common/StatusBar';
import { useAxion } from '../../context/AxionContext';
import { MODE_TIPS } from '../../data/coachData';

export default function AiCoachScreen() {
  const { activeScreen, setActiveScreen, showToast } = useAxion();
  const [coachMode, setCoachMode] = useState('Power');
  const [query, setQuery] = useState('');
  const [reply, setReply] = useState(null);

  function handleSelectMode(mode) {
    setCoachMode(mode);
    showToast(`Axion 2.5 • ${mode} mode`);
  }

  function submitPrompt(overrideText) {
    const text = (typeof overrideText === 'string' ? overrideText : query).trim();
    const tips = MODE_TIPS[coachMode];
    const selectedTip = tips[Math.floor(Math.random() * tips.length)];
    setReply({
      mode: coachMode,
      text: text ? `For "${text}": ${selectedTip}` : selectedTip,
    });
    if (typeof overrideText !== 'string') {
      setQuery('');
    }
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    submitPrompt();
  }

  function handleInsertSample() {
    setQuery('How do I hold 160 BPM without fading?');
    document.getElementById('axion-input')?.focus();
  }

  function handleVoiceSimulate() {
    const sample = 'Analyze my 10.58 km morning pace';
    setQuery('');
    submitPrompt(sample);
  }

  return (
    <section
      id="phone-1"
      className={`phone-frame${activeScreen === 1 ? ' active-highlight' : ''}`}
      aria-label="Screen 01: AI Coach"
    >
      <div className="phone-screen screen-1-bg">
        {/* Full-Bleed Action Runner Photography + Studio Slate-Blue Lighting */}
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
                'linear-gradient(180deg, rgba(13, 34, 54, 0.84) 0%, rgba(16, 42, 66, 0.34) 32%, rgba(11, 22, 34, 0.08) 54%, rgba(9, 19, 30, 0.90) 100%), radial-gradient(circle at 76% 42%, rgba(76, 152, 206, 0.28) 0%, transparent 55%)',
            }}
          />
        </div>

        {/* Top Status Bar & Header */}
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

            <div className="px-4 py-2 rounded-full glass-btn text-[11px] font-semibold text-white/95 tracking-wide">
              Axion 2.5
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

          {/* Editorial Headline + Play Tutorials Button */}
          <div className="mt-5">
            <h2 className="text-[28px] font-extrabold leading-[1.16] tracking-tight text-white drop-shadow-sm">
              Train Smart
              <br />
              <span className="inline-flex items-center gap-1.5 mt-0.5">
                <span>Stay</span>
                <span className="bg-[#FF6A1A] text-white px-2.5 py-0.5 rounded-[4px] shadow-[0_6px_18px_rgba(255,106,26,0.45)]">
                  Strong
                </span>
              </span>
            </h2>
            <p className="text-[11px] text-white/75 mt-2 max-w-[235px] leading-relaxed">
              AI-powered workouts, personalized plans, nutrition tracking, and real-time pose form coaching.
            </p>
            <button
              type="button"
              onClick={() => setActiveScreen(7)}
              className="mt-3 px-3.5 py-2 rounded-full glass-btn text-[10px] font-bold tracking-wider uppercase text-white flex items-center gap-2 hover:border-[#FF6A1A]"
            >
              <span>Play Tutorials</span>
              <span className="w-4 h-4 rounded-full bg-[#FF6A1A] flex items-center justify-center text-[8px]">▶</span>
            </button>
          </div>
        </div>

        {/* Floating Mid-Right 160 BPM Dashed Pill */}
        <div className="relative z-10 flex items-center justify-end px-5 mt-14">
          <div className="flex items-center gap-2">
            <div className="relative flex items-center">
              <span className="w-3.5 h-3.5 rounded-full bg-[#FF6A1A]/35 flex items-center justify-center">
                <span className="w-2 h-2 rounded-full bg-[#FF6A1A]" />
              </span>
              <div className="w-11 border-t border-dashed border-white/75" />
              <svg className="w-2.5 h-2.5 -ml-1 text-white/80" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </div>

            <div className="px-3.5 py-2 rounded-full glass-subcard flex items-center gap-2 text-xs font-semibold text-white shadow-lg">
              <svg className="w-4 h-4 text-[#FF6A1A]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 12h4l2.5-6 4 12 2.5-6H21" />
              </svg>
              <span id="hero-bpm" className="tabular-nums font-bold">160</span>
              <span className="text-[10px] text-white/75">BPM</span>
            </div>
          </div>
        </div>

        {/* Bottom Frosted AI Drawer */}
        <div className="relative z-10 px-3.5 pb-2.5 mt-auto">
          <div className="glass-drawer rounded-[30px] p-3.5">
            {/* Power / Mindset / Balance Mode Chips */}
            <div className="grid grid-cols-3 gap-1.5 mb-3">
              <button
                type="button"
                onClick={() => handleSelectMode('Power')}
                className={`coach-chip flex items-center justify-center gap-1.5 py-2 px-2 rounded-full transition-all ${
                  coachMode === 'Power'
                    ? 'active bg-white/18 border border-white/30 text-[11px] font-semibold text-white shadow-sm'
                    : 'bg-white/5 border border-white/12 text-[11px] font-medium text-white/80 hover:bg-white/12'
                }`}
              >
                <svg
                  className={`w-3.5 h-3.5 ${coachMode === 'Power' ? 'text-[#FF6A1A]' : 'text-white/80'}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M17.657 18.657A8 8 0 016.343 7.343S7 9 9 10c0-2 .5-5 2.986-7C14 5 16.09 5.777 17.656 7.343A7.975 7.975 0 0120 13a7.975 7.975 0 01-2.343 5.657z"
                  />
                </svg>
                <span>Power</span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectMode('Mindset')}
                className={`coach-chip flex items-center justify-center gap-1.5 py-2 px-2 rounded-full transition-all ${
                  coachMode === 'Mindset'
                    ? 'active bg-white/18 border border-white/30 text-[11px] font-semibold text-white shadow-sm'
                    : 'bg-white/5 border border-white/12 text-[11px] font-medium text-white/80 hover:bg-white/12'
                }`}
              >
                <svg
                  className={`w-3.5 h-3.5 ${coachMode === 'Mindset' ? 'text-[#FF6A1A]' : 'text-white/80'}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
                  />
                </svg>
                <span>Mindset</span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectMode('Balance')}
                className={`coach-chip flex items-center justify-center gap-1.5 py-2 px-2 rounded-full transition-all ${
                  coachMode === 'Balance'
                    ? 'active bg-white/18 border border-white/30 text-[11px] font-semibold text-white shadow-sm'
                    : 'bg-white/5 border border-white/12 text-[11px] font-medium text-white/80 hover:bg-white/12'
                }`}
              >
                <svg
                  className={`w-3.5 h-3.5 ${coachMode === 'Balance' ? 'text-[#FF6A1A]' : 'text-white/80'}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  viewBox="0 0 24 24"
                >
                  <circle cx="12" cy="6" r="2.5" />
                  <circle cx="6.5" cy="17" r="2.5" />
                  <circle cx="17.5" cy="17" r="2.5" />
                  <path strokeLinecap="round" d="M10.5 8.2L7.8 14.8M13.5 8.2l2.7 6.6M9 17h6" />
                </svg>
                <span>Balance</span>
              </button>
            </div>

            {/* Interactive AI Response Bubble */}
            {reply && (
              <div
                id="axion-reply-box"
                className="mb-2.5 px-3 py-2 rounded-2xl bg-[#0B1622]/80 border border-[#FF6A1A]/45 text-[11px] leading-relaxed text-white/95"
              >
                <div className="flex items-center justify-between mb-0.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#FF6A1A]">
                    Axion 2.5 • {reply.mode}
                  </span>
                  <button
                    type="button"
                    onClick={() => setReply(null)}
                    className="text-white/50 hover:text-white text-xs"
                  >
                    ×
                  </button>
                </div>
                <p>{reply.text}</p>
              </div>
            )}

            {/* Prompt Input Form */}
            <form onSubmit={handleFormSubmit} className="flex items-center gap-2 px-1.5 py-1 mb-3">
              <svg className="w-4 h-4 text-white/85 flex-shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 4V2m0 14v-2M8 9h2m10 0h2M17.8 11.8L19 13M17.8 6.2L19 5M3 21l9-9M12.2 6.2L11 5" />
              </svg>
              <input
                id="axion-input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ask me anything..."
                className="w-full bg-transparent text-xs text-white placeholder-white/75 focus:outline-none"
              />
            </form>

            {/* Bottom Drawer Controls */}
            <div className="flex items-center justify-between pt-0.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleInsertSample}
                  title="Insert Sample Prompt"
                  className="w-9 h-9 rounded-full glass-btn flex items-center justify-center text-white/90"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={handleVoiceSimulate}
                  title="Voice Prompt"
                  className="w-9 h-9 rounded-full glass-btn flex items-center justify-center text-white/90"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => submitPrompt()}
                  title="Quick Coach Tip"
                  className="w-9 h-9 rounded-full glass-btn flex items-center justify-center text-white/90"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 4V2m0 14v-2M8 9h2m10 0h2M17.8 11.8L19 13M17.8 6.2L19 5M3 21l9-9M12.2 6.2L11 5" />
                  </svg>
                </button>
              </div>

              <button
                type="button"
                onClick={() => submitPrompt()}
                title="Send Prompt"
                className="w-10 h-10 rounded-full orange-glow-btn flex items-center justify-center text-white"
              >
                <svg className="w-4 h-4 -rotate-12 translate-x-[0.5px]" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
                </svg>
              </button>
            </div>
          </div>

          <div className="home-indicator" />
        </div>
      </div>
    </section>
  );
}
