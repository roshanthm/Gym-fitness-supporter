import { useState } from 'react';
import BottomDock from '../../components/common/BottomDock';
import StatusBar from '../../components/common/StatusBar';
import { useAxion } from '../../context/AxionContext';
import { BEGINNER_ACTIVITIES, EXERCISE_PROCESSES, TRAINING_DAYS } from '../../data/activityData';

export default function ActivityScreen() {
  const {
    activeScreen,
    setActiveScreen,
    setProfileModalOpen,
    userGoalSubtitle,
    dashRunKm,
    launchPoseExercise,
    showToast,
  } = useAxion();

  const [steps, setSteps] = useState(8792);
  const [fitMins, setFitMins] = useState(40);
  const [score, setScore] = useState(80);
  const [selectedDay, setSelectedDay] = useState('Thu 13');
  const [processIdx, setProcessIdx] = useState(0);

  const currentProcess = EXERCISE_PROCESSES[processIdx];

  function incrementSteps() {
    const nextSteps = steps + 250;
    setSteps(nextSteps);
    if (score < 99) {
      setScore((prev) => prev + 1);
    }
    showToast(`+250 steps logged (${nextSteps})`);
  }

  function incrementFitFlow() {
    const nextMins = fitMins >= 60 ? 40 : fitMins + 5;
    setFitMins(nextMins);
    showToast(`Fit Flow: ${nextMins} / 60 Min`);
  }

  function selectTrainingDay(label) {
    setSelectedDay(label);
    showToast(`Selected ${label} Training Plan`);
  }

  function cycleExerciseProcess() {
    setProcessIdx((prev) => (prev + 1) % EXERCISE_PROCESSES.length);
  }

  const dockItems = [
    {
      key: 'home',
      title: 'Home Dashboard',
      target: 2,
      variantClass: 'active',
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
      key: 'pose',
      title: 'Pose AI Trainer',
      target: 7,
      variantClass: 'glass-btn',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
        </svg>
      ),
    },
    {
      key: 'coach',
      title: 'Axion 2.5 AI Coach',
      target: 1,
      variantClass: 'orange-glow-btn',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
        </svg>
      ),
    },
  ];

  return (
    <section
      id="phone-2"
      className={`phone-frame${activeScreen === 2 ? ' active-highlight' : ''}`}
      aria-label="Screen 02: Daily Activity"
    >
      <div className="phone-screen screen-2-bg">
        {/* Top Status Bar + User Profile Header */}
        <div className="px-5 pt-3.5">
          <StatusBar />

          <div className="header-row">
            <div
              onClick={() => setProfileModalOpen(true)}
              className="flex items-center gap-3 cursor-pointer group"
            >
              <div className="w-11 h-11 rounded-full bg-gradient-to-b from-[#4da3df] to-[#235d8c] p-0.5 overflow-hidden border border-white/30 shadow-md flex-shrink-0 group-hover:border-[#FF6A1A] transition-colors">
                <img
                  src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80"
                  alt="Michael David"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = 'https://placehold.co/100x100/235d8c/ffffff?text=MD';
                  }}
                  className="w-full h-full object-cover rounded-full"
                />
              </div>
              <div>
                <h2 className="text-[15px] font-bold text-white leading-tight">Michael David</h2>
                <p id="user-goal-subtitle" className="text-[11px] text-white/65 mt-0.5">
                  {userGoalSubtitle}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              title="Athlete Baseline & Wearables"
              className="circle-icon-btn glass-btn"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                />
              </svg>
            </button>
          </div>
        </div>

        {/* Scrollable Dashboard Body */}
        <div className="scroll-area px-4 mt-2.5 space-y-2.5 pb-2">
          {/* Main Daily Activity Card + Semicircular 80 Gauge */}
          <div className="glass-card-main rounded-[28px] p-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full glass-subcard flex items-center justify-center text-white/90">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                  <rect x="4" y="4" width="16" height="16" rx="3" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 13h2.5l1.5-3 2 6 1.5-3H17" />
                </svg>
              </div>
              <div>
                <h3 className="text-[14px] font-bold text-white leading-tight">Daily Activity</h3>
                <p className="text-[11px] text-white/65">Keep moving every day.</p>
              </div>
            </div>

            {/* Semicircular Activity Score Gauge (80) */}
            <div className="relative flex flex-col items-center justify-center mt-1.5 mb-1">
              <svg className="w-[238px] h-[132px] overflow-visible" viewBox="0 0 240 135">
                <defs>
                  <linearGradient id="orangeGaugeGrad" x1="20" y1="115" x2="175" y2="25" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#ff5e0e" />
                    <stop offset="55%" stopColor="#ff7426" />
                    <stop offset="100%" stopColor="#ff8c3b" />
                  </linearGradient>
                  <filter id="dotGlow" x="-50%" y="-50%" width="200%" height="200%">
                    <feGaussianBlur stdDeviation="2.5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                <path
                  d="M 28 116 A 92 92 0 1 1 212 116"
                  fill="none"
                  stroke="rgba(255, 255, 255, 0.22)"
                  strokeWidth="17"
                  strokeDasharray="4.5 4.5"
                />
                <path
                  id="activity-arc"
                  d="M 28 116 A 92 92 0 0 1 153.2 30.2"
                  fill="none"
                  stroke="url(#orangeGaugeGrad)"
                  strokeWidth="17"
                  strokeLinecap="round"
                />
                <circle cx="149" cy="29" r="3.4" fill="#ffffff" filter="url(#dotGlow)" />
              </svg>

              <div className="absolute bottom-2.5 flex flex-col items-center text-center">
                <span id="activity-score-val" className="text-[32px] font-extrabold text-white leading-none tracking-tight tabular-nums">
                  {score}
                </span>
                <span className="text-[11px] font-medium text-white/75 mt-1">Activity Score</span>
              </div>
            </div>

            {/* Step Tracker & Fit Flow Sub-Cards */}
            <div className="grid grid-cols-2 gap-2.5 mt-1">
              <button
                type="button"
                onClick={incrementSteps}
                className="glass-subcard rounded-[20px] p-3 text-left hover:bg-white/15 transition-all"
              >
                <div className="flex items-center gap-2.5">
                  <div className="relative w-9 h-9 flex items-center justify-center flex-shrink-0">
                    <svg className="w-9 h-9 -rotate-90" viewBox="0 0 40 40">
                      <circle cx="20" cy="20" r="17" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.16)" strokeWidth="2.2" />
                      <circle
                        cx="20"
                        cy="20"
                        r="17"
                        fill="none"
                        stroke="#FF6A1A"
                        strokeWidth="2.2"
                        strokeDasharray="106.8"
                        strokeDashoffset="36"
                        strokeLinecap="round"
                      />
                    </svg>
                    <svg className="w-4 h-4 text-white/90 absolute" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M9 13c-1.5 0-2.5-1.5-2.5-3.5S7.5 5 9 5s2.5 2 2.5 4.5S10.5 13 9 13zm0 2.5c1 0 1.8.8 1.8 1.8S10 19 9 19s-1.8-.7-1.8-1.7.8-1.8 1.8-1.8zm6-1c-1.5 0-2.5-1.5-2.5-3.5S13.5 6.5 15 6.5s2.5 2 2.5 4.5-1 3.5-2.5 3.5zm0 2.5c1 0 1.8.8 1.8 1.8s-.8 1.7-1.8 1.7-1.8-.7-1.8-1.7.8-1.8 1.8-1.8z"
                      />
                    </svg>
                  </div>
                  <div className="text-[11px] font-semibold text-white leading-tight">
                    Step
                    <br />
                    Tracker
                  </div>
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span id="step-count" className="text-[19px] font-bold text-white tracking-tight tabular-nums">
                    {steps}
                  </span>
                  <span className="text-[10px] text-white/70 font-medium">Step</span>
                </div>
              </button>

              <button
                type="button"
                onClick={incrementFitFlow}
                className="glass-subcard rounded-[20px] p-3 text-left hover:bg-white/15 transition-all"
              >
                <div className="flex items-center gap-2.5">
                  <div className="relative w-9 h-9 flex items-center justify-center flex-shrink-0">
                    <svg className="w-9 h-9 -rotate-90" viewBox="0 0 40 40">
                      <circle cx="20" cy="20" r="17" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.16)" strokeWidth="2.2" />
                      <circle
                        cx="20"
                        cy="20"
                        r="17"
                        fill="none"
                        stroke="#FF6A1A"
                        strokeWidth="2.2"
                        strokeDasharray="106.8"
                        strokeDashoffset="34"
                        strokeLinecap="round"
                      />
                    </svg>
                    <svg className="w-4 h-4 text-white/90 absolute -rotate-45" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6.5 9.5v5M17.5 9.5v5M4 10.5v3M20 10.5v3M6.5 12h11" />
                    </svg>
                  </div>
                  <div className="text-[11px] font-semibold text-white leading-tight">
                    Fit
                    <br />
                    Flow
                  </div>
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span id="fit-flow-mins" className="text-[19px] font-bold text-white tracking-tight tabular-nums">
                    {fitMins}
                  </span>
                  <span className="text-[10px] text-white/70 font-medium">/ 60 Min</span>
                </div>
              </button>
            </div>
          </div>

          {/* 7-Day Training Plan Calendar Strip (Mon 10 - Sun 16) */}
          <div className="glass-subcard rounded-[24px] p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[12px] font-bold text-white">Training Plan</span>
              <span className="text-[10px] text-[#FF6A1A] font-semibold">Dec Week 2</span>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center">
              {TRAINING_DAYS.map((d) => {
                const isActive = selectedDay === d.label;
                return (
                  <button
                    key={d.label}
                    type="button"
                    onClick={() => selectTrainingDay(d.label)}
                    className={
                      isActive
                        ? 'cal-day active py-1.5 rounded-xl bg-[#FF6A1A] text-white text-[10px] shadow-[0_4px_12px_rgba(255,106,26,0.45)]'
                        : 'cal-day py-1.5 rounded-xl bg-white/5 text-white/75 text-[10px]'
                    }
                  >
                    <div className={isActive ? 'opacity-90' : 'opacity-70'}>{d.day}</div>
                    <div className={`${isActive ? 'font-extrabold' : 'font-bold'} mt-0.5`}>{d.date}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Exercise Process Card */}
          <div className="relative rounded-[24px] overflow-hidden border border-white/16 p-3.5 shadow-lg">
            <img
              src="https://images.unsplash.com/photo-1518611012118-696072aa579a?auto=format&fit=crop&w=700&q=80"
              alt="Lower Body Exercises"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = 'https://placehold.co/320x150/1b2f44/ffffff?text=Lower+Body';
              }}
              className="absolute inset-0 w-full h-full object-cover brightness-[0.55]"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0B1622]/90 via-[#0B1622]/65 to-transparent" />
            <div className="relative z-10">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-white/75">Exercise Process</span>
                <span id="process-badge" className="px-2.5 py-0.5 rounded-full glass-btn text-[9px] font-bold uppercase tracking-wider text-[#FF6A1A]">
                  {currentProcess.badge}
                </span>
              </div>
              <h4 id="process-title" className="text-[16px] font-extrabold text-white mt-1">
                {currentProcess.title}
              </h4>
              <div className="flex items-center gap-2 mt-2">
                <span id="process-hrs" className="px-2.5 py-1 rounded-full bg-white/12 text-[10px] font-semibold text-white">
                  {currentProcess.hrs}
                </span>
                <span id="process-days" className="px-2.5 py-1 rounded-full bg-white/12 text-[10px] font-semibold text-white">
                  {currentProcess.days}
                </span>
              </div>
              <div className="flex items-center gap-2 mt-3">
                <button
                  type="button"
                  onClick={() => setActiveScreen(4)}
                  className="flex-1 py-2 px-3 rounded-full glass-btn text-[11px] font-bold text-white flex items-center justify-between"
                >
                  <span className="w-5 h-5 rounded-full bg-[#FF6A1A] flex items-center justify-center text-[10px]">→</span>
                  <span>Swipe to Start</span>
                  <span className="w-3" />
                </button>
                <button
                  type="button"
                  onClick={cycleExerciseProcess}
                  className="px-3.5 py-2 rounded-full bg-[#0B1622]/85 border border-white/20 text-[11px] font-bold text-white hover:border-[#FF6A1A]"
                >
                  Next ›
                </button>
              </div>
            </div>
          </div>

          {/* Activities for Beginners */}
          <div>
            <div className="flex items-center justify-between px-0.5 mb-1.5">
              <span className="text-[12px] font-bold text-white">Activities for Beginners</span>
              <button
                type="button"
                onClick={() => setActiveScreen(4)}
                className="text-[10px] font-semibold text-[#FF6A1A]"
              >
                Explore all
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {BEGINNER_ACTIVITIES.map((act) => (
                <div
                  key={act.id}
                  onClick={() => launchPoseExercise(act.id)}
                  className="relative rounded-[20px] overflow-hidden border border-white/15 h-[108px] p-2.5 flex flex-col justify-between cursor-pointer group"
                >
                  <img
                    src={act.image}
                    alt={act.title}
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = act.fallback;
                    }}
                    className="absolute inset-0 w-full h-full object-cover brightness-[0.65] group-hover:scale-105 transition-transform"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B1622] via-transparent to-[#0B1622]/40" />
                  <div className="relative z-10 flex items-center gap-1 text-[9px] font-semibold text-white/90">
                    <span className="px-1.5 py-0.5 rounded-full bg-black/45">{act.duration}</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-black/45">{act.days}</span>
                  </div>
                  <p className="relative z-10 text-[11px] font-bold text-white">{act.title}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Morning Run Card (10,58 Km) */}
          <div
            onClick={() => setActiveScreen(3)}
            className="relative rounded-[24px] overflow-hidden border border-white/16 p-3.5 h-[116px] flex flex-col justify-between cursor-pointer group shadow-lg"
          >
            <img
              src="https://images.unsplash.com/photo-1476480862126-209bfaa8edc8?auto=format&fit=crop&w=700&q=80"
              alt="Morning Run"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = 'https://placehold.co/320x120/1e2f40/ffffff?text=Morning+Run';
              }}
              className="absolute inset-0 w-full h-full object-cover brightness-[0.78] group-hover:scale-105 transition-transform"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B1622]/85 via-[#0B1622]/25 to-[#0B1622]/55" />
            <div className="relative z-10 flex items-center justify-between">
              <div>
                <h4 className="text-[13px] font-bold text-white">Morning Run</h4>
                <p className="text-[10px] text-white/80">Start your day.</p>
              </div>
              <div className="w-8 h-8 rounded-full bg-white/90 text-[#0B1622] flex items-center justify-center font-bold text-xs shadow">
                ↗
              </div>
            </div>
            <div className="relative z-10 flex items-baseline gap-1">
              <span id="dash-run-km" className="text-[24px] font-extrabold text-white leading-none">
                {dashRunKm}
              </span>
              <span className="text-[12px] font-semibold text-white/90">Km</span>
            </div>
          </div>
        </div>

        <BottomDock items={dockItems} />
      </div>
    </section>
  );
}
