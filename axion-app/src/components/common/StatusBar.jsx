export default function StatusBar({ showWifi = true, rightBadge = null }) {
  return (
    <div className="status-bar">
      <span>9:40 PM</span>
      <div className="flex items-center gap-1.5">
        {rightBadge}
        <svg className="w-3.5 h-3" viewBox="0 0 16 12" fill="currentColor">
          <rect x="0" y="8" width="2.5" height="4" rx="0.8" />
          <rect x="4" y="6" width="2.5" height="6" rx="0.8" />
          <rect x="8" y="3" width="2.5" height="9" rx="0.8" />
          <rect x="12" y="0" width="2.5" height="12" rx="0.8" opacity="0.45" />
        </svg>
        {showWifi && (
          <svg className="w-3.5 h-3" viewBox="0 0 16 12" fill="currentColor">
            <path d="M8 9.6a1.4 1.4 0 100 2.8 1.4 1.4 0 000-2.8zm-3.6-2.1a5.2 5.2 0 017.2 0l1.1-1.2a6.8 6.8 0 00-9.4 0l1.1 1.2zm-2.5-2.6a8.8 8.8 0 0112.2 0l1.1-1.2a10.4 10.4 0 00-14.4 0l1.1 1.2z" />
          </svg>
        )}
        <div className="w-5 h-2.5 rounded-[3px] border border-white/60 p-[1px] flex items-center">
          <div className="w-full h-full bg-white rounded-[1.5px]" />
        </div>
      </div>
    </div>
  );
}
