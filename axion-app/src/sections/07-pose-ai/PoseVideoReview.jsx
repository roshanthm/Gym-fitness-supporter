import { useMemo, useRef, useState } from 'react';
import { useAxion } from '../../context/AxionContext';
import { DEMO_VIDEOS } from '../../data/poseExercises';
import { poseApi, resolveBackendUrl } from '../../services/api';
import PoseVideoReport, { IssueCard } from './PoseVideoReport';
import { formatTimestampMMSS, normalizeIssueDetail } from './videoReportUtils';

export default function PoseVideoReview({
  selectedId,
  engineMode,
  currentExercise,
  persistedResult,
  setPersistedResult,
  persistedSource,
  setPersistedSource,
  compact = false,
}) {
  const {
    showToast,
    playPoseAudioFile,
    prependAnalyticsSession,
    refreshStats,
    notifyFilePickerOpening,
    notifyFilePickerClosed,
  } = useAxion();
  const [selectedFile, setSelectedFile] = useState(null);
  const [localSourceLabel, setLocalSourceLabel] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [localResult, setLocalResult] = useState(null);
  const [activeTab, setActiveTab] = useState('summary');
  const [repFilter, setRepFilter] = useState('all'); // 'all' | 'clean' | 'imperfect' | 'incomplete'
  const [selectedRepIdx, setSelectedRepIdx] = useState(0);
  const [savingReps, setSavingReps] = useState(false);

  const result = persistedResult !== undefined ? persistedResult : localResult;
  const sourceLabel = persistedSource !== undefined ? persistedSource : localSourceLabel;

  const videoPlayerRef = useRef(null);

  const repRecords = useMemo(
    () => (Array.isArray(result?.rep_records) ? result.rep_records : []),
    [result]
  );

  const filteredReps = useMemo(() => {
    if (repFilter === 'all') return repRecords;
    return repRecords.filter((r) => r.status === repFilter);
  }, [repRecords, repFilter]);

  const activeRep = filteredReps[selectedRepIdx] || filteredReps[0] || null;

  const normalizedIssues = useMemo(() => {
    if (!Array.isArray(result?.details)) return [];
    return result.details.map((d, idx) => normalizeIssueDetail(d, idx));
  }, [result]);

  const exerciseLabel = useMemo(() => {
    if (!result?.type) return currentExercise?.name || selectedId;
    return result.type
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }, [result, currentExercise, selectedId]);

  function updateResult(data, label) {
    if (setPersistedResult) setPersistedResult(data);
    else setLocalResult(data);
    if (setPersistedSource) setPersistedSource(label);
    else setLocalSourceLabel(label);
  }

  async function analyzeFile(file) {
    if (!file) return;
    if (currentExercise && currentExercise.supported === false) {
      setErrorMsg('Selected exercise configuration is invalid.');
      return;
    }
    setSelectedFile(file);
    setErrorMsg('');
    updateResult(null, '');
    setSelectedRepIdx(0);
    setRepFilter('all');
    setIsProcessing(true);

    try {
      const data = await poseApi.uploadVideo({
        type: selectedId,
        engine: engineMode,
        file,
      });
      updateResult(data, file.name);
      setActiveTab('summary');
      showToast(
        `Analyzed ${file.name} (${
          data.type === 'plank' ? `${data.hold_sec ?? 0}s hold` : `${data.total_reps} reps`
        })`
      );
    } catch (err) {
      setErrorMsg(err.message || 'Video analysis failed.');
    } finally {
      setIsProcessing(false);
    }
  }

  async function runDemo(demoItem) {
    setErrorMsg('');
    setSelectedFile(null);
    updateResult(null, '');
    setSelectedRepIdx(0);
    setRepFilter('all');
    setIsProcessing(true);
    try {
      const data = await poseApi.analyzeDemo({
        demoName: demoItem.demo,
        type: demoItem.type,
        engine: engineMode,
      });
      updateResult(data, demoItem.demo);
      setActiveTab('summary');
      showToast(`Demo analyzed: ${demoItem.label}`);
    } catch (err) {
      setErrorMsg(err.message || 'Demo analysis failed.');
    } finally {
      setIsProcessing(false);
    }
  }

  function jumpToSecond(sec) {
    setActiveTab('video');
    setTimeout(() => {
      const vid = videoPlayerRef.current;
      if (vid) {
        vid.currentTime = Math.max(0, Number(sec) || 0);
        vid.play().catch(() => {});
      }
    }, 90);
  }

  function inspectRepFromSummary(repIdx) {
    setRepFilter('all');
    setSelectedRepIdx(repIdx);
    setActiveTab('reps');
  }

  async function saveAnalyzedReps() {
    const count =
      result?.type === 'plank'
        ? Math.round(Number(result.hold_sec || 0))
        : Number(result?.total_reps || 0);
    if (!result || count <= 0) return;
    setSavingReps(true);
    setErrorMsg('');
    try {
      const errors = Array.isArray(result.details) ? result.details.length : 0;
      const saved = await poseApi.recordStats({
        exercise: result.type,
        count,
        errors,
        source: 'video_upload',
      });
      if (saved?.goal_reached) {
        playPoseAudioFile('succeed.mp3');
      } else {
        playPoseAudioFile('count.mp3');
      }
      prependAnalyticsSession({
        title: `Pose Video • ${result.type.replace(/_/g, ' ')}`,
        subtitle: `${count} ${result.type === 'plank' ? 'sec' : 'reps'} • ${
          result.form_score
        }% Form (${errors} issues)`,
        targetScreen: 7,
      });
      refreshStats();
      showToast(`Saved ${count} ${result.type === 'plank' ? 'sec' : 'reps'} to History!`);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to record analyzed workout.');
    } finally {
      setSavingReps(false);
    }
  }

  function handleFileInputChange(e) {
    notifyFilePickerClosed();
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    analyzeFile(file);
    e.target.value = '';
  }

  function handleDropVideo(e) {
    e.preventDefault();
    if (isProcessing || isUnsupported) return;
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('video/')) {
      analyzeFile(file);
    }
  }

  const isUnsupported = currentExercise && currentExercise.supported === false;
  const saveCount =
    result?.type === 'plank'
      ? Math.round(Number(result?.hold_sec || 0))
      : Number(result?.total_reps || 0);

  return (
    <div
      className="glass-subcard rounded-[24px] p-3.5 sm:p-4 space-y-3"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDropVideo}
    >
      {/* Compact Upload & Demo Launcher Header */}
      <div className={`flex ${compact ? 'flex-col items-stretch' : 'flex-col sm:flex-row sm:items-center'} justify-between gap-2`}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-extrabold text-white">
            Video Upload &amp; AI Form Review
          </span>
          <span
            id="video-review-status"
            className="px-2 py-0.5 rounded-full bg-[#FF6A1A]/15 text-[9.5px] font-bold text-[#FF6A1A] flex-shrink-0"
          >
            {isProcessing ? 'Analyzing...' : 'Real Backend'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <label
            onPointerDown={notifyFilePickerOpening}
            onClick={notifyFilePickerOpening}
            className="py-1.5 px-3 rounded-full bg-white/10 hover:bg-white/15 border border-white/20 text-[10px] font-bold text-white cursor-pointer transition"
          >
            {selectedFile ? `📁 ${selectedFile.name}` : '📁 Upload Video'}
            <input
              id="pose-video-input"
              type="file"
              accept="video/*"
              disabled={isProcessing || isUnsupported}
              onClick={notifyFilePickerOpening}
              onChange={handleFileInputChange}
              onCancel={notifyFilePickerClosed}
              className="hidden"
            />
          </label>
          {DEMO_VIDEOS.map((d) => (
            <div key={d.demo} className="inline-flex items-center rounded-full border border-[#FF6A1A]/45 bg-[#FF6A1A]/15 overflow-hidden">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => runDemo(d)}
                className="px-2.5 py-1.5 hover:bg-[#FF6A1A]/10 text-[10px] font-bold text-[#FF6A1A] whitespace-nowrap disabled:opacity-45 transition"
              >
                Demo: {d.label.replace(' Demo', '')}
              </button>
              <a
                href={poseApi.getDemoDownloadUrl(d.demo)}
                download={d.demo}
                title={`Download ${d.label} clip`}
                aria-label={`Download ${d.label} clip`}
                className="px-2 py-1.5 border-l border-[#FF6A1A]/30 text-[10px] font-bold text-white/75 hover:text-white hover:bg-white/10 transition"
              >
                ↓
              </a>
            </div>
          ))}
        </div>
      </div>

      {/* Real Processing State */}
      {isProcessing && (
        <div
          id="video-processing-box"
          className="bg-[#0B1622]/80 rounded-2xl p-3.5 border border-[#FF6A1A]/45 flex items-center gap-2.5 text-[11px] text-white"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-[#FF6A1A] animate-ping flex-shrink-0" />
          <span>Running pose estimation, form diagnostics &amp; H.264 encoding on server...</span>
        </div>
      )}

      {/* Real Error Message */}
      {errorMsg && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/45 px-3 py-2 text-[11px] font-semibold text-rose-200">
          ⚠ {errorMsg}
        </div>
      )}

      {/* Real Video Analysis Results */}
      {result && (
        <div id="video-review-results" className="space-y-3.5 pt-1">
          {/* Navigation Bar */}
          <div className="flex items-center justify-between gap-2 flex-wrap border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setActiveTab('summary')}
                className={`px-3 py-1.5 rounded-full text-[10.5px] font-bold transition ${
                  activeTab === 'summary'
                    ? 'bg-[#FF6A1A] text-white shadow'
                    : 'glass-btn text-white/80'
                }`}
              >
                Summary
              </button>
              {result.type !== 'plank' && repRecords.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('reps')}
                  className={`px-3 py-1.5 rounded-full text-[10.5px] font-bold transition ${
                    activeTab === 'reps'
                      ? 'bg-[#FF6A1A] text-white shadow'
                      : 'glass-btn text-white/80'
                  }`}
                >
                  Reps ({repRecords.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveTab('snapshots')}
                className={`px-3 py-1.5 rounded-full text-[10.5px] font-bold transition ${
                  activeTab === 'snapshots'
                    ? 'bg-[#FF6A1A] text-white shadow'
                    : 'glass-btn text-white/80'
                }`}
              >
                Errors ({normalizedIssues.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('video')}
                className={`px-3 py-1.5 rounded-full text-[10.5px] font-bold transition ${
                  activeTab === 'video'
                    ? 'bg-[#FF6A1A] text-white shadow'
                    : 'glass-btn text-white/80'
                }`}
              >
                Video
              </button>
            </div>

            {saveCount > 0 && (
              <button
                type="button"
                disabled={savingReps}
                onClick={saveAnalyzedReps}
                className="px-3.5 py-1.5 rounded-full orange-glow-btn text-[10.5px] font-extrabold text-white disabled:opacity-50"
              >
                {savingReps
                  ? 'Saving...'
                  : result.type === 'plank'
                  ? `Save ${saveCount}s Hold ✓`
                  : `Save ${saveCount} Reps ✓`}
              </button>
            )}
          </div>

          {/* 1. SUMMARY TAB: Full AI Workout Analysis Report */}
          {activeTab === 'summary' && (
            <PoseVideoReport
              result={result}
              sourceName={sourceLabel}
              exerciseLabel={exerciseLabel}
              issues={normalizedIssues}
              repRecords={repRecords}
              onJumpToSecond={jumpToSecond}
              onInspectRep={inspectRepFromSummary}
              onOpenErrorsTab={() => setActiveTab('snapshots')}
              compact={compact}
            />
          )}

          {/* 2. REPS TAB: Detailed Rep-by-Rep Evidence Inspector */}
          {activeTab === 'reps' && result.type !== 'plank' && (
            <div id="video-rep-review" className="space-y-3">
              <div className="flex items-center gap-1.5 flex-wrap">
                {[
                  { id: 'all', label: `All (${repRecords.length})` },
                  { id: 'clean', label: `Clean (${repRecords.filter((r) => r.status === 'clean').length})` },
                  { id: 'imperfect', label: `Imperfect (${repRecords.filter((r) => r.status === 'imperfect').length})` },
                  { id: 'incomplete', label: `Partial (${repRecords.filter((r) => r.status === 'incomplete').length})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setRepFilter(f.id);
                      setSelectedRepIdx(0);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                      repFilter === f.id ? 'bg-[#FF6A1A] text-white' : 'glass-btn text-white/75'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {filteredReps.length === 0 ? (
                <p className="text-[11px] text-white/60">No repetitions match this filter.</p>
              ) : (
                <div className={`grid grid-cols-1 ${compact ? '' : 'lg:grid-cols-[290px_minmax(0,1fr)]'} gap-3 items-start`}>
                  {/* Rep List */}
                  <div className={`grid grid-cols-2 ${compact ? '' : 'sm:grid-cols-3 lg:grid-cols-1'} gap-1.5 max-h-[380px] overflow-y-auto no-scrollbar pr-0.5`}>
                    {filteredReps.map((rep, idx) => {
                      const isSel =
                        idx === selectedRepIdx || (selectedRepIdx >= filteredReps.length && idx === 0);
                      const statusBadgeCls =
                        rep.status === 'clean'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : rep.status === 'incomplete'
                          ? 'bg-white/10 text-white/65'
                          : 'bg-[#FF6A1A]/20 text-[#FF6A1A]';
                      return (
                        <button
                          key={`${rep.rep_index}-${rep.end_timestamp}-${idx}`}
                          type="button"
                          onClick={() => setSelectedRepIdx(idx)}
                          className={`p-2.5 rounded-2xl border text-left transition-all ${
                            isSel
                              ? 'bg-[#FF6A1A]/18 border-[#FF6A1A] text-white'
                              : 'bg-[#0B1622]/75 border-white/12 text-white/85 hover:border-white/30'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-extrabold">
                              {rep.status === 'incomplete' ? 'Partial' : `Rep #${rep.rep_index}`} ({rep.side})
                            </span>
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase ${statusBadgeCls}`}>
                              {rep.status === 'incomplete' ? 'Partial' : rep.status}
                            </span>
                          </div>
                          <div className="text-[9.5px] text-white/65 tabular-nums mt-1 flex items-center justify-between">
                            <span>
                              {formatTimestampMMSS(rep.start_timestamp)} → {formatTimestampMMSS(rep.end_timestamp)}
                            </span>
                            <span>{rep.completed ? `${rep.quality_score}/100` : 'No score'}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Large Detailed Selected Rep View */}
                  {activeRep && (
                    <div className="rounded-[20px] bg-[#0B1622]/85 border border-white/14 p-3.5 space-y-3">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-[14px] font-extrabold text-white">
                              {activeRep.status === 'incomplete'
                                ? `Partial Attempt (${activeRep.side})`
                                : `Repetition #${activeRep.rep_index} (${activeRep.side})`}
                            </h4>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase ${
                                activeRep.status === 'clean'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : activeRep.status === 'incomplete'
                                  ? 'bg-white/10 text-white/70'
                                  : 'bg-[#FF6A1A]/20 text-[#FF6A1A]'
                              }`}
                            >
                              {activeRep.status === 'incomplete' ? 'Partial' : activeRep.status}
                            </span>
                          </div>
                          <p className="text-[10.5px] text-white/65 tabular-nums mt-0.5">
                            Window: {formatTimestampMMSS(activeRep.start_timestamp)} –{' '}
                            {formatTimestampMMSS(activeRep.end_timestamp)} ({activeRep.duration_sec}s) • Quality{' '}
                            {activeRep.completed ? `${activeRep.quality_score}/100` : 'N/A'} • Landmark Conf.{' '}
                            {Math.round((activeRep.confidence || 0) * 100)}%
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => jumpToSecond(activeRep.start_timestamp)}
                          className="px-3 py-1.5 rounded-full bg-[#FF6A1A] text-[10.5px] font-extrabold text-white shadow flex-shrink-0"
                        >
                          Play Rep ›
                        </button>
                      </div>

                      {activeRep.snapshot && (
                        <img
                          src={resolveBackendUrl(activeRep.snapshot)}
                          alt={`Repetition ${activeRep.rep_index} posture snapshot`}
                          className="w-full max-h-[260px] object-contain rounded-xl bg-black/70 border border-white/10"
                        />
                      )}

                      {activeRep.measurements && Object.keys(activeRep.measurements).length > 0 && (
                        <div className={`grid grid-cols-2 ${compact ? '' : 'sm:grid-cols-4'} gap-1.5`}>
                          {Object.entries(activeRep.measurements)
                            .filter(([, v]) => v !== null && v !== undefined)
                            .map(([k, v]) => (
                              <div
                                key={k}
                                className="rounded-xl bg-white/6 border border-white/10 px-2.5 py-1.5"
                              >
                                <p className="text-[8.5px] uppercase text-white/50 font-semibold">
                                  {k.replace(/_/g, ' ')}
                                </p>
                                <p className="text-[11.5px] font-extrabold text-white tabular-nums">
                                  {String(v)}
                                </p>
                              </div>
                            ))}
                        </div>
                      )}

                      {activeRep.errors && activeRep.errors.length > 0 ? (
                        <div className="space-y-1.5">
                          {activeRep.errors.map((err, eIdx) => (
                            <div
                              key={`${err.code}-${eIdx}`}
                              className="rounded-xl bg-[#FF6A1A]/12 border border-[#FF6A1A]/40 p-2.5 space-y-1 text-[10.5px]"
                            >
                              <p className="font-extrabold text-[#FF6A1A]">⚠ {err.title || err.label}</p>
                              {err.measured_label && (
                                <p className="text-white/85 tabular-nums">
                                  {err.measured_label}: <strong>{err.measured_value}</strong>{' '}
                                  <span className="text-white/55">(expected {err.expected_range})</span>
                                </p>
                              )}
                              {err.correction && (
                                <p className="text-emerald-200">Fix: {err.correction}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : activeRep.completed ? (
                        <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-2.5 text-[10.5px] text-emerald-300 font-semibold">
                          ✓ Clean repetition — all measured joints remained within expected ranges.
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 3. ERRORS TAB: Spacious Issue Cards Gallery */}
          {activeTab === 'snapshots' && (
            <div id="video-snapshots-row" className="space-y-3">
              {normalizedIssues.length === 0 ? (
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/30 p-4 text-[11.5px] text-emerald-300 font-semibold">
                  ✓ Clean form! No error frames were captured during this video.
                </div>
              ) : (
                <div className={`grid grid-cols-1 ${compact ? '' : 'md:grid-cols-2'} gap-3`}>
                  {normalizedIssues.map((issue) => (
                    <IssueCard
                      key={issue.id}
                      issue={issue}
                      onJumpToSecond={jumpToSecond}
                      compact={compact}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 4. VIDEO TAB: Annotated Playback + Timestamp Jump Chips */}
          {activeTab === 'video' && result.video_url && (
            <div className="space-y-2.5">
              <div className="rounded-2xl overflow-hidden bg-black border border-white/15">
                <video
                  ref={videoPlayerRef}
                  controls
                  playsInline
                  src={resolveBackendUrl(result.video_url)}
                  className="w-full max-h-[460px] aspect-video object-contain"
                />
              </div>

              {(normalizedIssues.length > 0 || repRecords.length > 0) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold text-white/60 mr-1">Jump to:</span>
                  {normalizedIssues.map((iss) => (
                    <button
                      key={`jump-${iss.id}`}
                      type="button"
                      onClick={() => jumpToSecond(iss.timestampSec)}
                      className="px-2.5 py-1 rounded-full bg-[#FF6A1A]/15 border border-[#FF6A1A]/45 text-[9.5px] font-bold text-[#FF6A1A]"
                    >
                      ⚠ {iss.timestampLabel} {iss.title}
                    </button>
                  ))}
                  {repRecords.slice(0, 10).map((rep, idx) => (
                    <button
                      key={`jump-rep-${rep.rep_index}-${idx}`}
                      type="button"
                      onClick={() => jumpToSecond(rep.start_timestamp)}
                      className="px-2.5 py-1 rounded-full glass-btn text-[9.5px] font-semibold text-white/85"
                    >
                      {rep.status === 'incomplete' ? 'Partial' : `Rep #${rep.rep_index}`} ({formatTimestampMMSS(rep.start_timestamp)})
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
