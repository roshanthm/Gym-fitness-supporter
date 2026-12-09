import { resolveBackendUrl } from '../../services/api';
import {
  buildCoachingRecommendations,
  formatTimestampMMSS,
  getScoreStatusMeta,
} from './videoReportUtils';

function CircularScoreGauge({ score, insufficient, statusMeta, size = 108 }) {
  const stroke = 9;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const pct = insufficient ? 0 : Math.max(0, Math.min(100, Number(score) || 0));
  const dashOffset = circumference - (pct / 100) * circumference;

  return (
    <div
      className="relative flex items-center justify-center flex-shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.1)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={statusMeta.ringColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-all duration-500"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span
          id="vid-form-score"
          className="text-[24px] font-extrabold text-white leading-none tabular-nums"
        >
          {insufficient ? 'N/A' : `${pct}`}
        </span>
        <span className="text-[9.5px] font-bold text-white/55 uppercase mt-1">
          {insufficient ? 'No Score' : 'out of 100'}
        </span>
      </div>
    </div>
  );
}

export function IssueCard({ issue, onJumpToSecond, compact = false }) {
  const sevCls =
    issue.severity === 'major'
      ? 'bg-rose-500/20 text-rose-200 border-rose-400/45'
      : 'bg-[#FF6A1A]/20 text-[#FF6A1A] border-[#FF6A1A]/45';

  return (
    <article className="rounded-[20px] bg-[#0B1622]/85 border border-white/14 overflow-hidden flex flex-col justify-between transition hover:border-[#FF6A1A]/60 min-w-0">
      {issue.frameUrl ? (
        <button
          type="button"
          onClick={() => onJumpToSecond(issue.timestampSec)}
          className={`relative w-full ${compact ? 'min-h-[155px]' : ''} aspect-video bg-black/75 overflow-hidden group text-left`}
          title={`Seek video to ${issue.timestampLabel}`}
        >
          <img
            src={resolveBackendUrl(issue.frameUrl)}
            alt={`${issue.title} at ${issue.timestampLabel}`}
            className="w-full h-full object-contain group-hover:scale-[1.02] transition-transform duration-300"
          />
          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[#0B1622]/90 border border-white/20 text-[9.5px] font-extrabold text-white tabular-nums">
            {issue.timestampLabel}
          </span>
          <span className="absolute bottom-2 right-2 px-2.5 py-0.5 rounded-full bg-[#FF6A1A] text-[9.5px] font-extrabold text-white shadow">
            View in Video ›
          </span>
        </button>
      ) : (
        <div className="px-4 pt-3 flex items-center justify-between">
          <span className="px-2.5 py-1 rounded-full bg-white/10 text-[10px] font-bold text-white tabular-nums">
            Timestamp: {issue.timestampLabel}
          </span>
        </div>
      )}

      <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div className="min-w-0">
              <h4 className="text-[13px] font-extrabold text-white leading-snug">
                {issue.title}
              </h4>
              {issue.bodyPart && (
                <p className="text-[10.5px] text-white/65">
                  Affected body part: <strong className="text-white/90">{issue.bodyPart}</strong>
                </p>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              {issue.severity && (
                <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-bold uppercase ${sevCls}`}>
                  {issue.severity}
                </span>
              )}
              {issue.confidence != null && (
                <span className="px-2 py-0.5 rounded-full bg-white/10 text-[9.5px] font-semibold text-white/80 tabular-nums">
                  {Math.round(issue.confidence * 100)}% conf
                </span>
              )}
            </div>
          </div>

          <div className={`grid grid-cols-1 ${compact ? '' : 'sm:grid-cols-2'} gap-1.5 text-[10.5px]`}>
            <div className="rounded-xl bg-white/6 border border-white/10 px-2.5 py-2">
              <p className="text-[9px] font-semibold uppercase text-white/50">
                {issue.measuredLabel || 'Detected Measurement'}
              </p>
              <p className="text-[12px] font-extrabold text-[#FF6A1A] tabular-nums mt-0.5">
                {issue.measuredValue || 'Not available'}
              </p>
            </div>
            <div className="rounded-xl bg-white/6 border border-white/10 px-2.5 py-2">
              <p className="text-[9px] font-semibold uppercase text-white/50">
                Expected Range
              </p>
              <p className="text-[12px] font-bold text-white/90 tabular-nums mt-0.5">
                {issue.expectedRange || 'Not available'}
              </p>
            </div>
          </div>

          <div className="space-y-1 text-[11px] leading-relaxed">
            <p className="text-white/80">
              <strong className="text-white">Why it matters:</strong> {issue.whyItMatters}
            </p>
            <p className="text-emerald-200">
              <strong className="text-emerald-300">Correction:</strong> {issue.correction}
            </p>
          </div>
        </div>

        <div className="pt-1 flex items-center justify-between border-t border-white/10">
          <span className="text-[10px] text-white/55 tabular-nums">
            Occurred at {issue.timestampLabel} ({issue.timestampSec.toFixed(1)}s)
          </span>
          <button
            type="button"
            onClick={() => onJumpToSecond(issue.timestampSec)}
            className="px-3 py-1 rounded-full bg-[#FF6A1A]/20 hover:bg-[#FF6A1A]/35 border border-[#FF6A1A]/50 text-[10.5px] font-bold text-[#FF6A1A] transition"
          >
            View in Video ›
          </button>
        </div>
      </div>
    </article>
  );
}

export default function PoseVideoReport({
  result,
  sourceName,
  exerciseLabel,
  issues,
  repRecords,
  onJumpToSecond,
  onInspectRep,
  onOpenErrorsTab,
  compact = false,
}) {
  const isPlank = result.type === 'plank';
  const assessment = result.form_assessment || {};
  const insufficient = Boolean(assessment.insufficient_data);
  const statusMeta = getScoreStatusMeta(result);

  const detConf =
    assessment.detection_confidence != null
      ? `${Number(assessment.detection_confidence).toFixed(1)}%`
      : 'Not available';

  const holdSec = Number(result.hold_sec ?? 0);
  const correctHoldSec = Number(result.correct_hold_sec ?? 0);
  const errorHoldSec = Number(result.error_hold_sec ?? 0);
  const lowBackSec = Number(result.low_back_sec ?? 0);
  const highBackSec = Number(result.high_back_sec ?? 0);
  const alignedPct =
    isPlank && holdSec > 0 ? Math.round((correctHoldSec / holdSec) * 100) : null;

  const completedReps = Number(assessment.completed_reps ?? result.total_reps ?? 0);
  const cleanReps = Number(assessment.clean_reps ?? result.clean_reps ?? 0);
  const imperfectReps = Number(
    assessment.imperfect_reps ?? Math.max(0, completedReps - cleanReps)
  );
  const incompleteReps = Number(
    assessment.incomplete_reps ?? result.incomplete_reps ?? 0
  );

  const recommendations = buildCoachingRecommendations(result, issues);

  // Proportional hold bar segments for Plank (derived strictly from backend seconds)
  const plankOtherSec = Math.max(0, holdSec - correctHoldSec - lowBackSec - highBackSec);
  const plankSegments =
    isPlank && holdSec > 0
      ? [
          { label: 'Aligned', sec: correctHoldSec, color: 'bg-emerald-400' },
          { label: 'Low-Back Sag', sec: lowBackSec, color: 'bg-[#FF6A1A]' },
          { label: 'High-Back Pike', sec: highBackSec, color: 'bg-amber-400' },
          { label: 'Transition / Unclassified', sec: plankOtherSec, color: 'bg-slate-500/70' },
        ].filter((s) => s.sec > 0.05)
      : [];

  return (
    <div id="ai-workout-report" className="space-y-4">
      {/* A. PERFORMANCE OVERVIEW */}
      <section
        aria-label="Performance Overview"
        className="rounded-[22px] bg-[#0B1622]/75 border border-white/14 p-4 space-y-4"
      >
        <div className={`flex ${compact ? 'flex-col items-stretch' : 'flex-col sm:flex-row sm:items-center'} justify-between gap-2 pb-3 border-b border-white/10`}>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-[15px] font-extrabold text-white tracking-tight">
                AI Workout Analysis Report
              </h3>
              <span className={`px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold ${statusMeta.badgeCls}`}>
                {statusMeta.label}
              </span>
            </div>
            <p className="text-[11px] text-white/65 mt-0.5 truncate">
              Exercise: <strong className="text-white">{exerciseLabel}</strong> • File:{' '}
              <strong className="text-white/90">{sourceName || result.file_name}</strong> • Engine:{' '}
              <strong className="text-white/90">{(result.engine_used || 'ai').toUpperCase()}</strong>
            </p>
          </div>
          <span className="text-[10px] text-white/50 flex-shrink-0">
            {statusMeta.rule}
          </span>
        </div>

        <div className={`flex flex-col ${compact ? '' : 'md:flex-row'} items-center md:items-stretch gap-3.5`}>
          {/* Dominant Form Score Gauge */}
          <div className={`w-full ${compact ? '' : 'md:w-[230px]'} rounded-2xl bg-white/5 border border-white/12 p-3.5 flex items-center gap-3.5 flex-shrink-0`}>
            <CircularScoreGauge
              score={result.form_score}
              insufficient={insufficient}
              statusMeta={statusMeta}
            />
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/55">
                Overall Form Score
              </p>
              <p className={`text-[14px] font-extrabold mt-0.5 ${statusMeta.textColor}`}>
                {statusMeta.label}
              </p>
              <p className="text-[10px] text-white/65 leading-snug mt-1">
                {assessment.summary ||
                  (insufficient
                    ? 'Inadequate pose/exercise evidence to calculate a valid score.'
                    : 'Computed from verified backend form rules.')}
              </p>
            </div>
          </div>

          {/* Large Readable Metric Cards */}
          <div className={`flex-1 w-full grid grid-cols-2 ${compact ? '' : 'sm:grid-cols-3 lg:grid-cols-4'} gap-2.5`}>
            {isPlank ? (
              <>
                <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
                  <p className="text-[9.5px] font-bold uppercase text-white/55">Total Hold</p>
                  <p id="vid-reps-count" className="text-[20px] font-extrabold text-white tabular-nums mt-1">
                    {holdSec.toFixed(1)}s
                  </p>
                  <p className="text-[9.5px] text-white/55 mt-0.5">
                    of <span id="vid-duration">{result.duration_sec}s</span> video
                  </p>
                </div>
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/25 p-3">
                  <p className="text-[9.5px] font-bold uppercase text-emerald-200/80">Aligned Hold</p>
                  <p className="text-[20px] font-extrabold text-emerald-300 tabular-nums mt-1">
                    {correctHoldSec.toFixed(1)}s
                  </p>
                  <p className="text-[9.5px] text-emerald-200/70 mt-0.5">
                    {alignedPct != null ? `${alignedPct}% alignment` : 'Not available'}
                  </p>
                </div>
              </>
            ) : (
              <>
                <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
                  <p className="text-[9.5px] font-bold uppercase text-white/55">Completed Reps</p>
                  <p id="vid-reps-count" className="text-[20px] font-extrabold text-white tabular-nums mt-1">
                    {result.type === 'bicep_curl' && result.counter
                      ? `L${result.counter.left_counter} / R${result.counter.right_counter}`
                      : completedReps}
                  </p>
                  <p className="text-[9.5px] text-white/55 mt-0.5">
                    {cleanReps} clean{incompleteReps > 0 ? ` • ${incompleteReps} partial` : ''}
                  </p>
                </div>
                <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
                  <p className="text-[9.5px] font-bold uppercase text-white/55">Video Duration</p>
                  <p id="vid-duration" className="text-[20px] font-extrabold text-white tabular-nums mt-1">
                    {result.duration_sec}s
                  </p>
                  <p className="text-[9.5px] text-white/55 mt-0.5">
                    {result.avg_inference_ms != null ? `${result.avg_inference_ms} ms/frame` : 'Analyzed'}
                  </p>
                </div>
              </>
            )}

            <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
              <p className="text-[9.5px] font-bold uppercase text-white/55">Detected Issues</p>
              <p className="text-[20px] font-extrabold text-[#FF6A1A] tabular-nums mt-1">
                {issues.length}
              </p>
              <p className="text-[9.5px] text-white/55 mt-0.5">
                {issues.length === 0 ? 'No form errors logged' : 'Flagged posture events'}
              </p>
            </div>

            <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
              <p className="text-[9.5px] font-bold uppercase text-white/55">Landmark Conf.</p>
              <p className="text-[20px] font-extrabold text-white tabular-nums mt-1">
                {detConf}
              </p>
              <p className="text-[9.5px] text-white/55 mt-0.5">
                Pose visibility (not accuracy)
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* B. PERFORMANCE BREAKDOWN (Exercise-Adapted) */}
      <section
        aria-label="Performance Breakdown"
        className="rounded-[22px] bg-[#0B1622]/75 border border-white/14 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h4 className="text-[13.5px] font-extrabold text-white">Performance Breakdown</h4>
          <span className="text-[10px] text-white/55">
            {isPlank ? 'Hold Alignment Composition' : 'Repetition Quality Distribution'}
          </span>
        </div>

        {isPlank ? (
          <div className="space-y-3">
            <div className={`grid grid-cols-2 ${compact ? '' : 'sm:grid-cols-4'} gap-2`}>
              <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
                <p className="text-[9px] uppercase text-white/55 font-bold">Total Valid Hold</p>
                <p className="text-[16px] font-extrabold text-white tabular-nums">{holdSec.toFixed(1)}s</p>
              </div>
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 p-2.5">
                <p className="text-[9px] uppercase text-emerald-200/80 font-bold">Aligned Hold</p>
                <p className="text-[16px] font-extrabold text-emerald-300 tabular-nums">{correctHoldSec.toFixed(1)}s</p>
              </div>
              <div className="rounded-xl bg-[#FF6A1A]/10 border border-[#FF6A1A]/30 p-2.5">
                <p className="text-[9px] uppercase text-[#FF6A1A] font-bold">Misaligned Hold</p>
                <p className="text-[16px] font-extrabold text-[#FF6A1A] tabular-nums">{errorHoldSec.toFixed(1)}s</p>
              </div>
              <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
                <p className="text-[9px] uppercase text-white/55 font-bold">Alignment %</p>
                <p className="text-[16px] font-extrabold text-white tabular-nums">
                  {alignedPct != null ? `${alignedPct}%` : 'Not available'}
                </p>
              </div>
            </div>

            {plankSegments.length > 0 ? (
              <div className="space-y-1.5">
                <div className="h-4 w-full rounded-full overflow-hidden flex bg-white/10 border border-white/10">
                  {plankSegments.map((seg) => (
                    <div
                      key={seg.label}
                      style={{ width: `${(seg.sec / holdSec) * 100}%` }}
                      className={`${seg.color} h-full transition-all`}
                      title={`${seg.label}: ${seg.sec.toFixed(1)}s`}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-3 text-[10px] text-white/75">
                  {plankSegments.map((seg) => (
                    <span key={seg.label} className="inline-flex items-center gap-1.5 tabular-nums">
                      <span className={`w-2.5 h-2.5 rounded-full ${seg.color}`} />
                      {seg.label}: <strong className="text-white">{seg.sec.toFixed(1)}s</strong>
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-white/60">
                Not enough valid horizontal plank hold frames to build a hold breakdown.
              </p>
            )}

            {issues.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <p className="text-[10.5px] font-bold text-white/80">Detected Posture Shift Events</p>
                <div className="flex flex-wrap gap-1.5">
                  {issues.map((iss) => (
                    <button
                      key={iss.id}
                      type="button"
                      onClick={() => onJumpToSecond(iss.timestampSec)}
                      className="px-2.5 py-1 rounded-full bg-[#FF6A1A]/15 border border-[#FF6A1A]/45 text-[10px] font-bold text-[#FF6A1A] hover:bg-[#FF6A1A]/25"
                    >
                      {iss.timestampLabel} • {iss.title} ›
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className={`grid grid-cols-2 ${compact ? '' : 'sm:grid-cols-4'} gap-2`}>
              <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
                <p className="text-[9px] uppercase text-white/55 font-bold">Completed</p>
                <p className="text-[16px] font-extrabold text-white tabular-nums">{completedReps}</p>
              </div>
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 p-2.5">
                <p className="text-[9px] uppercase text-emerald-200/80 font-bold">Clean Reps</p>
                <p className="text-[16px] font-extrabold text-emerald-300 tabular-nums">{cleanReps}</p>
              </div>
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-2.5">
                <p className="text-[9px] uppercase text-amber-200/80 font-bold">Imperfect Reps</p>
                <p className="text-[16px] font-extrabold text-amber-300 tabular-nums">{imperfectReps}</p>
              </div>
              <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
                <p className="text-[9px] uppercase text-white/55 font-bold">Partial Attempts</p>
                <p className="text-[16px] font-extrabold text-white/80 tabular-nums">{incompleteReps}</p>
              </div>
            </div>

            {repRecords.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[10px] text-white/60">
                  Click any repetition below to inspect measurements and video evidence:
                </p>
                <div className={`grid grid-cols-2 ${compact ? '' : 'sm:grid-cols-4 lg:grid-cols-7'} gap-1.5`}>
                  {repRecords.map((rep, idx) => {
                    const cls =
                      rep.status === 'clean'
                        ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                        : rep.status === 'incomplete'
                        ? 'bg-white/6 border-white/20 text-white/70'
                        : 'bg-[#FF6A1A]/15 border-[#FF6A1A]/50 text-[#FF6A1A]';
                    return (
                      <button
                        key={`${rep.rep_index}-${rep.end_timestamp}-${idx}`}
                        type="button"
                        onClick={() => onInspectRep(idx)}
                        className={`rounded-xl border px-2.5 py-2 text-left transition hover:scale-[1.02] ${cls}`}
                      >
                        <div className="flex items-center justify-between text-[10.5px] font-extrabold">
                          <span>{rep.status === 'incomplete' ? 'Partial' : `Rep #${rep.rep_index}`}</span>
                          <span className="tabular-nums">
                            {rep.completed ? `${rep.quality_score}` : '—'}
                          </span>
                        </div>
                        <div className="text-[9px] opacity-80 tabular-nums mt-0.5">
                          {formatTimestampMMSS(rep.start_timestamp)}–{formatTimestampMMSS(rep.end_timestamp)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* C. AI-DETECTED FORM ISSUES */}
      <section
        aria-label="AI-Detected Form Issues"
        className="rounded-[22px] bg-[#0B1622]/75 border border-white/14 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h4 className="text-[14px] font-extrabold text-white">AI-Detected Form Issues</h4>
            <p className="text-[10.5px] text-white/60">
              {issues.length > 0
                ? `${issues.length} posture or alignment issue${issues.length === 1 ? '' : 's'} flagged with measured joint evidence.`
                : 'No form issues were flagged during this video.'}
            </p>
          </div>
          {issues.length > 0 && onOpenErrorsTab && (
            <button
              type="button"
              onClick={onOpenErrorsTab}
              className="px-3 py-1 rounded-full glass-btn text-[10px] font-bold text-white/85"
            >
              Open Full Issues Tab ({issues.length})
            </button>
          )}
        </div>

        {issues.length === 0 ? (
          <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 p-3.5 text-[11.5px] text-emerald-200 font-semibold">
            ✓ Clean technique across detected frames — no form deviations exceeded configured thresholds.
          </div>
        ) : (
          <div className={compact ? 'flex flex-col gap-3' : 'grid grid-cols-1 md:grid-cols-2 gap-3'}>
            {issues.map((issue) => (
              <IssueCard
                key={issue.id}
                issue={issue}
                onJumpToSecond={onJumpToSecond}
                compact={compact}
              />
            ))}
          </div>
        )}
      </section>

      {/* E. HOW TO IMPROVE (COACHING RECOMMENDATIONS) */}
      <section
        aria-label="How to Improve"
        className="rounded-[22px] bg-[#0B1622]/75 border border-white/14 p-4 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h4 className="text-[13.5px] font-extrabold text-white">How to Improve</h4>
          <span className="text-[10px] text-white/55">Derived from detected issues</span>
        </div>

        {recommendations.length === 0 ? (
          <p className="text-[11px] text-white/75">
            {insufficient
              ? 'Record a full-body repetition or hold with clear lighting and camera framing so the AI can generate targeted technique feedback.'
              : 'Consistent form across this set. Maintain the same controlled tempo and full range of motion on future sets.'}
          </p>
        ) : (
          <div className={compact ? 'flex flex-col gap-2.5' : 'grid grid-cols-1 md:grid-cols-2 gap-2.5'}>
            {recommendations.map((rec) => (
              <div
                key={rec.id}
                className="rounded-2xl bg-white/5 border border-white/10 p-3 space-y-1 min-w-0"
              >
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <span className="text-[11.5px] font-extrabold text-white min-w-0">{rec.title}</span>
                  <span className="px-2 py-0.5 rounded-full bg-[#FF6A1A]/15 text-[#FF6A1A] text-[9px] font-bold flex-shrink-0">
                    {rec.priority}
                  </span>
                </div>
                <p className="text-[11px] text-emerald-200 leading-snug">{rec.action}</p>
                <p className="text-[9.5px] text-white/55 tabular-nums">Evidence: {rec.evidence}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
