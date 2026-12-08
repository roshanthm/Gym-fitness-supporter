import { useState } from 'react';
import { useAxion } from '../../context/AxionContext';
import { CUSTOM_KEYPOINT_PRESETS } from '../../data/poseExercises';

export default function CustomExerciseModal() {
  const {
    customExerciseModalOpen,
    setCustomExerciseModalOpen,
    addCustomExercise,
  } = useAxion();

  const [name, setName] = useState('');
  const [presetKey, setPresetKey] = useState('arms');
  const [downAngle, setDownAngle] = useState(160);
  const [upAngle, setUpAngle] = useState(65);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!customExerciseModalOpen) return null;

  async function handleSave() {
    const trimmed = name.trim();
    if (!trimmed) {
      setErrorMsg('Please enter an exercise name.');
      return;
    }

    const downVal = Number(downAngle);
    const upVal = Number(upAngle);
    if (
      !Number.isFinite(downVal) ||
      !Number.isFinite(upVal) ||
      downVal < 0 ||
      downVal > 180 ||
      upVal < 0 ||
      upVal > 180 ||
      downVal === upVal
    ) {
      setErrorMsg('Enter valid distinct angles between 0° and 180°.');
      return;
    }

    const preset = CUSTOM_KEYPOINT_PRESETS[presetKey] || CUSTOM_KEYPOINT_PRESETS.arms;
    const id = trimmed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');

    if (!id) {
      setErrorMsg('Exercise name must include alphanumeric characters.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      await addCustomExercise({
        id,
        name: trimmed,
        down_angle: Math.round(downVal),
        up_angle: Math.round(upVal),
        keypoints: { left: preset.left, right: preset.right },
        is_leg_exercise: preset.is_leg,
      });
      setName('');
      setCustomExerciseModalOpen(false);
    } catch (err) {
      setErrorMsg(err.message || 'Failed to save custom exercise.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div id="custom-ex-modal" className="modal-backdrop">
      <div className="w-[332px] rounded-[28px] bg-[#0F2030] border border-white/20 p-5 text-white shadow-2xl">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold">+ Add Custom Pose Exercise</h3>
          <button
            type="button"
            onClick={() => {
              setErrorMsg('');
              setCustomExerciseModalOpen(false);
            }}
            className="text-white/60 hover:text-white text-base"
          >
            ×
          </button>
        </div>

        <div className="space-y-2.5 text-xs">
          <div>
            <label className="text-white/70 block mb-1">Exercise Name</label>
            <input
              id="custom-ex-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Hammer Curl"
              className="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-white focus:outline-none"
            />
          </div>

          <div>
            <label className="text-white/70 block mb-1">Keypoint Triplet (RTMPose)</label>
            <select
              id="custom-ex-preset"
              value={presetKey}
              onChange={(e) => setPresetKey(e.target.value)}
              className="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-white focus:outline-none"
            >
              {Object.entries(CUSTOM_KEYPOINT_PRESETS).map(([key, val]) => (
                <option key={key} value={key} className="bg-[#0F2030]">
                  {val.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-white/70 block mb-1">Down Angle (°)</label>
              <input
                id="custom-ex-down"
                type="number"
                min={0}
                max={180}
                value={downAngle}
                onChange={(e) => setDownAngle(e.target.value)}
                className="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="text-white/70 block mb-1">Up Angle (°)</label>
              <input
                id="custom-ex-up"
                type="number"
                min={0}
                max={180}
                value={upAngle}
                onChange={(e) => setUpAngle(e.target.value)}
                className="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-white focus:outline-none"
              />
            </div>
          </div>

          {errorMsg && (
            <p className="text-[11px] text-rose-300 bg-rose-500/15 border border-rose-400/40 rounded-xl px-2.5 py-1.5">
              {errorMsg}
            </p>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="w-full py-2.5 rounded-full orange-glow-btn font-bold text-white mt-2 disabled:opacity-50"
          >
            {saving ? 'Saving to Backend...' : 'Save Exercise'}
          </button>
        </div>
      </div>
    </div>
  );
}
