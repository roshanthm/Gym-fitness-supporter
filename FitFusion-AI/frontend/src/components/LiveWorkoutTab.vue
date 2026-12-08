<script setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
import axios from "axios";

const props = defineProps({
  exercises: { type: Array, required: true },
});
const emit = defineEmits(["workout-saved"]);

const selectedId = ref("squat");
const engineMode = ref("auto");
const cameraMode = ref("auto");
const audioEnabled = ref(true);
const voiceCoachEnabled = ref(true);

const activeMode = ref(null); // "browser" | "local" | null
const isRunning = ref(false);
const statusText = ref("Select any exercise and click Start Camera.");
const errorBanner = ref("");
const savingSet = ref(false);

const videoEl = ref(null);
const canvasEl = ref(null);
const annotatedFrame = ref("");
const localStreamUrl = ref("");

const stats = ref({
  engine: "hybrid",
  pose_detected: false,
  has_error: false,
  counter: 0,
  total_reps: 0,
  stage: null,
  errors: [],
  total_errors: 0,
});

const sessionId = `ff_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
let mediaStream = null;
let loopActive = false;
let pollTimer = null;
let lastSpokenError = "";
let lastSpeakAt = 0;

const currentExercise = computed(() =>
  props.exercises.find((e) => e.id === selectedId.value) || { id: selectedId.value, name: selectedId.value }
);

const repDisplay = computed(() => {
  if (selectedId.value === "bicep_curl" && stats.value.counter && typeof stats.value.counter === "object") {
    return `L ${stats.value.counter.left_counter ?? 0} · R ${stats.value.counter.right_counter ?? 0}`;
  }
  if (selectedId.value === "plank") {
    return (stats.value.stage || "READY").toString().toUpperCase();
  }
  return stats.value.total_reps ?? 0;
});

const playAudio = (file) => {
  if (!audioEnabled.value) return;
  try {
    const audio = new Audio(`/static/audio/${file}`);
    audio.volume = 0.75;
    audio.play().catch(() => {});
  } catch {}
};

const speakCue = (text) => {
  if (!voiceCoachEnabled.value || !window.speechSynthesis) return;
  const now = Date.now();
  if (text === lastSpokenError && now - lastSpeakAt < 4000) return;
  if (now - lastSpeakAt < 2500) return;
  lastSpokenError = text;
  lastSpeakAt = now;
  try {
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.rate = 1.05;
    window.speechSynthesis.speak(utt);
  } catch {}
};

watch(
  () => stats.value.total_reps,
  (newVal, oldVal) => {
    if (isRunning.value && newVal > oldVal) {
      if (newVal > 0 && newVal % 10 === 0) {
        playAudio("milestone.mp3");
      } else {
        playAudio("count.mp3");
      }
    }
  }
);

watch(
  () => stats.value.errors,
  (errs) => {
    if (isRunning.value && stats.value.has_error && errs && errs.length > 0) {
      speakCue(`Fix ${errs[0].stage}`);
    }
  }
);

const stopCamera = async () => {
  isRunning.value = false;
  loopActive = false;

  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
  if (videoEl.value) {
    videoEl.value.srcObject = null;
  }
  if (activeMode.value === "local") {
    localStreamUrl.value = "";
    try {
      await axios.post("/api/realtime/stop-local-camera");
    } catch {}
  }
  activeMode.value = null;
  statusText.value = "Camera stopped.";
};

const startBrowserWebcam = async () => {
  mediaStream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });
  videoEl.value.srcObject = mediaStream;
  await videoEl.value.play();

  activeMode.value = "browser";
  isRunning.value = true;
  loopActive = true;
  statusText.value = "Browser webcam active.";

  const canvas = canvasEl.value;
  const ctx = canvas.getContext("2d");

  const tick = async () => {
    if (!loopActive || !videoEl.value) return;
    const w = videoEl.value.videoWidth || 640;
    const h = videoEl.value.videoHeight || 480;
    if (w > 0 && h > 0) {
      canvas.width = w;
      canvas.height = h;
      ctx.save();
      ctx.scale(-1, 1);
      ctx.drawImage(videoEl.value, -w, 0, w, h);
      ctx.restore();

      const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.78));
      if (blob && loopActive) {
        try {
          const fd = new FormData();
          fd.append("frame", blob, "frame.jpg");
          const { data } = await axios.post(
            `/api/realtime/frame?type=${selectedId.value}&session_id=${sessionId}&engine=${engineMode.value}`,
            fd
          );
          if (loopActive) {
            annotatedFrame.value = data.frame;
            stats.value = data;
          }
        } catch (err) {
          console.error(err);
        }
      }
    }
    if (loopActive) setTimeout(tick, 35);
  };
  tick();
};

const startLocalStream = () => {
  activeMode.value = "local";
  isRunning.value = true;
  annotatedFrame.value = "";
  localStreamUrl.value = `/api/realtime/local-camera?type=${selectedId.value}&session_id=${sessionId}&engine=${engineMode.value}&t=${Date.now()}`;
  statusText.value = "PC camera stream active.";

  pollTimer = setInterval(async () => {
    if (!isRunning.value) return;
    try {
      const { data } = await axios.get(
        `/api/realtime/status?type=${selectedId.value}&session_id=${sessionId}&engine=${engineMode.value}`
      );
      stats.value = data;
    } catch {}
  }, 400);
};

const startCamera = async () => {
  errorBanner.value = "";
  await stopCamera();
  statusText.value = "Starting camera...";

  if (cameraMode.value === "local") {
    startLocalStream();
    return;
  }

  if (navigator.mediaDevices?.getUserMedia) {
    try {
      await startBrowserWebcam();
      return;
    } catch (err) {
      if (cameraMode.value === "browser") {
        errorBanner.value = `Browser webcam unavailable (${err.message}). Try Auto or PC Camera Stream.`;
        statusText.value = "Camera error.";
        return;
      }
      startLocalStream();
      return;
    }
  }
  startLocalStream();
};

const selectExercise = async (id) => {
  if (selectedId.value === id) return;
  const wasRunning = isRunning.value;
  selectedId.value = id;
  if (wasRunning) {
    await startCamera();
  } else {
    stats.value = {
      engine: currentExercise.value.default_engine || "hybrid",
      pose_detected: false,
      has_error: false,
      counter: 0,
      total_reps: 0,
      stage: null,
      errors: [],
      total_errors: 0,
    };
  }
};

const resetSession = async () => {
  try {
    await axios.post(
      `/api/realtime/reset?type=${selectedId.value}&session_id=${sessionId}&engine=${engineMode.value}`
    );
    stats.value = {
      ...stats.value,
      counter: selectedId.value === "bicep_curl" ? { left_counter: 0, right_counter: 0 } : 0,
      total_reps: 0,
      errors: [],
      total_errors: 0,
      has_error: false,
    };
  } catch {}
};

const saveSet = async () => {
  const count = Number(stats.value.total_reps || 0);
  if (count <= 0) return;
  savingSet.value = true;
  try {
    const { data } = await axios.post("/api/stats/record", {
      exercise: selectedId.value,
      count,
      errors: stats.value.total_errors || 0,
      source: "realtime",
    });
    if (data.goal_reached) playAudio("succeed.mp3");
    emit("workout-saved", data);
    await resetSession();
  } finally {
    savingSet.value = false;
  }
};

onBeforeUnmount(() => {
  stopCamera();
});
</script>

<template>
  <div class="live-layout">
    <div class="card exercise-bar">
      <div class="bar-header">
        <div>
          <h3>Select Exercise ({{ exercises.length }} Supported)</h3>
          <p class="sub">{{ currentExercise.description }}</p>
        </div>
        <div class="toolbar">
          <select v-model="engineMode" class="select-input" :disabled="isRunning">
            <option value="auto">Auto Engine (Hybrid)</option>
            <option value="hybrid" :disabled="!currentExercise.has_form_correction">Form Coach (MediaPipe ML)</option>
            <option value="rtmpose" :disabled="!currentExercise.supports_rtmpose">RTMPose Fast (ONNX)</option>
          </select>

          <select v-model="cameraMode" class="select-input" :disabled="isRunning">
            <option value="auto">Auto Camera</option>
            <option value="browser">Browser Webcam</option>
            <option value="local">PC Camera Stream</option>
          </select>

          <button v-if="!isRunning" class="btn btn-primary" @click="startCamera">
            Start Camera
          </button>
          <button v-else class="btn btn-danger" @click="stopCamera">
            Stop Camera
          </button>
          <button class="btn btn-secondary" @click="resetSession">Reset</button>
        </div>
      </div>

      <div class="exercise-chips">
        <button
          v-for="ex in exercises"
          :key="ex.id"
          class="chip"
          :class="{ active: selectedId === ex.id }"
          @click="selectExercise(ex.id)"
        >
          <span>{{ ex.name }}</span>
          <span v-if="ex.has_form_correction" class="dot-form" title="ML Form Correction"></span>
        </button>
      </div>
    </div>

    <div v-if="errorBanner" class="card err-box">{{ errorBanner }}</div>

    <div class="main-grid">
      <div class="card video-panel">
        <video ref="videoEl" class="hidden" playsinline muted></video>
        <canvas ref="canvasEl" class="hidden"></canvas>

        <img
          v-if="activeMode === 'browser' && annotatedFrame"
          :src="annotatedFrame"
          class="live-img"
          alt="Live Workout Feed"
        />
        <img
          v-else-if="activeMode === 'local' && localStreamUrl"
          :src="localStreamUrl"
          class="live-img"
          alt="Live PC Camera Feed"
        />
        <div v-else class="empty-feed">
          <div class="cam-icon">CAM</div>
          <p>{{ statusText }}</p>
          <span class="hint">Exercises with a green dot include ML + geometric posture correction.</span>
        </div>
      </div>

      <div class="side-panel">
        <div class="card metric-card">
          <div class="metric-row">
            <div>
              <div class="label">Active Engine</div>
              <span class="pill" :class="stats.engine === 'hybrid' ? 'pill-form' : 'pill-rtm'">
                {{ stats.engine === 'hybrid' ? 'MediaPipe Form Coach' : 'RTMPose ONNX' }}
              </span>
            </div>
            <div>
              <div class="label">Form Status</div>
              <span class="pill" :class="stats.has_error ? 'pill-err' : 'pill-ok'">
                {{ stats.has_error ? 'Form Error' : (stats.pose_detected ? 'Good Form' : 'Standby') }}
              </span>
            </div>
          </div>

          <div class="rep-hero">
            <div class="label">{{ selectedId === 'plank' ? 'Posture State' : 'Live Reps' }}</div>
            <div class="rep-number">{{ repDisplay }}</div>
          </div>

          <button
            class="btn btn-primary full-btn"
            :disabled="(stats.total_reps || 0) <= 0 || savingSet"
            @click="saveSet"
          >
            {{ savingSet ? 'Saving...' : 'Save Workout Set to History' }}
          </button>

          <div class="toggles">
            <label class="toggle-item">
              <input type="checkbox" v-model="audioEnabled" />
              <span>Rep & Milestone Audio</span>
            </label>
            <label class="toggle-item">
              <input type="checkbox" v-model="voiceCoachEnabled" />
              <span>Voice Form Coaching</span>
            </label>
          </div>
        </div>

        <div class="card errors-card">
          <div class="errors-head">
            <h4>Live Form Feedback</h4>
            <span class="count-badge">{{ stats.total_errors || 0 }}</span>
          </div>
          <ul v-if="stats.errors && stats.errors.length" class="err-list">
            <li v-for="(err, idx) in stats.errors" :key="idx">
              <span class="err-name">{{ err.stage }}</span>
              <span class="err-ts">{{ err.timestamp }}s</span>
            </li>
          </ul>
          <p v-else class="no-errs">No posture errors detected in this set.</p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.live-layout {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.exercise-bar {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}
.bar-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
}
.bar-header h3 {
  margin: 0;
  font-size: 1.05rem;
}
.sub {
  margin: 0.2rem 0 0;
  color: var(--muted);
  font-size: 0.85rem;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
.select-input {
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 0.55rem 0.75rem;
  font-size: 0.86rem;
}
.exercise-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 0.42rem 0.85rem;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
}
.chip.active {
  background: var(--accent);
  color: #051410;
  border-color: var(--accent);
}
.dot-form {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #22c55e;
}
.chip.active .dot-form {
  background: #051410;
}
.err-box {
  border-color: rgba(239, 68, 68, 0.5);
  color: #fca5a5;
  background: rgba(239, 68, 68, 0.1);
}
.main-grid {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 1rem;
}
@media (max-width: 920px) {
  .main-grid {
    grid-template-columns: 1fr;
  }
}
.video-panel {
  padding: 0;
  overflow: hidden;
  min-height: 430px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #05080c;
}
.hidden {
  display: none;
}
.live-img {
  width: 100%;
  height: auto;
  display: block;
}
.empty-feed {
  text-align: center;
  padding: 2.5rem;
  color: var(--muted);
}
.cam-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 58px;
  height: 58px;
  border-radius: 14px;
  background: rgba(56, 214, 178, 0.14);
  color: var(--accent);
  font-weight: 800;
  margin-bottom: 0.8rem;
}
.hint {
  font-size: 0.8rem;
  opacity: 0.85;
}
.side-panel {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.metric-card {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.metric-row {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
}
.label {
  font-size: 0.72rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
  font-weight: 700;
  margin-bottom: 0.35rem;
}
.rep-hero {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 1rem;
  text-align: center;
}
.rep-number {
  font-size: 2.3rem;
  font-weight: 800;
  color: var(--accent);
}
.full-btn {
  width: 100%;
}
.toggles {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  font-size: 0.85rem;
  color: var(--muted);
}
.toggle-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
}
.errors-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.65rem;
}
.errors-head h4 {
  margin: 0;
  font-size: 0.95rem;
}
.count-badge {
  background: var(--surface-2);
  padding: 0.15rem 0.55rem;
  border-radius: 999px;
  font-size: 0.8rem;
  font-weight: 700;
}
.err-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}
.err-list li {
  display: flex;
  justify-content: space-between;
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.25);
  border-radius: 8px;
  padding: 0.45rem 0.7rem;
  font-size: 0.84rem;
}
.err-name {
  color: #fca5a5;
  font-weight: 600;
  text-transform: capitalize;
}
.err-ts {
  color: var(--muted);
}
.no-errs {
  margin: 0;
  color: var(--muted);
  font-size: 0.85rem;
}
</style>
