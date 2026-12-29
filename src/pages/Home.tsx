import { ChevronRight, Mic, Plus, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GlobalQuickControls, useIsWideShell } from '../components/AppShell';
import { BrandLogo } from '../components/BrandLogo';
import { GameIcon } from '../components/GameIcon';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { MagneticButton } from '../components/ui/MagneticButton';
import { useGames, useMatches } from '../hooks/queries';
import { useDisplayPrefs } from '../lib/displayPrefs';
import { useAppearance } from '../lib/themes';
import { cn, joinNames } from '../lib/utils';
import { APP_VERSION } from '../lib/version';

export default function Home() {
  const { data: matches = [], isSuccess } = useMatches();
  const { data: games = [] } = useGames();
  const { layoutMode } = useDisplayPrefs();
  const { designSystem } = useAppearance();
  const isPrisma = designSystem === 'prisma';
  const isWideShell = useIsWideShell();

  const [winWide, setWinWide] = useState(false);
  useEffect(() => {
    const check = () => setWinWide(window.innerWidth >= 760 && window.innerWidth > window.innerHeight);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const isWide = layoutMode !== 'mobile' || winWide;
  const active = matches.filter((m) => m.status === 'active' && (m.match_origin ?? 'table') !== 'arcade');
  const navigate = useNavigate();

  // Diseño Prisma · Aurora Studio
  if (isPrisma) {
    return (
      <div className={cn('space-y-6', isWide && 'grid grid-cols-12 items-start gap-6 space-y-0')}>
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
            {!isWideShell ? <GlobalQuickControls compactLayout /> : null}
          </div>

          <div className="mt-4">
            <p className="eyebrow inline-flex items-center gap-1.5">
              <Sparkles className="size-3.5 text-violet-400" /> Puntuaciones de Juegos
            </p>
            <div className="mt-1 flex items-baseline gap-2.5"><h1 className="text-4xl font-black tracking-tight text-zinc-50 sm:text-5xl">Fun Party</h1><span className="rounded-lg border border-line-strong/70 bg-surface/75 px-2 py-0.5 font-mono text-[11px] font-bold text-violet-300">v{APP_VERSION}</span></div>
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
                        <div className="mt-2 flex flex-wrap gap-1.5">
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
      <header className="mt-2 mb-5 space-y-3">
        {!isWideShell ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <BrandLogo size="lg" />
              <GlobalQuickControls compactLayout />
            </div>
            <div>
              <p className="eyebrow">Puntuaciones de Juegos</p>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-2.5">
                <h1 className="text-4xl font-extrabold tracking-[-0.025em] text-zinc-50">Fun Party</h1>
                <span className="rounded-lg border border-line bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-bold text-zinc-400">
                  v{APP_VERSION}
                </span>
              </div>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3.5">
            <BrandLogo size="lg" />
            <div>
              <p className="eyebrow">Puntuaciones de Juegos</p>
              <div className="mt-0.5 flex items-baseline gap-2.5">
                <h1 className="text-4xl font-extrabold tracking-[-0.025em] text-zinc-50 sm:text-5xl">Fun Party</h1>
                <span className="rounded-lg border border-line bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-bold text-zinc-400">
                  v{APP_VERSION}
                </span>
              </div>
            </div>
          </div>
        )}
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
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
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
