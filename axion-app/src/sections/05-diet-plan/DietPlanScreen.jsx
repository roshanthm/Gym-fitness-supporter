import { useState } from 'react';
import BottomDock from '../../components/common/BottomDock';
import StatusBar from '../../components/common/StatusBar';
import { useAxion } from '../../context/AxionContext';
import { DIET_MEALS, DIET_TABS } from '../../data/dietData';

export default function DietPlanScreen() {
  const { activeScreen, setActiveScreen, viewMode, loggedKcal, setLoggedKcal, showToast } = useAxion();
  const [activeTab, setActiveTab] = useState('Today');
  const isDesktop = viewMode === 'desktop';

  function handleSelectTab(tab) {
    setActiveTab(tab);
    showToast(`Diet Plan: ${tab}`);
  }

  function handleLogMeal(meal) {
    setLoggedKcal((prev) => prev + meal.kcal);
    showToast(`Logged ${meal.name} (+${meal.kcal} kcal)`);
  }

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
      variantClass: 'glass-btn',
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
      variantClass: 'active',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253"
          />
        </svg>
      ),
    },
    {
      key: 'analytics',
      title: 'Analytics',
      target: 6,
      variantClass: 'glass-btn',
      icon: (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
          />
        </svg>
      ),
    },
  ];

  const dietHeroAndStats = (
    <>
      {/* Balanced Diet Hero Card */}
      <div className="glass-card-main rounded-[24px] p-4 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-[17px] font-extrabold text-white leading-snug">
            Balanced Diet
            <br />
            for a Better You
          </h3>
          <p className="text-[11px] text-white/70 mt-1">
            Healthy meals. More energy. Real results.
          </p>
        </div>
        <img
          src="https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=240&q=80"
          alt="Balanced Meal Bowl"
          onError={(e) => {
            e.currentTarget.onerror = null;
            e.currentTarget.src = 'https://placehold.co/96x96/1b2f44/ffffff?text=Bowl';
          }}
          className="w-20 h-20 rounded-full object-cover border-2 border-[#FF6A1A]/60 shadow-lg flex-shrink-0"
        />
      </div>

      {/* 3-Stat Glass Row */}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="glass-subcard rounded-2xl p-2.5">
          <span className="text-sm">🔥</span>
          <p className="text-[13px] font-extrabold text-white mt-0.5 tabular-nums">1,850</p>
          <p className="text-[9.5px] text-white/65">Daily Calories</p>
        </div>
        <div className="glass-subcard rounded-2xl p-2.5">
          <span className="text-sm">🍴</span>
          <p className="text-[13px] font-extrabold text-white mt-0.5">4</p>
          <p className="text-[9.5px] text-white/65">Meals a Day</p>
        </div>
        <div className="glass-subcard rounded-2xl p-2.5">
          <span className="text-sm">🥗</span>
          <p className="text-[13px] font-extrabold text-white mt-0.5">Balanced</p>
          <p className="text-[9.5px] text-white/65">Nutrition</p>
        </div>
      </div>
    </>
  );

  const filterTabsAndMeals = (
    <>
      {/* Today / This Week / Custom Filter Tabs */}
      <div className="grid grid-cols-3 gap-1.5">
        {DIET_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => handleSelectTab(tab)}
            className={
              activeTab === tab
                ? 'diet-tab py-2 rounded-full bg-[#FF6A1A] text-white text-[11px] font-bold'
                : 'diet-tab py-2 rounded-full glass-btn text-white/80 text-[11px] font-medium'
            }
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Meals for Today List */}
      <div>
        <h4 className="text-[12px] font-bold text-white mb-2 px-0.5">Meals for Today</h4>
        <div className={isDesktop ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5' : 'space-y-2'}>
          {DIET_MEALS.map((meal) => (
            <div
              key={meal.id}
              onClick={() => handleLogMeal(meal)}
              className="glass-subcard rounded-2xl p-3 flex items-center justify-between gap-2.5 cursor-pointer hover:border-[#FF6A1A] transition-colors"
            >
              <img
                src={meal.image}
                alt={meal.name}
                className="w-12 h-12 rounded-xl object-cover flex-shrink-0"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <p className="text-[12px] font-bold text-white truncate">{meal.name}</p>
                  <span className="text-[9.5px] text-white/55 flex-shrink-0">{meal.time}</span>
                </div>
                <p className="text-[10px] text-white/70 truncate">{meal.description}</p>
                <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-[#FF6A1A]/20 text-[9.5px] font-bold text-[#FF6A1A]">
                  🔥 {meal.kcal} kcal
                </span>
              </div>
              <span className="w-7 h-7 rounded-full bg-[#FF6A1A] text-white flex items-center justify-center text-xs font-bold flex-shrink-0">
                +
              </span>
            </div>
          ))}
        </div>
      </div>
    </>
  );

  return (
    <section
      id="phone-5"
      className={`phone-frame${activeScreen === 5 ? ' active-highlight' : ''}`}
      aria-label="Screen 05: Diet Plan"
    >
      <div className="phone-screen screen-5-bg">
        {isDesktop ? (
          <div className="flex flex-col h-full min-h-0">
            <div className="px-6 pt-4 pb-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveScreen(2)}
                  className="circle-icon-btn glass-btn"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <div>
                  <h2 className="text-[16px] font-extrabold text-white tracking-tight">Diet Plan</h2>
                  <p className="text-[10.5px] text-white/55">Daily meal schedule &amp; calorie intake tracking</p>
                </div>
              </div>
              <div className="px-3 py-1 rounded-full bg-[#FF6A1A]/20 border border-[#FF6A1A]/45 text-[11px] font-bold text-[#FF6A1A]">
                <span id="logged-kcal-badge">{loggedKcal}</span> / 1,850 kcal
              </div>
            </div>

            <div className="p-5 lg:p-6 flex-1 overflow-y-auto no-scrollbar">
              <div className="grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] gap-5 items-start">
                <div className="space-y-3">{dietHeroAndStats}</div>
                <div className="space-y-3 min-w-0">{filterTabsAndMeals}</div>
              </div>
            </div>
          </div>
        ) : (
          <>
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
                  Diet Plan
                </div>
                <div className="px-2.5 py-1 rounded-full bg-[#FF6A1A]/20 border border-[#FF6A1A]/45 text-[10px] font-bold text-[#FF6A1A]">
                  <span id="logged-kcal-badge">{loggedKcal}</span> kcal
                </div>
              </div>
            </div>

            <div className="scroll-area px-4 mt-2.5 space-y-2.5 pb-2">
              {dietHeroAndStats}
              {filterTabsAndMeals}
            </div>

            <BottomDock items={dockItems} />
          </>
        )}
      </div>
    </section>
  );
}
