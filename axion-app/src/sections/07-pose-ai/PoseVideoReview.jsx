import { useMemo, useRef, useState } from 'react';
import { useAxion } from '../../context/AxionContext';
import { DEMO_VIDEOS } from '../../data/poseExercises';
import { poseApi, resolveBackendUrl } from '../../services/api';

export default function PoseVideoReview({ selectedId, engineMode, currentExercise }) {
  const { showToast, playPoseAudioFile, prependAnalyticsSession } = useAxion();
  const [selectedFile, setSelectedFile] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState(null);
  const [activeTab, setActiveTab] = useState('summary');
  const [savingReps, setSavingReps] = useState(false);

  const videoPlayerRef = useRef(null);

  const errorSummary = useMemo(() => {
    if (!result?.details) return [];
    const counts = {};
    for (const d of result.details) {
      const key = d.stage || 'Form issue';
      counts[key] = (counts[key] || 0) + 1;
    }
    return Object.entries(counts);
  }, [result]);

  async function analyzeFile(file) {
    if (!file) return;
    if (currentExercise && currentExercise.supported === false) {
      setErrorMsg('Selected exercise configuration is invalid.');
      return;
    }
    setSelectedFile(file);
    setErrorMsg('');
    setResult(null);
    setIsProcessing(true);

    try {
      const data = await poseApi.uploadVideo({
        type: selectedId,
        engine: engineMode,
        file,
      });
      setResult(data);
      setActiveTab('summary');
      showToast(`Analyzed ${file.name} (${data.total_reps} reps)`);
    } catch (err) {
      setErrorMsg(err.message || 'Video analysis failed.');
    } finally {
      setIsProcessing(false);
    }
  }

  async function runDemo(demoItem) {
    setErrorMsg('');
    setResult(null);
    setIsProcessing(true);
    try {
      const data = await poseApi.analyzeDemo({
        demoName: demoItem.demo,
        type: demoItem.type,
        engine: engineMode,
      });
      setResult(data);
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
        vid.currentTime = Number(sec) || 0;
        vid.play().catch(() => {});
      }
    }, 80);
  }

  async function saveAnalyzedReps() {
    if (!result || Number(result.total_reps || 0) <= 0) return;
    setSavingReps(true);
    setErrorMsg('');
    try {
      const count = Number(result.total_reps);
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
        subtitle: `${count} reps • ${result.form_score}% Form (${errors} issues)`,
        targetScreen: 7,
      });
      showToast(`Saved ${count} analyzed reps to History!`);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to record analyzed workout.');
    } finally {
      setSavingReps(false);
    }
  }

  function handleFileInputChange(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    analyzeFile(file);
    e.target.value = '';
  }

  const isUnsupported = currentExercise && currentExercise.supported === false;

  return (
    <div className="glass-subcard rounded-[22px] p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-bold text-white">Video Upload &amp; Form Review</span>
        <span id="video-review-status" className="text-[9.5px] font-semibold text-[#FF6A1A]">
          {isProcessing ? 'Analyzing...' : 'Real Backend'}
        </span>
      </div>

      {/* Upload Input */}
      <label className="block py-1.5 px-2.5 rounded-xl bg-white/8 border border-dashed border-white/25 text-[10px] font-semibold text-white/85 text-center cursor-pointer hover:border-[#FF6A1A]">
        {selectedFile ? `📁 ${selectedFile.name}` : '📁 Upload MP4 / MOV / AVI for AI Analysis'}
        <input
          id="pose-video-input"
          type="file"
          accept="video/*"
          disabled={isProcessing || isUnsupported}
          onChange={handleFileInputChange}
          className="hidden"
        />
      </label>

      {/* 1-Click Backend Demo Video Buttons */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
        {DEMO_VIDEOS.map((d) => (
          <button
            key={d.demo}
            type="button"
            disabled={isProcessing}
            onClick={() => runDemo(d)}
            className="px-2.5 py-1 rounded-full bg-[#FF6A1A]/15 border border-[#FF6A1A]/45 text-[9.5px] font-bold text-[#FF6A1A] whitespace-nowrap disabled:opacity-45"
          >
            Demo: {d.label.replace(' Demo', '')}
          </button>
        ))}
      </div>

      {/* Real Processing State */}
      {isProcessing && (
        <div
          id="video-processing-box"
          className="bg-[#0B1622]/75 rounded-xl p-2.5 border border-[#FF6A1A]/40 flex items-center gap-2 text-[10px] text-white"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-[#FF6A1A] animate-ping flex-shrink-0" />
          <span>Running pose estimation &amp; H.264 encoding on server...</span>
        </div>
      )}

      {/* Real Error Message */}
      {errorMsg && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/45 px-2.5 py-1.5 text-[10px] font-semibold text-rose-200">
          ⚠ {errorMsg}
        </div>
      )}

      {/* Real Video Analysis Results */}
      {result && (
        <div id="video-review-results" className="space-y-2">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setActiveTab('summary')}
                className={`px-2 py-1 rounded-full text-[9.5px] font-bold ${
                  activeTab === 'summary' ? 'bg-[#FF6A1A] text-white' : 'glass-btn text-white/75'
                }`}
              >
                Summary
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('snapshots')}
                className={`px-2 py-1 rounded-full text-[9.5px] font-bold ${
                  activeTab === 'snapshots' ? 'bg-[#FF6A1A] text-white' : 'glass-btn text-white/75'
                }`}
              >
                Errors ({result.details?.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('video')}
                className={`px-2 py-1 rounded-full text-[9.5px] font-bold ${
                  activeTab === 'video' ? 'bg-[#FF6A1A] text-white' : 'glass-btn text-white/75'
                }`}
              >
                Video
              </button>
            </div>

            {Number(result.total_reps) > 0 && (
              <button
                type="button"
                disabled={savingReps}
                onClick={saveAnalyzedReps}
                className="px-2.5 py-1 rounded-full orange-glow-btn text-[9.5px] font-extrabold text-white disabled:opacity-50"
              >
                {savingReps ? 'Saving...' : `Save ${result.total_reps} ✓`}
              </button>
            )}
          </div>

          {activeTab === 'summary' && (
            <div className="space-y-1.5">
              <div className="grid grid-cols-3 gap-1 text-center bg-[#0B1622]/65 rounded-xl p-1.5">
                <div>
                  <p id="vid-form-score" className="text-xs font-extrabold text-[#FF6A1A]">
                    {result.form_score}%
                  </p>
                  <p className="text-[9px] text-white/60">Form Score</p>
                </div>
                <div>
                  <p id="vid-reps-count" className="text-xs font-extrabold text-white">
                    {result.type === 'bicep_curl' && result.counter
                      ? `L${result.counter.left_counter}/R${result.counter.right_counter}`
                      : result.total_reps}
                  </p>
                  <p className="text-[9px] text-white/60">Reps</p>
                </div>
                <div>
                  <p id="vid-duration" className="text-xs font-extrabold text-white">
                    {result.duration_sec}s
                  </p>
                  <p className="text-[9px] text-white/60">
                    {(result.engine_used || 'ai').toUpperCase()}
                  </p>
                </div>
              </div>

              {errorSummary.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {errorSummary.map(([stage, cnt]) => (
                    <span
                      key={stage}
                      className="px-2 py-0.5 rounded-full bg-[#FF6A1A]/15 border border-[#FF6A1A]/40 text-[9.5px] font-semibold text-[#FF6A1A]"
                    >
                      {stage}: {cnt}×
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'snapshots' && (
            <div id="video-snapshots-row" className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {!result.details || result.details.length === 0 ? (
                <p className="text-[10px] text-emerald-300 font-semibold">
                  ✓ Clean form! No error frames captured.
                </p>
              ) : (
                result.details.map((d, idx) => (
                  <button
                    key={`${d.stage}-${d.timestamp}-${idx}`}
                    type="button"
                    onClick={() => jumpToSecond(d.timestamp)}
                    className="w-[104px] rounded-xl bg-[#0B1622]/80 border border-[#FF6A1A]/45 overflow-hidden text-left flex-shrink-0 hover:border-[#FF6A1A]"
                  >
                    {d.frame && (
                      <img
                        src={resolveBackendUrl(d.frame)}
                        alt={d.stage || 'Error frame'}
                        className="w-full h-[64px] object-cover"
                      />
                    )}
                    <div className="p-1.5">
                      <p className="text-[9.5px] font-bold text-[#FF6A1A] truncate">
                        {d.stage || 'Form error'}
                      </p>
                      <p className="text-[9px] text-white/65 tabular-nums">{d.timestamp}s • Jump ›</p>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}

          {activeTab === 'video' && result.video_url && (
            <div className="rounded-xl overflow-hidden bg-black border border-white/15">
              <video
                ref={videoPlayerRef}
                controls
                playsInline
                src={resolveBackendUrl(result.video_url)}
                className="w-full aspect-video object-contain"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
