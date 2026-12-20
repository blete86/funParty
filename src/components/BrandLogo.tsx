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
  const dim = size === 'sm' ? 'size-8 rounded-xl' : size === 'lg' ? 'size-14 rounded-2xl' : 'size-11 rounded-2xl';
  const baseUrl = import.meta.env.BASE_URL || './';

  return (
    <div
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden shadow-[0_8px_22px_-6px_rgba(0,0,0,0.45)] ring-1 ring-line-strong select-none',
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
