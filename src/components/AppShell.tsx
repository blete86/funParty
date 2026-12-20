import { BarChart3, Home, Library, Monitor, PlusCircle, RotateCw, Settings, Smartphone, Tablet, Timer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { applyLayoutModeOrientation, useDisplayPrefs, type LayoutMode } from '../lib/displayPrefs';
import { cn } from '../lib/utils';
import { BrandLogo } from './BrandLogo';
import { VoiceButton } from './VoiceButton';

const NAV = [
  { to: '/', label: 'Inicio', icon: Home, end: true },
  { to: '/juegos', label: 'Juegos', icon: Library },
  { to: '/nueva', label: 'Nueva', icon: PlusCircle },
  { to: '/reloj', label: 'Reloj', icon: Timer },
  { to: '/dashboard', label: 'Stats', icon: BarChart3 },
  { to: '/ajustes', label: 'Ajustes', icon: Settings },
];

const NEXT_MODE: Record<LayoutMode, LayoutMode> = {
  mobile: 'tablet',
  tablet: 'tv',
  tv: 'mobile',
};

const MODE_LABEL: Record<LayoutMode, string> = {
  mobile: 'Móvil',
  tablet: 'Tablet',
  tv: 'TV',
};

export function LayoutModeButton({ compact = false }: { compact?: boolean }) {
  const { layoutMode } = useDisplayPrefs();
  const Icon = layoutMode === 'tv' ? Monitor : layoutMode === 'tablet' ? Tablet : Smartphone;

  return (
    <button
      type="button"
      onClick={() => void applyLayoutModeOrientation(NEXT_MODE[layoutMode])}
      title={`Vista actual: ${MODE_LABEL[layoutMode]}. Toca para cambiar a ${MODE_LABEL[NEXT_MODE[layoutMode]]} (horizontal)`}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-xl border transition-colors',
        compact ? 'size-9' : 'h-9 px-2.5 text-xs font-semibold',
        layoutMode !== 'mobile'
          ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
          : 'border-line-strong bg-surface/80 text-zinc-300 hover:bg-surface-2',
      )}
    >
      <Icon className="size-4 shrink-0" />
      {!compact && <span>{MODE_LABEL[layoutMode]}</span>}
    </button>
  );
}

export function AppShell() {
  const { layoutMode } = useDisplayPrefs();
  const isWide = layoutMode === 'tablet' || layoutMode === 'tv';
  const isTv = layoutMode === 'tv';

  const [isPortraitViewport, setIsPortraitViewport] = useState(false);

  useEffect(() => {
    const check = () => {
      if (typeof window === 'undefined') return;
      setIsPortraitViewport(window.innerHeight > window.innerWidth && window.innerWidth < 900);
    };
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, []);

  return (
    <div className={cn('min-h-dvh bg-[#090A10] text-zinc-100', isTv && 'text-[106%]')}>
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(139,92,246,0.14),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(6,182,212,0.08),transparent_50%)]" />

      {isWide && isPortraitViewport && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#090A10]/95 p-6 text-center backdrop-blur-md">
          <RotateCw className="size-14 animate-spin text-cyan-400" style={{ animationDuration: '4s' }} />
          <h2 className="mt-4 text-2xl font-extrabold">Gira la pantalla en horizontal</h2>
          <p className="mt-2 max-w-xs text-sm text-zinc-400">
            El modo <b>{MODE_LABEL[layoutMode]}</b> está diseñado para verse en formato apaisado (horizontal).
          </p>
          <button
            type="button"
            onClick={() => void applyLayoutModeOrientation('mobile')}
            className="mt-6 rounded-2xl border border-line-strong bg-surface-2 px-5 py-3 text-sm font-bold text-zinc-100 hover:bg-surface-3"
          >
            Volver a modo Móvil vertical
          </button>
        </div>
      )}

      {isWide ? (
        <div className="relative z-10 flex min-h-dvh">
          <aside
            className={cn(
              'sticky top-0 flex h-dvh shrink-0 flex-col items-center justify-between border-r border-[#262a3b]/80 bg-[#0c0d14]/90 py-4 backdrop-blur-xl',
              isTv ? 'w-26 px-2.5' : 'w-20 px-2',
            )}
          >
            <NavLink to="/" aria-label="Fun Party Inicio" className="mt-1">
              <BrandLogo size={isTv ? 'lg' : 'md'} />
            </NavLink>

            <nav className="flex w-full flex-col gap-1.5">
              {NAV.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    cn(
                      'flex flex-col items-center justify-center gap-1 rounded-2xl py-2.5 text-[11px] font-semibold transition-colors',
                      isTv && 'py-3 text-xs',
                      isActive ? 'bg-violet-500/20 text-violet-200' : 'text-zinc-500 hover:bg-white/5 hover:text-zinc-200',
                    )
                  }
                >
                  <Icon className={cn(isTv ? 'size-6' : 'size-5')} />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>

            <LayoutModeButton />
          </aside>

          <main
            className={cn(
              'mx-auto w-full flex-1 px-6 pt-5 pb-28',
              isTv ? 'max-w-[1600px] px-10 pt-7' : 'max-w-6xl',
            )}
          >
            <Outlet />
          </main>
        </div>
      ) : (
        <>
          <main className="relative z-10 mx-auto w-full max-w-2xl px-4 pt-4 pb-36">
            <Outlet />
          </main>
          <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-[#262a3b]/80 bg-[#0c0d14]/85 backdrop-blur-xl">
            <div className="mx-auto flex max-w-2xl">
              {NAV.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    cn(
                      'flex h-[60px] flex-1 flex-col items-center justify-center gap-1 text-[10.5px] font-semibold transition-colors',
                      isActive ? 'text-violet-300' : 'text-zinc-500 hover:text-zinc-300',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={cn(
                          'flex h-7 w-10 items-center justify-center rounded-[14px]',
                          isActive && 'bg-violet-500/15',
                        )}
                      >
                        <Icon className="size-[18px]" />
                      </span>
                      {label}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </nav>
        </>
      )}

      <VoiceButton />
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <header className="mb-5 flex items-start justify-between gap-3">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-zinc-50">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-400">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}
