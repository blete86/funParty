import { Dices, Play, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { playRouletteTick } from '../lib/sound';
import type { MatchPlayer } from '../lib/types';
import { alpha, cn } from '../lib/utils';
import { PlayerAvatar } from './PlayerAvatar';
import { Dialog } from './ui/Dialog';

export function StarterDrawModal({
  open,
  players,
  onConfirmStarter,
  onSkip,
}: {
  open: boolean;
  players: MatchPlayer[];
  onConfirmStarter: (starterId: string) => void;
  onSkip: () => void;
}) {
  const [spinning, setSpinning] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState<number | null>(null);
  const [winnerId, setWinnerId] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) {
      setSpinning(false);
      setHighlightIdx(null);
      setWinnerId(null);
      if (timerRef.current) clearTimeout(timerRef.current);
    }
  }, [open]);

  function startSpin() {
    if (spinning || !players.length) return;
    setSpinning(true);
    setWinnerId(null);

    const n = players.length;
    const chosenIdx = Math.floor(Math.random() * n);
    const totalSteps = Math.max(14, n * 3) + chosenIdx;
    let step = 0;

    const tick = () => {
      const idx = step % n;
      setHighlightIdx(idx);

      if (step >= totalSteps) {
        setSpinning(false);
        setWinnerId(players[chosenIdx].id);
        playRouletteTick(true);
        return;
      }

      playRouletteTick(false);
      const progress = step / totalSteps;
      const delay = Math.round(55 + Math.pow(progress, 2.3) * 210);
      step += 1;
      timerRef.current = setTimeout(tick, delay);
    };

    tick();
  }

  const winner = players.find((p) => p.id === winnerId) ?? null;

  return (
    <Dialog
      open={open}
      onClose={spinning ? () => {} : onSkip}
      title="¿Quién empieza la partida?"
      description="El orden en el que os habéis sentado en la mesa se mantiene intacto."
      className="max-w-md"
    >
      <div className="space-y-4 pt-2">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {players.map((p, idx) => {
            const active = highlightIdx === idx;
            const isWin = winnerId === p.id;
            return (
              <div
                key={p.id}
                className={cn(
                  'relative flex flex-col items-center rounded-2xl border p-3 transition-all duration-150',
                  isWin
                    ? 'scale-105 border-2 shadow-[0_0_30px_-5px_rgba(139,92,246,0.75)]'
                    : active
                      ? 'scale-[1.03] border-2'
                      : 'border-line bg-surface opacity-80',
                )}
                style={
                  active || isWin
                    ? { borderColor: p.color, background: alpha(p.color, isWin ? 0.24 : 0.15) }
                    : undefined
                }
              >
                <span className="absolute top-1.5 left-2 font-mono text-[10px] text-zinc-500">#{idx + 1}</span>
                {isWin && <Sparkles className="absolute top-1.5 right-2 size-3.5 text-amber-400" />}
                <PlayerAvatar avatar={p.avatar} color={p.color} size="md" />
                <span className="mt-1.5 w-full truncate text-center text-xs font-bold">{p.name}</span>
              </div>
            );
          })}
        </div>

        {winner && (
          <div
            className="rounded-2xl border px-4 py-3 text-center"
            style={{ borderColor: alpha(winner.color, 0.5), background: alpha(winner.color, 0.12) }}
          >
            <p className="text-[11px] font-bold tracking-widest text-amber-300 uppercase">¡Empieza!</p>
            <p className="mt-0.5 text-xl font-extrabold text-white">
              {winner.avatar} {winner.name}
            </p>
          </div>
        )}

        {!winner ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={spinning}
              onClick={startSpin}
              className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-violet-600 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-60"
            >
              <Dices className={cn('size-4', spinning && 'animate-spin')} />
              {spinning ? 'Sorteando…' : 'Sortear quién empieza'}
            </button>
            <button
              type="button"
              disabled={spinning}
              onClick={onSkip}
              className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-line-strong bg-surface-2 text-sm font-semibold text-zinc-200 hover:bg-surface-3 disabled:opacity-40"
            >
              Saltar (sale {players[0]?.name ?? 'el 1º'})
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={startSpin}
              className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-line-strong bg-surface-2 text-sm font-semibold text-zinc-200"
            >
              <Dices className="size-4" /> Repetir sorteo
            </button>
            <button
              type="button"
              onClick={() => onConfirmStarter(winner.id)}
              className="flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-500"
            >
              <Play className="size-4 fill-current" /> ¡Empezar!
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
