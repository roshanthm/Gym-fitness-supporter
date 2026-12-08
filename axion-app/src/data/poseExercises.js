export const POSE_CATEGORIES = ['All', 'Strength', 'Core', 'Mobility'];

const CATEGORY_BY_ID = {
  squat: 'Strength',
  bicep_curl: 'Strength',
  lunge: 'Strength',
  plank: 'Core',
  pushup: 'Strength',
  situp: 'Core',
  lateral_raise: 'Strength',
  overhead_press: 'Strength',
  leg_raise: 'Core',
  knee_raise: 'Core',
  knee_press: 'Mobility',
  crunch: 'Core',
  pullup: 'Strength',
};

export const DEMO_VIDEOS = [
  { label: 'Squat Demo', demo: 'squat_demo.mp4', type: 'squat' },
  { label: 'Bicep Curl Demo', demo: 'bc_demo.mp4', type: 'bicep_curl' },
  { label: 'Plank Demo', demo: 'plank_demo.mp4', type: 'plank' },
  { label: 'Lunge Demo', demo: 'lunge_demo.mp4', type: 'lunge' },
];

export const CUSTOM_KEYPOINT_PRESETS = {
  arms: {
    label: 'Arms (Shoulder-Elbow-Wrist)',
    left: [5, 7, 9],
    right: [6, 8, 10],
    is_leg: false,
  },
  legs: {
    label: 'Legs (Hip-Knee-Ankle)',
    left: [11, 13, 15],
    right: [12, 14, 16],
    is_leg: true,
  },
  shoulders: {
    label: 'Shoulders (Hip-Shoulder-Elbow)',
    left: [11, 5, 7],
    right: [12, 6, 8],
    is_leg: false,
  },
  torso: {
    label: 'Core / Torso (Shoulder-Hip-Ankle)',
    left: [5, 11, 15],
    right: [6, 12, 16],
    is_leg: false,
  },
};

/**
 * Validates whether a backend exercise entry has a valid engine configuration.
 */
export function isValidExerciseConfig(ex) {
  if (!ex || !ex.id) return false;
  if (ex.has_form_correction) return true;
  if (
    ex.supports_rtmpose &&
    ex.config &&
    Number.isFinite(Number(ex.config.down_angle)) &&
    Number.isFinite(Number(ex.config.up_angle)) &&
    ex.config.keypoints &&
    Array.isArray(ex.config.keypoints.left) &&
    ex.config.keypoints.left.length === 3 &&
    Array.isArray(ex.config.keypoints.right) &&
    ex.config.keypoints.right.length === 3
  ) {
    return true;
  }
  return false;
}

/**
 * Normalizes a backend /api/exercises item for the Axion Pose AI UI.
 */
export function normalizeBackendExercise(ex) {
  const cat =
    CATEGORY_BY_ID[ex.id] ||
    (ex.config?.is_leg_exercise ? 'Strength' : 'Strength');

  let mode = 'Rep Counter';
  if (ex.id === 'bicep_curl') mode = 'L/R Counter';
  else if (ex.id === 'plank') mode = 'Hold Timer';
  else if (ex.has_form_correction) mode = 'Form Coach';

  const supported = isValidExerciseConfig(ex);

  return {
    ...ex,
    cat,
    mode,
    supported,
  };
}
