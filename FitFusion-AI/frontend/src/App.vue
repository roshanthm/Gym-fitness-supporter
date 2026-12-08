<script setup>
import { onMounted, ref } from "vue";
import axios from "axios";

import LiveWorkoutTab from "./components/LiveWorkoutTab.vue";
import VideoUploadTab from "./components/VideoUploadTab.vue";
import StatsDashboardTab from "./components/StatsDashboardTab.vue";
import ExercisesLibraryTab from "./components/ExercisesLibraryTab.vue";

const activeTab = ref("live");
const exercises = ref([]);
const dashboard = ref({
  today: { exercises: {}, total_reps: 0 },
  week: { exercises: {}, total_reps: 0, days_worked_out: 0, weekdays: [] },
  month: { exercises: {}, total_reps: 0, days_worked_out: 0 },
  goals: { daily: {}, weekly: { total_workouts: 5 } },
  recent_sessions: [],
});
const toast = ref("");

const loadAll = async () => {
  const [exRes, stRes] = await Promise.all([
    axios.get("/api/exercises"),
    axios.get("/api/stats"),
  ]);
  exercises.value = exRes.data.exercises || [];
  dashboard.value = stRes.data;
};

const showToast = (msg) => {
  toast.value = msg;
  setTimeout(() => {
    toast.value = "";
  }, 3500);
};

const handleWorkoutSaved = async (saved) => {
  await loadAll();
  showToast(
    `Saved +${saved.added} ${saved.exercise.replace("_", " ")} reps (${saved.goal_percentage}% of daily goal)!`
  );
};

onMounted(loadAll);
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <div class="logo-badge">FF</div>
        <div>
          <h1>FitFusion AI</h1>
          <p>Hybrid Pose Form Coach · RTMPose ONNX + MediaPipe ML</p>
        </div>
      </div>

      <nav class="nav-tabs">
        <button :class="{ active: activeTab === 'live' }" @click="activeTab = 'live'">
          Live Workout
        </button>
        <button :class="{ active: activeTab === 'upload' }" @click="activeTab = 'upload'">
          Video Analysis
        </button>
        <button :class="{ active: activeTab === 'stats' }" @click="activeTab = 'stats'">
          Stats & Goals
        </button>
        <button :class="{ active: activeTab === 'library' }" @click="activeTab = 'library'">
          Exercises ({{ exercises.length }})
        </button>
      </nav>

      <div class="today-pill">
        Today: <strong>{{ dashboard.today?.total_reps || 0 }}</strong> reps
      </div>
    </header>

    <div v-if="toast" class="toast">{{ toast }}</div>

    <main class="content">
      <LiveWorkoutTab
        v-if="activeTab === 'live'"
        :exercises="exercises"
        @workout-saved="handleWorkoutSaved"
      />
      <VideoUploadTab
        v-else-if="activeTab === 'upload'"
        :exercises="exercises"
        @workout-saved="handleWorkoutSaved"
      />
      <StatsDashboardTab
        v-else-if="activeTab === 'stats'"
        :dashboard="dashboard"
        :exercises="exercises"
        @refresh-stats="loadAll"
      />
      <ExercisesLibraryTab
        v-else
        :exercises="exercises"
        @exercises-updated="loadAll"
      />
    </main>
  </div>
</template>

<style scoped>
.app-shell {
  max-width: 1320px;
  margin: 0 auto;
  padding: 1rem 1.25rem 2.5rem;
}
.topbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 0.75rem 1.1rem;
  margin-bottom: 1rem;
}
.brand {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}
.logo-badge {
  width: 42px;
  height: 42px;
  border-radius: 11px;
  background: linear-gradient(135deg, var(--accent), #22c55e);
  color: #051410;
  font-weight: 900;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.05rem;
}
.brand h1 {
  margin: 0;
  font-size: 1.15rem;
}
.brand p {
  margin: 0;
  font-size: 0.76rem;
  color: var(--muted);
}
.nav-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}
.nav-tabs button {
  background: transparent;
  color: var(--muted);
  border: 1px solid transparent;
  border-radius: 9px;
  padding: 0.52rem 0.9rem;
  font-weight: 700;
  cursor: pointer;
}
.nav-tabs button.active {
  background: rgba(56, 214, 178, 0.14);
  color: var(--accent);
  border-color: rgba(56, 214, 178, 0.35);
}
.today-pill {
  background: var(--surface-2);
  border: 1px solid var(--border);
  padding: 0.45rem 0.85rem;
  border-radius: 999px;
  font-size: 0.85rem;
}
.today-pill strong {
  color: var(--accent);
}
.toast {
  background: rgba(56, 214, 178, 0.16);
  border: 1px solid var(--accent);
  color: var(--accent);
  padding: 0.7rem 1rem;
  border-radius: 10px;
  font-weight: 700;
  margin-bottom: 1rem;
}
</style>
