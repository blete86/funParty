import { ArrowLeft, Check, Flame, Minus, Pencil, Plus, ShieldAlert, Trophy, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { computeTrickBidPenalty, type TrickBidPlayerInput, type TrickBidRoundPayload } from '../engine/scoring';
import { haptic } from '../lib/sound';
import type { Match, Round } from '../lib/types';
import { alpha, cn, fmt } from '../lib/utils';
import { PlayerAvatar } from './PlayerAvatar';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';

interface DraftPlayerState {
  bid: number;
  won: number;
  extra: number;
  saboteur: boolean;
}

interface DraftRoundState {
  phase: 'bidding' | 'tricks';
  cardsDealt: number;
  doublePenalty: boolean;
  byPlayer: Record<string, DraftPlayerState>;
}

function defaultDraft(match: Match): DraftRoundState {
  const byPlayer: Record<string, DraftPlayerState> = {};
  for (const p of match.players) {
    byPlayer[p.id] = { bid: 1, won: 0, extra: 0, saboteur: false };
  }
  return {
    phase: 'bidding',
    cardsDealt: 5,
    doublePenalty: false,
    byPlayer,
  };
}

export function TrickBidBoard({
  match,
  busy,
  isWide = false,
  onSubmitRound,
  onDeleteRound,
  onUndo,
}: {
  match: Match;
  busy: boolean;
  isWide?: boolean;
  onSubmitRound: (payload: TrickBidRoundPayload, editRoundId?: string | null) => void;
  onDeleteRound: (roundId: string) => void;
  onUndo: () => void;
}) {
  const storageKey = `funparty.trickbid.draft.${match.id}.r${match.rounds.length}`;
  const [draft, setDraft] = useState<DraftRoundState>(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as DraftRoundState;
        if (parsed && parsed.byPlayer) return parsed;
      }
    } catch {
      // ignore
    }
    return defaultDraft(match);
  });

  const [editingRound, setEditingRound] = useState<{ round: Round; number: number } | null>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as DraftRoundState;
        if (parsed && parsed.byPlayer) {
          setDraft(parsed);
          return;
        }
      }
    } catch {
      // ignore
    }
    setDraft(defaultDraft(match));
  }, [storageKey, match.players.length]);

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      // ignore
    }
  }, [storageKey, draft]);

  const active = match.status === 'active';
  const label = match.settings.entry_label || 'Pilis';
  const targetLimit = match.settings.end_type === 'target' ? match.settings.target_score : null;

  // Orden empezando por el repartidor de esta ronda
  const orderedPlayers = useMemo(() => {
    const n = match.players.length;
    if (!n) return [];
    const off = ((match.turn_offset % n) + n) % n;
    return [...match.players.slice(off), ...match.players.slice(0, off)];
  }, [match.players, match.turn_offset]);

  const dealer = orderedPlayers[0];

  function patchPlayer(pid: string, patch: Partial<DraftPlayerState>) {
    haptic(8);
    setDraft((prev) => ({
      ...prev,
      byPlayer: {
        ...prev.byPlayer,
        [pid]: { ...(prev.byPlayer[pid] ?? { bid: 0, won: 0, extra: 0, saboteur: false }), ...patch },
      },
    }));
  }

  const totalBids = orderedPlayers.reduce((sum, p) => {
    const st = draft.byPlayer[p.id];
    return sum + (st?.saboteur ? 0 : (st?.bid ?? 0));
  }, 0);

  const totalWon = orderedPlayers.reduce((sum, p) => sum + (draft.byPlayer[p.id]?.won ?? 0), 0);

  function buildPayloadFromDraft(d: DraftRoundState): TrickBidRoundPayload {
    const entries: TrickBidPlayerInput[] = match.players.map((p) => {
      const st = d.byPlayer[p.id] ?? { bid: 0, won: 0, extra: 0, saboteur: false };
      return {
        player_id: p.id,
        bid: st.saboteur ? null : st.bid,
        tricks_won: st.won,
        extra_penalty: st.extra,
        saboteur: st.saboteur,
      };
    });
    return {
      double_penalty: d.doublePenalty,
      cards_dealt: d.cardsDealt,
      entries,
    };
  }

  function handleConfirmRound() {
    if (busy) return;
    haptic(20);
    const payload = buildPayloadFromDraft(draft);
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
    onSubmitRound(payload, null);
  }

  const BID_NUMBERS = [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div className="space-y-4">
      {active && (
        <div className="card space-y-3 p-3.5 sm:p-4">
          {/* Cabecera de fase y modificadores de Misión */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg bg-orange-500/20 px-2 py-0.5 text-[11px] font-extrabold tracking-wider text-orange-300 uppercase">
                  {draft.phase === 'bidding' ? 'Paso 1 · Apuestas (0 a 7)' : 'Paso 2 · Bazas ganadas y Pilis'}
                </span>
                {dealer && (
                  <span className="text-xs text-zinc-400">
                    Reparte y empieza apostando: <b className="text-zinc-100">{dealer.name}</b>
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                {draft.phase === 'bidding'
                  ? 'Elige cuántas bazas cree cada jugador que va a ganar en esta ronda (apuestas libres).'
                  : `Marca las bazas ganadas realmente por cada jugador. La app suma sola la diferencia en ${label}.`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Cartas repartidas (referencia) */}
              <div className="inline-flex items-center gap-1 rounded-xl border border-line bg-surface-2/60 px-2 py-1 text-xs">
                <span className="text-zinc-400">Cartas:</span>
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, cardsDealt: Math.max(1, d.cardsDealt - 1) }))}
                  className="rounded p-0.5 text-zinc-300 hover:bg-surface-3"
                >
                  <Minus className="size-3" />
                </button>
                <span className="w-4 text-center font-mono font-bold text-zinc-100">{draft.cardsDealt}</span>
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, cardsDealt: Math.min(12, d.cardsDealt + 1) }))}
                  className="rounded p-0.5 text-zinc-300 hover:bg-surface-3"
                >
                  <Plus className="size-3" />
                </button>
              </div>

              {/* Misión ×2 Pilis */}
              <button
                type="button"
                onClick={() => {
                  haptic(10);
                  setDraft((d) => ({ ...d, doublePenalty: !d.doublePenalty }));
                }}
                aria-pressed={draft.doublePenalty}
                title="Activar si ha salido la carta de Misión que duplica todos los Pilis de esta ronda"
                className={cn(
                  'inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-bold transition-colors',
                  draft.doublePenalty
                    ? 'border-rose-500 bg-rose-500/20 text-rose-200 shadow-sm'
                    : 'border-line bg-surface-2/60 text-zinc-400 hover:text-zinc-200',
                )}
              >
                <Flame className="size-3.5 text-rose-400" /> Misión ×2
              </button>

              {match.rounds.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onUndo}
                  className="inline-flex h-8 items-center gap-1 rounded-xl border border-line bg-surface-2/60 px-2.5 text-xs text-zinc-300 hover:bg-surface-2"
                >
                  <Undo2 className="size-3.5" /> Deshacer ronda
                </button>
              )}
            </div>
          </div>

          {/* FASE 1: APUESTAS (0..7 o Saboteador) */}
          {draft.phase === 'bidding' ? (
            <div className="space-y-2.5">
              <div className={cn('grid gap-2.5', isWide ? 'grid-cols-2' : 'grid-cols-1')}>
                {orderedPlayers.map((p, idx) => {
                  const st = draft.byPlayer[p.id] ?? { bid: 0, won: 0, extra: 0, saboteur: false };
                  const curPilis = match.totals[p.id] ?? 0;
                  const nearDanger = targetLimit != null && targetLimit - curPilis <= 2;

                  return (
                    <div
                      key={p.id}
                      className="rounded-2xl border border-line bg-surface-2/40 p-2.5 sm:p-3"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <PlayerAvatar avatar={p.avatar} color={p.color} size="sm" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-extrabold text-zinc-100">{p.name}</span>
                              {idx === 0 && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300 uppercase">
                                  Repartidor
                                </span>
                              )}
                            </div>
                            <p className={cn('text-[11px]', nearDanger ? 'font-bold text-rose-300' : 'text-zinc-400')}>
                              Acumulado: <b className="font-mono">{fmt(curPilis)}</b>
                              {targetLimit != null ? ` / ${targetLimit} ${label}` : ` ${label}`}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => patchPlayer(p.id, { saboteur: !st.saboteur })}
                          title="Misión El Saboteador: no hace apuesta y no recibe Pilis por diferencia"
                          className={cn(
                            'shrink-0 rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors',
                            st.saboteur
                              ? 'border-purple-400 bg-purple-500/25 text-purple-200'
                              : 'border-line bg-surface text-zinc-400 hover:text-zinc-200',
                          )}
                        >
                          🕵️ {st.saboteur ? 'Saboteador ON' : 'Saboteador'}
                        </button>
                      </div>

                      {st.saboteur ? (
                        <p className="rounded-xl border border-purple-500/30 bg-purple-500/10 px-2.5 py-2 text-center text-xs text-purple-200">
                          Sin apuesta (recibe +2 cartas y sabotea al resto; 0 {label} por diferencia)
                        </p>
                      ) : (
                        <div className="grid grid-cols-8 gap-1">
                          {BID_NUMBERS.map((n) => {
                            const selected = st.bid === n;
                            return (
                              <button
                                key={n}
                                type="button"
                                onClick={() => patchPlayer(p.id, { bid: n })}
                                className={cn(
                                  'flex h-9 items-center justify-center rounded-xl border font-mono text-sm font-extrabold transition-all active:scale-95',
                                  selected
                                    ? 'border-transparent text-white shadow-md scale-[1.03]'
                                    : 'border-line bg-surface text-zinc-300 hover:bg-surface-3',
                                )}
                                style={selected ? { background: p.color } : undefined}
                              >
                                {n}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs text-zinc-400">
                  Suma total de apuestas: <b className="font-mono text-zinc-100">{totalBids}</b> bazas (cartas repartidas:{' '}
                  <b className="font-mono text-zinc-100">{draft.cardsDealt}</b>)
                </span>
                <Button
                  className="h-11 w-full sm:w-auto sm:px-6"
                  onClick={() => {
                    haptic(14);
                    setDraft((d) => ({ ...d, phase: 'tricks' }));
                  }}
                >
                  Fijar apuestas y jugar bazas →
                </Button>
              </div>
            </div>
          ) : (
            /* FASE 2: BAZAS GANADAS REALMENTE + PILIS EXTRA */
            <div className="space-y-2.5">
              <div className={cn('grid gap-2.5', isWide ? 'grid-cols-2' : 'grid-cols-1')}>
                {orderedPlayers.map((p) => {
                  const st = draft.byPlayer[p.id] ?? { bid: 0, won: 0, extra: 0, saboteur: false };
                  const prevPilis = match.totals[p.id] ?? 0;
                  const rawPenalty = computeTrickBidPenalty(
                    {
                      player_id: p.id,
                      bid: st.saboteur ? null : st.bid,
                      tricks_won: st.won,
                      extra_penalty: st.extra,
                      saboteur: st.saboteur,
                    },
                    draft.doublePenalty,
                  );
                  const effectivePenalty = prevPilis + rawPenalty < 0 ? -prevPilis : rawPenalty;
                  const projectedTotal = prevPilis + effectivePenalty;
                  const exactHit = !st.saboteur && st.bid === st.won && effectivePenalty <= 0;
                  const hitsElimination = targetLimit != null && projectedTotal >= targetLimit;

                  return (
                    <div
                      key={p.id}
                      className={cn(
                        'rounded-2xl border p-2.5 sm:p-3 transition-colors',
                        hitsElimination
                          ? 'border-rose-500/60 bg-rose-500/10'
                          : exactHit
                            ? 'border-emerald-500/40 bg-emerald-500/5'
                            : 'border-line bg-surface-2/40',
                      )}
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <PlayerAvatar avatar={p.avatar} color={p.color} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-extrabold text-zinc-100">{p.name}</p>
                            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                              {st.saboteur ? (
                                <span className="font-bold text-purple-300">🕵️ Saboteador</span>
                              ) : (
                                <>
                                  <span>
                                    Apostó: <b className="font-mono text-zinc-100">{st.bid}</b>
                                  </span>
                                  <button
                                    type="button"
                                    title="Modificar apuesta en −1 (Misión ±1)"
                                    onClick={() => patchPlayer(p.id, { bid: Math.max(0, st.bid - 1) })}
                                    className="rounded border border-line bg-surface px-1 text-[10px] hover:bg-surface-3"
                                  >
                                    −1
                                  </button>
                                  <button
                                    type="button"
                                    title="Modificar apuesta en +1 (Misión ±1)"
                                    onClick={() => patchPlayer(p.id, { bid: Math.min(12, st.bid + 1) })}
                                    className="rounded border border-line bg-surface px-1 text-[10px] hover:bg-surface-3"
                                  >
                                    +1
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="text-right">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-mono text-xs font-extrabold',
                              effectivePenalty === 0
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : effectivePenalty < 0
                                  ? 'bg-cyan-500/20 text-cyan-300'
                                  : 'bg-rose-500/20 text-rose-300',
                            )}
                          >
                            {effectivePenalty === 0
                              ? `0 ${label} ✓`
                              : `${effectivePenalty > 0 ? '+' : ''}${effectivePenalty} 🌶️`}
                          </span>
                          <p className="mt-0.5 text-[10px] text-zinc-400">
                            Total → <b className={cn('font-mono', hitsElimination ? 'text-rose-300' : 'text-zinc-200')}>{projectedTotal}</b>
                            {hitsElimination && ' 💥'}
                          </p>
                        </div>
                      </div>

                      {!st.saboteur && (
                        <div>
                          <p className="mb-1 text-[10px] font-semibold tracking-wider text-zinc-400 uppercase">
                            Bazas ganadas realmente:
                          </p>
                          <div className="grid grid-cols-8 gap-1">
                            {BID_NUMBERS.map((n) => {
                              const isWon = st.won === n;
                              const isBid = st.bid === n;
                              return (
                                <button
                                  key={n}
                                  type="button"
                                  onClick={() => patchPlayer(p.id, { won: n })}
                                  className={cn(
                                    'relative flex h-9 items-center justify-center rounded-xl border font-mono text-sm font-extrabold transition-all active:scale-95',
                                    isWon
                                      ? n === st.bid
                                        ? 'border-emerald-400 bg-emerald-600 text-white shadow-md'
                                        : 'border-rose-400 bg-rose-600 text-white shadow-md'
                                      : isBid
                                        ? 'border-dashed border-amber-400/70 bg-amber-500/10 text-amber-200'
                                        : 'border-line bg-surface text-zinc-300 hover:bg-surface-3',
                                  )}
                                >
                                  {n}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Ajuste de Pilis extra por cartas especiales (+1/+2 Pilis en baza, regalar 1 Pili, Guardián...) */}
                      <div className="mt-2 flex items-center justify-between rounded-xl border border-line/70 bg-surface/60 px-2.5 py-1 text-[11px]">
                        <span className="text-zinc-400">Pilis extra (cartas especiales / misiones):</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => patchPlayer(p.id, { extra: st.extra - 1 })}
                            className="flex size-6 items-center justify-center rounded-lg border border-line bg-surface-2 text-zinc-200 hover:bg-surface-3"
                          >
                            <Minus className="size-3" />
                          </button>
                          <span
                            className={cn(
                              'w-7 text-center font-mono font-bold',
                              st.extra > 0 ? 'text-rose-300' : st.extra < 0 ? 'text-cyan-300' : 'text-zinc-400',
                            )}
                          >
                            {st.extra > 0 ? `+${st.extra}` : st.extra}
                          </span>
                          <button
                            type="button"
                            onClick={() => patchPlayer(p.id, { extra: st.extra + 1 })}
                            className="flex size-6 items-center justify-center rounded-lg border border-line bg-surface-2 text-zinc-200 hover:bg-surface-3"
                          >
                            <Plus className="size-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, phase: 'bidding' }))}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-bold text-zinc-200 hover:bg-surface-2"
                >
                  <ArrowLeft className="size-3.5" /> Editar apuestas
                </button>

                <span className="text-xs text-zinc-400">
                  Bazas anotadas: <b className="font-mono text-zinc-100">{totalWon}</b> / {draft.cardsDealt}
                </span>

                <Button
                  className="h-11 w-full bg-orange-600 hover:bg-orange-500 sm:w-auto sm:px-6"
                  disabled={busy}
                  onClick={handleConfirmRound}
                >
                  <Check className="size-4" /> Cerrar ronda {match.current_round} y repartir {label}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Resumen rápido de Pilis acumulados + Tabla histórica con Apuesta → Ganadas (+Pilis) */}
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line bg-surface-2/40 text-[11px]">
              <th className="px-3 py-2.5 text-left font-bold text-zinc-500">Ronda</th>
              {match.players.map((p) => {
                const isLead = match.ranking.find((r) => r.player_id === p.id)?.position === 1 && match.rounds.length > 0;
                return (
                  <th key={p.id} className="px-2 py-2.5 text-center font-bold whitespace-nowrap" style={{ color: p.color }}>
                    <div className="inline-flex items-center gap-1">
                      <span>{p.avatar}</span>
                      <span>{p.name}</span>
                      {isLead && <Trophy className="size-3 text-amber-400" />}
                    </div>
                  </th>
                );
              })}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {match.rounds.length === 0 ? (
              <tr>
                <td colSpan={match.players.length + 2} className="py-6 text-center text-xs text-zinc-500">
                  Aún no hay rondas cerradas. Introduce las apuestas arriba para empezar.
                </td>
              </tr>
            ) : (
              match.rounds.map((r, i) => (
                <tr
                  key={r.id}
                  onClick={() => setEditingRound({ round: r, number: i + 1 })}
                  className="cursor-pointer border-b border-line/60 hover:bg-surface-2/60"
                >
                  <td className="px-3 py-2 font-mono text-xs text-zinc-400 whitespace-nowrap">
                    R{i + 1}
                    {r.double_penalty && (
                      <span className="ml-1 rounded bg-rose-500/20 px-1 py-0.5 text-[9px] font-bold text-rose-300">
                        ×2
                      </span>
                    )}
                  </td>
                  {match.players.map((p) => {
                    const e = r.entries.find((x) => x.player_id === p.id);
                    if (!e) return <td key={p.id} className="py-2 text-center text-zinc-600">—</td>;
                    return (
                      <td key={p.id} className="px-1.5 py-2 text-center whitespace-nowrap">
                        <div className="inline-flex flex-col items-center">
                          <span
                            className={cn(
                              'font-mono text-sm font-extrabold',
                              e.value === 0 ? 'text-emerald-400' : e.value > 0 ? 'text-rose-300' : 'text-cyan-300',
                            )}
                          >
                            {e.value > 0 ? `+${fmt(e.value)}` : fmt(e.value)} 🌶️
                          </span>
                          {(e.saboteur || e.bid !== undefined) && (
                            <span className="text-[10px] text-zinc-500">
                              {e.saboteur
                                ? 'Saboteador'
                                : `Ap:${e.bid ?? 0} → Gan:${e.tricks_won ?? 0}`}
                              {e.extra_penalty ? ` (${e.extra_penalty > 0 ? '+' : ''}${e.extra_penalty})` : ''}
                            </span>
                          )}
                        </div>
                      </td>
                    );
                  })}
                  <td className="pr-3 text-right">
                    <Pencil className="ml-auto size-3.5 text-zinc-500" />
                  </td>
                </tr>
              ))
            )}
            <tr className="bg-surface-2/35">
              <td className="px-3 py-2.5 text-xs font-extrabold text-zinc-300">Total {label}</td>
              {match.players.map((p) => {
                const tot = match.totals[p.id] ?? 0;
                const busted = targetLimit != null && tot >= targetLimit;
                return (
                  <td key={p.id} className="py-2.5 text-center">
                    <span
                      className={cn('font-mono text-lg font-extrabold', busted && 'underline decoration-rose-500')}
                      style={{ color: busted ? '#FB7185' : p.color }}
                    >
                      {fmt(tot)}
                    </span>
                    {busted && <ShieldAlert className="ml-1 inline size-3.5 text-rose-400" />}
                  </td>
                );
              })}
              <td />
            </tr>
          </tbody>
        </table>
      </div>

      {editingRound && (
        <TrickBidEditRoundDialog
          match={match}
          round={editingRound.round}
          roundNumber={editingRound.number}
          onClose={() => setEditingRound(null)}
          onSave={(payload) => {
            onSubmitRound(payload, editingRound.round.id);
            setEditingRound(null);
          }}
          onDelete={() => {
            onDeleteRound(editingRound.round.id);
            setEditingRound(null);
          }}
        />
      )}
    </div>
  );
}

function TrickBidEditRoundDialog({
  match,
  round,
  roundNumber,
  onClose,
  onSave,
  onDelete,
}: {
  match: Match;
  round: Round;
  roundNumber: number;
  onClose: () => void;
  onSave: (payload: TrickBidRoundPayload) => void;
  onDelete: () => void;
}) {
  const [doublePenalty, setDoublePenalty] = useState(Boolean(round.double_penalty));
  const [rows, setRows] = useState<Record<string, DraftPlayerState>>(() => {
    const map: Record<string, DraftPlayerState> = {};
    for (const p of match.players) {
      const e = round.entries.find((x) => x.player_id === p.id);
      map[p.id] = {
        bid: e?.bid ?? 0,
        won: e?.tricks_won ?? 0,
        extra: e?.extra_penalty ?? 0,
        saboteur: Boolean(e?.saboteur),
      };
    }
    return map;
  });

  function updateRow(pid: string, patch: Partial<DraftPlayerState>) {
    setRows((prev) => ({ ...prev, [pid]: { ...prev[pid], ...patch } }));
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Editar Ronda ${roundNumber} (${match.game_name})`}
      description="Ajusta la apuesta, las bazas ganadas o los Pilis extra de cualquier jugador."
      className="max-w-md"
    >
      <div className="space-y-3 pt-2">
        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/50 px-3 py-2 text-xs">
          <span>Misión Ronda Doble (×2 Pilis)</span>
          <input
            type="checkbox"
            checked={doublePenalty}
            onChange={(e) => setDoublePenalty(e.target.checked)}
            className="size-4 accent-rose-500"
          />
        </label>

        <div className="max-h-[52dvh] space-y-2 overflow-y-auto pr-1">
          {match.players.map((p) => {
            const st = rows[p.id];
            const pen = computeTrickBidPenalty(
              {
                player_id: p.id,
                bid: st.saboteur ? null : st.bid,
                tricks_won: st.won,
                extra_penalty: st.extra,
                saboteur: st.saboteur,
              },
              doublePenalty,
            );
            return (
              <div key={p.id} className="rounded-xl border border-line bg-surface-2/40 p-2.5 text-xs">
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-zinc-100">
                    <PlayerAvatar avatar={p.avatar} color={p.color} size="sm" />
                    <span>{p.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1 text-[11px] text-zinc-400">
                      <input
                        type="checkbox"
                        checked={st.saboteur}
                        onChange={(e) => updateRow(p.id, { saboteur: e.target.checked })}
                      />
                      Saboteador
                    </label>
                    <span className="font-mono font-extrabold text-rose-300">
                      {pen > 0 ? `+${pen}` : pen} 🌶️
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] text-zinc-400">Apuesta</label>
                    <input
                      type="number"
                      min={0}
                      max={15}
                      disabled={st.saboteur}
                      value={st.bid}
                      onChange={(e) => updateRow(p.id, { bid: Math.max(0, Number(e.target.value) || 0) })}
                      className="field mt-0.5 h-8 px-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-zinc-400">Ganadas</label>
                    <input
                      type="number"
                      min={0}
                      max={15}
                      disabled={st.saboteur}
                      value={st.won}
                      onChange={(e) => updateRow(p.id, { won: Math.max(0, Number(e.target.value) || 0) })}
                      className="field mt-0.5 h-8 px-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-zinc-400">Extra (±)</label>
                    <input
                      type="number"
                      min={-10}
                      max={15}
                      value={st.extra}
                      onChange={(e) => updateRow(p.id, { extra: Number(e.target.value) || 0 })}
                      className="field mt-0.5 h-8 px-2 font-mono text-xs"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex gap-2 pt-1">
          <Button variant="danger" onClick={onDelete}>
            Eliminar ronda
          </Button>
          <Button
            className="flex-1"
            onClick={() =>
              onSave({
                double_penalty: doublePenalty,
                cards_dealt: round.cards_dealt ?? 5,
                entries: match.players.map((p) => ({
                  player_id: p.id,
                  bid: rows[p.id].saboteur ? null : rows[p.id].bid,
                  tricks_won: rows[p.id].won,
                  extra_penalty: rows[p.id].extra,
                  saboteur: rows[p.id].saboteur,
                })),
              })
            }
          >
            Guardar cambios
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
