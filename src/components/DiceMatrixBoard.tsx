import { Delete, Eraser, Trophy, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DICE_FACES, type DiceFaceKey, type DiceFaceSpec } from '../engine/dice';
import { haptic } from '../lib/sound';
import type { Match, MatchPlayer } from '../lib/types';
import { alpha, cn, fmt } from '../lib/utils';
import { PlayerAvatar } from './PlayerAvatar';
import { Dialog } from './ui/Dialog';

export function PokerDieFaceIcon({ face, className }: { face: DiceFaceKey; className?: string }) {
  return (
    <div
      className={cn(
        'inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#f4f5f8] shadow-sm select-none',
        className,
      )}
    >
      <svg viewBox="0 0 64 64" className="h-9 w-9" aria-hidden>
        {face === 'black7' && (
          <g fill="#374151">
            <circle cx="17" cy="15" r="5" />
            <circle cx="17" cy="32" r="5" />
            <circle cx="17" cy="49" r="5" />
            <circle cx="32" cy="32" r="5" />
            <circle cx="47" cy="15" r="5" />
            <circle cx="47" cy="32" r="5" />
            <circle cx="47" cy="49" r="5" />
          </g>
        )}
        {face === 'red8' && (
          <g fill="#F43F5E">
            <circle cx="16" cy="15" r="4.6" />
            <circle cx="16" cy="32" r="4.6" />
            <circle cx="16" cy="49" r="4.6" />
            <circle cx="32" cy="23" r="4.6" />
            <circle cx="32" cy="41" r="4.6" />
            <circle cx="48" cy="15" r="4.6" />
            <circle cx="48" cy="32" r="4.6" />
            <circle cx="48" cy="49" r="4.6" />
          </g>
        )}
        {face === 'j' && (
          <text
            x="32"
            y="47"
            textAnchor="middle"
            fill="#374151"
            fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
            fontWeight="800"
            fontSize="42"
          >
            J
          </text>
        )}
        {face === 'q' && (
          <text
            x="32"
            y="46"
            textAnchor="middle"
            fill="#374151"
            fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
            fontWeight="800"
            fontSize="40"
          >
            Q
          </text>
        )}
        {face === 'k' && (
          <text
            x="32"
            y="47"
            textAnchor="middle"
            fill="#F43F5E"
            fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
            fontWeight="800"
            fontSize="42"
          >
            K
          </text>
        )}
        {face === 'ace' && <circle cx="32" cy="32" r="13.5" fill="#F43F5E" />}
      </svg>
    </div>
  );
}

interface EditingCell {
  player: MatchPlayer;
  face: DiceFaceSpec;
  currentCount: number | null;
}

export function DiceMatrixBoard({
  match,
  busy,
  onSetCell,
  onUndo,
}: {
  match: Match;
  busy: boolean;
  onSetCell: (playerId: string, face: DiceFaceKey, count: number | null) => void;
  onUndo: () => void;
}) {
  const [editing, setEditing] = useState<EditingCell | null>(null);
  const [raw, setRaw] = useState('');

  useEffect(() => {
    if (editing) {
      setRaw(editing.currentCount !== null ? String(editing.currentCount) : '');
    }
  }, [editing]);

  const leaders = new Set(
    match.ranking.some((r) => r.total > 0)
      ? match.ranking.filter((r) => r.position === 1).map((r) => r.player_id)
      : [],
  );

  const hasAnyEntry = match.rounds.some((r) => r.entries.length > 0);

  function getCellCount(roundId: string, playerId: string): number | null {
    const r = match.rounds.find((x) => x.id === roundId);
    const e = r?.entries.find((x) => x.player_id === playerId);
    return e ? e.value : null;
  }

  function pressDigit(d: string) {
    haptic(10);
    setRaw((prev) => (prev === '0' ? d : (prev + d).slice(0, 2)));
  }

  function quickPickAndSave(n: number) {
    if (!editing || busy) return;
    haptic(16);
    onSetCell(editing.player.id, editing.face.key, n);
    setEditing(null);
  }

  function confirmTyped() {
    if (!editing || busy || raw.trim() === '') return;
    haptic(18);
    onSetCell(editing.player.id, editing.face.key, Number(raw));
    setEditing(null);
  }

  function clearCell() {
    if (!editing || busy) return;
    haptic(14);
    onSetCell(editing.player.id, editing.face.key, null);
    setEditing(null);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-zinc-400">
          Toca cualquier casilla para anotar el <b>nº de dados</b> conseguidos de ese símbolo.
        </p>
        {match.status === 'active' && (
          <button
            type="button"
            onClick={onUndo}
            disabled={!hasAnyEntry || busy}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-surface px-2.5 text-xs text-zinc-300 hover:bg-surface-2 disabled:opacity-35"
          >
            <Undo2 className="size-3.5" /> Deshacer
          </button>
        )}
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-line bg-surface-2/40">
              <th className="sticky left-0 z-10 w-14 border-r border-line bg-surface px-1.5 py-2.5 text-center text-[10px] font-bold tracking-wider text-zinc-500 uppercase sm:w-16 sm:px-2">
                Dado
              </th>
              {match.players.map((p) => {
                const isTurn = match.status === 'active' && match.current_player_id === p.id;
                const isLead = leaders.has(p.id);
                return (
                  <th
                    key={p.id}
                    className="min-w-[68px] border-r border-line/60 px-1.5 py-2.5 text-center align-bottom last:border-r-0 sm:min-w-[84px] sm:px-2"
                    style={isTurn ? { background: alpha(p.color, 0.12) } : undefined}
                  >
                    <div className="relative mx-auto flex flex-col items-center gap-1">
                      {isLead && <Trophy className="absolute -top-1 right-1 size-3 text-amber-400" />}
                      <PlayerAvatar avatar={p.avatar} color={p.color} size="sm" />
                      <span className="max-w-[66px] truncate text-[11px] font-bold sm:max-w-[88px] sm:text-xs" style={{ color: p.color }}>
                        {p.name}
                      </span>
                      {isTurn && (
                        <span className="h-1 w-6 rounded-full" style={{ background: p.color }} title="Turno sugerido" />
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {DICE_FACES.map((face) => (
              <tr key={face.key} className="border-b border-line/70">
                <td
                  className="sticky left-0 z-10 border-r border-line bg-surface px-2 py-2 text-center"
                  title={face.name}
                >
                  <PokerDieFaceIcon face={face.key} />
                </td>
                {match.players.map((p) => {
                  const val = getCellCount(face.roundId, p.id);
                  const filled = val !== null;
                  return (
                    <td key={p.id} className="border-r border-line/60 p-1.5 text-center last:border-r-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          haptic(10);
                          setEditing({ player: p, face, currentCount: val });
                        }}
                        aria-label={`${p.name} · ${face.shortName}: ${filled ? `${val} dados` : 'vacío'}`}
                        className={cn(
                          'flex h-12 w-full items-center justify-center rounded-xl border font-mono text-xl font-extrabold transition-all active:scale-95',
                          filled
                            ? 'border-transparent text-zinc-50'
                            : 'border-dashed border-line-strong/60 bg-surface-2/25 text-zinc-600 hover:border-violet-500/50 hover:bg-surface-2/60',
                        )}
                        style={
                          filled
                            ? {
                                background: alpha(p.color, val === 0 ? 0.08 : 0.2),
                                borderColor: alpha(p.color, 0.45),
                                color: val === 0 ? '#a1a1aa' : '#ffffff',
                              }
                            : undefined
                        }
                      >
                        {filled ? fmt(val) : '·'}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}

            <tr className="bg-surface-2/60">
              <td className="sticky left-0 z-10 border-t-2 border-r border-line-strong bg-surface-2 px-2 py-3 text-center text-xs font-extrabold tracking-wider text-zinc-200 uppercase">
                Total
              </td>
              {match.players.map((p) => (
                <td
                  key={p.id}
                  className="border-t-2 border-r border-line-strong/80 py-3 text-center font-mono text-2xl font-extrabold last:border-r-0"
                  style={{ color: p.color }}
                >
                  {fmt(match.totals[p.id] ?? 0)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <Dialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `${editing.player.name} · ${editing.face.shortName}` : 'Anotar dados'}
        description="Indica cuántos dados iguales de este símbolo ha conseguido en la ronda."
        className="max-w-sm"
      >
        {editing && (
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between rounded-2xl border border-line bg-surface-2/60 px-3.5 py-2.5">
              <div className="flex items-center gap-3">
                <PokerDieFaceIcon face={editing.face.key} />
                <div>
                  <p className="text-xs text-zinc-400">Jugador</p>
                  <p className="font-bold" style={{ color: editing.player.color }}>
                    {editing.player.avatar} {editing.player.name}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold tracking-wider text-zinc-500 uppercase">Nº Dados</p>
                <p className="font-mono text-4xl font-extrabold" style={{ color: editing.player.color }}>
                  {raw === '' ? '—' : raw}
                </p>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] text-zinc-500">Toque rápido (0 a 5 dados) o usa el teclado si encadenó más:</p>
              <div className="grid grid-cols-6 gap-1.5">
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => quickPickAndSave(n)}
                    className="h-10 rounded-xl border border-violet-500/35 bg-violet-500/15 font-mono text-base font-bold text-violet-100 hover:bg-violet-500/30 active:scale-95"
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => pressDigit(d)}
                  className="h-12 rounded-xl bg-surface-2 font-mono text-xl font-semibold hover:bg-surface-3 active:scale-95"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={clearCell}
                disabled={editing.currentCount === null}
                className="flex h-12 items-center justify-center gap-1 rounded-xl bg-rose-500/15 text-xs font-semibold text-rose-300 hover:bg-rose-500/25 disabled:opacity-35"
              >
                <Eraser className="size-4" /> Vaciar
              </button>
              <button
                type="button"
                onClick={() => pressDigit('0')}
                className="h-12 rounded-xl bg-surface-2 font-mono text-xl font-semibold hover:bg-surface-3 active:scale-95"
              >
                0
              </button>
              <button
                type="button"
                aria-label="Borrar dígito"
                onClick={() => setRaw((r) => r.slice(0, -1))}
                className="flex h-12 items-center justify-center rounded-xl bg-surface-2 hover:bg-surface-3"
              >
                <Delete className="size-5" />
              </button>
            </div>

            <button
              type="button"
              disabled={raw.trim() === '' || busy}
              onClick={confirmTyped}
              className="flex h-12 w-full items-center justify-center rounded-2xl text-base font-bold text-white disabled:opacity-45"
              style={{ background: editing.player.color }}
            >
              Guardar {raw !== '' ? `${raw} ${Number(raw) === 1 ? 'dado' : 'dados'}` : ''}
            </button>
          </div>
        )}
      </Dialog>
    </div>
  );
}
