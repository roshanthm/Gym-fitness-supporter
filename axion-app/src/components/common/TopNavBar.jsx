import { useAxion } from '../../context/AxionContext';

const SCREENS = [
  { id: 0, label: '00 Home' },
  { id: 1, label: '01 AI Coach' },
  { id: 3, label: '02 Live Run' },
  { id: 4, label: '03 Workouts' },
  { id: 5, label: '04 Nutrition' },
  { id: 7, label: '05 Pose AI' },
];

export default function TopNavBar() {
  const { activeScreen, setActiveScreen } = useAxion();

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
