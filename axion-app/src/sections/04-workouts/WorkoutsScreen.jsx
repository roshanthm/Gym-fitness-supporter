import BottomDock from '../../components/common/BottomDock';
import StatusBar from '../../components/common/StatusBar';
import { useAxion } from '../../context/AxionContext';
import { WORKOUT_PLAN_EXERCISES } from '../../data/workoutsData';

export default function WorkoutsScreen() {
  const { activeScreen, setActiveScreen, launchPoseExercise } = useAxion();

  const dockItems = [
    {
      key: 'home',
      title: 'Home Dashboard',
      target: 2,
      variantClass: 'glass-btn',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z" />
        </svg>
      ),
    },
    {
      key: 'workouts',
      title: 'Workouts',
      target: 4,
      variantClass: 'active',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M6.5 9.5v5M17.5 9.5v5M4 10.5v3M20 10.5v3M6.5 12h11" />
        </svg>
      ),
    },
    {
      key: 'diet',
      title: 'Diet Plan',
      target: 5,
      variantClass: 'glass-btn',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
          />
        </svg>
      ),
    },
    {
      key: 'pose',
      title: 'Pose AI Trainer',
      target: 7,
      variantClass: 'orange-glow-btn',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
        </svg>
      ),
    },
  ];

  return (
    <section
      id="phone-4"
      className={`phone-frame${activeScreen === 4 ? ' active-highlight' : ''}`}
      aria-label="Screen 04: Workouts"
    >
      <div className="phone-screen screen-4-bg">
        <div className="px-5 pt-3.5">
          <StatusBar showWifi={false} />

          <div className="header-row">
            <button
              type="button"
              onClick={() => setActiveScreen(2)}
              className="circle-icon-btn glass-btn"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="px-4 py-2 rounded-full glass-btn text-[11px] font-semibold text-white/95">
              Workout
            </div>
            <button
              type="button"
              onClick={() => setActiveScreen(7)}
              className="circle-icon-btn glass-btn text-[#FF6A1A] font-bold text-xs"
            >
              AI
            </button>
          </div>
        </div>

        <div className="scroll-area px-4 mt-2.5 space-y-2.5 pb-2">
          {/* Hero Workout Banner */}
          <div className="relative rounded-[24px] overflow-hidden border border-white/16 h-[156px] p-4 flex flex-col justify-end shadow-lg">
            <img
              src="https://images.unsplash.com/photo-1581009146145-b5ef050c2e1e?auto=format&fit=crop&w=700&q=80"
              alt="Full Body Workout"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = 'https://placehold.co/320x160/162a3d/ffffff?text=Full+Body';
              }}
              className="absolute inset-0 w-full h-full object-cover brightness-[0.68]"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B1622] via-[#0B1622]/35 to-transparent" />
            <div className="relative z-10">
              <span className="px-2 py-0.5 rounded bg-[#FF6A1A] text-[9px] font-extrabold uppercase tracking-wider text-white">
                Full Body
              </span>
              <h3 className="text-[19px] font-extrabold text-white mt-1 leading-tight">
                Full Body Workout
              </h3>
              <p className="text-[11px] text-white/80 mt-0.5">⏱ 45 min • 📊 Moderate</p>
            </div>
          </div>

          {/* Start Workout CTA */}
          <button
            type="button"
            onClick={() => launchPoseExercise('pushup')}
            className="w-full py-3 rounded-full orange-glow-btn text-xs font-extrabold text-white flex items-center justify-center gap-2"
          >
            <span>▶ Start Workout with Pose AI</span>
          </button>

          {/* About This Workout & Focus Tags */}
          <div className="glass-subcard rounded-[20px] p-3">
            <h4 className="text-[12px] font-bold text-white">About This Workout</h4>
            <p className="text-[10.5px] text-white/70 leading-relaxed mt-1">
              A balanced full body routine designed to build strength, improve endurance, and boost overall fitness with real-time AI form correction.
            </p>
            <div className="grid grid-cols-3 gap-1.5 mt-2.5 text-center">
              <span className="py-1.5 rounded-xl bg-white/8 border border-white/12 text-[10px] font-semibold text-white">
                🏋️ Strength
              </span>
              <span className="py-1.5 rounded-xl bg-white/8 border border-white/12 text-[10px] font-semibold text-white">
                ⚡ Endurance
              </span>
              <span className="py-1.5 rounded-xl bg-white/8 border border-white/12 text-[10px] font-semibold text-white">
                🧘 Flexibility
              </span>
            </div>
          </div>

          {/* 6-Exercise Numbered Workout Plan */}
          <div>
            <div className="flex items-center justify-between px-0.5 mb-1.5">
              <span className="text-[12px] font-bold text-white">Workout Plan</span>
              <span className="text-[10px] font-semibold text-[#FF6A1A]">6 Exercises</span>
            </div>
            <div className="space-y-2">
              {WORKOUT_PLAN_EXERCISES.map((ex) => (
                <div
                  key={ex.poseId}
                  onClick={() => launchPoseExercise(ex.poseId)}
                  className="glass-subcard rounded-2xl p-2.5 flex items-center justify-between cursor-pointer hover:border-[#FF6A1A] transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-[#FF6A1A]/20 text-[#FF6A1A] text-[11px] font-extrabold flex items-center justify-center">
                      {ex.num}
                    </span>
                    <div>
                      <p className="text-[12px] font-bold text-white">{ex.name}</p>
                      <p className="text-[10px] text-white/65">{ex.subtitle}</p>
                    </div>
                  </div>
                  <span className="text-xs text-[#FF6A1A] font-bold">›</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <BottomDock items={dockItems} />
      </div>
    </section>
  );
}
