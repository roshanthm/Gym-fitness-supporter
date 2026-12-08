import ToastBanner from './components/common/ToastBanner';
import TopNavBar from './components/common/TopNavBar';
import CustomExerciseModal from './components/modals/CustomExerciseModal';
import ProfileBaselineModal from './components/modals/ProfileBaselineModal';
import { AxionProvider } from './context/AxionContext';
import AiCoachScreen from './sections/01-ai-coach/AiCoachScreen';
import ActivityScreen from './sections/02-activity/ActivityScreen';
import LiveRunScreen from './sections/03-live-run/LiveRunScreen';
import WorkoutsScreen from './sections/04-workouts/WorkoutsScreen';
import DietPlanScreen from './sections/05-diet-plan/DietPlanScreen';
import AnalyticsScreen from './sections/06-analytics/AnalyticsScreen';
import PoseAiScreen from './sections/07-pose-ai/PoseAiScreen';

export default function App() {
  return (
    <AxionProvider>
      <TopNavBar />

      <main className="flex items-center justify-center w-full">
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
    </AxionProvider>
  );
}
