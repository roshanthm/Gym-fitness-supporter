import { useEffect, useRef, useState } from 'react';
import StatusBar from '../../components/common/StatusBar';
import { useAxion } from '../../context/AxionContext';
import { formatMMSS, ROUTE_PRESETS } from '../../data/liveRunData';

export default function LiveRunScreen() {
  const {
    activeScreen,
    setActiveScreen,
    viewMode,
    setDashRunKm,
    prependAnalyticsSession,
    playPoseCue,
    showToast,
  } = useAxion();
  const isDesktop = viewMode === 'desktop';

  const [activePresetIdx, setActivePresetIdx] = useState(0);
  const [fromName, setFromName] = useState(ROUTE_PRESETS[0].from);
  const [toName, setToName] = useState(ROUTE_PRESETS[0].to);
  const [runTargetKm, setRunTargetKm] = useState(ROUTE_PRESETS[0].targetKm);
  const [routeGeometry, setRouteGeometry] = useState({
    pathD: ROUTE_PRESETS[0].pathD,
    destX: ROUTE_PRESETS[0].destX,
    destY: ROUTE_PRESETS[0].destY,
  });

  const [runSeconds, setRunSeconds] = useState(45 * 60 + 25);
  const [runDist, setRunDist] = useState(1.25);
  const [runKcal, setRunKcal] = useState(638);
  const [runStreakDays, setRunStreakDays] = useState(4);
  const [isRunning, setIsRunning] = useState(false);

  const runStreakGoal = 5;
  const runKcalGoal = 750;

  const [unlocked, setUnlocked] = useState({ streak: false, distance: false, kcal: false });
  const unlockedRef = useRef(unlocked);
  unlockedRef.current = unlocked;

  const plannedPathRef = useRef(null);
  const [trailMetrics, setTrailMetrics] = useState({
    totalLen: 0,
    dashOffset: 0,
    markerX: 120,
    markerY: 412,
    tagLeftPct: 24,
  });

  // Update SVG path length & runner marker coordinates whenever distance or route changes
  useEffect(() => {
    const pathEl = plannedPathRef.current;
    if (!pathEl || typeof pathEl.getTotalLength !== 'function') return;
    const totalLen = pathEl.getTotalLength();
    const progressRatio = Math.min(1, Math.max(0, runDist / runTargetKm));
    const pt = pathEl.getPointAtLength(totalLen * progressRatio);
    const leftPct = Math.min(56, Math.max(8, (pt.x / 364) * 100 - 12));

    setTrailMetrics({
      totalLen,
      dashOffset: totalLen * (1 - progressRatio),
      markerX: Number(pt.x.toFixed(1)),
      markerY: Number(pt.y.toFixed(1)),
      tagLeftPct: leftPct,
    });
  }, [runDist, runTargetKm, routeGeometry]);

  // Achievement unlock checks
  useEffect(() => {
    const next = { ...unlockedRef.current };
    let changed = false;

    if (!next.distance && runDist >= runTargetKm) {
      next.distance = true;
      changed = true;
      playPoseCue('succeed');
      showToast(`🏆 Achievement Unlocked: Route Target (${runTargetKm.toFixed(2)} km)!`);
    }
    if (!next.kcal && runKcal >= runKcalGoal) {
      next.kcal = true;
      changed = true;
      playPoseCue('milestone');
      showToast(`🔥 Achievement Unlocked: ${runKcalGoal} Kcal Burn Milestone!`);
    }
    if (!next.streak && runStreakDays >= runStreakGoal) {
      next.streak = true;
      changed = true;
      playPoseCue('succeed');
      showToast(`⭐ Achievement Unlocked: ${runStreakGoal}-Day Running Streak!`);
    }

    if (changed) {
      setUnlocked(next);
    }
  }, [runDist, runTargetKm, runKcal, runStreakDays, playPoseCue, showToast]);

  // Live timer loop
  useEffect(() => {
    if (!isRunning) return undefined;
    const iv = setInterval(() => {
      setRunSeconds((prev) => {
        const nextSec = prev + 1;
        if (nextSec % 2 === 0) {
          setRunKcal((k) => k + 2);
        }
        return nextSec;
      });
      setRunDist((d) => +(d + 0.04).toFixed(2));
    }, 1000);
    return () => clearInterval(iv);
  }, [isRunning]);

  const dynamicBpm = isRunning ? 128 + (runSeconds % 9) : 120;
  const zoneLabel = isRunning
    ? dynamicBpm >= 133
      ? 'ZONE 3 • TEMPO'
      : 'ZONE 2 • AEROBIC'
    : 'ZONE 2 • AEROBIC';

  const paceSec = isRunning ? 285 + (runSeconds % 10) : 292;
  const paceStr = `${Math.floor(paceSec / 60)}:${String(paceSec % 60).padStart(2, '0')}`;

  const remaining = Math.max(0, runTargetKm - runDist);
  const streakPct = Math.min(100, Math.round((runStreakDays / runStreakGoal) * 100));
  const distPct = Math.min(100, Math.round((runDist / runTargetKm) * 100));
  const kcalPct = Math.min(100, Math.round((runKcal / runKcalGoal) * 100));
  const totalUnlocked = Object.values(unlocked).filter(Boolean).length;

  function selectRoutePreset(idx) {
    const preset = ROUTE_PRESETS[idx];
    if (!preset) return;
    setActivePresetIdx(idx);
    setFromName(preset.from);
    setToName(preset.to);
    setRunTargetKm(preset.targetKm);
    setRouteGeometry({ pathD: preset.pathD, destX: preset.destX, destY: preset.destY });
    setUnlocked((prev) => ({ ...prev, distance: runDist >= preset.targetKm }));
    showToast(`Route set: ${preset.from} → ${preset.to} (${preset.targetKm} km)`);
  }

  function swapRouteEndpoints() {
    const nextFrom = toName;
    const nextTo = fromName;
    setFromName(nextFrom);
    setToName(nextTo);
    showToast(`Updated route: ${nextFrom || 'Start'} → ${nextTo || 'Destination'}`);
  }

  function toggleRunTimer() {
    setIsRunning((prev) => {
      const next = !prev;
      if (next) {
        showToast('Live GPS Route Tracking Active');
      } else {
        showToast('Run paused at ' + formatMMSS(runSeconds));
      }
      return next;
    });
  }

  function completeAndSyncRun() {
    if (isRunning) setIsRunning(false);
    setRunStreakDays((prev) => Math.min(runStreakGoal, prev + 1));

    const fromVal = fromName.trim() || 'Start';
    const toVal = toName.trim() || 'Finish';

    setDashRunKm(runDist.toFixed(2).replace('.', ','));
    prependAnalyticsSession({
      title: `${fromVal} → ${toVal}`,
      subtitle: `${runDist.toFixed(2)} km • ${formatMMSS(runSeconds)} • ${runKcal} Kcal`,
      targetScreen: 3,
    });

    playPoseCue('succeed');
    showToast(`Synced ${runDist.toFixed(2)} km (${runKcal} Kcal) to Analytics!`);
  }

  const routeSvg = (
    <svg
      id="live-run-map-svg"
      className="absolute inset-0 w-full h-full pointer-events-none"
      viewBox="0 0 364 764"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <filter id="routeGlow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <radialGradient id="mapGlow" cx="62%" cy="46%" r="50%">
          <stop offset="0%" stopColor="#94a9bd" stopOpacity="0.34" />
          <stop offset="65%" stopColor="#2c3d4f" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#0d1620" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="364" height="764" fill="url(#mapGlow)" />

      <g stroke="rgba(255,255,255,0.07)" strokeWidth="1.2">
        <path d="M-20 140 C80 155, 130 95, 220 110 C295 122, 330 85, 385 95" />
        <path d="M-20 215 C60 220, 125 180, 195 205 C265 230, 310 190, 385 205" />
        <path d="M-15 310 C55 285, 105 340, 175 320 C245 300, 300 355, 385 335" />
        <path d="M-20 425 C75 410, 110 475, 190 455 C265 435, 315 495, 385 470" />
        <path d="M-20 545 C65 535, 125 605, 210 580 C285 558, 320 620, 385 595" />
        <path d="M75 -10 C95 110, 45 210, 82 325 C115 430, 62 545, 95 760" />
        <path d="M265 -10 C240 125, 295 220, 260 345 C225 460, 290 565, 250 760" />
      </g>

      <path
        ref={plannedPathRef}
        id="run-route-planned"
        d={routeGeometry.pathD}
        stroke="rgba(255, 106, 26, 0.35)"
        strokeWidth="3"
        strokeDasharray="5 5"
        strokeLinecap="round"
        fill="none"
      />

      <path
        id="run-route-completed"
        d={routeGeometry.pathD}
        stroke="#FF6A1A"
        strokeWidth="3.4"
        strokeLinecap="round"
        fill="none"
        filter="url(#routeGlow)"
        style={
          trailMetrics.totalLen
            ? {
                strokeDasharray: `${trailMetrics.totalLen}`,
                strokeDashoffset: `${trailMetrics.dashOffset}`,
              }
            : undefined
        }
      />

      <g id="route-dest-pin" transform={`translate(${routeGeometry.destX}, ${routeGeometry.destY})`}>
        <circle cx="0" cy="0" r="8" fill="rgba(255,106,26,0.28)" />
        <circle cx="0" cy="0" r="4.2" fill="#ffffff" stroke="#FF6A1A" strokeWidth="2" />
      </g>

      <g id="live-runner-marker" transform={`translate(${trailMetrics.markerX}, ${trailMetrics.markerY})`}>
        <circle cx="0" cy="0" r="14" fill="rgba(255, 106, 26, 0.32)" className="pulse-ring" />
        <circle cx="0" cy="0" r="7.5" fill="#FF6A1A" stroke="#ffffff" strokeWidth="2.2" filter="url(#routeGlow)" />
      </g>
    </svg>
  );

  const routePlannerCard = (
    <div className="glass-card-main rounded-[22px] p-3 space-y-2">
      <div className="flex items-center gap-1.5">
        <div className="flex-1 space-y-1.5">
          <div className="flex items-center gap-2 bg-[#0B1622]/70 border border-white/12 rounded-xl px-2.5 py-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 flex-shrink-0" />
            <span className="text-[9.5px] font-bold text-white/55 uppercase">From</span>
            <input
              id="run-from-input"
              type="text"
              value={fromName}
              onChange={(e) => setFromName(e.target.value)}
              onBlur={() => showToast(`Updated route: ${fromName || 'Start'} → ${toName || 'Destination'}`)}
              className="w-full bg-transparent text-[11px] font-semibold text-white focus:outline-none truncate"
            />
          </div>
          <div className="flex items-center gap-2 bg-[#0B1622]/70 border border-white/12 rounded-xl px-2.5 py-1.5">
            <span className="w-2 h-2 rounded-full bg-[#FF6A1A] flex-shrink-0" />
            <span className="text-[9.5px] font-bold text-white/55 uppercase">To</span>
            <input
              id="run-to-input"
              type="text"
              value={toName}
              onChange={(e) => setToName(e.target.value)}
              onBlur={() => showToast(`Updated route: ${fromName || 'Start'} → ${toName || 'Destination'}`)}
              className="w-full bg-transparent text-[11px] font-semibold text-white focus:outline-none truncate"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={swapRouteEndpoints}
          title="Swap From & To"
          className="w-8 h-12 rounded-xl glass-btn flex items-center justify-center text-[#FF6A1A] font-bold text-xs flex-shrink-0"
        >
          ⇅
        </button>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pt-0.5">
        {ROUTE_PRESETS.map((preset, idx) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => selectRoutePreset(idx)}
            className={`route-preset-btn px-2.5 py-1 rounded-full text-[9.5px] whitespace-nowrap ${
              activePresetIdx === idx
                ? 'bg-[#FF6A1A] text-white font-bold'
                : 'glass-btn text-white/80 font-semibold'
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );

  const achievementsCard = (
    <div className="w-full glass-drawer rounded-[22px] p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/90 flex items-center gap-1">
          <span>🏆</span> Run Tasks &amp; Achievements
        </span>
        <span
          id="ach-unlocked-count"
          className="px-2 py-0.5 rounded-full bg-[#FF6A1A]/25 border border-[#FF6A1A]/50 text-[9px] font-bold text-[#FF6A1A]"
        >
          {totalUnlocked} / 3 Unlocked
        </span>
      </div>

      <div className="bg-[#0B1622]/65 rounded-xl px-2.5 py-1.5 border border-white/10">
        <div className="flex items-center justify-between text-[10px]">
          <span className="font-semibold text-white">🔥 5-Day Streak Challenge</span>
          <span id="ach-streak-label" className="font-bold text-[#FF6A1A] tabular-nums">
            {runStreakDays} / {runStreakGoal} Days
          </span>
        </div>
        <div className="w-full h-1 rounded-full bg-white/12 overflow-hidden mt-1">
          <div
            id="ach-streak-bar"
            className="h-full bg-[#FF6A1A] transition-all duration-300"
            style={{ width: `${streakPct}%` }}
          />
        </div>
      </div>

      <div className="bg-[#0B1622]/65 rounded-xl px-2.5 py-1.5 border border-white/10">
        <div className="flex items-center justify-between text-[10px]">
          <span id="ach-dist-title" className="font-semibold text-white">
            📍 Route Target
          </span>
          <span id="ach-dist-label" className="font-bold text-[#FF6A1A] tabular-nums">
            {runDist.toFixed(2)} / {runTargetKm.toFixed(2)} km
          </span>
        </div>
        <div className="w-full h-1 rounded-full bg-white/12 overflow-hidden mt-1">
          <div
            id="ach-dist-bar"
            className="h-full bg-[#FF6A1A] transition-all duration-300"
            style={{ width: `${distPct}%` }}
          />
        </div>
      </div>

      <div className="bg-[#0B1622]/65 rounded-xl px-2.5 py-1.5 border border-white/10">
        <div className="flex items-center justify-between text-[10px]">
          <span className="font-semibold text-white">⚡ Burn Milestone</span>
          <span id="ach-kcal-label" className="font-bold text-[#FF6A1A] tabular-nums">
            {runKcal} / {runKcalGoal} Kcal
          </span>
        </div>
        <div className="w-full h-1 rounded-full bg-white/12 overflow-hidden mt-1">
          <div
            id="ach-kcal-bar"
            className="h-full bg-[#FF6A1A] transition-all duration-300"
            style={{ width: `${kcalPct}%` }}
          />
        </div>
      </div>
    </div>
  );

  const runTelemetryAndControls = (
    <>
      <div className="w-full flex items-center justify-between px-2">
        <div>
          <div id="run-timer" className="text-[34px] font-extrabold text-white leading-none tracking-tight tabular-nums drop-shadow">
            {formatMMSS(runSeconds)}
          </div>
          <p className="text-[10px] font-medium text-white/65 mt-0.5">Total Duration</p>
        </div>

        <div className="text-center">
          <div id="run-pace-display" className="text-[18px] font-extrabold text-[#FF6A1A] leading-none tabular-nums">
            {paceStr}
          </div>
          <p className="text-[10px] text-white/65 mt-1">Pace /km</p>
        </div>

        <div className="text-right">
          <div className="flex items-baseline justify-end gap-0.5">
            <span id="run-distance" className="text-[22px] font-extrabold text-white leading-none tabular-nums">
              {runDist.toFixed(2)}
            </span>
            <span className="text-[10px] text-white/75 font-semibold">km</span>
          </div>
          <p id="run-target-sub" className="text-[10px] text-white/65 mt-1 tabular-nums">
            of {runTargetKm.toFixed(2)} km
          </p>
        </div>
      </div>

      {achievementsCard}

      <div className="w-full flex items-center justify-center gap-3.5 pt-0.5">
        <div className="w-[66px] h-[66px] rounded-full glass-subcard flex flex-col items-center justify-center text-center">
          <div className="flex items-center gap-0.5 text-[9.5px] text-white/75">
            <span>🔥</span>
            <span>Kcal</span>
          </div>
          <span id="run-kcal" className="text-[15px] font-bold text-white mt-0.5 tabular-nums">
            {runKcal}
          </span>
        </div>

        <button
          id="run-toggle-btn"
          type="button"
          onClick={toggleRunTimer}
          title="Start / Pause Live Run"
          className={`w-[68px] h-[68px] rounded-full orange-glow-btn flex items-center justify-center text-white${
            isRunning ? ' shadow-[0_0_28px_rgba(255,106,26,0.75)]' : ''
          }`}
        >
          {isRunning ? (
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
              <rect x="6" y="4" width="4" height="16" rx="1" />
              <rect x="14" y="4" width="4" height="16" rx="1" />
            </svg>
          ) : (
            <svg className="w-5 h-5 translate-x-[1px]" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24">
              <polygon points="6 4 20 12 6 20 6 4" />
            </svg>
          )}
        </button>

        <div className="w-[66px] h-[66px] rounded-full glass-subcard flex flex-col items-center justify-center text-center">
          <div className="flex items-center gap-0.5 text-[9.5px] text-white/75">
            <span>❤️</span>
            <span>bpm</span>
          </div>
          <span id="run-bpm" className="text-[15px] font-bold text-white mt-0.5 tabular-nums">
            {dynamicBpm}
          </span>
        </div>
      </div>
    </>
  );

  return (
    <section
      id="phone-3"
      className={`phone-frame${activeScreen === 3 ? ' active-highlight' : ''}`}
      aria-label="Screen 03: Live Run"
    >
      <div className="phone-screen screen-3-bg">
        {isDesktop ? (
          <div className="flex flex-col h-full min-h-0">
            <div className="px-6 pt-4 pb-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveScreen(2)}
                  title="Back to Dashboard"
                  className="circle-icon-btn glass-btn"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-[16px] font-extrabold text-white tracking-tight">Live Run</h2>
                    <span
                      id="run-zone-pill"
                      className="px-2 py-0.5 rounded-full bg-[#FF6A1A]/25 border border-[#FF6A1A]/50 text-[9px] font-extrabold text-[#FF6A1A]"
                    >
                      {zoneLabel}
                    </span>
                  </div>
                  <p id="active-route-title" className="text-[11px] text-white/60">
                    {(fromName.trim() || 'Start')} → {(toName.trim() || 'Destination')}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={completeAndSyncRun}
                className="px-3.5 py-1.5 rounded-full bg-[#FF6A1A] text-white text-[11px] font-extrabold shadow"
              >
                Complete &amp; Sync ✓
              </button>
            </div>

            <div className="p-5 lg:p-6 flex-1 overflow-y-auto no-scrollbar">
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_380px] gap-5 items-stretch">
                {/* Interactive Topographic Route Map + Planner */}
                <div className="relative rounded-[26px] overflow-hidden border border-white/12 min-h-[470px] bg-[#0b1520]/60 flex flex-col justify-between p-4">
                  {routeSvg}
                  <div className="relative z-10 max-w-md space-y-2.5">
                    {routePlannerCard}
                  </div>
                  <div className="relative z-10 flex items-center justify-between pt-3">
                    <span className="px-3 py-1 rounded-full bg-[#0B1622]/85 border border-[#FF6A1A]/50 text-[10.5px] font-bold text-white tabular-nums">
                      {runDist.toFixed(2)} km • {paceStr}/km
                    </span>
                    <span id="run-remaining-label" className="px-3 py-1 rounded-full bg-[#0B1622]/85 border border-white/15 text-[10.5px] font-bold text-[#FF6A1A] tabular-nums">
                      {remaining.toFixed(2)} km left
                    </span>
                  </div>
                </div>

                {/* Live Telemetry & Achievements */}
                <div className="glass-subcard rounded-[26px] p-4 flex flex-col justify-between gap-4">
                  {runTelemetryAndControls}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            {routeSvg}

            <div className="relative z-10 px-4 pt-3">
              <StatusBar
                showWifi={false}
                rightBadge={
                  <span
                    id="run-zone-pill"
                    className="px-2 py-0.5 rounded-full bg-[#FF6A1A]/25 border border-[#FF6A1A]/50 text-[9px] font-extrabold text-[#FF6A1A]"
                  >
                    {zoneLabel}
                  </span>
                }
              />

              <div className="header-row mb-2">
                <button
                  type="button"
                  onClick={() => setActiveScreen(2)}
                  title="Back to Dashboard"
                  className="w-9 h-9 rounded-full glass-btn flex items-center justify-center text-white/90"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>

                <div className="px-3 py-1.5 rounded-full glass-btn text-[10.5px] font-semibold text-white/95 flex items-center gap-1.5 max-w-[205px] truncate">
                  <span className="w-2 h-2 rounded-full bg-[#FF6A1A] flex-shrink-0" />
                  <span id="active-route-title" className="truncate">
                    {(fromName.trim() || 'Start')} → {(toName.trim() || 'Destination')}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={completeAndSyncRun}
                  title="Complete & Sync Run"
                  className="px-2.5 py-1.5 rounded-full bg-[#FF6A1A] text-white text-[10px] font-extrabold shadow-md"
                >
                  Sync ✓
                </button>
              </div>

              {routePlannerCard}

              <div className="flex items-center justify-between px-1 mt-2">
                <div className="flex items-center gap-2">
                  <div className="flex items-center -space-x-2">
                    <img
                      src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=120&q=80"
                      alt="Runner 1"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = 'https://placehold.co/60x60/36648b/ffffff?text=R1';
                      }}
                      className="w-6 h-6 rounded-full border-2 border-[#162331] object-cover"
                    />
                    <img
                      src="https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=120&q=80"
                      alt="Runner 2"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = 'https://placehold.co/60x60/7a523c/ffffff?text=R2';
                      }}
                      className="w-6 h-6 rounded-full border-2 border-[#162331] object-cover"
                    />
                    <div className="w-6 h-6 rounded-full border-2 border-[#162331] bg-white/85 text-[#0B1622] flex items-center justify-center text-[9px] font-extrabold">
                      20+
                    </div>
                  </div>
                  <span className="text-[10px] font-medium text-white/85">21 joined today</span>
                </div>
                <span id="run-remaining-label" className="text-[10px] font-bold text-[#FF6A1A] tabular-nums">
                  {remaining.toFixed(2)} km left
                </span>
              </div>
            </div>

            <div className="relative z-10 flex-1 pointer-events-none">
              <div
                id="runner-floating-tag"
                style={{ left: `${trailMetrics.tagLeftPct}%` }}
                className="absolute top-[14px] px-2.5 py-1 rounded-full bg-[#0B1622]/90 border border-[#FF6A1A] text-[9.5px] font-extrabold text-white shadow-lg flex items-center gap-1.5"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#FF6A1A]" />
                <span id="runner-tag-km" className="tabular-nums">
                  {runDist.toFixed(2)} km
                </span>
                <span className="text-white/50">•</span>
                <span id="runner-tag-pace" className="text-[#FF6A1A] tabular-nums">
                  {paceStr}/km
                </span>
              </div>

              <div
                id="dest-floating-tag"
                className="absolute right-[18px] top-[26px] px-2.5 py-1 rounded-full glass-subcard text-[9.5px] font-semibold text-white shadow"
              >
                🏁 <span id="dest-tag-name">{toName.trim() || 'Destination'}</span>
              </div>
            </div>

            <div className="relative z-10 px-4 pb-2 flex flex-col items-center space-y-2">
              {runTelemetryAndControls}
              <div className="home-indicator" />
            </div>
          </>
        )}
      </div>
    </section>
  );
}
