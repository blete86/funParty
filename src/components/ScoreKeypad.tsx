import { ChevronLeft, ChevronRight, Delete, ListOrdered, Plus, SkipForward, Trophy, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Match, MatchPlayer } from '../lib/types';
import { alpha, cn, fmt, quickSteps } from '../lib/utils';
import { PlayerAvatar } from './PlayerAvatar';

interface Props {
  match: Match;
  target: MatchPlayer;
  isTurn: boolean;
  turnName: string;
  alreadyScoredInRound?: boolean;
  busy: boolean;
  canUndo: boolean;
  onSelectPlayer?: (playerId: string) => void;
  onSubmit: (value: number) => void;
  onUndo: () => void;
  onSkip: () => void;
  onThird: () => void;
}

/**
 * Panel de anotación libre: permite puntuar a cualquier jugador en cualquier momento,
 * cambiando de jugador bien tocando su avatar arriba o con las flechas ◀ ▶ del panel.
 */
export function ScoreKeypad({
  match,
  target,
  isTurn,
  turnName,
  alreadyScoredInRound = false,
  busy,
  canUndo,
  onSelectPlayer,
  onSubmit,
  onUndo,
  onSkip,
  onThird,
}: Props) {
  const s = match.settings;
  const [raw, setRaw] = useState('');
  const [negative, setNegative] = useState(false);
  const countdown = s.mode === 'countdown';

  useEffect(() => {
    setRaw('');
    setNegative(false);
  }, [target.id, match.rounds.length]);

  const value = (negative ? -1 : 1) * (Number(raw) || 0);
  const total = match.totals[target.id] ?? 0;
  const left =
    s.end_type === 'zero' || countdown
      ? total
      : s.end_type === 'target' && s.target_score != null
        ? s.target_score - total
        : null;

  const press = (d: string) => setRaw((r) => (r === '0' ? d : (r + d).slice(0, 6)));
  const add = (n: number) => setRaw((r) => String(Math.min(999999, (Number(r) || 0) + n)));
  const submit = () => value !== 0 && !busy && onSubmit(value);
  const roundMode = s.entry_mode === 'round';

  const cyclePlayer = (dir: -1 | 1) => {
    if (!onSelectPlayer || match.players.length < 2) return;
    const idx = match.players.findIndex((p) => p.id === target.id);
    const nextIdx = (idx + dir + match.players.length) % match.players.length;
    onSelectPlayer(match.players[nextIdx].id);
  };

  const subtitleLabel = isTurn
    ? `Puntuando a · Turno sugerido`
    : `Puntuando libremente (turno sugerido: ${turnName})`;

  const header = (
    <div className="flex items-center gap-2.5">
      {onSelectPlayer && match.players.length > 1 && (
        <button
          type="button"
          aria-label="Jugador anterior"
          onClick={() => cyclePlayer(-1)}
          className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2/70 text-zinc-300 hover:bg-surface-2"
        >
          <ChevronLeft className="size-4" />
        </button>
      )}
      <PlayerAvatar
        avatar={target.avatar}
        color={target.color}
        size="lg"
        className="ring-2 ring-offset-2 ring-offset-[#13131f]"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[10px] font-bold tracking-[0.14em] text-zinc-500 uppercase">{subtitleLabel}</p>
        <p className="truncate text-2xl font-extrabold">{target.name}</p>
        <p className="text-[13px] text-zinc-400">
          Total <b className="font-mono text-zinc-200">{fmt(total)}</b> {s.entry_label}
          {left !== null && <> · faltan {fmt(Math.max(0, left))}</>}
          {alreadyScoredInRound && (
            <span className="ml-1.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
              +acumula en ronda
            </span>
          )}
        </p>
      </div>
      {onSelectPlayer && match.players.length > 1 && (
        <button
          type="button"
          aria-label="Siguiente jugador"
          onClick={() => cyclePlayer(1)}
          className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2/70 text-zinc-300 hover:bg-surface-2"
        >
          <ChevronRight className="size-4" />
        </button>
      )}
      {s.default_entry == null && (
        <div className="pl-1 text-right">
          <p className="text-[10px] font-bold tracking-wider text-zinc-500 uppercase">{countdown ? 'Paga' : 'Puntos'}</p>
          <p className="font-mono text-3xl font-extrabold sm:text-4xl" style={{ color: target.color }}>
            {negative && raw ? '-' : ''}
            {raw || '0'}
          </p>
        </div>
      )}
    </div>
  );

  const actions = (
    <div className="grid grid-cols-3 gap-2">
      <button
        onClick={onUndo}
        disabled={!canUndo || busy}
        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2/60 text-sm disabled:opacity-40"
      >
        <Undo2 className="size-4" /> Deshacer
      </button>
      <button
        onClick={onSkip}
        disabled={busy}
        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2/60 text-sm disabled:opacity-40"
      >
        <SkipForward className="size-4" /> {roundMode ? 'Anotar 0' : 'Pasar turno'}
      </button>
      <button
        onClick={onThird}
        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2/60 text-sm"
      >
        <ListOrdered className="size-4" /> {roundMode ? 'Ronda' : 'Resumen'}
      </button>
    </div>
  );

  // Juegos de victorias (Virus!, Trio…): botón directo sobre cualquier jugador elegido.
  if (s.default_entry != null) {
    return (
      <div className="card space-y-3 p-3.5">
        {header}
        <button
          onClick={() => onSubmit(s.default_entry!)}
          disabled={busy}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-bold text-white disabled:opacity-60"
          style={{ background: target.color }}
        >
          <Trophy className="size-5" /> {target.name} gana (+{s.default_entry} {s.entry_label})
        </button>
        <p className="text-center text-xs text-zinc-500">
          Puedes elegir a cualquier jugador arriba o con ◀ ▶ antes de pulsar.
        </p>
        {actions}
      </div>
    );
  }

  return (
    <div className="card space-y-3 p-3.5">
      {header}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => !busy && onSubmit(0)}
          title={`Anotar 0 ${s.entry_label} directamente a ${target.name}`}
          className="h-8 rounded-full border border-violet-500/40 bg-violet-500/15 px-3 font-mono text-xs font-bold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40"
        >
          0
        </button>
        {quickSteps(s).map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => add(n)}
            className="h-8 rounded-full border border-line px-3 font-mono text-xs text-zinc-300 hover:bg-surface-2"
          >
            +{n}
          </button>
        ))}
        <button
          type="button"
          onClick={() => (setRaw(''), setNegative(false))}
          className="h-8 rounded-full border border-line px-3 text-xs text-zinc-300 hover:bg-surface-2"
        >
          Borrar
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button
            key={d}
            onClick={() => press(d)}
            className="h-12 rounded-xl bg-surface-2 font-mono text-xl font-semibold hover:bg-surface-3 active:scale-95"
          >
            {d}
          </button>
        ))}
        <button
          aria-label="Cambiar signo"
          onClick={() => setNegative((n) => !n)}
          disabled={countdown}
          className={cn(
            'h-12 rounded-xl bg-surface-2 font-mono text-xl hover:bg-surface-3 disabled:opacity-40',
            negative && 'bg-rose-500/20 text-rose-300',
          )}
        >
          ±
        </button>
        <button
          onClick={() => press('0')}
          className="h-12 rounded-xl bg-surface-2 font-mono text-xl font-semibold hover:bg-surface-3 active:scale-95"
        >
          0
        </button>
        <button
          aria-label="Borrar dígito"
          onClick={() => setRaw((r) => r.slice(0, -1))}
          className="flex h-12 items-center justify-center rounded-xl bg-surface-2 hover:bg-surface-3"
        >
          <Delete className="size-5" />
        </button>
      </div>
      <button
        onClick={submit}
        disabled={value === 0 || busy}
        className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-bold text-white transition-opacity disabled:opacity-45"
        style={{ background: value === 0 ? alpha(target.color, 0.55) : target.color }}
      >
        <Plus className="size-4" />
        {countdown ? `${target.name} paga ${fmt(value)} ${s.entry_label}` : `Anotar ${fmt(value)} a ${target.name}`}
      </button>
      {actions}
    </div>
  );
}
