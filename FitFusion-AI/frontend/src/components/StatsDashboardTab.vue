<script setup>
import { computed, ref } from "vue";
import axios from "axios";

const props = defineProps({
  dashboard: { type: Object, required: true },
  exercises: { type: Array, required: true },
});
const emit = defineEmits(["refresh-stats"]);

const editExercise = ref("squat");
const editGoalVal = ref(30);
const weeklyGoalVal = ref(props.dashboard.goals?.weekly?.total_workouts || 5);
const saving = ref(false);

const maxWeekdayReps = computed(() => {
  const days = props.dashboard.week?.weekdays || [];
  return Math.max(10, ...days.map((d) => d.total_reps || 0));
});

const exerciseNameMap = computed(() => {
  const m = {};
  for (const ex of props.exercises) m[ex.id] = ex.name;
  return m;
});

const todayItems = computed(() => {
  const dailyGoals = props.dashboard.goals?.daily || {};
  const todayMap = props.dashboard.today?.exercises || {};
  const keys = Array.from(new Set([...Object.keys(todayMap), ...Object.keys(dailyGoals)]));
  return keys.map((k) => {
    const done = todayMap[k] || 0;
    const goal = dailyGoals[k] || 20;
    return {
      id: k,
      name: exerciseNameMap.value[k] || k.replace("_", " "),
      done,
      goal,
      pct: Math.min(100, Math.round((done / Math.max(1, goal)) * 100)),
    };
  });
});

const saveDailyGoal = async () => {
  saving.value = true;
  try {
    await axios.post("/api/stats/goal", {
      exercise: editExercise.value,
      count: Number(editGoalVal.value),
    });
    emit("refresh-stats");
  } finally {
    saving.value = false;
  }
};

const saveWeeklyGoal = async () => {
  saving.value = true;
  try {
    await axios.post("/api/stats/weekly-goal", {
      count: Number(weeklyGoalVal.value),
    });
    emit("refresh-stats");
  } finally {
    saving.value = false;
  }
};
</script>

<template>
  <div class="stats-layout">
    <div class="kpi-row">
      <div class="card kpi">
        <span class="lbl">Today's Reps</span>
        <span class="val accent">{{ dashboard.today?.total_reps || 0 }}</span>
      </div>
      <div class="card kpi">
        <span class="lbl">This Week Reps</span>
        <span class="val">{{ dashboard.week?.total_reps || 0 }}</span>
      </div>
      <div class="card kpi">
        <span class="lbl">Weekly Workout Days</span>
        <span class="val">
          {{ dashboard.week?.days_worked_out || 0 }} / {{ dashboard.goals?.weekly?.total_workouts || 5 }}
        </span>
      </div>
      <div class="card kpi">
        <span class="lbl">This Month Reps</span>
        <span class="val">{{ dashboard.month?.total_reps || 0 }}</span>
      </div>
    </div>

    <div class="two-col">
      <div class="card">
        <h3>Weekly Activity (Mon–Sun)</h3>
        <div class="week-bars">
          <div v-for="d in dashboard.week?.weekdays || []" :key="d.date" class="bar-col">
            <div class="bar-track">
              <div
                class="bar-fill"
                :style="{ height: `${Math.round(((d.total_reps || 0) / maxWeekdayReps) * 100)}%` }"
              ></div>
            </div>
            <span class="bar-num">{{ d.total_reps }}</span>
            <span class="bar-day">{{ d.day }}</span>
          </div>
        </div>
      </div>

      <div class="card goals-card">
        <h3>Goals & Targets</h3>
        <div class="goal-form">
          <label>Daily Exercise Goal</label>
          <div class="inline-row">
            <select v-model="editExercise" class="select-input">
              <option v-for="ex in exercises" :key="ex.id" :value="ex.id">{{ ex.name }}</option>
            </select>
            <input type="number" min="1" v-model="editGoalVal" class="num-input" />
            <button class="btn btn-primary" :disabled="saving" @click="saveDailyGoal">Update</button>
          </div>
        </div>

        <div class="goal-form">
          <label>Weekly Workout Days (1–7)</label>
          <div class="inline-row">
            <input type="number" min="1" max="7" v-model="weeklyGoalVal" class="num-input" />
            <button class="btn btn-secondary" :disabled="saving" @click="saveWeeklyGoal">Save Days</button>
          </div>
        </div>
      </div>
    </div>

    <div class="two-col">
      <div class="card">
        <h3>Today's Progress vs Goals</h3>
        <div class="progress-list">
          <div v-for="item in todayItems" :key="item.id" class="prog-item">
            <div class="prog-head">
              <span>{{ item.name }}</span>
              <span>{{ item.done }} / {{ item.goal }} ({{ item.pct }}%)</span>
            </div>
            <div class="prog-track">
              <div class="prog-fill" :style="{ width: `${item.pct}%` }"></div>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <h3>Recent Logged Sets</h3>
        <ul v-if="dashboard.recent_sessions?.length" class="session-list">
          <li v-for="(s, idx) in dashboard.recent_sessions" :key="idx">
            <div>
              <strong>{{ exerciseNameMap[s.exercise] || s.exercise }}</strong>
              <div class="ts">{{ s.timestamp }} · {{ s.source }}</div>
            </div>
            <div class="right-meta">
              <span class="pill pill-form">{{ s.count }} reps</span>
              <span v-if="s.errors" class="pill pill-err">{{ s.errors }} errs</span>
            </div>
          </li>
        </ul>
        <p v-else class="empty-txt">No workout sets logged yet. Save a set from Live Workout or Video Analysis!</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.stats-layout {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.kpi-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.9rem;
}
@media (max-width: 760px) {
  .kpi-row {
    grid-template-columns: repeat(2, 1fr);
  }
}
.kpi {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}
.lbl {
  font-size: 0.75rem;
  color: var(--muted);
  text-transform: uppercase;
  font-weight: 700;
}
.val {
  font-size: 1.75rem;
  font-weight: 800;
}
.val.accent {
  color: var(--accent);
}
.two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
}
@media (max-width: 850px) {
  .two-col {
    grid-template-columns: 1fr;
  }
}
h3 {
  margin: 0 0 0.85rem;
  font-size: 1rem;
}
.week-bars {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 0.5rem;
  height: 170px;
  align-items: end;
}
.bar-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.25rem;
  height: 100%;
}
.bar-track {
  flex: 1;
  width: 24px;
  background: var(--surface-2);
  border-radius: 999px;
  display: flex;
  align-items: flex-end;
  overflow: hidden;
}
.bar-fill {
  width: 100%;
  background: var(--accent);
  border-radius: 999px;
}
.bar-num {
  font-size: 0.75rem;
  font-weight: 700;
}
.bar-day {
  font-size: 0.72rem;
  color: var(--muted);
}
.goals-card {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.goal-form {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
.goal-form label {
  font-size: 0.82rem;
  color: var(--muted);
  font-weight: 600;
}
.inline-row {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.select-input,
.num-input {
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 0.55rem 0.75rem;
}
.num-input {
  width: 90px;
}
.progress-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  max-height: 290px;
  overflow-y: auto;
}
.prog-head {
  display: flex;
  justify-content: space-between;
  font-size: 0.84rem;
  margin-bottom: 0.3rem;
}
.prog-track {
  height: 8px;
  background: var(--surface-2);
  border-radius: 999px;
  overflow: hidden;
}
.prog-fill {
  height: 100%;
  background: var(--accent);
}
.session-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  max-height: 290px;
  overflow-y: auto;
}
.session-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 0.6rem 0.8rem;
}
.ts {
  font-size: 0.75rem;
  color: var(--muted);
}
.right-meta {
  display: flex;
  gap: 0.4rem;
}
.empty-txt {
  color: var(--muted);
  font-size: 0.86rem;
}
</style>
