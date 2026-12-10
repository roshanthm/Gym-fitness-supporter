import { useState } from 'react';
import { EXERCISE_MEDIA } from '../../data/workoutsData';

export function IconPlay({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7.5 5.6v12.8c0 .8.9 1.3 1.6.9l10.1-6.4c.6-.4.6-1.4 0-1.8L9.1 4.7c-.7-.4-1.6.1-1.6.9z" />
    </svg>
  );
}

export function IconPause({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1.2" />
      <rect x="14" y="5" width="4" height="14" rx="1.2" />
    </svg>
  );
}

export function IconSkip({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M5.5 6.2v11.6c0 .7.8 1.2 1.4.8l8.4-5.8c.5-.3.5-1.2 0-1.6L6.9 5.4c-.6-.4-1.4.1-1.4.8z" />
      <rect x="17.5" y="5.5" width="2.2" height="13" rx="1" />
    </svg>
  );
}

export function IconClock({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 7.5V12l3 1.8" />
    </svg>
  );
}

export function IconDumbbell({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M6.5 9.5v5M17.5 9.5v5M4 10.5v3M20 10.5v3M6.5 12h11"
      />
    </svg>
  );
}

export function IconCamera({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M4 8a2 2 0 012-2h7a2 2 0 012 2v8a2 2 0 01-2 2H6a2 2 0 01-2-2V8z"
      />
    </svg>
  );
}

export function IconCheck({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}

export function IconRefresh({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 4v5h5M20 20v-5h-5M5.6 15A7.5 7.5 0 0019.4 13M18.4 9A7.5 7.5 0 004.6 11"
      />
    </svg>
  );
}

export function IconArrowRight({ className = 'w-3.5 h-3.5' }) {
  return (
    <svg
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-6-6l6 6-6 6" />
    </svg>
  );
}

/**
 * Editorial exercise image surface with graceful local SVG biomechanical fallback
 * if remote Unsplash imagery is unavailable offline.
 */
export function ExerciseMediaBox({
  poseId,
  alt,
  className = 'w-12 h-12 rounded-xl',
  overlayClassName = 'bg-gradient-to-t from-[#0B1622]/70 via-transparent to-transparent',
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const src = EXERCISE_MEDIA[poseId]?.image || '';

  return (
    <div
      className={`relative overflow-hidden bg-[#102132] flex-shrink-0 ${className}`}
    >
      {src && !imgFailed ? (
        <img
          src={src}
          alt={alt || poseId}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#162c42] to-[#0b1622] text-white/35">
          <IconDumbbell className="w-6 h-6" />
        </div>
      )}
      {overlayClassName && (
        <div className={`absolute inset-0 pointer-events-none ${overlayClassName}`} />
      )}
    </div>
  );
}
