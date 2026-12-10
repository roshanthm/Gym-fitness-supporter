/**
 * Curated, structured workout plans mapped exclusively to real FitFusion-AI
 * backend exercises (MediaPipe ML Form Coach & RTMPose ONNX counters).
 */

export const EXERCISE_MEDIA = {
  squat: {
    image:
      'https://images.unsplash.com/photo-1574680096145-d05b474e2155?auto=format&fit=crop&w=700&q=80',
    focus: 'Quads & Glutes',
  },
  pushup: {
    image:
      'https://images.unsplash.com/photo-1598971639058-fab3c3109a00?auto=format&fit=crop&w=700&q=80',
    focus: 'Chest & Triceps',
  },
  lunge: {
    image:
      'https://images.unsplash.com/photo-1434682881908-b43d0467b798?auto=format&fit=crop&w=700&q=80',
    focus: 'Single-Leg Strength',
  },
  bicep_curl: {
    image:
      'https://images.unsplash.com/photo-1581009146145-b5ef050c2e1e?auto=format&fit=crop&w=700&q=80',
    focus: 'Biceps & Control',
  },
  plank: {
    image:
      'https://images.unsplash.com/photo-1566241142559-40e1dab266c6?auto=format&fit=crop&w=700&q=80',
    focus: 'Deep Core Stability',
  },
  knee_raise: {
    image:
      'https://images.unsplash.com/photo-1518611012118-696072aa579a?auto=format&fit=crop&w=700&q=80',
    focus: 'Hip Flexors & Balance',
  },
  overhead_press: {
    image:
      'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=700&q=80',
    focus: 'Deltoids & Upper Back',
  },
  lateral_raise: {
    image:
      'https://images.unsplash.com/photo-1583454110551-21f2fa2afe61?auto=format&fit=crop&w=700&q=80',
    focus: 'Lateral Shoulders',
  },
  leg_raise: {
    image:
      'https://images.unsplash.com/photo-1571019613454-1cb2f99b2d8b?auto=format&fit=crop&w=700&q=80',
    focus: 'Lower Abdominals',
  },
  crunch: {
    image:
      'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?auto=format&fit=crop&w=700&q=80',
    focus: 'Upper Core',
  },
};

export const WORKOUT_PLANS = [
  {
    id: 'full_body_foundation',
    name: 'Full Body Workout',
    tagline: 'Compound strength meets real-time AI form correction.',
    badge: 'Featured Program',
    category: 'Full Body',
    difficulty: 'Moderate',
    estimatedMinutes: 18,
    description:
      'Balanced full-body routine combining lower-body strength, pressing, arm curls, and core stability with live Pose AI tracking.',
    targetMuscles: ['Quads', 'Glutes', 'Chest', 'Biceps', 'Core'],
    equipment: ['Bodyweight', 'Light Dumbbells (Optional)'],
    bannerImage:
      'https://images.unsplash.com/photo-1581009146145-b5ef050c2e1e?auto=format&fit=crop&w=1100&q=85',
    exercises: [
      {
        poseId: 'squat',
        name: 'Squats',
        sets: 3,
        targetType: 'reps',
        targetValue: 12,
        restSec: 45,
        instructions:
          'Stand facing the camera with feet shoulder-width apart. Lower hips below parallel while keeping knees aligned over toes.',
        cameraView: 'Front view',
      },
      {
        poseId: 'pushup',
        name: 'Push Ups',
        sets: 3,
        targetType: 'reps',
        targetValue: 10,
        restSec: 45,
        instructions:
          'Place camera at a side or 45-degree angle. Lower your chest until elbows bend cleanly, then press back to full extension.',
        cameraView: 'Side / 45° view',
      },
      {
        poseId: 'lunge',
        name: 'Lunges',
        sets: 2,
        targetType: 'reps',
        targetValue: 10,
        restSec: 45,
        instructions:
          'Stand sideways to the camera and step forward into a controlled split squat, keeping front knee behind toes.',
        cameraView: 'Side / 45° view',
      },
      {
        poseId: 'bicep_curl',
        name: 'Bicep Curls',
        sets: 2,
        targetType: 'reps',
        targetValue: 12,
        restSec: 35,
        instructions:
          'Keep your torso upright without leaning back and tuck elbows near your ribs while curling left or right arms.',
        cameraView: 'Side / 45° view',
      },
      {
        poseId: 'plank',
        name: 'Plank',
        sets: 2,
        targetType: 'hold',
        targetValue: 30,
        restSec: 40,
        instructions:
          'Position the camera low from the side so shoulders, hips, knees, and ankles stay in a straight horizontal line.',
        cameraView: 'Side view',
      },
    ],
  },
  {
    id: 'lower_body_power',
    name: 'Lower Body Strength',
    tagline: 'Build unilateral stability, leg drive, and hip control.',
    badge: 'Lower Body',
    category: 'Strength',
    difficulty: 'Intermediate',
    estimatedMinutes: 14,
    description:
      'Focused leg and hip-stabilizer session leveraging MediaPipe knee-alignment checks and dynamic knee-drive reps.',
    targetMuscles: ['Quads', 'Glutes', 'Hamstrings', 'Hip Flexors'],
    equipment: ['Bodyweight'],
    bannerImage:
      'https://images.unsplash.com/photo-1518611012118-696072aa579a?auto=format&fit=crop&w=1100&q=85',
    exercises: [
      {
        poseId: 'squat',
        name: 'Squats',
        sets: 3,
        targetType: 'reps',
        targetValue: 15,
        restSec: 50,
        instructions:
          'Control the descent for 2 seconds, hit full hip depth, and drive evenly through both heels.',
        cameraView: 'Front view',
      },
      {
        poseId: 'lunge',
        name: 'Lunges',
        sets: 3,
        targetType: 'reps',
        targetValue: 12,
        restSec: 45,
        instructions:
          'Keep torso tall and lower your back knee straight toward the floor without letting the front knee cave inward.',
        cameraView: 'Side / 45° view',
      },
      {
        poseId: 'knee_raise',
        name: 'Knee Raises',
        sets: 2,
        targetType: 'reps',
        targetValue: 14,
        restSec: 35,
        instructions:
          'Lift each knee dynamically toward hip height while stabilizing your standing leg and keeping your core braced.',
        cameraView: 'Side / 45° view',
      },
    ],
  },
  {
    id: 'upper_body_sculpt',
    name: 'Upper Body Sculpt',
    tagline: 'Clean pressing mechanics and isolated arm tension.',
    badge: 'Upper Body',
    category: 'Strength',
    difficulty: 'Moderate',
    estimatedMinutes: 15,
    description:
      'Push, curl, and shoulder-raise circuit combining ML bicep posture tracking with RTMPose arm-angle counters.',
    targetMuscles: ['Chest', 'Shoulders', 'Biceps', 'Triceps'],
    equipment: ['Dumbbells or Resistance Band'],
    bannerImage:
      'https://images.unsplash.com/photo-1598971639058-fab3c3109a00?auto=format&fit=crop&w=1100&q=85',
    exercises: [
      {
        poseId: 'pushup',
        name: 'Push Ups',
        sets: 3,
        targetType: 'reps',
        targetValue: 12,
        restSec: 45,
        instructions:
          'Maintain a rigid plank line from shoulders to ankles; bend elbows past 130 degrees and lock out cleanly.',
        cameraView: 'Side / 45° view',
      },
      {
        poseId: 'bicep_curl',
        name: 'Bicep Curls',
        sets: 3,
        targetType: 'reps',
        targetValue: 12,
        restSec: 40,
        instructions:
          'Reach full contraction at the top of each curl without swinging your upper arm forward.',
        cameraView: 'Side / 45° view',
      },
      {
        poseId: 'overhead_press',
        name: 'Overhead Press',
        sets: 2,
        targetType: 'reps',
        targetValue: 10,
        restSec: 45,
        instructions:
          'Start with hands at shoulder height facing the camera and press smoothly overhead until arms extend.',
        cameraView: 'Front view',
      },
      {
        poseId: 'lateral_raise',
        name: 'Lateral Raises',
        sets: 2,
        targetType: 'reps',
        targetValue: 12,
        restSec: 35,
        instructions:
          'Stand facing the camera with arms at your sides and raise smoothly to shoulder height with soft elbows.',
        cameraView: 'Front view',
      },
    ],
  },
  {
    id: 'core_stability_flow',
    name: 'Core & Stability',
    tagline: 'Precision trunk alignment and isometric hold endurance.',
    badge: 'Core Focus',
    category: 'Core',
    difficulty: 'Beginner – Moderate',
    estimatedMinutes: 12,
    description:
      'Floor-based trunk endurance workout pairing real-time plank alignment timing with controlled core flexion reps.',
    targetMuscles: ['Abs', 'Transverse Core', 'Hip Flexors', 'Lower Back'],
    equipment: ['Exercise Mat'],
    bannerImage:
      'https://images.unsplash.com/photo-1571019613454-1cb2f99b2d8b?auto=format&fit=crop&w=1100&q=85',
    exercises: [
      {
        poseId: 'plank',
        name: 'Plank',
        sets: 3,
        targetType: 'hold',
        targetValue: 30,
        restSec: 35,
        instructions:
          'Keep hips level—avoid letting your lower back sag or piking your hips too high.',
        cameraView: 'Side view',
      },
      {
        poseId: 'leg_raise',
        name: 'Leg Raises',
        sets: 2,
        targetType: 'reps',
        targetValue: 12,
        restSec: 40,
        instructions:
          'Lie sideways to the camera, brace your lower back against the mat, and lift straight legs under control.',
        cameraView: 'Side view',
      },
      {
        poseId: 'crunch',
        name: 'Crunches',
        sets: 2,
        targetType: 'reps',
        targetValue: 15,
        restSec: 35,
        instructions:
          'Curl shoulders smoothly off the mat without pulling on your neck; return with control.',
        cameraView: 'Side view',
      },
    ],
  },
];

// Backwards-compatible flat export
export const WORKOUT_PLAN_EXERCISES = WORKOUT_PLANS[0].exercises.map((ex, idx) => ({
  num: idx + 1,
  poseId: ex.poseId,
  name: ex.name,
  subtitle:
    ex.targetType === 'hold'
      ? `${ex.sets} sets • ${ex.targetValue} sec`
      : `${ex.sets} sets • ${ex.targetValue} reps`,
}));

export function formatRestDuration(seconds) {
  const sec = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatElapsedDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
