import { useAxion } from '../../context/AxionContext';

const MODES = [
  { id: 'desktop', label: 'Desktop' },
  { id: 'mobile', label: 'Mobile Preview' },
  { id: 'presentation', label: 'Presentation' },
];

export default function ModeSwitcher() {
  const { viewMode, switchViewMode } = useAxion();

  if (viewMode === 'presentation') {
    return null;
  }

  return (
    <div
      role="group"
      aria-label="Presentation Mode Selector"
      className="mode-switcher"
    >
      {MODES.map((m) => (
        <button
          key={m.id}
          id={`mode-btn-${m.id}`}
          type="button"
          onClick={() => switchViewMode(m.id)}
          className={`mode-pill${viewMode === m.id ? ' active' : ''}`}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}
