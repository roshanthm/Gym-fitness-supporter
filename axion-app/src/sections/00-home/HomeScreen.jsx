import { useEffect, useMemo, useRef, useState } from 'react';
import { useAxion } from '../../context/AxionContext';

const PROFILE_STORAGE_KEY = 'axion_athlete_profile_v1';

function loadProfile() {
  if (typeof window === 'undefined') return { name: '', goal: 'Strength & Clean Form' };
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          name: String(parsed.name || ''),
          goal: String(parsed.goal || 'Strength & Clean Form'),
        };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return { name: '', goal: 'Strength & Clean Form' };
}

function fmtSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export default function HomeScreen() {
  const { activeScreen, setActiveScreen, showToast } = useAxion();

  const [profile, setProfile] = useState(loadProfile);
  const [nameInput, setNameInput] = useState(() => loadProfile().name);
  const [goalInput, setGoalInput] = useState(() => loadProfile().goal);
  const [editingProfile, setEditingProfile] = useState(() => !loadProfile().name);

  const [report, setReport] = useState(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const videoRef = useRef(null);

  useEffect(() => {
    let active = true;
    fetch('/demo-showcase/squat_report.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setReport(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  function handleSaveProfile(e) {
    e.preventDefault();
    const cleaned = {
      name: nameInput.trim() || 'Athlete',
      goal: goalInput.trim() || 'Strength & Clean Form',
    };
    setProfile(cleaned);
    setEditingProfile(false);
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(cleaned));
    } catch {
      // Ignore storage errors
    }
    showToast(`Welcome, ${cleaned.name}!`);
  }

  function handleSignOut() {
    const empty = { name: '', goal: 'Strength & Clean Form' };
    setProfile(empty);
    setNameInput('');
    setEditingProfile(true);
    try {
      window.localStorage.removeItem(PROFILE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  function handleWatchDemo() {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = 0;
    v.play().catch(() => {});
  }

  function handleSeekTo(sec) {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Number(sec || 0));
    v.play().catch(() => {});
  }

  const repRecords = Array.isArray(report?.rep_records) ? report.rep_records : [];
  const details = Array.isArray(report?.details) ? report.details : [];

  // Live-synced telemetry derived from the video's current playback timestamp
  const liveTelemetry = useMemo(() => {
    const completedSoFar = repRecords.filter(
      (r) => Number(r.end_time ?? r.timestamp ?? 999) <= currentTime + 0.15
    );
    const activeRep =
      repRecords.find(
        (r) =>
          currentTime >= Number(r.start_time ?? 0) &&
          currentTime <= Number(r.end_time ?? r.timestamp ?? 0) + 0.3
      ) || null;

    const activeErr =
      details.find((d) => Math.abs(currentTime - Number(d.timestamp ?? 0)) <= 1.6) || null;

    const stageStr = String(activeErr?.stage || '').toLowerCase();
    const kneeWarning = stageStr.includes('knee') ? activeErr : null;
    const feetWarning = stageStr.includes('feet') || stageStr.includes('stance') ? activeErr : null;

    return {
      repCount: completedSoFar.length,
      cleanCount: completedSoFar.filter((r) => r.clean).length,
      activeRepNum: activeRep?.rep_number ?? null,
      activeErr,
      kneeWarning,
      feetWarning,
    };
  }, [repRecords, details, currentTime]);

  return (
    <section
      id="phone-0"
      className={`phone-frame${activeScreen === 0 ? ' active-highlight' : ''}`}
      aria-label="Screen 00: Home"
    >
      <div className="phone-screen screen-1-bg !bg-[#08121d] overflow-y-auto no-scrollbar">
        <div className="w-full max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 space-y-6">
          {/* HERO + OPTIONAL NON-BLOCKING ATHLETE SIGN-IN */}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-5 items-stretch">
            <div className="rounded-[26px] bg-gradient-to-br from-[#112336] via-[#0b1826] to-[#08111b] border border-white/12 p-5 sm:p-7 flex flex-col justify-between gap-5 shadow-xl">
              <div className="space-y-2.5">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FF6A1A]/15 border border-[#FF6A1A]/40 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#FF6A1A]">
                  <span>Axion AI Fitness Platform</span>
                  {profile.name && <span className="text-white">· {profile.name}</span>}
                </div>
                <h1 className="text-[26px] sm:text-[34px] font-extrabold text-white tracking-tight leading-[1.12]">
                  Train Smarter with{' '}
                  <span className="text-[#FF6A1A]">Real-Time Computer Vision</span>
                </h1>
                <p className="text-[12.5px] sm:text-[13.5px] text-white/75 max-w-2xl leading-relaxed">
                  Instant exercise rep counting, joint-level form diagnostics, guided workouts,
                  and Gemini-powered coaching — ready to explore with zero sign-up required.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleWatchDemo}
                  className="px-4 py-2.5 rounded-full bg-[#FF6A1A] hover:bg-[#ff7d38] text-white text-[12px] font-extrabold shadow-lg transition"
                >
                  ▶ Watch How It Works
                </button>
                <button
                  type="button"
                  onClick={() => setActiveScreen(1)}
                  className="px-4 py-2.5 rounded-full bg-white/10 hover:bg-white/18 border border-white/18 text-white text-[12px] font-bold transition"
                >
                  Open AI Coach →
                </button>
                <button
                  type="button"
                  onClick={() => setActiveScreen(7)}
                  className="px-4 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/14 border border-white/12 text-white/90 text-[12px] font-bold transition"
                >
                  Live Pose AI →
                </button>
                <button
                  type="button"
                  onClick={() => setActiveScreen(4)}
                  className="px-4 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/14 border border-white/12 text-white/90 text-[12px] font-bold transition"
                >
                  Workouts →
                </button>
              </div>
            </div>

            {/* Optional Non-Blocking Athlete Sign-In */}
            <div className="rounded-[26px] bg-[#0c1926]/90 border border-white/12 p-5 flex flex-col justify-between gap-3 shadow-xl">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#FF6A1A]">
                    Athlete Profile
                  </p>
                  <h2 className="text-[15px] font-extrabold text-white mt-0.5">
                    {profile.name && !editingProfile ? `Welcome, ${profile.name}` : 'Optional Sign In'}
                  </h2>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[9px] font-bold uppercase">
                  Judge Access Open
                </span>
              </div>

              {profile.name && !editingProfile ? (
                <div className="space-y-3">
                  <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-3 text-[11.5px] space-y-1">
                    <p className="text-white/55 text-[10px]">Active Training Focus</p>
                    <p className="font-bold text-white">{profile.goal}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingProfile(true)}
                      className="flex-1 py-2 rounded-xl bg-white/[0.07] hover:bg-white/14 text-white text-[11px] font-bold transition"
                    >
                      Edit Profile
                    </button>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-rose-500/20 text-white/70 hover:text-rose-200 text-[11px] font-bold transition"
                    >
                      Sign Out
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSaveProfile} className="space-y-2.5">
                  <input
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Your name (optional)"
                    className="w-full rounded-xl bg-[#071019] border border-white/14 px-3 py-2 text-[12px] text-white placeholder-white/45 focus:outline-none focus:border-[#FF6A1A]"
                  />
                  <select
                    value={goalInput}
                    onChange={(e) => setGoalInput(e.target.value)}
                    className="w-full rounded-xl bg-[#071019] border border-white/14 px-3 py-2 text-[12px] text-white focus:outline-none focus:border-[#FF6A1A]"
                  >
                    <option value="Strength & Clean Form">Strength &amp; Clean Form</option>
                    <option value="Stamina & Fat Loss">Stamina &amp; Fat Loss</option>
                    <option value="Mobility & Core Stability">Mobility &amp; Core Stability</option>
                  </select>
                  <button
                    type="submit"
                    className="w-full py-2 rounded-xl bg-[#FF6A1A] hover:bg-[#ff7d38] text-white text-[11.5px] font-extrabold transition"
                  >
                    Save &amp; Continue
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* HOW IT WORKS — INSTANT PRE-ANALYZED SQUAT DEMO */}
          <div className="rounded-[26px] bg-[#0b1724]/92 border border-white/12 p-4 sm:p-6 space-y-4 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[9.5px] font-extrabold uppercase tracking-wider">
                    Instant Pre-Analyzed Demo · Zero Wait
                  </span>
                  <span className="text-[10.5px] text-white/55">squat_demo.mp4</span>
                </div>
                <h2 className="text-[18px] sm:text-[20px] font-extrabold text-white mt-1">
                  How Axion Works — Squat Form &amp; Rep Detection
                </h2>
              </div>

              <button
                type="button"
                onClick={handleWatchDemo}
                className="px-3.5 py-1.5 rounded-full bg-[#FF6A1A]/20 hover:bg-[#FF6A1A] border border-[#FF6A1A]/50 text-[11px] font-extrabold text-white transition"
              >
                {isPlaying ? '↺ Replay Demo' : '▶ Play Demo'}
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-4 items-start">
              {/* Instant H.264 Annotated Squat Video */}
              <div className="space-y-2.5">
                <div className="rounded-2xl overflow-hidden bg-black border border-white/12 aspect-video relative">
                  <video
                    ref={videoRef}
                    src={report?.video_url || '/demo-showcase/squat_annotated.mp4'}
                    controls
                    playsInline
                    preload="metadata"
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
                    className="w-full h-full object-contain"
                  />
                </div>

                {/* Quick Jump Chips */}
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="text-white/50 font-semibold mr-1">Jump to:</span>
                  {details.map((d, idx) => (
                    <button
                      key={`err-jmp-${idx}`}
                      type="button"
                      onClick={() => handleSeekTo(d.timestamp)}
                      className="px-2.5 py-1 rounded-full bg-[#FF6A1A]/18 hover:bg-[#FF6A1A] border border-[#FF6A1A]/45 text-white font-bold transition"
                    >
                      ⚠ {fmtSec(d.timestamp)} {d.explain?.title || d.stage}
                    </button>
                  ))}
                  {repRecords.map((r) => (
                    <button
                      key={`rep-jmp-${r.rep_number}`}
                      type="button"
                      onClick={() => handleSeekTo(r.start_time ?? r.timestamp)}
                      className="px-2.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/15 border border-white/10 text-white/85 font-semibold transition"
                    >
                      Rep #{r.rep_number} ({fmtSec(r.start_time ?? r.timestamp)})
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Synced Count / Feet / Knee / Error HUD */}
              <div className="space-y-3">
                <div className="rounded-2xl bg-[#071019] border border-white/10 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/50">
                      Live Playback Telemetry
                    </span>
                    <span className="text-[11px] font-bold text-[#FF6A1A] tabular-nums">
                      {fmtSec(currentTime)} / {fmtSec(report?.duration_sec || 17)}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white/[0.04] p-2.5">
                      <p className="text-[9.5px] text-white/50 uppercase">Count</p>
                      <p className="text-[20px] font-extrabold text-white tabular-nums">
                        {liveTelemetry.repCount}
                        <span className="text-[11px] text-white/50 font-semibold">
                          /{report?.total_reps ?? 7}
                        </span>
                      </p>
                    </div>
                    <div
                      className={`rounded-xl p-2.5 border ${
                        liveTelemetry.feetWarning
                          ? 'bg-[#FF6A1A]/15 border-[#FF6A1A]/50'
                          : 'bg-emerald-500/10 border-emerald-400/30'
                      }`}
                    >
                      <p className="text-[9.5px] text-white/55 uppercase">Feet</p>
                      <p
                        className={`text-[13px] font-extrabold mt-1 ${
                          liveTelemetry.feetWarning ? 'text-[#FF6A1A]' : 'text-emerald-300'
                        }`}
                      >
                        {liveTelemetry.feetWarning ? 'Adjust Stance' : 'Correct'}
                      </p>
                    </div>
                    <div
                      className={`rounded-xl p-2.5 border ${
                        liveTelemetry.kneeWarning
                          ? 'bg-[#FF6A1A]/15 border-[#FF6A1A]/50'
                          : 'bg-emerald-500/10 border-emerald-400/30'
                      }`}
                    >
                      <p className="text-[9.5px] text-white/55 uppercase">Knee</p>
                      <p
                        className={`text-[13px] font-extrabold mt-1 ${
                          liveTelemetry.kneeWarning ? 'text-[#FF6A1A]' : 'text-emerald-300'
                        }`}
                      >
                        {liveTelemetry.kneeWarning ? 'Knee Cave' : 'Correct'}
                      </p>
                    </div>
                  </div>

                  {liveTelemetry.activeErr ? (
                    <div className="rounded-xl bg-[#FF6A1A]/12 border border-[#FF6A1A]/45 p-3 text-[11px] space-y-1">
                      <p className="font-extrabold text-[#FF6A1A]">
                        ⚠ {liveTelemetry.activeErr.explain?.title || liveTelemetry.activeErr.stage} (
                        {fmtSec(liveTelemetry.activeErr.timestamp)})
                      </p>
                      <p className="text-white/85">
                        {liveTelemetry.activeErr.explain?.correction || 'Maintain knee and foot alignment.'}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3 text-[11px] text-white/70">
                      {liveTelemetry.activeRepNum
                        ? `Tracking Rep #${liveTelemetry.activeRepNum} — posture aligned.`
                        : 'Press Play or click any timestamp chip below the video to inspect detected mistakes.'}
                    </div>
                  )}
                </div>

                {/* Final Report Summary */}
                <div className="rounded-2xl bg-[#071019] border border-white/10 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/50">
                      Instant Analysis Summary
                    </span>
                    <span className="text-[14px] font-extrabold text-[#FF6A1A] tabular-nums">
                      Score: {report?.form_score ?? 91}/100
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                    <div className="rounded-lg bg-white/[0.04] py-1.5">
                      <p className="font-extrabold text-white">{report?.total_reps ?? 7}</p>
                      <p className="text-[9.5px] text-white/50">Total Reps</p>
                    </div>
                    <div className="rounded-lg bg-emerald-500/10 py-1.5">
                      <p className="font-extrabold text-emerald-300">{report?.clean_reps ?? 4}</p>
                      <p className="text-[9.5px] text-white/50">Clean</p>
                    </div>
                    <div className="rounded-lg bg-amber-500/10 py-1.5">
                      <p className="font-extrabold text-amber-300">{details.length}</p>
                      <p className="text-[9.5px] text-white/50">Errors</p>
                    </div>
                  </div>

                  <div className="space-y-1.5 max-h-[160px] overflow-y-auto no-scrollbar">
                    {details.map((d, idx) => (
                      <button
                        key={`card-${idx}`}
                        type="button"
                        onClick={() => handleSeekTo(d.timestamp)}
                        className="w-full text-left rounded-xl bg-white/[0.035] hover:bg-[#FF6A1A]/12 border border-white/[0.07] hover:border-[#FF6A1A]/45 p-2.5 transition"
                      >
                        <div className="flex items-center justify-between text-[10.5px]">
                          <span className="font-bold text-[#FF6A1A]">
                            {d.explain?.title || d.stage}
                          </span>
                          <span className="text-white/55 tabular-nums">{fmtSec(d.timestamp)}</span>
                        </div>
                        <p className="text-[10px] text-white/75 mt-0.5">
                          {d.explain?.measured_label}:{' '}
                          <strong className="text-white">{d.explain?.measured_value}</strong> ·{' '}
                          {d.explain?.correction}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
