import { Bot, Crown, Flame, Gamepad2, Medal, RotateCcw, Sparkles, Trophy, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import { PageHeader } from '../components/AppShell';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { useConfirm } from '../components/ui/Confirm';
import { keys, useInvalidate, useStats } from '../hooks/queries';
import { api } from '../lib/api';
import { useDisplayPrefs } from '../lib/displayPrefs';
import { useViewOnlyMode } from '../lib/editLock';
import { alpha, cn, fmt, joinNames, shortDate } from '../lib/utils';

export default function Dashboard() {
  const { data: stats } = useStats();
  const { layoutMode } = useDisplayPrefs();
  const [viewOnly] = useViewOnlyMode();
  const isWide = layoutMode !== 'mobile';
  const [gameFilter, setGameFilter] = useState<string>('all');
  const invalidate = useInvalidate();
  const confirm = useConfirm();

  const players = useMemo(() => (stats?.players ?? []).filter((p) => p.played > 0), [stats]);
  const podium = players.slice(0, 3);
  const hotStreakPlayer = useMemo(() => {
    const sorted = [...players].sort((a, b) => b.current_streak - a.current_streak || b.best_streak - a.best_streak);
    return sorted[0] && (sorted[0].current_streak >= 2 || sorted[0].best_streak >= 2) ? sorted[0] : null;
  }, [players]);

  const chartData = useMemo(
    () =>
      players
        .map((p) => ({
          name: p.name,
          color: p.color,
          wins: gameFilter === 'all' ? p.wins : p.by_game.find((g) => g.game_id === gameFilter)?.wins ?? 0,
        }))
        .sort((a, b) => b.wins - a.wins),
    [players, gameFilter],
  );

  if (!stats) return null;

  async function reset() {
    const ok = await confirm({
      title: '¿Reiniciar estadísticas?',
      description: 'Las partidas no se borran: el Dashboard empezará a contar desde ahora. Podrás deshacerlo.',
      confirmLabel: 'Reiniciar',
    });
    if (!ok) return;
    await api.stats.reset();
    await invalidate(keys.stats);
    toast.success('Estadísticas reiniciadas');
  }
  async function undoReset() {
    await api.stats.undoReset();
    await invalidate(keys.stats);
    toast('Reinicio deshecho');
  }

  const gamesPlayed = stats.games.length;
  const podiumOrder = podium.length === 3 ? [podium[1], podium[0], podium[2]] : podium;

  return (
    <div>
      <PageHeader
        eyebrow="Estadísticas"
        title="Dashboard"
        action={
          !viewOnly ? (
            <button
              onClick={reset}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              <RotateCcw className="size-4" /> Reiniciar
            </button>
          ) : undefined
        }
      />

      {stats.reset_at && (
        <div className="mb-4 flex items-center justify-between rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-zinc-300">
          <span>Contando desde el {shortDate(stats.reset_at)}</span>
          {stats.can_undo_reset && (
            <button onClick={undoReset} className="inline-flex items-center gap-1 text-xs font-semibold text-violet-300">
              <Undo2 className="size-3.5" /> Deshacer
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        {(
          [
            [Gamepad2, stats.finished_matches, 'Jugadas'],
            [Medal, stats.active_matches, 'En curso'],
            [Trophy, gamesPlayed, 'Juegos'],
          ] as const
        ).map(([Icon, n, l]) => (
          <div key={l} className="card p-3">
            <Icon className="size-4 text-violet-400" />
            <p className="mt-1 font-mono text-3xl font-bold">{n}</p>
            <p className="text-xs text-zinc-500">{l}</p>
          </div>
        ))}
      </div>

      {hotStreakPlayer && (
        <div className="mt-3 flex items-center gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm">
          <Flame className="size-5 shrink-0 text-amber-400" />
          <div className="min-w-0 flex-1">
            {hotStreakPlayer.current_streak >= 2 ? (
              <p className="text-amber-100">
                <b>{hotStreakPlayer.name}</b> está en racha activa de{' '}
                <b>{hotStreakPlayer.current_streak} victorias seguidas</b> 🔥
              </p>
            ) : (
              <p className="text-amber-100">
                Mejor racha histórica: <b>{hotStreakPlayer.name}</b> con{' '}
                <b>{hotStreakPlayer.best_streak} victorias seguidas</b>
              </p>
            )}
          </div>
        </div>
      )}

      {players.length === 0 ? (
        <div className="mt-8 rounded-[18px] border border-dashed border-line-strong p-6 text-center text-sm text-zinc-500">
          Aún no hay partidas terminadas. <Link to="/nueva" className="text-violet-300">Empieza una</Link> y aquí verás el podio.
        </div>
      ) : (
        <>
          <div className={cn(isWide && 'mt-6 grid grid-cols-12 items-start gap-6')}>
            <div className={cn(isWide && 'col-span-5')}>
              <h2 className={cn('mb-3 text-lg font-bold', !isWide && 'mt-8')}>Podio de victorias</h2>
              <div className="grid grid-cols-3 items-end gap-2">
                {podiumOrder.map((p) => {
                  const first = p === podium[0];
                  return (
                    <div
                      key={p.player_id}
                      className={cn(
                        'card flex flex-col items-center px-2 text-center',
                        first ? 'border-amber-500/40 bg-violet-950/60 pt-3 pb-4' : 'py-4',
                      )}
                    >
                      {first && <Crown className="mb-1 size-5 text-amber-400" />}
                      <PlayerAvatar avatar={p.avatar} color={p.color} size={first ? 'lg' : 'md'} />
                      <p className="mt-2 w-full truncate text-sm font-bold">{p.name}</p>
                      <p className="font-mono text-2xl font-bold" style={{ color: p.color }}>
                        {p.wins}
                      </p>
                      <p className="text-[10px] tracking-wider text-zinc-500 uppercase">Victorias</p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className={cn(isWide && 'col-span-7')}>
              <h2 className={cn('mb-3 text-lg font-bold', !isWide && 'mt-8')}>Victorias por juego</h2>
              <div className="no-scrollbar -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4">
                <button
                  onClick={() => setGameFilter('all')}
                  className={cn(
                    'h-8 shrink-0 rounded-full border px-3 text-sm',
                    gameFilter === 'all' ? 'border-violet-500/60 bg-violet-500/15' : 'border-line',
                  )}
                >
                  🎲 Todos
                </button>
                {stats.games.map((g) => (
                  <button
                    key={g.game_id}
                    onClick={() => setGameFilter(g.game_id)}
                    className={cn(
                      'h-8 shrink-0 rounded-full border px-3 text-sm',
                      gameFilter === g.game_id ? 'border-violet-500/60 bg-violet-500/15' : 'border-line',
                    )}
                  >
                    {g.game_emoji} {g.game_name}
                  </button>
                ))}
              </div>
              <div className="card h-56 p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: -24 }}>
                    <CartesianGrid stroke="#1e2235" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" stroke="#71717a" fontSize={11} tickLine={false} />
                    <YAxis allowDecimals={false} stroke="#71717a" fontSize={11} tickLine={false} />
                    <Tooltip
                      cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                      contentStyle={{ background: '#11131d', border: '1px solid #2e3650', borderRadius: 12, fontSize: 12 }}
                      formatter={(v) => [v, 'Victorias']}
                    />
                    <Bar dataKey="wins" radius={[8, 8, 0, 0]} isAnimationActive={false}>
                      {chartData.map((d) => (
                        <Cell key={d.name} fill={d.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <h2 className="mt-8 mb-3 text-lg font-bold">Jugadores y rachas</h2>
          <ul className={cn('grid gap-2', isWide ? 'grid-cols-2' : 'grid-cols-1')}>
            {players.map((p) => (
              <li key={p.player_id} className="card flex items-center gap-3 px-3 py-2.5">
                <PlayerAvatar avatar={p.avatar} color={p.color} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate font-bold">
                    {p.name}
                    {p.current_streak >= 2 && (
                      <span
                        title={`Racha actual: ${p.current_streak} victorias seguidas`}
                        className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300"
                      >
                        🔥 {p.current_streak}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {p.played} partidas · {p.win_rate}% victorias
                    {p.best_streak >= 2 ? ` · Mejor racha: ${p.best_streak}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-xl font-bold" style={{ color: p.color }}>
                    {p.wins}
                  </p>
                  <p className="text-[10px] tracking-wider text-zinc-500 uppercase">Wins</p>
                </div>
              </li>
            ))}
          </ul>

          <h2 className="mt-8 mb-3 text-lg font-bold">Por juego y récords</h2>
          <div className={cn('grid gap-2', isWide ? 'grid-cols-3' : 'grid-cols-2')}>
            {stats.games.map((g) => {
              const top = stats.players.find((p) => p.player_id === g.top_player_id);
              return (
                <div key={g.game_id} className="card border-t-2 p-3" style={{ borderTopColor: g.game_color }}>
                  <p className="truncate font-bold">
                    {g.game_emoji} {g.game_name}
                  </p>
                  <p className="text-xs text-zinc-500">{g.played} partidas</p>
                  {top && (
                    <p className="mt-2 truncate text-sm">
                      👑 {top.name} <span className="text-zinc-500">({g.top_player_wins})</span>
                    </p>
                  )}
                  {g.record_score !== null && g.record_player_name && (
                    <p className="mt-1 flex items-center gap-1 truncate text-xs text-violet-300">
                      <Sparkles className="size-3 shrink-0" />
                      <span>
                        Récord: <b>{fmt(g.record_score)}</b> {g.entry_label} ({g.record_player_name})
                      </span>
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {stats.recent.length > 0 && (
        <>
          <h2 className="mt-8 mb-3 text-lg font-bold">Últimas partidas</h2>
          <ul className={cn('grid gap-2', isWide ? 'grid-cols-2' : 'grid-cols-1')}>
            {stats.recent.map((r) => (
              <li key={r.id}>
                <Link to={`/partida/${r.id}`} className="card flex items-center gap-3 px-3 py-2.5 hover:bg-surface-2">
                  <span
                    className="flex size-8 items-center justify-center rounded-lg text-lg"
                    style={{ background: alpha(r.game_color, 0.2) }}
                  >
                    {r.game_emoji}
                  </span>
                  <span className="flex-1 text-sm">
                    <b>{r.game_name}</b> <span className="text-zinc-500">· {r.rounds} rondas</span>
                  </span>
                  <span className="text-sm text-amber-300">🏆 {joinNames(r.winner_names)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {/* SECCIÓN DIFERENCIADA: MODO JUGAR (Partidas individuales / Dados vs CPU) */}
      <section className="mt-8 space-y-3 border-t border-line pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow text-[10px] text-amber-400">Estadísticas independientes</p>
            <h2 className="text-xl font-extrabold text-zinc-50">Salón · Partidas individuales</h2>
          </div>
          <Link
            to="/jugar"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 text-xs font-extrabold text-amber-200 hover:bg-amber-500/25"
          >
            <Gamepad2 className="size-4" /> Ir al Salón
          </Link>
        </div>

        {!stats.arcade || stats.arcade.finished_matches === 0 ? (
          <div className="rounded-2xl border border-dashed border-line-strong p-5 text-center text-xs text-zinc-400">
            Aún no hay partidas individuales registradas en el apartado <b>Salón</b>. Las partidas que juegues allí (solo, con amigos o contra la CPU) se contabilizarán aquí por separado sin mezclarse con el marcador de mesa.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="card p-3">
                <Gamepad2 className="size-4 text-amber-400" />
                <p className="mt-1 font-mono text-2xl font-bold">{stats.arcade.finished_matches}</p>
                <p className="text-[11px] text-zinc-400">Partidas Salón</p>
              </div>
              <div className="card p-3">
                <Bot className="size-4 text-cyan-400" />
                <p className="mt-1 font-mono text-2xl font-bold">{stats.arcade.vs_cpu_matches}</p>
                <p className="text-[11px] text-zinc-400">Contra CPU</p>
              </div>
              <div className="card p-3">
                <Trophy className="size-4 text-emerald-400" />
                <p className="mt-1 font-mono text-2xl font-bold">{stats.arcade.record_score ?? '—'}</p>
                <p className="truncate text-[11px] text-zinc-400">
                  Récord {stats.arcade.record_player_name ? `(${stats.arcade.record_player_name})` : ''}
                </p>
              </div>
            </div>

            {stats.arcade.players.length > 0 && (
              <div className="card divide-y divide-line overflow-hidden">
                {stats.arcade.players.map((ap, i) => (
                  <div key={ap.player_id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                    <span className="w-5 font-mono text-xs font-bold text-zinc-500">{i + 1}º</span>
                    <PlayerAvatar avatar={ap.avatar} color={ap.color} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold text-zinc-100">{ap.name}</p>
                      <p className="text-[11px] text-zinc-400">
                        {ap.played} jugadas · {ap.win_rate}% victorias
                        {ap.best_score != null ? ` · Mejor: ${ap.best_score} pts` : ''}
                      </p>
                    </div>
                    <span className="rounded-xl bg-amber-500/15 px-2.5 py-1 font-mono text-xs font-extrabold text-amber-300">
                      {ap.wins} 🏆
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
