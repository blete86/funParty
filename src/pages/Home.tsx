import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Cloud, Loader2, Mic, Plus, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { LayoutModeButton, QuickSchemeButton } from '../components/AppShell';
import { BrandLogo } from '../components/BrandLogo';
import { GameIcon } from '../components/GameIcon';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { MagneticButton } from '../components/ui/MagneticButton';
import { useGames, useMatches } from '../hooks/queries';
import { getCloudSyncStatus, onCloudSyncStateChange, runEncryptedCloudSync } from '../lib/cloudSync';
import { useDisplayPrefs } from '../lib/displayPrefs';
import { useAppearance } from '../lib/themes';
import { cn, joinNames } from '../lib/utils';

export default function Home() {
  const { data: matches = [], isSuccess } = useMatches();
  const { data: games = [] } = useGames();
  const { layoutMode } = useDisplayPrefs();
  const { designSystem } = useAppearance();
  const isPrisma = designSystem === 'prisma';

  const [winWide, setWinWide] = useState(false);
  useEffect(() => {
    const check = () => setWinWide(window.innerWidth >= 760 && window.innerWidth > window.innerHeight);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const isWide = layoutMode !== 'mobile' || winWide;
  const active = matches.filter((m) => m.status === 'active');

  const qc = useQueryClient();
  const navigate = useNavigate();
  const [cloud, setCloud] = useState(() => getCloudSyncStatus());

  useEffect(() => onCloudSyncStateChange(setCloud), []);

  async function handleCloudIconClick() {
    if (!cloud.ready) {
      navigate('/ajustes?tab=nube');
      return;
    }
    if (cloud.syncing) return;
    try {
      const msg = await runEncryptedCloudSync('merge', undefined, () => qc.invalidateQueries());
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

  const topControls = (
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onClick={() => void handleCloudIconClick()}
        aria-label={cloud.badgeText}
        title={cloud.ready ? `${cloud.badgeText} (toca para sincronizar)` : 'Configurar sincronización en la nube'}
        className="relative flex size-9 items-center justify-center rounded-xl border border-line-strong bg-surface/85 text-zinc-200 transition-colors hover:bg-surface-2"
      >
        {cloud.syncing ? (
          <Loader2 className="size-4 animate-spin text-violet-400" />
        ) : (
          <Cloud className={cn('size-4', cloud.ready ? 'text-violet-400' : 'text-zinc-500')} />
        )}
        <span className={cn('absolute -top-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-page', syncedDotColor)} />
      </button>
      <QuickSchemeButton compact />
      <LayoutModeButton />
    </div>
  );

  // Diseño creado desde cero: PRISMA · AURORA STUDIO (asimétrico en horizontal, hero degradado con botón magnético en vertical)
  if (isPrisma) {
    return (
      <div className={cn('space-y-6', isWide && 'grid grid-cols-12 items-start gap-6 space-y-0')}>
        {/* Panel Hero Aurora */}
        <section
          className={cn(
            'relative overflow-hidden rounded-[30px] border border-line-strong/75 p-5 shadow-[0_22px_50px_-18px_rgba(0,0,0,0.55)] sm:p-6',
            isWide && 'col-span-5 sticky top-20',
          )}
          style={{
            background:
              'linear-gradient(135deg, color-mix(in srgb, var(--color-surface) 74%, var(--color-violet-600) 26%) 0%, color-mix(in srgb, var(--color-surface) 84%, var(--color-secondary-500) 16%) 100%)',
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <BrandLogo size="lg" />
            {!isWide && topControls}
            {isWide && (
              <button
                type="button"
                onClick={() => void handleCloudIconClick()}
                title={cloud.badgeText}
                className="relative flex size-9 items-center justify-center rounded-xl border border-line-strong bg-surface/80 text-zinc-200 hover:bg-surface-2"
              >
                {cloud.syncing ? (
                  <Loader2 className="size-4 animate-spin text-violet-400" />
                ) : (
                  <Cloud className={cn('size-4', cloud.ready ? 'text-violet-400' : 'text-zinc-500')} />
                )}
                <span className={cn('absolute -top-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-page', syncedDotColor)} />
              </button>
            )}
          </div>

          <div className="mt-4">
            <p className="eyebrow inline-flex items-center gap-1.5">
              <Sparkles className="size-3.5 text-violet-400" /> Puntuaciones de Juegos
            </p>
            <h1 className="mt-1 text-4xl font-black tracking-tight text-zinc-50 sm:text-5xl">Fun Party</h1>
            <p className="mt-2.5 text-sm leading-relaxed text-zinc-300">
              Reúnete con amigos y familia, coge tus juegos favoritos y comienza la diversión...
            </p>
          </div>

          <MagneticButton
            onClick={() => navigate('/nueva')}
            className="mt-5 flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl font-extrabold text-white shadow-[0_14px_32px_-8px_var(--color-violet-500)]"
          >
            <span
              className="flex h-full w-full items-center justify-center gap-2 rounded-2xl px-5"
              style={{
                background:
                  'linear-gradient(135deg, var(--color-violet-600) 0%, color-mix(in srgb, var(--color-violet-500) 55%, var(--color-secondary-500)) 100%)',
              }}
            >
              <Plus className="size-5 stroke-[2.6]" /> Nueva partida
            </span>
          </MagneticButton>

          <Link
            to="/ajustes?tab=voz"
            className="mt-3.5 flex items-center gap-2.5 rounded-2xl border border-line-strong/60 bg-surface/65 px-3.5 py-2.5 text-xs text-zinc-200 backdrop-blur-md transition-colors hover:bg-surface"
          >
            <Mic className="size-4 shrink-0 text-violet-400" />
            <span className="flex-1 truncate">Comandos por voz activos · Ver y personalizar frases</span>
            <ChevronRight className="size-4 shrink-0 text-zinc-400" />
          </Link>
        </section>

        {/* Columna derecha / inferior: Partidas en curso con Esqueleto que revela */}
        <section className={cn(isWide && 'col-span-7')}>
          <div className="mb-3.5 flex items-center justify-between">
            <h2 className="text-xl font-extrabold tracking-tight text-zinc-50">Partidas en curso</h2>
            <span className="rounded-full border border-line bg-surface px-2.5 py-0.5 font-mono text-xs font-bold text-violet-400">
              {active.length}
            </span>
          </div>

          {!isSuccess ? (
            <div className="space-y-2.5">
              <div className="skeleton-reveal h-24 rounded-[26px]" />
              <div className="skeleton-reveal h-24 rounded-[26px]" />
            </div>
          ) : active.length === 0 ? (
            <div className="card border-dashed p-6 text-center text-sm text-zinc-400">
              No hay partidas abiertas ahora mismo. Pulsa <b>Nueva partida</b> o usa el botón flotante del micrófono y di
              «Crea una partida de Dados con los jugadores habituales».
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-3">
              {active.map((m) => {
                const game = games.find((g) => g.id === m.game_id);
                const turn = m.players.find((p) => p.id === m.current_player_id);
                const leaders = m.ranking
                  .filter((r) => r.position === 1)
                  .map((r) => m.players.find((p) => p.id === r.player_id)?.name ?? '');
                return (
                  <li key={m.id}>
                    <Link
                      to={`/partida/${m.id}`}
                      className="card group flex items-center gap-3.5 p-4 transition-transform hover:-translate-y-0.5"
                    >
                      <GameIcon game={game} alt="" emoji={m.game_emoji} color={m.game_color} className="size-13 rounded-2xl" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="size-2 shrink-0 rounded-full" style={{ background: m.game_color }} />
                          <p className="truncate text-base font-extrabold text-zinc-50">{m.game_name}</p>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-zinc-400">
                          Ronda {m.current_round} · Turno de <b>{turn?.name ?? '—'}</b> · Lidera {joinNames(leaders)}
                        </p>
                        <div className="mt-2 flex -space-x-1.5">
                          {m.players.map((p) => (
                            <PlayerAvatar key={p.id} avatar={p.avatar} color={p.color} size="sm" />
                          ))}
                        </div>
                      </div>
                      <ChevronRight className="size-5 text-zinc-500 transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    );
  }

  // Diseño Nova / Clásico
  return (
    <div>
      <header className="mt-2 mb-5 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <BrandLogo size="lg" />
          <div>
            <p className="eyebrow">Puntuaciones de Juegos</p>
            <h1 className="mt-0.5 text-4xl font-extrabold tracking-[-0.025em] text-zinc-50 sm:text-5xl">Fun Party</h1>
          </div>
        </div>
        <div className="mt-1">{topControls}</div>
      </header>

      <p className="mb-5 max-w-md text-sm leading-relaxed text-zinc-400">
        Reúnete con amigos y familia, coge tus juegos favoritos y comienza la diversión...
      </p>

      <Link
        to="/nueva"
        className="flex h-14 w-full items-center justify-center gap-2 rounded-[18px] bg-violet-600 font-bold text-white transition-colors hover:bg-violet-500"
      >
        <Plus className="size-5" /> Nueva partida
      </Link>

      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold">Partidas en curso</h2>
          <span className="font-mono text-sm text-zinc-500">{active.length}</span>
        </div>
        {!isSuccess ? (
          <div className="skeleton-reveal h-24 rounded-[18px]" />
        ) : active.length === 0 ? (
          <div className="rounded-[18px] border border-dashed border-line-strong/70 px-4 py-5 text-sm text-zinc-500">
            No hay partidas en curso. Crea una o pulsa el micro y di «Crea una partida de Dados con los jugadores
            habituales».
          </div>
        ) : (
          <ul className={cn('grid gap-2.5', isWide ? 'grid-cols-2' : 'grid-cols-1')}>
            {active.map((m) => {
              const game = games.find((g) => g.id === m.game_id);
              const turn = m.players.find((p) => p.id === m.current_player_id);
              const leaders = m.ranking
                .filter((r) => r.position === 1)
                .map((r) => m.players.find((p) => p.id === r.player_id)?.name ?? '');
              return (
                <li key={m.id}>
                  <Link
                    to={`/partida/${m.id}`}
                    className="card flex items-center gap-3 border-l-4 p-3.5 transition-colors hover:bg-surface-2"
                    style={{ borderLeftColor: m.game_color }}
                  >
                    <GameIcon game={game} alt="" emoji={m.game_emoji} color={m.game_color} className="size-12" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{m.game_name}</p>
                      <p className="truncate text-[13px] text-zinc-400">
                        Ronda {m.current_round} · Turno de {turn?.name ?? '—'} · Lidera {joinNames(leaders)}
                      </p>
                      <div className="mt-1.5 flex -space-x-1.5">
                        {m.players.map((p) => (
                          <PlayerAvatar key={p.id} avatar={p.avatar} color={p.color} size="sm" />
                        ))}
                      </div>
                    </div>
                    <ChevronRight className="size-4 text-zinc-500" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Link
        to="/ajustes?tab=voz"
        className="mt-6 flex items-center gap-3 rounded-[18px] border border-violet-500/30 bg-violet-500/10 px-4 py-4 text-sm text-violet-100 hover:bg-violet-500/15"
      >
        <Mic className="size-4 text-violet-300" />
        <span className="flex-1">¿Qué le puedo decir al micro? Mira y personaliza todos los comandos de voz.</span>
        <ChevronRight className="size-4" />
      </Link>
    </div>
  );
}
