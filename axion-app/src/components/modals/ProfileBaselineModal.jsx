import { useState } from 'react';
import { useAxion } from '../../context/AxionContext';

export default function ProfileBaselineModal() {
  const {
    profileModalOpen,
    setProfileModalOpen,
    setUserGoalSubtitle,
    showToast,
  } = useAxion();

  const [goal, setGoal] = useState('Endurance Peak');
  const [weight, setWeight] = useState(74);
  const [stepGoal, setStepGoal] = useState(10000);
  const [healthKit, setHealthKit] = useState(true);
  const [garminSync, setGarminSync] = useState(true);

  if (!profileModalOpen) return null;

  function handleSave() {
    setUserGoalSubtitle(`Goal: ${goal}`);
    setProfileModalOpen(false);
    showToast(`Baseline synced: ${goal}`);
  }

  return (
    <div id="profile-modal" className="modal-backdrop">
      <div className="w-[332px] rounded-[28px] bg-[#0F2030] border border-white/20 p-5 text-white shadow-2xl">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold">Athlete Baseline &amp; Sync</h3>
          <button
            type="button"
            onClick={() => setProfileModalOpen(false)}
            className="text-white/60 hover:text-white text-base"
          >
            ×
          </button>
        </div>
        <div className="space-y-3 text-xs">
          <div>
            <label className="text-white/70 block mb-1">Primary Fitness Goal</label>
            <select
              id="goal-select"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              className="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-white focus:outline-none"
            >
              <option value="Endurance Peak" className="bg-[#0F2030]">Endurance Peak</option>
              <option value="Lean Fat Loss" className="bg-[#0F2030]">Lean Fat Loss</option>
              <option value="Muscle Gain" className="bg-[#0F2030]">Muscle Gain</option>
              <option value="Mobility & Balance" className="bg-[#0F2030]">Mobility &amp; Balance</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-white/70 block mb-1">Weight (kg)</label>
              <input
                id="weight-input"
                type="number"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                className="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="text-white/70 block mb-1">Daily Steps Goal</label>
              <input
                id="step-goal-input"
                type="number"
                value={stepGoal}
                onChange={(e) => setStepGoal(e.target.value)}
                className="w-full rounded-xl bg-white/10 border border-white/15 px-3 py-2 text-white"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="flex items-center justify-between bg-white/5 px-3 py-2 rounded-xl">
              <span>Apple HealthKit / Health Connect</span>
              <input
                type="checkbox"
                checked={healthKit}
                onChange={(e) => setHealthKit(e.target.checked)}
                className="accent-[#FF6A1A]"
              />
            </label>
            <label className="flex items-center justify-between bg-white/5 px-3 py-2 rounded-xl">
              <span>Garmin &amp; Strava Live Sync</span>
              <input
                type="checkbox"
                checked={garminSync}
                onChange={(e) => setGarminSync(e.target.checked)}
                className="accent-[#FF6A1A]"
              />
            </label>
          </div>
          <button
            type="button"
            onClick={handleSave}
            className="w-full py-2.5 rounded-full orange-glow-btn font-bold text-white mt-1"
          >
            Save &amp; Sync Profile
          </button>
        </div>
      </div>
    </div>
  );
}
