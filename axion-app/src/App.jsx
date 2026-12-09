import { useRef } from 'react';
import ModeSwitcher from './components/common/ModeSwitcher';
import ToastBanner from './components/common/ToastBanner';
import TopNavBar from './components/common/TopNavBar';
import CustomExerciseModal from './components/modals/CustomExerciseModal';
import ProfileBaselineModal from './components/modals/ProfileBaselineModal';
import { AxionProvider, useAxion } from './context/AxionContext';
import AiCoachScreen from './sections/01-ai-coach/AiCoachScreen';
import ActivityScreen from './sections/02-activity/ActivityScreen';
import LiveRunScreen from './sections/03-live-run/LiveRunScreen';
import WorkoutsScreen from './sections/04-workouts/WorkoutsScreen';
import DietPlanScreen from './sections/05-diet-plan/DietPlanScreen';
import AnalyticsScreen from './sections/06-analytics/AnalyticsScreen';
import PoseAiScreen from './sections/07-pose-ai/PoseAiScreen';

function AxionWorkspace() {
  const { activeScreen, setActiveScreen, viewMode } = useAxion();
  const touchStartRef = useRef(null);

  function handleTouchStart(e) {
    if (viewMode === 'presentation') return;
    const t = e.touches?.[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  }

  function handleTouchEnd(e) {
    if (viewMode === 'presentation' || !touchStartRef.current) return;
    const t = e.changedTouches?.[0];
    if (!t) return;
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    touchStartRef.current = null;

    // Horizontal swipe navigation for mobile & mobile preview
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      if (dx < 0 && activeScreen < 7) {
        setActiveScreen(activeScreen + 1);
      } else if (dx > 0 && activeScreen > 1) {
        setActiveScreen(activeScreen - 1);
      }
    }
  }

  return (
    <div className="axion-shell" data-view-mode={viewMode}>
      {viewMode !== 'presentation' && (
        <header className="top-chrome-bar">
          <TopNavBar />
          <ModeSwitcher />
        </header>
      )}

      <main
        className="flex items-center justify-center w-full"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <AiCoachScreen />
        <ActivityScreen />
        <LiveRunScreen />
        <WorkoutsScreen />
        <DietPlanScreen />
        <AnalyticsScreen />
        <PoseAiScreen />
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
