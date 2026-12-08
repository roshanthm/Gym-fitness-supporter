<script setup>
import { ref } from "vue";
import axios from "axios";

defineProps({
  exercises: { type: Array, required: true },
});
const emit = defineEmits(["exercises-updated"]);

const PRESETS = {
  arms: { label: "Arms (Shoulder-Elbow-Wrist)", left: [5, 7, 9], right: [6, 8, 10], is_leg: false },
  legs: { label: "Legs (Hip-Knee-Ankle)", left: [11, 13, 15], right: [12, 14, 16], is_leg: true },
  shoulders: { label: "Shoulders (Hip-Shoulder-Elbow)", left: [11, 5, 7], right: [12, 6, 8], is_leg: false },
  torso: { label: "Core / Torso (Shoulder-Hip-Ankle)", left: [5, 11, 15], right: [6, 12, 16], is_leg: false },
};

const name = ref("");
const preset = ref("arms");
const downAngle = ref(160);
const upAngle = ref(65);
const saving = ref(false);
const message = ref("");

const addCustom = async () => {
  if (!name.value.trim()) return;
  saving.value = true;
  message.value = "";
  try {
    const p = PRESETS[preset.value];
    const id = name.value.trim().toLowerCase().replace(/\s+/g, "_");
    await axios.post("/api/exercises", {
      id,
      name: name.value.trim(),
      down_angle: Number(downAngle.value),
      up_angle: Number(upAngle.value),
      keypoints: { left: p.left, right: p.right },
      is_leg_exercise: p.is_leg,
    });
    name.value = "";
    message.value = "Custom exercise added! Ready for Live & Video tracking.";
    emit("exercises-updated");
  } catch (e) {
    message.value = e.response?.data?.detail || e.message;
  } finally {
    saving.value = false;
  }
};
</script>

<template>
  <div class="lib-layout">
    <div class="card builder-card">
      <div>
        <h3>Add Custom Angle-Based Exercise (RTMPose)</h3>
        <p class="sub">Extends <code>exercises.json</code> dynamically without modifying backend code.</p>
      </div>

      <div class="builder-row">
        <input v-model="name" placeholder="Exercise name (e.g. Hammer Curl)" class="input" />
        <select v-model="preset" class="input">
          <option v-for="(val, key) in PRESETS" :key="key" :value="key">{{ val.label }}</option>
        </select>
        <input type="number" v-model="downAngle" class="input num" title="Down angle" placeholder="Down °" />
        <input type="number" v-model="upAngle" class="input num" title="Up angle" placeholder="Up °" />
        <button class="btn btn-primary" :disabled="saving" @click="addCustom">
          {{ saving ? "Adding..." : "+ Add Exercise" }}
        </button>
      </div>
      <p v-if="message" class="msg">{{ message }}</p>
    </div>

    <div class="catalog-grid">
      <div v-for="ex in exercises" :key="ex.id" class="card ex-card">
        <div class="ex-top">
          <h4>{{ ex.name }}</h4>
          <span class="pill" :class="ex.has_form_correction ? 'pill-form' : 'pill-rtm'">
            {{ ex.has_form_correction ? "Form Coach + Reps" : "RTMPose ONNX" }}
          </span>
        </div>
        <p class="desc">{{ ex.description }}</p>
        <div class="meta-row">
          <span>ID: <code>{{ ex.id }}</code></span>
          <span v-if="ex.config">Angles: {{ ex.config.down_angle }}° → {{ ex.config.up_angle }}°</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.lib-layout {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.builder-card {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
h3 {
  margin: 0;
}
.sub {
  margin: 0.25rem 0 0;
  color: var(--muted);
  font-size: 0.85rem;
}
.builder-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
}
.input {
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 0.55rem 0.8rem;
}
.input.num {
  width: 95px;
}
.msg {
  margin: 0;
  color: var(--accent);
  font-size: 0.85rem;
}
.catalog-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
  gap: 0.9rem;
}
.ex-card {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.ex-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
}
.ex-top h4 {
  margin: 0;
  font-size: 1rem;
}
.desc {
  margin: 0;
  color: var(--muted);
  font-size: 0.84rem;
  line-height: 1.4;
}
.meta-row {
  margin-top: auto;
  display: flex;
  justify-content: space-between;
  font-size: 0.78rem;
  color: var(--muted);
}
</style>
