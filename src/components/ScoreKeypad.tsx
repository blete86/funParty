import { Calculator, ChevronLeft, ChevronRight, Delete, ListOrdered, Plus, SkipForward, Trophy, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { haptic } from '../lib/sound';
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
  /** Modo compacto horizontal (Tablet / TV / Paisaje) para que todo el teclado entre sin hacer scroll. */
  compact?: boolean;
  onSelectPlayer?: (playerId: string) => void;
  onSubmit: (value: number) => void;
  onUndo: () => void;
  onSkip: () => void;
  onThird: () => void;
}

export function ScoreKeypad({
  match,
  target,
  isTurn,
  turnName,
  alreadyScoredInRound = false,
  busy,
  canUndo,
  compact = false,
  onSelectPlayer,
  onSubmit,
  onUndo,
  onSkip,
  onThird,
}: Props) {
  const s = match.settings;
  const [raw, setRaw] = useState('');
  const [negative, setNegative] = useState(false);
  const [calcMode, setCalcMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('funparty.keypad.calc') === '1';
    } catch {
      return false;
    }
  });
  const [terms, setTerms] = useState<number[]>([]);

  const countdown = s.mode === 'countdown';

  useEffect(() => {
    setRaw('');
    setNegative(false);
    setTerms([]);
  }, [target.id, match.rounds.length]);

  const currentInput = (negative ? -1 : 1) * (Number(raw) || 0);
  const termsSum = terms.reduce((acc, n) => acc + n, 0);
  const value = calcMode ? termsSum + currentInput : currentInput;
  const hasCalculableValue = calcMode ? terms.length > 0 || currentInput !== 0 : value !== 0;

  const total = match.totals[target.id] ?? 0;
  const left =
    s.end_type === 'zero' || countdown
      ? total
      : s.end_type === 'target' && s.target_score != null
        ? s.target_score - total
        : null;

  const press = (d: string) => {
    haptic(8);
    setRaw((r) => (r === '0' ? d : (r + d).slice(0, 6)));
  };
  const add = (n: number) => {
    haptic(10);
    if (calcMode) {
      setTerms((t) => [...t, n]);
    } else {
      setRaw((r) => String(Math.min(999999, (Number(r) || 0) + n)));
    }
  };

  function pushTermWithSign(nextNegative: boolean) {
    haptic(10);
    if (raw !== '' && Number(raw) !== 0) {
      setTerms((t) => [...t, currentInput]);
      setRaw('');
    }
    setNegative(countdown ? false : nextNegative);
  }

  function toggleCalcMode() {
    haptic(12);
    setCalcMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('funparty.keypad.calc', next ? '1' : '0');
      } catch {
        // ignore
      }
      setTerms([]);
      setRaw('');
      setNegative(false);
      return next;
    });
  }

  const submit = () => {
    if (!hasCalculableValue || busy) return;
    haptic(18);
    onSubmit(value);
  };
  const roundMode = s.entry_mode === 'round';

  const cyclePlayer = (dir: -1 | 1) => {
    if (!onSelectPlayer || match.players.length < 2) return;
    haptic(10);
    const idx = match.players.findIndex((p) => p.id === target.id);
    const nextIdx = (idx + dir + match.players.length) % match.players.length;
    onSelectPlayer(match.players[nextIdx].id);
  };

  const subtitleLabel = isTurn
    ? 'Puntuando a · Turno sugerido'
    : `Puntuando libremente (turno sugerido: ${turnName})`;

  const header = (
    <div className="flex items-center gap-2">
      {onSelectPlayer && match.players.length > 1 && (
        <button
          type="button"
          aria-label="Jugador anterior"
          onClick={() => cyclePlayer(-1)}
          className={cn(
            'flex shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2/70 text-zinc-300 hover:bg-surface-2',
            compact ? 'size-7' : 'size-8',
          )}
        >
          <ChevronLeft className="size-4" />
        </button>
      )}
      <PlayerAvatar
        avatar={target.avatar}
        color={target.color}
        size={compact ? 'md' : 'lg'}
        className="ring-2 ring-offset-2 ring-offset-surface"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[10px] font-bold tracking-[0.14em] text-zinc-500 uppercase">{subtitleLabel}</p>
        <p className={cn('truncate font-extrabold leading-tight', compact ? 'text-lg sm:text-xl' : 'text-2xl')}>
          {target.name}
        </p>
        <p className={cn('text-zinc-400', compact ? 'text-xs' : 'text-[13px]')}>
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
          className={cn(
            'flex shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2/70 text-zinc-300 hover:bg-surface-2',
            compact ? 'size-7' : 'size-8',
          )}
        >
          <ChevronRight className="size-4" />
        </button>
      )}
      {s.default_entry == null && (
        <div className="pl-1 text-right">
          <p className="text-[10px] font-bold tracking-wider text-zinc-500 uppercase">{countdown ? 'Paga' : 'Puntos'}</p>
          <p
            className={cn('font-mono leading-none font-extrabold', compact ? 'text-2xl sm:text-3xl' : 'text-3xl sm:text-4xl')}
            style={{ color: target.color }}
          >
            {calcMode ? fmt(value) : `${negative && raw ? '-' : ''}${raw || '0'}`}
          </p>
        </div>
      )}
    </div>
  );

  const actions = (
    <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
      <button
        type="button"
        onClick={() => {
          haptic(12);
          onUndo();
        }}
        disabled={!canUndo || busy}
        className={cn(
          'flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2/60 disabled:opacity-40',
          compact ? 'h-9 text-xs font-semibold' : 'h-11 text-sm',
        )}
      >
        <Undo2 className="size-3.5" /> Deshacer
      </button>
      <button
        type="button"
        onClick={() => {
          haptic(12);
          onSkip();
        }}
        disabled={busy}
        className={cn(
          'flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2/60 disabled:opacity-40',
          compact ? 'h-9 text-xs font-semibold' : 'h-11 text-sm',
        )}
      >
        <SkipForward className="size-3.5" /> {roundMode ? 'Anotar 0' : 'Pasar turno'}
      </button>
      <button
        type="button"
        onClick={onThird}
        className={cn(
          'flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2/60',
          compact ? 'h-9 text-xs font-semibold' : 'h-11 text-sm',
        )}
      >
        <ListOrdered className="size-3.5" /> {roundMode ? 'Ronda' : 'Resumen'}
      </button>
    </div>
  );

  if (s.default_entry != null) {
    return (
      <div className={cn('card', compact ? 'space-y-2.5 p-3' : 'space-y-3 p-3.5')}>
        {header}
        <button
          type="button"
          onClick={() => {
            haptic(20);
            onSubmit(s.default_entry!);
          }}
          disabled={busy}
          className={cn(
            'flex w-full items-center justify-center gap-2 rounded-2xl font-bold text-white disabled:opacity-60',
            compact ? 'h-12 text-sm sm:text-base' : 'h-14 text-base',
          )}
          style={{ background: target.color }}
        >
          <Trophy className="size-5" /> {target.name} gana (+{s.default_entry} {s.entry_label})
        </button>
        <p className="text-center text-xs text-zinc-500">
          Puedes elegir a cualquier jugador a la izquierda o con ◀ ▶ antes de pulsar.
        </p>
        {actions}
      </div>
    );
  }

  const expressionPreview = calcMode
    ? [
        ...terms.map((n, i) => (i === 0 ? fmt(n) : n >= 0 ? `+ ${fmt(n)}` : `- ${fmt(Math.abs(n))}`)),
        ...(raw
          ? [
              terms.length === 0
                ? `${negative ? '-' : ''}${raw}`
                : `${negative ? '-' : '+'} ${raw}`,
            ]
          : terms.length > 0
            ? [negative ? '-' : '+']
            : []),
      ].join(' ')
    : '';

  return (
    <div className={cn('card', compact ? 'space-y-2 p-2.5 sm:p-3' : 'space-y-3 p-3.5')}>
      {header}

      {calcMode && (
        <div className="flex items-center justify-between rounded-xl border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 text-xs">
          <span className="truncate font-mono text-violet-100">
            {expressionPreview || 'Modo sumar cartas: escribe un valor y pulsa + o −'}
          </span>
          {terms.length > 0 && (
            <button
              type="button"
              onClick={() => setTerms((t) => t.slice(0, -1))}
              className="ml-2 shrink-0 text-[11px] font-semibold text-violet-300 underline"
            >
              Quitar último
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (!busy) {
              haptic(16);
              onSubmit(0);
            }
          }}
          title={`Anotar 0 ${s.entry_label} directamente a ${target.name}`}
          className={cn(
            'rounded-full border border-violet-500/40 bg-violet-500/15 font-mono text-xs font-bold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40',
            compact ? 'h-7 px-2.5' : 'h-8 px-3',
          )}
        >
          0
        </button>
        {quickSteps(s).map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => add(n)}
            className={cn(
              'rounded-full border border-line font-mono text-xs text-zinc-300 hover:bg-surface-2',
              compact ? 'h-7 px-2.5' : 'h-8 px-3',
            )}
          >
            +{n}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            haptic(10);
            setRaw('');
            setNegative(false);
            setTerms([]);
          }}
          className={cn(
            'rounded-full border border-line text-xs text-zinc-300 hover:bg-surface-2',
            compact ? 'h-7 px-2.5' : 'h-8 px-3',
          )}
        >
          Borrar
        </button>

        <button
          type="button"
          onClick={toggleCalcMode}
          aria-pressed={calcMode}
          title="Alternar modo calculadora para ir sumando varias cartas (+ / −)"
          className={cn(
            'ml-auto inline-flex items-center gap-1 rounded-full border px-2.5 text-xs font-semibold transition-colors',
            compact ? 'h-7' : 'h-8',
            calcMode
              ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
              : 'border-line text-zinc-400 hover:bg-surface-2 hover:text-zinc-200',
          )}
        >
          <Calculator className="size-3.5" />
          {calcMode ? 'Calculadora ON' : 'Sumar cartas'}
        </button>
      </div>

      {calcMode && !countdown && (
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => pushTermWithSign(false)}
            className={cn(
              'rounded-xl border font-mono font-bold transition-colors',
              compact ? 'h-8 text-xs' : 'h-10 text-base',
              !negative
                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                : 'border-line bg-surface-2 text-zinc-300',
            )}
          >
            + Sumar carta
          </button>
          <button
            type="button"
            onClick={() => pushTermWithSign(true)}
            className={cn(
              'rounded-xl border font-mono font-bold transition-colors',
              compact ? 'h-8 text-xs' : 'h-10 text-base',
              negative
                ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                : 'border-line bg-surface-2 text-zinc-300',
            )}
          >
            − Restar carta
          </button>
        </div>
      )}

      <div className={cn('grid grid-cols-3', compact ? 'gap-1.5' : 'gap-2')}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => press(d)}
            className={cn(
              'rounded-xl bg-surface-2 font-mono font-semibold hover:bg-surface-3 active:scale-95',
              compact ? 'h-9 text-lg min-[1100px]:h-10 min-[1100px]:text-xl' : 'h-12 text-xl',
            )}
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          aria-label="Cambiar signo"
          onClick={() => {
            haptic(10);
            setNegative((n) => !n);
          }}
          disabled={countdown}
          className={cn(
            'rounded-xl bg-surface-2 font-mono hover:bg-surface-3 disabled:opacity-40',
            compact ? 'h-9 text-lg min-[1100px]:h-10 min-[1100px]:text-xl' : 'h-12 text-xl',
            negative && 'bg-rose-500/20 text-rose-300',
          )}
        >
          ±
        </button>
        <button
          type="button"
          onClick={() => press('0')}
          className={cn(
            'rounded-xl bg-surface-2 font-mono font-semibold hover:bg-surface-3 active:scale-95',
            compact ? 'h-9 text-lg min-[1100px]:h-10 min-[1100px]:text-xl' : 'h-12 text-xl',
          )}
        >
          0
        </button>
        <button
          type="button"
          aria-label="Borrar dígito"
          onClick={() => {
            haptic(8);
            if (raw) setRaw((r) => r.slice(0, -1));
            else if (calcMode && terms.length) setTerms((t) => t.slice(t.length ? 0 : 0, -1));
          }}
          className={cn(
            'flex items-center justify-center rounded-xl bg-surface-2 hover:bg-surface-3',
            compact ? 'h-9 min-[1100px]:h-10' : 'h-12',
          )}
        >
          <Delete className={cn(compact ? 'size-4' : 'size-5')} />
        </button>
      </div>

      <button
        type="button"
        onClick={submit}
        disabled={!hasCalculableValue || busy}
        className={cn(
          'flex w-full items-center justify-center gap-2 rounded-2xl font-bold text-white transition-opacity disabled:opacity-45',
          compact ? 'h-10 text-sm sm:h-11 sm:text-base' : 'h-14 text-base',
        )}
        style={{ background: !hasCalculableValue ? alpha(target.color, 0.55) : target.color }}
      >
        <Plus className="size-4" />
        {countdown ? `${target.name} paga ${fmt(value)} ${s.entry_label}` : `Anotar ${fmt(value)} a ${target.name}`}
      </button>
      {actions}
    </div>
  );
}
