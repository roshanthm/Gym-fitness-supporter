import { useAxion } from '../../context/AxionContext';

export default function BottomDock({ items }) {
  const { setActiveScreen } = useAxion();

  return (
    <div className="px-4 pb-2.5 pt-1.5 mt-auto">
      <div className="dock-bar">
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            title={item.title}
            onClick={() => setActiveScreen(item.target)}
            className={`dock-btn ${item.variantClass || 'glass-btn'}`}
          >
            {item.icon}
          </button>
        ))}
      </div>
      <div className="home-indicator" />
    </div>
  );
}
