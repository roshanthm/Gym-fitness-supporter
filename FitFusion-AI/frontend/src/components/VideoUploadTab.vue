<script setup>
import { computed, ref } from "vue";
import axios from "axios";

const props = defineProps({
  exercises: { type: Array, required: true },
});
const emit = defineEmits(["workout-saved"]);

const selectedFile = ref(null);
const selectedExercise = ref("squat");
const engineMode = ref("auto");
const isProcessing = ref(false);
const errorMsg = ref("");
const result = ref(null);
const activeSubTab = ref("summary");
const videoRef = ref(null);
const savingReps = ref(false);

const demoButtons = [
  { label: "Squat Demo", demo: "squat_demo.mp4", type: "squat" },
  { label: "Bicep Curl Demo", demo: "bc_demo.mp4", type: "bicep_curl" },
  { label: "Plank Demo", demo: "plank_demo.mp4", type: "plank" },
  { label: "Lunge Demo", demo: "lunge_demo.mp4", type: "lunge" },
];

const errorSummary = computed(() => {
  if (!result.value?.details) return {};
  const map = {};
  for (const d of result.value.details) {
    map[d.stage] = (map[d.stage] || 0) + 1;
  }
  return map;
});

const onFileChange = (e) => {
  const f = e.target.files?.[0];
  if (f) selectedFile.value = f;
};

const analyzeUploaded = async () => {
  if (!selectedFile.value) {
    errorMsg.value = "Choose a video file first, or click one of the Sample Demo buttons.";
    return;
  }
  errorMsg.value = "";
  result.value = null;
  isProcessing.value = true;
  try {
    const fd = new FormData();
    fd.append("file", selectedFile.value);
    const { data } = await axios.post(
      `/api/video/upload?type=${selectedExercise.value}&engine=${engineMode.value}`,
      fd
    );
    result.value = data;
    activeSubTab.value = "summary";
  } catch (e) {
    errorMsg.value = e.response?.data?.detail || e.message;
  } finally {
    isProcessing.value = false;
  }
};

const runDemo = async (demoItem) => {
  selectedExercise.value = demoItem.type;
  errorMsg.value = "";
  result.value = null;
  isProcessing.value = true;
  try {
    const { data } = await axios.post(
      `/api/video/analyze-demo?demo_name=${demoItem.demo}&type=${demoItem.type}&engine=${engineMode.value}`
    );
    result.value = data;
    activeSubTab.value = "summary";
  } catch (e) {
    errorMsg.value = e.response?.data?.detail || e.message;
  } finally {
    isProcessing.value = false;
  }
};

const jumpToSecond = (sec) => {
  activeSubTab.value = "video";
  setTimeout(() => {
    if (videoRef.value) {
      videoRef.value.currentTime = sec;
      videoRef.value.play().catch(() => {});
    }
  }, 100);
};

const saveAnalyzedReps = async () => {
  if (!result.value || (result.value.total_reps || 0) <= 0) return;
  savingReps.value = true;
  try {
    const { data } = await axios.post("/api/stats/record", {
      exercise: result.value.type,
      count: result.value.total_reps,
      errors: result.value.details?.length || 0,
      source: "video_upload",
    });
    emit("workout-saved", data);
  } finally {
    savingReps.value = false;
  }
};
</script>

<template>
  <div class="upload-layout">
    <div class="card top-grid">
      <div class="upload-box">
        <h3>Upload Workout Video</h3>
        <p class="sub">Runs full pose estimation, rep counting, form error snapshots, and annotated H.264 playback.</p>

        <label class="drop-area">
          <input type="file" accept="video/*" @change="onFileChange" />
          <span v-if="selectedFile">Selected: <strong>{{ selectedFile.name }}</strong></span>
          <span v-else>Click to choose an MP4/MOV/AVI video</span>
        </label>

        <div class="demo-row">
          <span class="demo-label">1-Click Sample Demos:</span>
          <button
            v-for="d in demoButtons"
            :key="d.demo"
            class="btn btn-secondary demo-btn"
            :disabled="isProcessing"
            @click="runDemo(d)"
          >
            {{ d.label }}
          </button>
        </div>
      </div>

      <div class="config-box">
        <label class="field">
          <span>Exercise</span>
          <select v-model="selectedExercise" class="select-input">
            <option v-for="ex in exercises" :key="ex.id" :value="ex.id">
              {{ ex.name }} {{ ex.has_form_correction ? "(Form Coach)" : "(RTMPose)" }}
            </option>
          </select>
        </label>

        <label class="field">
          <span>Detection Engine</span>
          <select v-model="engineMode" class="select-input">
            <option value="auto">Auto (Best Available)</option>
            <option value="hybrid">MediaPipe Form Coach</option>
            <option value="rtmpose">RTMPose Fast</option>
          </select>
        </label>

        <button class="btn btn-primary" :disabled="isProcessing" @click="analyzeUploaded">
          {{ isProcessing ? "Analyzing Video..." : "Analyze Video" }}
        </button>
      </div>
    </div>

    <div v-if="errorMsg" class="card err-box">{{ errorMsg }}</div>

    <div v-if="isProcessing" class="card loading-card">
      Processing frames and detecting posture errors... Please wait.
    </div>

    <div v-if="result" class="card result-card">
      <div class="result-head">
        <div class="subtabs">
          <button :class="{ active: activeSubTab === 'summary' }" @click="activeSubTab = 'summary'">
            Summary
          </button>
          <button :class="{ active: activeSubTab === 'details' }" @click="activeSubTab = 'details'">
            Error Snapshots ({{ result.details.length }})
          </button>
          <button :class="{ active: activeSubTab === 'video' }" @click="activeSubTab = 'video'">
            Annotated Video
          </button>
        </div>

        <button
          v-if="result.total_reps > 0"
          class="btn btn-primary"
          :disabled="savingReps"
          @click="saveAnalyzedReps"
        >
          {{ savingReps ? "Saving..." : `Save ${result.total_reps} Reps to History` }}
        </button>
      </div>

      <div v-if="activeSubTab === 'summary'" class="summary-grid">
        <div class="stat-tile">
          <span class="lbl">Form Score</span>
          <span class="val accent">{{ result.form_score }}%</span>
        </div>
        <div class="stat-tile">
          <span class="lbl">Reps Detected</span>
          <span class="val">
            <template v-if="result.type === 'bicep_curl' && result.counter">
              L {{ result.counter.left_counter }} / R {{ result.counter.right_counter }}
            </template>
            <template v-else>{{ result.total_reps }}</template>
          </span>
        </div>
        <div class="stat-tile">
          <span class="lbl">Duration</span>
          <span class="val">{{ result.duration_sec }}s</span>
        </div>
        <div class="stat-tile">
          <span class="lbl">Engine Used</span>
          <span class="val small">{{ result.engine_used.toUpperCase() }}</span>
        </div>

        <div class="summary-errors">
          <h4>Detected Form Issues</h4>
          <ul v-if="Object.keys(errorSummary).length">
            <li v-for="(cnt, stage) in errorSummary" :key="stage">
              <span>{{ stage }}</span>
              <strong>{{ cnt }}x</strong>
            </li>
          </ul>
          <p v-else class="ok-msg">Great job — zero form errors flagged!</p>
        </div>
      </div>

      <div v-if="activeSubTab === 'details'" class="snapshots-grid">
        <div v-for="(err, idx) in result.details" :key="idx" class="snap-card">
          <div class="snap-head">
            <strong>#{{ idx + 1 }} {{ err.stage }}</strong>
            <button class="ts-link" @click="jumpToSecond(err.timestamp)">Jump to {{ err.timestamp }}s</button>
          </div>
          <img v-if="err.frame" :src="err.frame" alt="Form Error Frame" />
        </div>
        <p v-if="!result.details.length" class="ok-msg">No form error snapshots for this video.</p>
      </div>

      <div v-if="activeSubTab === 'video'" class="video-player-wrap">
        <video ref="videoRef" controls autoplay muted playsinline :src="result.video_url"></video>
      </div>
    </div>
  </div>
</template>

<style scoped>
.upload-layout {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.top-grid {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 1.25rem;
}
@media (max-width: 850px) {
  .top-grid {
    grid-template-columns: 1fr;
  }
}
h3 {
  margin: 0;
}
.sub {
  color: var(--muted);
  font-size: 0.86rem;
  margin: 0.3rem 0 0.85rem;
}
.drop-area {
  display: block;
  border: 2px dashed var(--border);
  border-radius: 12px;
  padding: 1.4rem;
  text-align: center;
  cursor: pointer;
  background: var(--surface-2);
}
.drop-area input {
  display: none;
}
.demo-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0.85rem;
}
.demo-label {
  font-size: 0.82rem;
  color: var(--muted);
  font-weight: 600;
}
.demo-btn {
  padding: 0.42rem 0.75rem;
  font-size: 0.8rem;
}
.config-box {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 0.85rem;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-size: 0.84rem;
  color: var(--muted);
  font-weight: 600;
}
.select-input {
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 0.6rem 0.75rem;
}
.err-box {
  color: #fca5a5;
  border-color: rgba(239, 68, 68, 0.5);
  background: rgba(239, 68, 68, 0.1);
}
.loading-card {
  text-align: center;
  color: var(--accent);
  font-weight: 600;
  padding: 2rem;
}
.result-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 1rem;
}
.subtabs {
  display: flex;
  gap: 0.5rem;
}
.subtabs button {
  background: var(--surface-2);
  color: var(--muted);
  border: 1px solid var(--border);
  padding: 0.5rem 0.9rem;
  border-radius: 8px;
  font-weight: 700;
  cursor: pointer;
}
.subtabs button.active {
  background: var(--accent);
  color: #051410;
  border-color: var(--accent);
}
.summary-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.85rem;
}
@media (max-width: 750px) {
  .summary-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}
.stat-tile {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 0.9rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.lbl {
  font-size: 0.75rem;
  text-transform: uppercase;
  color: var(--muted);
  font-weight: 700;
}
.val {
  font-size: 1.55rem;
  font-weight: 800;
}
.val.small {
  font-size: 1.05rem;
}
.val.accent {
  color: var(--accent);
}
.summary-errors {
  grid-column: 1 / -1;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 0.95rem;
}
.summary-errors h4 {
  margin: 0 0 0.6rem;
}
.summary-errors ul {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
}
.summary-errors li {
  background: rgba(239, 68, 68, 0.14);
  border: 1px solid rgba(239, 68, 68, 0.3);
  color: #fca5a5;
  padding: 0.4rem 0.8rem;
  border-radius: 8px;
  display: flex;
  gap: 0.5rem;
}
.ok-msg {
  color: #86efac;
  margin: 0;
}
.snapshots-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 0.9rem;
}
.snap-card {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 0.75rem;
}
.snap-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.5rem;
  font-size: 0.86rem;
}
.snap-card img {
  width: 100%;
  border-radius: 8px;
}
.ts-link {
  background: none;
  border: none;
  color: var(--accent);
  font-weight: 700;
  cursor: pointer;
}
.video-player-wrap video {
  width: 100%;
  max-height: 540px;
  border-radius: 10px;
  background: #000;
}
</style>
