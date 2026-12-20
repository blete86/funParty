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
  const dim = size === 'sm' ? 'size-9' : size === 'lg' ? 'size-15' : 'size-12';
  const baseUrl = import.meta.env.BASE_URL || './';

  return (
    <div className={cn('relative inline-flex shrink-0 items-center justify-center select-none', dim, className)}>
      <img
        src={`${baseUrl}logos/${activeId}-192.png`}
        alt="Fun Party"
        className="h-full w-full object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.35)]"
      />
    </div>
  );
}
