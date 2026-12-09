import { useAxion } from '../../context/AxionContext';

const SCREENS = [
  { id: 1, label: '01 AI Coach' },
  { id: 2, label: '02 Activity' },
  { id: 3, label: '03 Live Run' },
  { id: 4, label: '04 Workouts' },
  { id: 5, label: '05 Diet Plan' },
  { id: 6, label: '06 Analytics' },
  { id: 7, label: '07 Pose AI' },
];

export default function TopNavBar() {
  const { activeScreen, setActiveScreen, viewMode } = useAxion();

  if (viewMode === 'presentation') {
    return null;
  }

  return (
    <nav aria-label="Screen Navigation" className="top-nav-bar">
      {SCREENS.map((s) => (
        <button
          key={s.id}
          id={`pill-${s.id}`}
          type="button"
          onClick={() => setActiveScreen(s.id)}
          className={`nav-pill${activeScreen === s.id ? ' active' : ''}`}
        >
          {s.label}
        </button>
      ))}
    </nav>
  );
}
