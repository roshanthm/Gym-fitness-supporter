import { useRef } from 'react';
import ModeSwitcher from './components/common/ModeSwitcher';
import ToastBanner from './components/common/ToastBanner';
import TopNavBar from './components/common/TopNavBar';
import CustomExerciseModal from './components/modals/CustomExerciseModal';
import ProfileBaselineModal from './components/modals/ProfileBaselineModal';
import { AxionProvider, useAxion } from './context/AxionContext';
import HomeScreen from './sections/00-home/HomeScreen';
import AiCoachScreen from './sections/01-ai-coach/AiCoachScreen';
import LiveRunScreen from './sections/03-live-run/LiveRunScreen';
import WorkoutsScreen from './sections/04-workouts/WorkoutsScreen';
import PoseAiScreen from './sections/07-pose-ai/PoseAiScreen';
import NutritionScreen from './sections/08-nutrition/NutritionScreen';

const ORDERED_SCREENS = [0, 1, 3, 4, 5, 7];

function AxionWorkspace() {
  const { activeScreen, setActiveScreen, viewMode } = useAxion();
  const touchStartRef = useRef(null);

  function handleTouchStart(e) {
    const t = e.touches?.[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  }

  function handleTouchEnd(e) {
    if (!touchStartRef.current) return;
    const t = e.changedTouches?.[0];
    if (!t) return;
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    // Horizontal swipe navigation for mobile & mobile preview
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      const idx = ORDERED_SCREENS.indexOf(activeScreen);
      if (dx < 0 && idx >= 0 && idx < ORDERED_SCREENS.length - 1) {
        setActiveScreen(ORDERED_SCREENS[idx + 1]);
      } else if (dx > 0 && idx > 0) {
        setActiveScreen(ORDERED_SCREENS[idx - 1]);
      }
    }
  }

  return (
    <div className="axion-shell" data-view-mode={viewMode}>
      <header className="top-chrome-bar">
        <TopNavBar />
        <ModeSwitcher />
      </header>

      <main
        className="flex items-center justify-center w-full"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <HomeScreen />
        <AiCoachScreen />
        <LiveRunScreen />
        <WorkoutsScreen />
        <PoseAiScreen />
        <NutritionScreen />
      </main>

      <ProfileBaselineModal />
      <CustomExerciseModal />
      <ToastBanner />
    </div>
  );
}

export default function App() {
  return (
    <AxionProvider>
      <AxionWorkspace />
    </AxionProvider>
  );
}
