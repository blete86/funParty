import { useAppearance, type LogoId } from '../lib/themes';
import { cn } from '../lib/utils';

export function BrandLogo({
  logoId: explicitLogo,
  className,
  size = 'md',
}: {
  logoId?: LogoId;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const { logoId: currentLogo } = useAppearance();
  const activeId = explicitLogo ?? currentLogo;
  const dim = size === 'sm' ? 'size-8' : size === 'lg' ? 'size-14' : 'size-11';
  const baseUrl = import.meta.env.BASE_URL || './';

  if (activeId === 'logo-5') {
    return (
      <div className={cn('relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-surface-2 p-1 shadow-lg select-none', dim, className)}>
        <img src={`${baseUrl}logos/emblem-5.png`} alt="Fun Party" className="h-full w-full object-contain" />
      </div>
    );
  }

  return (
    <div
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-2xl shadow-[0_6px_20px_-4px_rgba(0,0,0,0.65)] ring-1 ring-white/15 select-none',
        dim,
        className,
      )}
    >
      <img
        src={`${baseUrl}logos/${activeId}-192.png`}
        alt="Fun Party"
        className="h-full w-full object-cover"
      />
    </div>
  );
}
