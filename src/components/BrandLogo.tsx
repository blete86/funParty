import { cn } from '../lib/utils';

export function BrandLogo({ className, size = 'md' }: { className?: string; size?: 'sm' | 'md' | 'lg' }) {
  const dim = size === 'sm' ? 'size-8' : size === 'lg' ? 'size-14' : 'size-11';
  return (
    <div className={cn('relative inline-flex shrink-0 items-center justify-center select-none', dim, className)}>
      <svg viewBox="0 0 96 96" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-full w-full drop-shadow-[0_6px_18px_rgba(139,92,246,0.45)]">
        <defs>
          <linearGradient id="fp-card-left" x1="12" y1="14" x2="54" y2="76" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#DDD6FE" />
          </linearGradient>
          <linearGradient id="fp-card-right" x1="38" y1="16" x2="84" y2="78" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A855F7" />
            <stop offset="55%" stopColor="#7C3AED" />
            <stop offset="100%" stopColor="#06B6D4" />
          </linearGradient>
          <linearGradient id="fp-die-bg" x1="30" y1="42" x2="68" y2="86" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1E1B4B" />
            <stop offset="100%" stopColor="#090A10" />
          </linearGradient>
        </defs>
        <g transform="rotate(-15 36 46)">
          <rect x="16" y="16" width="38" height="54" rx="9" fill="url(#fp-card-left)" />
          <path d="M25 25 L27.5 29.5 L25 34 L22.5 29.5 Z" fill="#7C3AED" />
        </g>
        <g transform="rotate(13 60 48)">
          <rect x="42" y="18" width="38" height="54" rx="9" fill="url(#fp-card-right)" stroke="#67E8F9" strokeWidth="1.8" />
          <circle cx="69" cy="29" r="3" fill="#FDE68A" />
        </g>
        <rect x="30" y="44" width="36" height="36" rx="10" fill="url(#fp-die-bg)" stroke="#22D3EE" strokeWidth="2.4" />
        <circle cx="48" cy="62" r="7" fill="#F43F5E" />
        <circle cx="45.8" cy="59.8" r="2.2" fill="#FFE4E6" fillOpacity="0.65" />
        <circle cx="38" cy="52" r="2" fill="#C4B5FD" />
        <circle cx="58" cy="52" r="2" fill="#C4B5FD" />
        <circle cx="38" cy="72" r="2" fill="#C4B5FD" />
        <circle cx="58" cy="72" r="2" fill="#C4B5FD" />
        <path d="M21 8 L23.2 14.8 L30 17 L23.2 19.2 L21 26 L18.8 19.2 L12 17 L18.8 14.8 Z" fill="#FBBF24" />
      </svg>
    </div>
  );
}
