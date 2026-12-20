import { BarChart3, Home, Library, Monitor, Moon, PlusCircle, RotateCw, Settings, Smartphone, Sun, Tablet, Timer } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { applyLayoutModeOrientation, useDisplayPrefs, type LayoutMode } from '../lib/displayPrefs';
import { saveAppearance, useAppearance } from '../lib/themes';
import { useTvRemoteNavigation } from '../lib/tvRemote';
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

export function QuickSchemeButton({ compact = true }: { compact?: boolean }) {
  const { colorScheme } = useAppearance();
  const isLight = colorScheme === 'light';
  return (
    <button
      type="button"
      onClick={() => saveAppearance({ colorScheme: isLight ? 'dark' : 'light' })}
      aria-label={isLight ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro'}
      title={isLight ? 'Modo Claro activo · Toca para Modo Oscuro' : 'Modo Oscuro activo · Toca para Modo Claro'}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-surface/90 text-zinc-200 transition-colors hover:bg-surface-2',
        compact ? 'size-9' : 'h-9 px-2.5 text-xs font-semibold',
      )}
    >
      {isLight ? <Sun className="size-4 text-amber-500" /> : <Moon className="size-4 text-violet-400" />}
      {!compact && <span>{isLight ? 'Claro' : 'Oscuro'}</span>}
    </button>
  );
}

export function LayoutModeButton({ compact = false }: { compact?: boolean }) {
  const { layoutMode } = useDisplayPrefs();
  const Icon = layoutMode === 'tv' ? Monitor : layoutMode === 'tablet' ? Tablet : Smartphone;

  return (
    <button
      type="button"
      onClick={() => void applyLayoutModeOrientation(NEXT_MODE[layoutMode])}
      title={`Vista actual: ${MODE_LABEL[layoutMode]}. Toca para cambiar a ${MODE_LABEL[NEXT_MODE[layoutMode]]}`}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-xl border transition-colors',
        compact ? 'size-9' : 'h-9 px-2.5 text-xs font-semibold',
        'border-violet-500/50 bg-violet-500/15 text-violet-300 shadow-[0_0_18px_-6px_var(--color-violet-500)] hover:bg-violet-500/25',
      )}
    >
      <Icon className="size-4 shrink-0" />
      {!compact && <span>{MODE_LABEL[layoutMode]}</span>}
    </button>
  );
}

export function AppShell() {
  useTvRemoteNavigation();
  const { layoutMode } = useDisplayPrefs();
  const { designSystem } = useAppearance();
  const isPrisma = designSystem === 'prisma';
  const isNova = designSystem === 'nova';
  const forcedWide = layoutMode === 'tablet' || layoutMode === 'tv';
  const isTv = layoutMode === 'tv';

  const [viewport, setViewport] = useState({ w: 390, h: 844 });

  useEffect(() => {
    const check = () => {
      if (typeof window === 'undefined') return;
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, []);

  const isPortraitSmall = viewport.h > viewport.w && viewport.w < 820;
  const isLandscapeViewport = viewport.w >= 700 && viewport.w > viewport.h;
  const useWideLayout = forcedWide || ((isNova || isPrisma) && isLandscapeViewport);

  return (
    <div className={cn('min-h-dvh bg-page text-zinc-100', isTv && 'text-[108%]')}>
      {/* Fondo ambiental: malla Aurora tricolor en Prisma, doble elipse en Nova/Clásico */}
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background: isPrisma
            ? 'radial-gradient(circle at 12% 10%, var(--theme-glow-1), transparent 46%), radial-gradient(circle at 88% 18%, var(--theme-glow-2), transparent 44%), radial-gradient(circle at 52% 92%, var(--theme-glow-3), transparent 50%)'
            : 'radial-gradient(ellipse at top left, var(--theme-glow-1), transparent 55%), radial-gradient(ellipse at bottom right, var(--theme-glow-2), transparent 50%)',
        }}
      />

      {forcedWide && isPortraitSmall && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-page/95 p-6 text-center backdrop-blur-md">
          <RotateCw className="size-14 animate-spin text-violet-400" style={{ animationDuration: '4s' }} />
          <h2 className="mt-4 text-2xl font-extrabold text-zinc-50">Gira la pantalla en horizontal</h2>
          <p className="mt-2 max-w-xs text-sm text-zinc-400">
            El modo <b>{MODE_LABEL[layoutMode]}</b> está optimizado para formato apaisado (horizontal).
          </p>
          <button
            type="button"
            onClick={() => void applyLayoutModeOrientation('mobile')}
            className="mt-6 rounded-2xl border border-line-strong bg-surface-2 px-5 py-3 text-sm font-bold text-zinc-100 hover:bg-surface-3"
          >
            Usar en modo Móvil vertical
          </button>
        </div>
      )}

      {/* ARQUITECTURA 1: PRISMA AURORA EN HORIZONTAL / TABLET / TV -> Barra Superior Flotante de Cristal (Top Command Deck) */}
      {isPrisma && useWideLayout ? (
        <div className="relative z-10 flex min-h-dvh flex-col">
          <header className="sticky top-0 z-40 px-4 pt-3 sm:px-8">
            <div
              className={cn(
                'mx-auto flex items-center justify-between gap-3 rounded-[24px] border border-line-strong/70 bg-[var(--color-nav)]/85 px-4 py-2 shadow-[0_14px_38px_-14px_rgba(0,0,0,0.55)] backdrop-blur-2xl',
                isTv ? 'max-w-[1640px] py-2.5' : 'max-w-6xl',
              )}
            >
              <NavLink to="/" className="flex shrink-0 items-center gap-2.5">
                <BrandLogo size={isTv ? 'md' : 'sm'} />
                <span className="hidden text-base font-black tracking-tight text-zinc-50 sm:inline">Fun Party</span>
              </NavLink>

              <nav className="no-scrollbar flex items-center gap-1 overflow-x-auto py-0.5">
                {NAV.map(({ to, label, icon: Icon, end }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                      cn(
                        'relative flex shrink-0 items-center gap-2 rounded-2xl px-3.5 py-2 text-xs font-extrabold transition-colors',
                        isTv && 'px-4 py-2.5 text-sm',
                        isActive ? 'text-white' : 'text-zinc-400 hover:text-zinc-100',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <motion.span
                            layoutId="prisma-top-nav-pill"
                            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                            className="pointer-events-none absolute inset-0 -z-10 rounded-2xl shadow-md"
                            style={{
                              background:
                                'linear-gradient(135deg, var(--color-violet-600), color-mix(in srgb, var(--color-violet-500) 60%, var(--color-secondary-500)))',
                            }}
                          />
                        )}
                        <Icon className="size-4 shrink-0" />
                        <span>{label}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </nav>

              <div className="flex shrink-0 items-center gap-1.5">
                <QuickSchemeButton compact />
                <LayoutModeButton />
              </div>
            </div>
          </header>

          <main
            className={cn(
              'mx-auto w-full min-w-0 flex-1 px-5 pt-5 pb-28 sm:px-8',
              isTv ? 'max-w-[1640px] pt-7' : 'max-w-6xl',
            )}
          >
            <Outlet />
          </main>
        </div>
      ) : useWideLayout ? (
        /* ARQUITECTURA 2: NOVA / CLÁSICO EN HORIZONTAL -> Barra Lateral Izquierda */
        <div className="relative z-10 flex min-h-dvh">
          <aside
            className={cn(
              'sticky top-0 flex h-dvh shrink-0 flex-col items-center justify-between border-r border-line bg-[var(--color-nav)]/92 py-3.5 backdrop-blur-xl',
              isTv ? 'w-28 px-3' : 'w-22 px-2',
            )}
          >
            <NavLink to="/" aria-label="Fun Party Inicio" className="mt-0.5 shrink-0">
              <BrandLogo size={isTv ? 'lg' : 'md'} />
            </NavLink>

            <nav className="no-scrollbar my-2 flex w-full flex-1 flex-col justify-center gap-1 overflow-y-auto">
              {NAV.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    cn(
                      'flex flex-col items-center justify-center gap-1 rounded-2xl py-2 text-[11px] font-bold transition-all',
                      isTv && 'py-2.5 text-xs',
                      isActive
                        ? 'bg-violet-600 text-white shadow-md'
                        : 'text-zinc-400 hover:bg-surface-2 hover:text-zinc-100',
                    )
                  }
                >
                  <Icon className={cn(isTv ? 'size-6' : 'size-5')} />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>

            <div className="flex shrink-0 flex-col items-center gap-1.5">
              <QuickSchemeButton compact />
              <LayoutModeButton />
            </div>
          </aside>

          <main
            className={cn(
              'mx-auto w-full min-w-0 flex-1 px-5 pt-5 pb-28 sm:px-7',
              isTv ? 'max-w-[1640px] px-10 pt-7' : 'max-w-6xl',
            )}
          >
            <Outlet />
          </main>
        </div>
      ) : (
        /* ARQUITECTURA VERTICAL MÓVIL (con isla cápsula animada en Prisma) */
        <>
          <main className="relative z-10 mx-auto w-full max-w-2xl px-4 pt-4 pb-40">
            <Outlet />
          </main>
          <nav
            className={cn(
              'safe-bottom fixed inset-x-0 bottom-0 z-40 backdrop-blur-xl',
              isPrisma || isNova ? 'px-3 pb-2.5' : 'border-t border-line bg-[var(--color-nav)]/88',
            )}
          >
            <div
              className={cn(
                'mx-auto flex max-w-2xl',
                isPrisma
                  ? 'rounded-full border border-line-strong/80 bg-[var(--color-nav)]/90 p-1.5 shadow-[0_16px_42px_-8px_rgba(0,0,0,0.6)] backdrop-blur-2xl'
                  : isNova
                    ? 'rounded-[22px] border border-line-strong/80 bg-[var(--color-nav)]/92 p-1 shadow-[0_12px_34px_-8px_rgba(0,0,0,0.45)]'
                    : '',
              )}
            >
              {NAV.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) =>
                    cn(
                      'relative flex flex-1 flex-col items-center justify-center gap-0.5 font-bold transition-colors',
                      isPrisma
                        ? 'h-[52px] rounded-full text-[10px]'
                        : isNova
                          ? 'h-[56px] rounded-2xl text-[10.5px]'
                          : 'h-[60px] text-[10.5px]',
                      isActive
                        ? isPrisma || isNova
                          ? 'text-white'
                          : 'text-violet-300'
                        : 'text-zinc-400 hover:text-zinc-100',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && isPrisma && (
                        <motion.span
                          layoutId="prisma-mobile-nav-pill"
                          transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                          className="pointer-events-none absolute inset-0 -z-10 rounded-full shadow-md"
                          style={{
                            background:
                              'linear-gradient(135deg, var(--color-violet-600), color-mix(in srgb, var(--color-violet-500) 60%, var(--color-secondary-500)))',
                          }}
                        />
                      )}
                      {isActive && isNova && (
                        <span className="pointer-events-none absolute inset-0 -z-10 rounded-2xl bg-violet-600 shadow-sm" />
                      )}
                      <span
                        className={cn(
                          'flex h-5.5 w-8 items-center justify-center rounded-xl',
                          !isNova && !isPrisma && isActive && 'bg-violet-500/15',
                        )}
                      >
                        <Icon className="size-[18px]" />
                      </span>
                      <span>{label}</span>
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </nav>
        </>
      )}

      <VoiceButton sideRailActive={useWideLayout} />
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
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-zinc-50">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-400">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </header>
  );
}
