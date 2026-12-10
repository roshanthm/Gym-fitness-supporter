import { useEffect, useMemo, useState } from 'react';
import { poseApi } from '../../services/api';

function formatRecordedAt(isoStr) {
  if (!isoStr) return 'Unknown time';
  try {
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return String(isoStr).slice(0, 16);
    return dt.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(isoStr).slice(0, 16);
  }
}

function formatExerciseLabel(ex) {
  return String(ex || 'exercise')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function TrainingHistoryPanel({
  backendConnected,
  refreshToken = 0,
  onAskCoach,
  compact = false,
}) {
  const [exerciseFilter, setExerciseFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [sessions, setSessions] = useState([]);
  const [recurringErrors, setRecurringErrors] = useState([]);
  const [comparison, setComparison] = useState(null);
  const [selectedSession, setSelectedSession] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!backendConnected) return;
    let active = true;
    setLoading(true);
    setError('');
    poseApi
      .getTrainingHistory({
        exercise: exerciseFilter,
        sourceType: sourceFilter,
        limit: 60,
      })
      .then((res) => {
        if (!active) return;
        setSessions(Array.isArray(res?.sessions) ? res.sessions : []);
        setRecurringErrors(Array.isArray(res?.recurring_errors) ? res.recurring_errors : []);
        setComparison(res?.comparison || null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Unable to load saved training history.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [backendConnected, exerciseFilter, sourceFilter, refreshToken]);

  const exerciseOptions = useMemo(() => {
    const set = new Set(['squat', 'bicep_curl', 'lunge', 'plank']);
    sessions.forEach((s) => {
      if (s.exercise) set.add(s.exercise);
    });
    return ['all', ...Array.from(set)];
  }, [sessions]);

  if (!backendConnected) {
    return (
      <div className="rounded-2xl bg-white/[0.035] border border-white/10 p-4 text-[11px] text-white/70">
        Connect the FastAPI backend to load persistent camera and video training history.
      </div>
    );
  }

  return (
    <div id="axion-history-panel" className="space-y-3">
      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {exerciseOptions.map((ex) => {
            const active = exerciseFilter === ex;
            return (
              <button
                key={ex}
                type="button"
                onClick={() => setExerciseFilter(ex)}
                className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition ${
                  active
                    ? 'bg-[#FF6A1A] text-white'
                    : 'bg-white/[0.06] text-white/70 hover:bg-white/[0.12]'
                }`}
              >
                {ex === 'all' ? 'All Exercises' : formatExerciseLabel(ex)}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          {['all', 'camera', 'video'].map((src) => {
            const active = sourceFilter === src;
            return (
              <button
                key={src}
                type="button"
                onClick={() => setSourceFilter(src)}
                className={`px-2 py-1 rounded-lg text-[9.5px] font-bold uppercase tracking-wider transition ${
                  active
                    ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                    : 'bg-white/[0.04] text-white/55 hover:text-white/80'
                }`}
              >
                {src}
              </button>
            );
          })}
        </div>
      </div>

      {loading && (
        <p className="text-[11px] text-white/65">Loading persistent training history...</p>
      )}
      {error && <p className="text-[11px] text-rose-300">{error}</p>}

      {/* Compatible Progress Comparisons */}
      {comparison && (
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-white/60">
              Compatible Progress Comparison
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                comparison.status === 'observed_improvement'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : comparison.status === 'regression_observed'
                  ? 'bg-amber-500/20 text-amber-200'
                  : 'bg-white/10 text-white/70'
              }`}
            >
              {String(comparison.status || 'insufficient_data').replace(/_/g, ' ')}
            </span>
          </div>

          {Array.isArray(comparison.comparisons) && comparison.comparisons.length > 0 ? (
            <div className="space-y-1.5">
              {comparison.comparisons.slice(0, compact ? 2 : 5).map((c, idx) => (
                <div
                  key={`${c.exercise}-${c.source_type}-${c.engine}-${idx}`}
                  className="rounded-xl bg-[#0B1622]/70 border border-white/[0.07] px-3 py-2 text-[10.5px] text-white/85"
                >
                  <p className="font-semibold">{c.summary}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[10.5px] text-white/65">
              {comparison.reason || 'Save at least 2 compatible sessions (same exercise, source, and engine) to compare progress.'}
            </p>
          )}
        </div>
      )}

      {/* Recurring Errors */}
      {recurringErrors.length > 0 && (
        <div className="rounded-2xl bg-white/[0.035] border border-white/10 p-3 space-y-1.5">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-white/60">
            Recurring Form Deviations
          </p>
          <div className="flex flex-wrap gap-1.5">
            {recurringErrors.slice(0, compact ? 3 : 6).map((err, i) => (
              <div
                key={`${err.exercise}-${err.title}-${i}`}
                className="px-2.5 py-1 rounded-xl bg-amber-500/10 border border-amber-400/25 text-[10px] text-amber-100"
              >
                <span className="font-bold">{formatExerciseLabel(err.exercise)}</span>:{' '}
                {err.title} ({err.count}x)
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Saved Sessions List */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-white/60">
            Saved Sessions ({sessions.length})
          </p>
          {onAskCoach && sessions.length > 0 && (
            <button
              type="button"
              onClick={() => onAskCoach('Has my form improved?')}
              className="text-[10px] font-bold text-[#FF6A1A] hover:underline"
            >
              Ask Coach to Compare →
            </button>
          )}
        </div>

        {sessions.length === 0 && !loading ? (
          <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 text-center space-y-1">
            <p className="text-[11.5px] font-bold text-white/85">No Saved Pose AI Sessions Yet</p>
            <p className="text-[10.5px] text-white/60">
              Complete a live camera set or analyze a video in Pose AI and your session will persist here automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {sessions.slice(0, compact ? 5 : 20).map((sess) => {
              const isSelected = selectedSession?.session_id === sess.session_id;
              return (
                <div
                  key={sess.session_id}
                  className={`rounded-2xl border transition ${
                    isSelected
                      ? 'bg-[#FF6A1A]/10 border-[#FF6A1A]/45'
                      : 'bg-white/[0.035] border-white/[0.08] hover:border-white/20'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedSession(isSelected ? null : sess)}
                    className="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11.5px] font-extrabold text-white">
                          {formatExerciseLabel(sess.exercise)}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-white/10 text-[8.5px] font-bold uppercase text-white/75">
                          {sess.source_type}
                        </span>
                        <span className="text-[9.5px] text-white/45">{sess.engine}</span>
                      </div>
                      <p className="text-[9.5px] text-white/55 mt-0.5">
                        {formatRecordedAt(sess.recorded_at)}
                        {sess.video_source ? ` · ${sess.video_source}` : ''}
                      </p>
                    </div>

                    <div className="text-right flex-shrink-0 tabular-nums">
                      <p className="text-[11px] font-extrabold text-[#FF6A1A]">
                        {sess.form_score != null ? `${sess.form_score}/100` : '--'}
                      </p>
                      <p className="text-[9.5px] text-white/60">
                        {sess.exercise === 'plank' && sess.hold_sec != null
                          ? `${Number(sess.hold_sec).toFixed(1)}s`
                          : sess.total_reps != null
                          ? `${sess.total_reps} reps`
                          : '--'}{' '}
                        · {sess.error_count || 0} err
                      </p>
                    </div>
                  </button>

                  {isSelected && (
                    <div className="px-3.5 pb-3 pt-1 border-t border-white/[0.08] space-y-2 text-[10.5px]">
                      <div className="flex flex-wrap gap-2 text-white/75">
                        {sess.clean_reps != null && (
                          <span>Clean reps: <strong>{sess.clean_reps}</strong></span>
                        )}
                        {sess.confidence != null && (
                          <span>Confidence: <strong>{Math.round(Number(sess.confidence) * 100)}%</strong></span>
                        )}
                        {sess.duration_sec != null && (
                          <span>Duration: <strong>{Number(sess.duration_sec).toFixed(1)}s</strong></span>
                        )}
                      </div>

                      {Array.isArray(sess.errors) && sess.errors.length > 0 ? (
                        <ul className="space-y-1">
                          {sess.errors.slice(0, 6).map((e, idx) => (
                            <li key={idx} className="text-white/80 leading-snug">
                              <span className="text-[#FF6A1A] font-bold">
                                {e.timestamp != null ? `[${e.timestamp}s] ` : ''}
                                {e.title}
                              </span>
                              {e.measured_value != null
                                ? ` (${e.measured_label || 'Value'}: ${e.measured_value}${
                                    e.expected_range ? `, target ${e.expected_range}` : ''
                                  })`
                                : ''}
                              {e.correction ? ` — ${e.correction}` : ''}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-emerald-300/85">No form deviations recorded in this session.</p>
                      )}

                      {onAskCoach && (
                        <button
                          type="button"
                          onClick={() =>
                            onAskCoach(
                              `Explain my ${formatExerciseLabel(sess.exercise)} ${sess.source_type} session (${formatRecordedAt(sess.recorded_at)}) and what to improve next.`
                            )
                          }
                          className="px-3 py-1 rounded-full bg-[#FF6A1A]/20 hover:bg-[#FF6A1A] border border-[#FF6A1A]/50 text-[10px] font-bold text-white transition"
                        >
                          Ask Coach About This Session →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
