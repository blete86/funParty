import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Cloud, Library, Loader2, Mic, Plus, Timer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { LayoutModeButton } from '../components/AppShell';
import { BrandLogo } from '../components/BrandLogo';
import { GameIcon } from '../components/GameIcon';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { useGames, useMatches } from '../hooks/queries';
import { getCloudSyncStatus, onCloudSyncStateChange, runEncryptedCloudSync } from '../lib/cloudSync';
import { useDisplayPrefs } from '../lib/displayPrefs';
import { cn, joinNames } from '../lib/utils';

export default function Home() {
  const { data: matches = [], isSuccess } = useMatches();
  const { data: games = [] } = useGames();
  const { layoutMode } = useDisplayPrefs();
  const isWide = layoutMode !== 'mobile';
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

  return (
    <div>
      <header className="mt-2 mb-5 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <BrandLogo size="lg" />
          <div>
            <p className="eyebrow">Marcador de cartas y dados</p>
            <h1 className="mt-0.5 text-4xl font-extrabold tracking-[-0.025em] text-zinc-50 sm:text-5xl">
              Fun Party<span className="text-violet-500">.</span>
            </h1>
          </div>
        </div>

        <div className="mt-1 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCloudIconClick()}
            aria-label={cloud.badgeText}
            title={cloud.ready ? `${cloud.badgeText} (toca para sincronizar)` : 'Configurar sincronización en la nube'}
            className="relative flex size-9 items-center justify-center rounded-xl border border-line-strong bg-surface/80 text-zinc-200 transition-colors hover:bg-surface-2"
          >
            {cloud.syncing ? (
              <Loader2 className="size-4 animate-spin text-cyan-300" />
            ) : (
              <Cloud className={cn('size-4', cloud.ready ? 'text-cyan-300' : 'text-zinc-500')} />
            )}
            <span
              className={cn(
                'absolute -top-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-[#090A10]',
                syncedDotColor,
              )}
            />
          </button>
          <LayoutModeButton />
        </div>
      </header>

      <p className="mb-5 max-w-md text-sm leading-relaxed text-zinc-400">
        Junta a la peña y deja que la app lleve las cuentas en local. Puedes hablarle con el micro.
      </p>

      <div className="flex flex-wrap gap-2">
        <Link
          to="/nueva"
          className="flex h-14 min-w-[170px] flex-1 items-center justify-center gap-2 rounded-[18px] bg-violet-600 font-bold text-white transition-colors hover:bg-violet-500"
        >
          <Plus className="size-5" /> Nueva partida
        </Link>
        <Link
          to="/juegos"
          className="flex h-14 items-center justify-center gap-2 rounded-[18px] border border-line-strong bg-surface-3/30 px-5 font-medium text-zinc-100 hover:bg-surface-3"
        >
          <Library className="size-4" /> Juegos
        </Link>
        <Link
          to="/reloj"
          className="flex h-14 items-center justify-center gap-2 rounded-[18px] border border-line-strong bg-surface-3/30 px-4 font-medium text-zinc-100 hover:bg-surface-3"
          title="Temporizador gigante con alarma para juegos de mesa"
        >
          <Timer className="size-4 text-violet-300" /> Reloj
        </Link>
      </div>

      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold">Partidas en curso</h2>
          <span className="font-mono text-sm text-zinc-500">{active.length}</span>
        </div>
        {!isSuccess ? (
          <div className="h-24 animate-pulse rounded-[18px] bg-surface/60" />
        ) : active.length === 0 ? (
          <div className="rounded-[18px] border border-dashed border-line-strong/70 px-4 py-5 text-sm text-zinc-500">
            No hay partidas en curso. Crea una o pulsa el micro y di «Crea una partida de Dados con los jugadores habituales».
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
