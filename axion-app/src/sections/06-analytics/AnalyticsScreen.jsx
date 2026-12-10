import BottomDock from '../../components/common/BottomDock';
import StatusBar from '../../components/common/StatusBar';
import { useAxion } from '../../context/AxionContext';
import { WEEKLY_BARS } from '../../data/analyticsData';

export default function AnalyticsScreen() {
  const { activeScreen, setActiveScreen, viewMode, analyticsSessions, showToast } = useAxion();
  const isDesktop = viewMode === 'desktop';

  function shareSummaryCard() {
    const summary = 'Axion 2.5 • Morning Run: 10.58 km in 45:25 | Pace: 4:18 /km | 638 Kcal';
    if (navigator.clipboard) {
      navigator.clipboard.writeText(summary);
    }
    showToast('Workout card copied to clipboard');
  }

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
      key: 'run',
      title: 'Live Run',
      target: 3,
      variantClass: 'glass-btn',
      icon: (
        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
          <path d="M13.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM9.8 8.9L7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3C14.8 12 16.8 13 19 13v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1L6 8.3V13h2V9.6l1.8-.7" />
        </svg>
      ),
    },
    {
      key: 'analytics',
      title: 'Analytics',
      target: 6,
      variantClass: 'active',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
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

  const progressChartsColumn = (
    <div className="space-y-3">
      {/* Weekly Distance & Strain Bar Chart (Mo-Su) */}
      <div className="glass-card-main rounded-[26px] p-4">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-[15px] font-bold text-white">Your Progress</h3>
            <p className="text-[11px] text-white/60">Weekly Distance &amp; AI Reps</p>
          </div>
          <span className="px-2.5 py-1 rounded-full glass-subcard text-[10px] font-semibold text-[#FF6A1A]">
            5 / 7 Days
          </span>
        </div>

        <div className="grid grid-cols-7 gap-2 items-end h-[132px] pt-2 px-1">
          {WEEKLY_BARS.map((bar) => (
            <div key={bar.day} className="flex flex-col items-center gap-1.5 h-full justify-end">
              <div
                className={
                  bar.active
                    ? 'w-full bg-[#FF6A1A] shadow-[0_0_16px_rgba(255,106,26,0.5)] rounded-full'
                    : 'w-full bg-white/15 rounded-full'
                }
                style={{ height: bar.height }}
              />
              <span
                className={
                  bar.active ? 'text-[10px] font-bold text-[#FF6A1A]' : 'text-[10px] text-white/60'
                }
              >
                {bar.day}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Average Pace & Average Time Highlight Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-[22px] p-3.5 bg-[#FF6A1A] text-white shadow-[0_10px_24px_rgba(255,106,26,0.35)]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-white/95">Average Pace</span>
            <span className="w-6 h-6 rounded-full bg-black/20 flex items-center justify-center text-xs">↗</span>
          </div>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="text-[22px] font-extrabold tabular-nums">4:18</span>
            <span className="text-[11px] font-medium text-white/90">/km</span>
          </div>
        </div>

        <div className="glass-subcard rounded-[22px] p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-white/75">Average Time</span>
            <span className="w-6 h-6 rounded-full glass-btn flex items-center justify-center text-xs">↗</span>
          </div>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="text-[22px] font-extrabold text-white tabular-nums">1.25</span>
            <span className="text-[11px] font-medium text-white/70">h</span>
          </div>
        </div>
      </div>
    </div>
  );

  const sessionsListCard = (
    <div className="glass-subcard rounded-[24px] p-4">
      <div className="flex items-center justify-between mb-2.5">
        <h4 className="text-[13px] font-bold text-white">Recent Sessions</h4>
        <span className="text-[10px] text-white/60">Synced • HealthKit</span>
      </div>
      <div id="analytics-sessions-list" className="space-y-2">
        {analyticsSessions.map((session) => (
          <div
            key={session.id}
            onClick={() => session.targetScreen && setActiveScreen(session.targetScreen)}
            className={
              session.isNew
                ? 'flex items-center justify-between p-2.5 rounded-xl bg-[#FF6A1A]/15 border border-[#FF6A1A]/35 cursor-pointer'
                : 'flex items-center justify-between p-2.5 rounded-xl bg-white/5 hover:bg-white/10 cursor-pointer transition-colors'
            }
          >
            <div>
              <p className="text-[12px] font-semibold text-white">{session.title}</p>
              <p className={`text-[10px] ${session.isNew ? 'text-white/75' : 'text-white/65'}`}>
                {session.subtitle}
              </p>
            </div>
            <span
              className={`text-xs font-bold ${
                session.isNew || session.targetScreen === 3
                  ? 'text-[#FF6A1A] font-extrabold'
                  : 'text-white/70'
              }`}
            >
              {session.isNew ? '✓' : '↗'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <section
      id="phone-6"
      className={`phone-frame${activeScreen === 6 ? ' active-highlight' : ''}`}
      aria-label="Screen 06: Analytics"
    >
      <div className="phone-screen screen-6-bg">
        {isDesktop ? (
          <div className="flex flex-col h-full min-h-0">
            <div className="px-6 pt-4 pb-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveScreen(2)}
                  className="circle-icon-btn glass-btn"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <div>
                  <h2 className="text-[16px] font-extrabold text-white tracking-tight">Analytics</h2>
                  <p className="text-[10.5px] text-white/55">Weekly volume overview &amp; synced session feed</p>
                </div>
              </div>
              <button
                type="button"
                onClick={shareSummaryCard}
                title="Share Summary"
                className="circle-icon-btn glass-btn"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13"
                  />
                </svg>
              </button>
            </div>

            <div className="p-5 lg:p-6 flex-1 overflow-y-auto no-scrollbar">
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-5 items-start">
                {progressChartsColumn}
                {sessionsListCard}
              </div>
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
                  Analytics
                </div>
                <button
                  type="button"
                  onClick={shareSummaryCard}
                  title="Share Summary"
                  className="circle-icon-btn glass-btn"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13"
                    />
                  </svg>
                </button>
              </div>
            </div>

            <div className="scroll-area px-4 mt-2.5 space-y-2.5 pb-2">
              {progressChartsColumn}
              {sessionsListCard}
            </div>

            <BottomDock items={dockItems} />
          </>
        )}
      </div>
    </section>
  );
}
