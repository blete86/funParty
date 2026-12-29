import { useQueryClient } from '@tanstack/react-query';
import { BarChart3, Cloud, Eye, Gamepad2, Home, Library, Loader2, Monitor, Moon, PlusCircle, RotateCw, Settings, Smartphone, Sun, Tablet, Timer } from 'lucide-react';
import { motion } from 'motion/react';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { toast } from 'sonner';
import { getCloudSyncStatus, onCloudSyncStateChange, runEncryptedCloudSync } from '../lib/cloudSync';
import { applyLayoutModeOrientation, useDisplayPrefs, type LayoutMode } from '../lib/displayPrefs';
import {
  AUTO_VIEW_ONLY_TRIGGERED_EVENT,
  checkAndApplyAutoViewOnlyTimeout,
  getAutoViewOnlyMinutes,
  useViewOnlyMode,
} from '../lib/editLock';
import { saveAppearance, useAppearance } from '../lib/themes';
import { useTvRemoteNavigation } from '../lib/tvRemote';
import { cn } from '../lib/utils';
import { APP_VERSION } from '../lib/version';
import { VOICE_CONFIG_EVENT } from '../lib/voiceConfig';
import { BrandLogo } from './BrandLogo';
import { VoiceButton } from './VoiceButton';

const NAV = [
  { to: '/', label: 'Inicio', icon: Home, end: true },
  { to: '/juegos', label: 'Juegos', icon: Library },
  { to: '/nueva', label: 'Nueva', icon: PlusCircle },
  { to: '/reloj', label: 'Reloj', icon: Timer },
  { to: '/dashboard', label: 'Stats', icon: BarChart3 },
  { to: '/jugar', label: 'Salón', icon: Gamepad2 },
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

const WideLayoutContext = createContext<boolean>(false);

export function useIsWideShell(): boolean {
  return useContext(WideLayoutContext);
}

/** Botón rápido global de sincronización cifrada en la nube (accesible desde cualquier sección). */
export function CloudSyncButton({ compact = true }: { compact?: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [cloud, setCloud] = useState(() => getCloudSyncStatus());

  useEffect(() => onCloudSyncStateChange(setCloud), []);

  async function handleClick() {
    if (!cloud.ready) {
      navigate('/ajustes?tab=nube');
      return;
    }
    if (cloud.syncing) return;
    try {
      const msg = await runEncryptedCloudSync('merge', undefined, async () => {
        window.dispatchEvent(new Event(VOICE_CONFIG_EVENT));
        await qc.resetQueries();
      });
      toast.success(msg);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const syncedDotColor = cloud.syncing
    ? 'bg-amber-400'
    : cloud.ready && cloud.lastSyncIso
      ? 'bg-emerald-400'
      : cloud.configured
        ? 'bg-amber-400'
        : 'bg-zinc-600';

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      aria-label={cloud.badgeText}
      title={cloud.ready ? `${cloud.badgeText} (toca para sincronizar)` : 'Configurar sincronización en la nube'}
      className={cn(
        'relative inline-flex items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-surface/90 text-zinc-200 transition-colors hover:bg-surface-2',
        compact ? 'size-9' : 'h-9 px-2.5 text-xs font-semibold',
      )}
    >
      {cloud.syncing ? (
        <Loader2 className="size-4 shrink-0 animate-spin text-violet-400" />
      ) : (
        <Cloud className={cn('size-4 shrink-0', cloud.ready ? 'text-violet-400' : 'text-zinc-500')} />
      )}
      {!compact && <span>Nube</span>}
      <span className={cn('absolute -top-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-page', syncedDotColor)} />
    </button>
  );
}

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

/** Trío de controles rápidos globales (Sincronización Nube + Modo Claro/Oscuro + Móvil/Tablet/TV). */
export function ViewOnlyIndicatorBadge() {
  const [viewOnly] = useViewOnlyMode();
  const navigate = useNavigate();
  if (!viewOnly) return null;
  return (
    <button
      type="button"
      onClick={() => navigate('/ajustes')}
      title="Modo Visualización activo (edición bloqueada). Toca para ir a Ajustes y activar Modo Edición."
      className="inline-flex h-9 items-center gap-1 rounded-xl border border-amber-400/50 bg-amber-500/15 px-2.5 text-[11px] font-extrabold text-amber-200 transition-colors hover:bg-amber-500/25"
    >
      <Eye className="size-3.5 text-amber-300" />
      <span className="hidden sm:inline">Visualización</span>
    </button>
  );
}

export function GlobalQuickControls({ compactLayout = false }: { compactLayout?: boolean }) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <ViewOnlyIndicatorBadge />
      <CloudSyncButton compact />
      <QuickSchemeButton compact />
      <LayoutModeButton compact={compactLayout} />
    </div>
  );
}


const savedScrollPositions = new Map<string, number>();

function resetViewportScrollToTop() {
  if (typeof window === 'undefined') return;
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

/**
 * Gestiona el scroll entre pantallas y el bloqueo automático a Modo Visualización tras 15 min sin modificaciones:
 * - Al navegar a cualquier sección nueva, ficha, partida, juego del Salón o pestaña, sube siempre el scroll arriba del todo (0, 0)
 *   para que jamás herede el scroll bajo de la pantalla anterior.
 * - Al pulsar «Atrás» (POP) hacia el catálogo `/juegos`, restaura la altura exacta donde estabas leyendo.
 */
function useShellScrollAndAutoLock() {
  const location = useLocation();
  const navType = useNavigationType();
  const routeViewKey = `${location.pathname}${location.search}`;
  const currentKeyRef = useRef(routeViewKey);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    const onScroll = () => {
      savedScrollPositions.set(currentKeyRef.current, window.scrollY || document.documentElement.scrollTop || 0);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useLayoutEffect(() => {
    currentKeyRef.current = routeViewKey;

    if (navType === 'POP' && location.pathname === '/juegos') {
      const prevY = savedScrollPositions.get(routeViewKey) ?? 0;
      requestAnimationFrame(() => {
        window.scrollTo({ top: prevY, left: 0, behavior: 'instant' as ScrollBehavior });
      });
      return;
    }

    resetViewportScrollToTop();
    const raf = requestAnimationFrame(() => resetViewportScrollToTop());
    return () => cancelAnimationFrame(raf);
  }, [routeViewKey, navType, location.pathname]);

  // Vigilante global de los 15 minutos sin modificaciones -> pasa solo a Modo Visualización
  useEffect(() => {
    checkAndApplyAutoViewOnlyTimeout();

    const onAutoLocked = () => {
      toast.message(`🔒 Modo Visualización activado automáticamente tras ${getAutoViewOnlyMinutes()} min sin modificaciones`);
    };
    const onWakeCheck = () => {
      if (document.visibilityState === 'visible') {
        checkAndApplyAutoViewOnlyTimeout();
      }
    };

    const interval = window.setInterval(() => {
      checkAndApplyAutoViewOnlyTimeout();
    }, 10_000);

    window.addEventListener(AUTO_VIEW_ONLY_TRIGGERED_EVENT, onAutoLocked);
    window.addEventListener('focus', onWakeCheck);
    document.addEventListener('visibilitychange', onWakeCheck);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener(AUTO_VIEW_ONLY_TRIGGERED_EVENT, onAutoLocked);
      window.removeEventListener('focus', onWakeCheck);
      document.removeEventListener('visibilitychange', onWakeCheck);
    };
  }, []);
}

export function AppShell() {
  useTvRemoteNavigation();
  useShellScrollAndAutoLock();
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
    <WideLayoutContext.Provider value={useWideLayout}>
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
                <span className="hidden rounded-md border border-line bg-surface-2/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-zinc-400 md:inline">v{APP_VERSION}</span>
                </NavLink>

                <nav className="no-scrollbar flex items-center gap-1 overflow-x-auto py-0.5">
                  {NAV.map(({ to, label, icon: Icon, end }) => (
                    <NavLink
                      key={to}
                      to={to}
                      end={end}
                      onClick={() => resetViewportScrollToTop()}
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
                  <ViewOnlyIndicatorBadge />
                  <CloudSyncButton compact />
                  <QuickSchemeButton compact />
                  <LayoutModeButton />
                </div>
              </div>
            </header>

            <main
              className={cn(
                'mx-auto w-full min-w-0 flex-1 px-5 pt-3.5 pb-24 sm:px-8',
                isTv ? 'max-w-[1640px] pt-4' : 'max-w-6xl',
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
                isTv ? 'w-28 px-3' : 'w-24 px-2',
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
                    onClick={() => resetViewportScrollToTop()}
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
                <ViewOnlyIndicatorBadge />
                <span className="font-mono text-[10px] font-bold text-zinc-500">v{APP_VERSION}</span>
                <div className="flex items-center justify-center gap-1.5">
                  <CloudSyncButton compact />
                  <QuickSchemeButton compact />
                </div>
                <LayoutModeButton />
              </div>
            </aside>

            <main
              className={cn(
                'mx-auto w-full min-w-0 flex-1 px-5 pt-3.5 pb-24 sm:px-7',
                isTv ? 'max-w-[1640px] px-10 pt-4' : 'max-w-6xl',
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
                    onClick={() => resetViewportScrollToTop()}
                    className={({ isActive }) =>
                      cn(
                        'relative flex flex-1 flex-col items-center justify-center gap-0.5 font-bold transition-colors',
                        isPrisma
                          ? 'h-[52px] rounded-full text-[9.5px] min-[400px]:text-[10px]'
                          : isNova
                            ? 'h-[56px] rounded-2xl text-[9.5px] min-[400px]:text-[10.5px]'
                            : 'h-[60px] text-[9.5px] min-[400px]:text-[10.5px]',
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
    </WideLayoutContext.Provider>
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
  const isWideShell = useIsWideShell();

  if (!isWideShell) {
    return (
      <header className="mb-5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <p className="eyebrow min-w-0 truncate">{eyebrow}</p>
          <GlobalQuickControls compactLayout />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <h1 className="min-w-0 text-3xl font-extrabold tracking-tight text-zinc-50">{title}</h1>
          {action && <div className="shrink-0">{action}</div>}
        </div>
        {subtitle && <p className="text-sm leading-relaxed text-zinc-400">{subtitle}</p>}
      </header>
    );
  }

  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-[200px] flex-1">
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-zinc-50">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-400">{subtitle}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center justify-end gap-1.5">{action}</div>}
    </header>
  );
}
