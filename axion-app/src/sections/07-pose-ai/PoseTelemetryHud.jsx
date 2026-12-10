import { formatMMSS } from '../../data/liveRunData';

export default function PoseTelemetryHud({
  selectedId,
  stats,
  plankHoldSec,
  cameraActive,
  savingSet,
  retainedError = null,
  liveSessionSummary = null,
  onDismissSummary,
  onReset,
  onSaveSet,
}) {
  const isBicep = selectedId === 'bicep_curl';
  const isPlank = selectedId === 'plank';

  const leftCount =
    stats.counter && typeof stats.counter === 'object'
      ? Number(stats.counter.left_counter ?? 0)
      : 0;
  const rightCount =
    stats.counter && typeof stats.counter === 'object'
      ? Number(stats.counter.right_counter ?? 0)
      : 0;

  const totalReps = Number(stats.total_reps ?? 0);
  const realHoldSec = Number(stats.hold_sec ?? plankHoldSec ?? 0);
  const realCorrectHoldSec = Number(stats.correct_hold_sec ?? 0);
  const saveCount = isPlank ? Math.round(realHoldSec) : totalReps;

  const stageText = stats.stage
    ? String(stats.stage).toUpperCase()
    : cameraActive
    ? 'TRACKING'
    : 'READY';

  const assessment = stats.form_assessment || {};
  const insufficientData = Boolean(assessment.insufficient_data);
  const formScoreVal = Number(assessment.form_score ?? stats.form_score ?? 0);
  const completedReps = Number(assessment.completed_reps ?? totalReps);
  const cleanReps = Number(assessment.clean_reps ?? stats.clean_reps ?? 0);
  const imperfectReps = Number(assessment.imperfect_reps ?? Math.max(0, completedReps - cleanReps));
  const incompleteReps = Number(assessment.incomplete_reps ?? stats.incomplete_reps ?? 0);
  const detConf = assessment.detection_confidence;

  const activeErrors = Array.isArray(stats.active_errors) ? stats.active_errors : [];
  const errorsList = Array.isArray(stats.errors) ? stats.errors : [];
  const baseItems =
    activeErrors.length > 0
      ? activeErrors
      : retainedError
      ? [retainedError, ...errorsList.slice(0, 2).map((e) => e.explain || e)]
      : errorsList.slice(0, 3).map((e) => e.explain || e);
  // Deduplicate by title + timestamp/stage so the feed stays readable
  const explainItems = [];
  const seenErrKeys = new Set();
  for (const item of baseItems) {
    if (!item) continue;
    const k = `${item.title || item.stage || ''}_${item.timestamp ?? ''}`;
    if (seenErrKeys.has(k)) continue;
    seenErrKeys.add(k);
    explainItems.push(item);
  }

  let badgeClass =
    'px-2.5 py-1 rounded-full bg-white/10 border border-white/20 text-[10px] font-extrabold text-white/75';
  let badgeText = 'IDLE • READY';

  if (cameraActive) {
    if (!stats.pose_detected) {
      badgeClass =
        'px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-[10px] font-extrabold text-amber-200';
      badgeText = stats.pose_incomplete ? 'BODY INCOMPLETE' : 'NO POSE IN FRAME';
    } else if (stats.has_error) {
      badgeClass =
        'px-2.5 py-1 rounded-full bg-[#FF6A1A]/25 border border-[#FF6A1A] text-[10px] font-extrabold text-[#FF6A1A]';
      badgeText = `⚠ FORM ERROR (${stats.total_errors ?? errorsList.length})`;
    } else {
      badgeClass =
        'px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-[10px] font-extrabold text-emerald-300';
      badgeText = `✓ GOOD FORM • ${(stats.engine || 'AI').toUpperCase()}`;
    }
  }

  return (
    <div className="glass-drawer rounded-[22px] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        {/* Real Backend Counter: Single Integer OR Left/Right Split OR Real Plank Hold Timer */}
        <div id="pose-counter-display" className="flex items-baseline gap-2">
          {isBicep ? (
            <div className="flex items-center gap-3">
              <div>
                <span className="text-[26px] font-extrabold text-white leading-none tabular-nums">
                  {leftCount}
                </span>
                <span className="text-[10px] font-bold text-[#FF6A1A] ml-0.5">L</span>
              </div>
              <span className="text-white/30 text-lg">/</span>
              <div>
                <span className="text-[26px] font-extrabold text-white leading-none tabular-nums">
                  {rightCount}
                </span>
                <span className="text-[10px] font-bold text-[#FF6A1A] ml-0.5">R</span>
              </div>
            </div>
          ) : isPlank ? (
            <div>
              <div className="text-[28px] font-extrabold text-white leading-none tabular-nums">
                {formatMMSS(Math.floor(realHoldSec))}
              </div>
              <div className="text-[9.5px] font-bold text-emerald-300 uppercase mt-0.5 tabular-nums">
                {realCorrectHoldSec.toFixed(1)}s aligned / {realHoldSec.toFixed(1)}s total
              </div>
            </div>
          ) : (
            <>
              <span
                id="pose-rep-number"
                className="text-[36px] font-extrabold text-white leading-none tabular-nums"
              >
                {totalReps}
              </span>
              <span id="pose-rep-unit" className="text-[11px] font-bold text-white/70 uppercase">
                REPS
              </span>
            </>
          )}
        </div>

        <div className="flex flex-col items-end gap-1">
          <span
            id="pose-stage-pill"
            className="px-2.5 py-0.5 rounded-full bg-white/15 text-[10px] font-extrabold tracking-wider text-white"
          >
            {stageText}
          </span>
          <span id="pose-form-badge" className={badgeClass}>
            {badgeText}
          </span>
        </div>
      </div>

      {/* Defensible Form Score Breakdown Card */}
      <div
        id="pose-form-score-card"
        className="rounded-xl bg-[#0B1622]/75 border border-white/10 p-2.5 space-y-1.5"
      >
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold text-white/80 uppercase tracking-wide">
            Form Score
          </span>
          {insufficientData || (!cameraActive && totalReps === 0 && realHoldSec === 0) ? (
            <span className="text-[10.5px] font-bold text-white/55">
              Insufficient Data
            </span>
          ) : (
            <span className="text-[13px] font-extrabold text-[#FF6A1A] tabular-nums">
              {formScoreVal}/100
            </span>
          )}
        </div>

        {!isPlank ? (
          <div className="grid grid-cols-4 gap-1 text-center text-[9px]">
            <div className="rounded-lg bg-white/5 py-1">
              <p className="font-extrabold text-white tabular-nums">{completedReps}</p>
              <p className="text-white/50">Done</p>
            </div>
            <div className="rounded-lg bg-emerald-500/10 py-1">
              <p className="font-extrabold text-emerald-300 tabular-nums">{cleanReps}</p>
              <p className="text-white/50">Clean</p>
            </div>
            <div className="rounded-lg bg-amber-500/10 py-1">
              <p className="font-extrabold text-amber-300 tabular-nums">{imperfectReps}</p>
              <p className="text-white/50">Errors</p>
            </div>
            <div className="rounded-lg bg-white/5 py-1">
              <p className="font-extrabold text-white/75 tabular-nums">{incompleteReps}</p>
              <p className="text-white/50">Partial</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1 text-center text-[9px]">
            <div className="rounded-lg bg-white/5 py-1">
              <p className="font-extrabold text-white tabular-nums">{realHoldSec.toFixed(1)}s</p>
              <p className="text-white/50">Total Hold</p>
            </div>
            <div className="rounded-lg bg-emerald-500/10 py-1">
              <p className="font-extrabold text-emerald-300 tabular-nums">{realCorrectHoldSec.toFixed(1)}s</p>
              <p className="text-white/50">Aligned</p>
            </div>
            <div className="rounded-lg bg-amber-500/10 py-1">
              <p className="font-extrabold text-amber-300 tabular-nums">
                {Number(stats.error_hold_sec ?? 0).toFixed(1)}s
              </p>
              <p className="text-white/50">Posture Err</p>
            </div>
          </div>
        )}

        <p className="text-[9.5px] text-white/60 leading-snug">
          {assessment.summary ||
            (detConf != null ? `Detection confidence: ${detConf}%` : 'Complete a full cycle to compute score.')}
        </p>
      </div>

      {/* Explainable AI Feedback & Real Error Feed */}
      <div
        id="pose-error-feed"
        className="max-h-[165px] overflow-y-auto no-scrollbar space-y-1.5 bg-[#0B1622]/65 rounded-xl p-2 border border-white/10 text-[10px]"
      >
        {cameraActive && (!stats.pose_detected || stats.pose_incomplete) ? (
          <p className="text-amber-200/90 font-semibold">
            Unable to assess — keep required joints visible in frame.
          </p>
        ) : explainItems.length === 0 ? (
          <p className="text-white/60">
            {cameraActive
              ? 'No posture mistakes detected in current set.'
              : 'Start camera for explainable AI form coaching.'}
          </p>
        ) : (
          explainItems.map((item, idx) => {
            const title = item.title || item.stage || 'Form issue';
            const hasExplain = Boolean(item.measured_label || item.correction);
            return (
              <div
                key={`${item.code || item.stage}-${item.timestamp ?? idx}-${idx}`}
                className="rounded-lg bg-[#FF6A1A]/10 border border-[#FF6A1A]/35 p-1.5 space-y-0.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold text-[#FF6A1A]">⚠ {title}</span>
                  <span className="text-[9px] text-white/65 tabular-nums">
                    {item.confidence != null
                      ? `${Math.round(Number(item.confidence) * 100)}% conf`
                      : item.rep != null
                      ? `Rep ${item.rep}`
                      : `${item.timestamp ?? 0}s`}
                  </span>
                </div>
                {item.body_part && (
                  <p className="text-[9px] text-white/75">
                    Where: <strong className="text-white">{item.body_part}</strong>
                    {item.phase ? ` · Phase: ${item.phase}` : ''}
                  </p>
                )}
                {hasExplain && item.measured_label && (
                  <p className="text-[9px] text-white/80 tabular-nums">
                    {item.measured_label}: <strong className="text-white">{item.measured_value}</strong>{' '}
                    <span className="text-white/55">(expected {item.expected_range})</span>
                  </p>
                )}
                {item.correction && (
                  <p className="text-[9.5px] text-emerald-200/90 leading-snug">
                    Improve: {item.correction}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Post-Session Summary Card (after Finish & Save Set) */}
      {liveSessionSummary && (
        <div
          id="pose-live-session-summary"
          className="rounded-xl bg-emerald-500/10 border border-emerald-400/35 p-2.5 space-y-1.5 text-[10px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-extrabold uppercase tracking-wider text-emerald-300 text-[9.5px]">
              Session Saved · {liveSessionSummary.exerciseName}
            </span>
            {onDismissSummary && (
              <button
                type="button"
                onClick={onDismissSummary}
                className="text-white/55 hover:text-white text-[10px] font-bold"
              >
                ×
              </button>
            )}
          </div>
          <p className="text-white/90 font-semibold tabular-nums">
            {liveSessionSummary.isPlank
              ? `${liveSessionSummary.holdSec.toFixed(1)}s hold`
              : `${liveSessionSummary.totalReps} reps (${liveSessionSummary.imperfectReps} with form issues)`}{' '}
            · Score {liveSessionSummary.formScore}/100
          </p>
          {liveSessionSummary.topMistakes?.length > 0 ? (
            <ul className="space-y-1 text-white/80">
              {liveSessionSummary.topMistakes.slice(0, 3).map((m, i) => (
                <li key={i} className="leading-snug">
                  <strong className="text-[#FF6A1A]">{m.title}</strong> ({m.count}x
                  {m.bodyPart ? `, ${m.bodyPart}` : ''}): {m.correction || 'Focus on alignment.'}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-emerald-200/85">Clean session — no recurring form issues logged.</p>
          )}
        </div>
      )}

      {/* Reset & Save Real Set */}
      <div className="flex items-center justify-between gap-1.5 pt-0.5">
        <button
          type="button"
          onClick={onReset}
          className="px-3 py-1.5 rounded-full glass-btn text-[10px] font-bold text-white/85"
        >
          Reset
        </button>

        <button
          type="button"
          disabled={saveCount <= 0 || savingSet}
          onClick={onSaveSet}
          className="px-3.5 py-1.5 rounded-full orange-glow-btn text-[10.5px] font-extrabold text-white disabled:opacity-45 disabled:pointer-events-none"
        >
          {savingSet
            ? 'Saving...'
            : saveCount > 0
            ? `Finish & Save (${saveCount}${isPlank ? 's' : ''}) ✓`
            : 'Finish & Save Set ✓'}
        </button>
      </div>
    </div>
  );
}
