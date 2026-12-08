import { useAxion } from '../../context/AxionContext';

export default function ToastBanner() {
  const { toastMsg, toastVisible } = useAxion();

  return (
    <div id="toast-banner" className={`toast-wrap${toastVisible ? ' show' : ''}`}>
      <div className="px-4 py-2.5 rounded-full bg-[#0B1622]/95 text-white text-xs font-medium shadow-xl border border-white/15 flex items-center gap-2 backdrop-blur-md">
        <span className="w-2 h-2 rounded-full bg-[#FF6A1A]" />
        <span id="toast-text">{toastMsg}</span>
      </div>
    </div>
  );
}
