import { uuid as randomUUID } from '../core/uuid';
import { DICE_FACE_BY_KEY, DICE_FACE_BY_ROUND_ID, DICE_FACES, type DiceFaceKey } from './dice';
import type { ChartPoint, Entry, MatchDoc, MatchView, RankingRow, Round } from './types';

export class EngineError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const sign = (v: number) => (v === 0 ? 0 : v);

export function isDiceMatrix(match: Pick<MatchDoc, 'settings'>): boolean {
  return match.settings.mode === 'dice_matrix';
}

export function ensureDiceRounds(match: MatchDoc): Round[] {
  if (!isDiceMatrix(match)) return match.rounds;
  const byId = new Map(match.rounds.map((r) => [r.id, r]));
  match.rounds = DICE_FACES.map((f) => byId.get(f.roundId) ?? { id: f.roundId, entries: [] });
  return match.rounds;
}

export function playerTotal(match: MatchDoc, playerId: string, rounds: Round[] = match.rounds): number {
  if (isDiceMatrix(match)) {
    let sum = 0;
    for (const r of rounds) {
      const spec = DICE_FACE_BY_ROUND_ID[r.id];
      const mult = spec ? spec.multiplier : 1;
      for (const e of r.entries) if (e.player_id === playerId) sum += e.value * mult;
    }
    return match.settings.start_score + sum;
  }
  let sum = 0;
  for (const r of rounds) for (const e of r.entries) if (e.player_id === playerId) sum += e.value;
  return match.settings.mode === 'countdown'
    ? match.settings.start_score - sum
    : match.settings.start_score + sum;
}

export function computeTotals(match: MatchDoc, rounds: Round[] = match.rounds): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const p of match.players) totals[p.id] = sign(playerTotal(match, p.id, rounds));
  return totals;
}

export function computeRanking(
  match: MatchDoc,
  totals = computeTotals(match),
  prevPositions?: Map<string, number> | null,
): RankingRow[] {
  const high = match.settings.win_condition === 'high';
  const order = match.players.map((p, i) => ({ id: p.id, i, total: totals[p.id] }));
  order.sort((a, b) => (high ? b.total - a.total : a.total - b.total) || a.i - b.i);
  const rows: RankingRow[] = [];
  order.forEach((o, idx) => {
    const prev = rows[idx - 1];
    const position = prev && prev.total === o.total ? prev.position : idx + 1;
    const prevPos = prevPositions?.get(o.id);
    const delta = prevPos !== undefined ? prevPos - position : null;
    rows.push({ player_id: o.id, total: o.total, position, delta });
  });
  return rows;
}

function roundIsComplete(match: MatchDoc, round: Round): boolean {
  if (match.settings.entry_mode === 'free') return round.entries.length > 0;
  return match.players.every((p) => round.entries.some((e) => e.player_id === p.id));
}

function dicePlayerFilledCount(match: MatchDoc, playerId: string): number {
  let c = 0;
  for (const f of DICE_FACES) {
    const r = match.rounds.find((x) => x.id === f.roundId);
    if (r?.entries.some((e) => e.player_id === playerId)) c++;
  }
  return c;
}

export function completedRounds(match: MatchDoc): number {
  if (isDiceMatrix(match)) {
    if (!match.players.length) return 0;
    return Math.min(...match.players.map((p) => dicePlayerFilledCount(match, p.id)));
  }
  return match.rounds.filter((r) => roundIsComplete(match, r)).length;
}

export function openRound(match: MatchDoc): Round | null {
  if (isDiceMatrix(match)) return null;
  if (match.settings.entry_mode !== 'round') return null;
  const last = match.rounds[match.rounds.length - 1];
  return last && !roundIsComplete(match, last) ? last : null;
}

function rotatedPlayers(match: MatchDoc) {
  const n = match.players.length;
  if (!n) return [];
  const off = ((match.turn_offset % n) + n) % n;
  return [...match.players.slice(off), ...match.players.slice(0, off)];
}

export function currentPlayerId(match: MatchDoc): string | null {
  const n = match.players.length;
  if (!n) return null;
  const order = rotatedPlayers(match);
  if (isDiceMatrix(match)) {
    const minFilled = Math.min(...order.map((p) => dicePlayerFilledCount(match, p.id)));
    if (minFilled >= DICE_FACES.length) return order[0].id;
    const next = order.find((p) => dicePlayerFilledCount(match, p.id) === minFilled);
    return (next ?? order[0]).id;
  }
  if (match.settings.entry_mode === 'free') {
    const idx = (((match.rounds.length + match.turn_offset) % n) + n) % n;
    return match.players[idx].id;
  }
  const open = openRound(match);
  if (!open) return order[0].id;
  const next = order.find((p) => !open.entries.some((e) => e.player_id === p.id));
  return (next ?? order[0]).id;
}

export function currentRoundNumber(match: MatchDoc): number {
  if (isDiceMatrix(match)) return Math.min(DICE_FACES.length, completedRounds(match) + 1);
  if (match.settings.entry_mode === 'round' && openRound(match)) return match.rounds.length;
  return match.rounds.length + 1;
}

export function endConditionMet(match: MatchDoc): boolean {
  if (isDiceMatrix(match)) {
    if (!match.players.length) return false;
    return match.players.every((p) => dicePlayerFilledCount(match, p.id) >= DICE_FACES.length);
  }
  const s = match.settings;
  const totals = computeTotals(match);
  const values = Object.values(totals);
  if (!values.length || !match.rounds.length) return false;
  switch (s.end_type) {
    case 'target': {
      if (s.target_score == null) return false;
      if (s.entry_mode === 'round' && openRound(match)) return false;
      return values.some((v) => v >= (s.target_score as number));
    }
    case 'rounds':
      return s.rounds_count != null && completedRounds(match) >= s.rounds_count;
    case 'zero':
      if (s.entry_mode === 'round' && openRound(match)) return false;
      return values.some((v) => v <= 0);
    case 'manual':
    default:
      return false;
  }
}

function winnersOf(match: MatchDoc): string[] {
  return computeRanking(match)
    .filter((r) => r.position === 1)
    .map((r) => r.player_id);
}

export function settleStatus(match: MatchDoc, now = new Date()): MatchDoc {
  if (isDiceMatrix(match)) ensureDiceRounds(match);
  if (match.manually_finished) {
    match.status = 'finished';
    match.winner_ids = winnersOf(match);
    return match;
  }
  if (endConditionMet(match)) {
    if (match.status !== 'finished') match.finished_at = now.toISOString();
    match.status = 'finished';
    match.winner_ids = winnersOf(match);
  } else {
    match.status = 'active';
    match.winner_ids = [];
    match.finished_at = null;
  }
  return match;
}

export function computeAlerts(match: MatchDoc, totals = computeTotals(match)): string[] {
  if (isDiceMatrix(match)) return [];
  const s = match.settings;
  if (match.status !== 'active' || !s.alert_margin || s.alert_margin <= 0) return [];
  const alerts: string[] = [];
  for (const p of match.players) {
    const t = totals[p.id];
    if (s.end_type === 'target' && s.target_score != null) {
      const left = s.target_score - t;
      if (left > 0 && left <= s.alert_margin) {
        alerts.push(
          s.win_condition === 'high'
            ? `🔥 ${p.name} está a ${left} ${s.entry_label} de ganar la partida`
            : `⚠️ ${p.name} está a ${left} ${s.entry_label} de llegar a ${s.target_score} y cerrar la partida`,
        );
      }
    } else if (s.end_type === 'zero') {
      if (t > 0 && t <= s.alert_margin) {
        alerts.push(`💸 ${p.name} solo tiene ${t} ${s.entry_label}: ¡a punto de arruinarse!`);
      }
    }
  }
  return alerts;
}

function computeDiceStepsTotals(match: MatchDoc, stepCount: number): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const p of match.players) {
    let filled = 0;
    let sum = match.settings.start_score;
    for (const f of DICE_FACES) {
      if (filled >= stepCount) break;
      const r = match.rounds.find((x) => x.id === f.roundId);
      const e = r?.entries.find((x) => x.player_id === p.id);
      if (e) {
        sum += e.value * f.multiplier;
        filled++;
      }
    }
    totals[p.id] = sign(sum);
  }
  return totals;
}

export function computeChart(match: MatchDoc): ChartPoint[] {
  if (isDiceMatrix(match)) {
    const maxFilled = match.players.length
      ? Math.max(0, ...match.players.map((p) => dicePlayerFilledCount(match, p.id)))
      : 0;
    const points: ChartPoint[] = [{ round: 0, totals: computeDiceStepsTotals(match, 0) }];
    for (let k = 1; k <= maxFilled; k++) {
      points.push({ round: k, totals: computeDiceStepsTotals(match, k) });
    }
    return points;
  }
  const points: ChartPoint[] = [{ round: 0, totals: computeTotals(match, []) }];
  match.rounds.forEach((_, i) => {
    points.push({ round: i + 1, totals: computeTotals(match, match.rounds.slice(0, i + 1)) });
  });
  return points;
}

export function viewMatch(match: MatchDoc): MatchView {
  if (isDiceMatrix(match)) ensureDiceRounds(match);
  const totals = computeTotals(match);
  const open = openRound(match);
  let prevPositions: Map<string, number> | null = null;
  if (isDiceMatrix(match)) {
    const maxFilled = match.players.length
      ? Math.max(0, ...match.players.map((p) => dicePlayerFilledCount(match, p.id)))
      : 0;
    if (maxFilled >= 2) {
      const prevTotals = computeDiceStepsTotals(match, maxFilled - 1);
      const prevRank = computeRanking(match, prevTotals, null);
      prevPositions = new Map(prevRank.map((r) => [r.player_id, r.position]));
    }
  } else if (match.rounds.length >= 2) {
    const prevTotals = computeTotals(match, match.rounds.slice(0, -1));
    const prevRank = computeRanking(match, prevTotals, null);
    prevPositions = new Map(prevRank.map((r) => [r.player_id, r.position]));
  }
  return {
    ...match,
    totals,
    ranking: computeRanking(match, totals, prevPositions),
    current_round: currentRoundNumber(match),
    current_player_id: currentPlayerId(match),
    round_complete: isDiceMatrix(match) ? endConditionMet(match) : !open,
    alerts: computeAlerts(match, totals),
    chart: computeChart(match),
  };
}

function assertActive(match: MatchDoc) {
  if (match.status !== 'active') throw new EngineError('La partida ya ha terminado. Reábrela para seguir anotando.');
}

function assertPlayer(match: MatchDoc, playerId: string) {
  if (!match.players.some((p) => p.id === playerId)) throw new EngineError('Ese jugador no está en la partida.');
}

function assertNumber(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new EngineError('Puntuación no válida.');
  return Math.round(n * 100) / 100;
}

export function setStarterPlayer(match: MatchDoc, starterPlayerId: string | null): MatchDoc {
  if (starterPlayerId) {
    const idx = match.players.findIndex((p) => p.id === starterPlayerId);
    if (idx < 0) throw new EngineError('Ese jugador no está en la partida.');
    match.turn_offset = idx;
  }
  match.starter_decided = true;
  return match;
}

export function setDiceCell(
  match: MatchDoc,
  playerId: string,
  face: DiceFaceKey,
  count: number | null,
): MatchDoc {
  if (!isDiceMatrix(match)) throw new EngineError('Esta partida no es de tabla de Dados.');
  assertPlayer(match, playerId);
  ensureDiceRounds(match);
  const spec = DICE_FACE_BY_KEY[face];
  if (!spec) throw new EngineError('Símbolo de dado no válido.');
  const round = match.rounds.find((r) => r.id === spec.roundId)!;
  if (count === null) {
    round.entries = round.entries.filter((e) => e.player_id !== playerId);
    if (!match.manually_finished) match.status = 'active';
  } else {
    const v = Math.max(0, Math.round(assertNumber(count)));
    const existing = round.entries.find((e) => e.player_id === playerId);
    if (existing) existing.value = v;
    else round.entries.push({ player_id: playerId, value: v });
  }
  match.starter_decided = true;
  return settleStatus(match);
}

export function addScore(match: MatchDoc, playerId: string, value: unknown): MatchDoc {
  assertActive(match);
  assertPlayer(match, playerId);
  match.starter_decided = true;
  if (isDiceMatrix(match)) {
    ensureDiceRounds(match);
    const firstEmpty = DICE_FACES.find((f) => {
      const r = match.rounds.find((x) => x.id === f.roundId);
      return !r?.entries.some((e) => e.player_id === playerId);
    });
    if (!firstEmpty) {
      throw new EngineError('Este jugador ya tiene sus 6 símbolos completados. Toca una casilla para corregirla.');
    }
    return setDiceCell(match, playerId, firstEmpty.key, Math.max(0, assertNumber(value)));
  }
  const v = assertNumber(value);
  if (match.settings.entry_mode === 'free') {
    match.rounds.push({ id: randomUUID(), entries: [{ player_id: playerId, value: v }] });
  } else {
    const open = openRound(match);
    if (open) {
      const existing = open.entries.find((e) => e.player_id === playerId);
      if (existing) existing.value = assertNumber(existing.value + v);
      else open.entries.push({ player_id: playerId, value: v });
    } else {
      match.rounds.push({ id: randomUUID(), entries: [{ player_id: playerId, value: v }] });
    }
  }
  return settleStatus(match);
}

export function skipTurn(match: MatchDoc, targetPlayerId?: string): MatchDoc {
  assertActive(match);
  match.starter_decided = true;
  if (match.settings.entry_mode === 'free' || isDiceMatrix(match)) {
    match.turn_offset += 1;
    return match;
  }
  const pid =
    targetPlayerId && match.players.some((p) => p.id === targetPlayerId)
      ? targetPlayerId
      : currentPlayerId(match);
  if (!pid) throw new EngineError('No hay jugadores.');
  return addScore(match, pid, 0);
}

export function undoLast(match: MatchDoc): MatchDoc {
  assertActive(match);
  if (isDiceMatrix(match)) {
    for (let i = match.rounds.length - 1; i >= 0; i--) {
      if (match.rounds[i].entries.length > 0) {
        match.rounds[i].entries.pop();
        return settleStatus(match);
      }
    }
    throw new EngineError('No hay nada que deshacer.');
  }
  const last = match.rounds[match.rounds.length - 1];
  if (!last) throw new EngineError('No hay nada que deshacer.');
  last.entries.pop();
  if (!last.entries.length) match.rounds.pop();
  return settleStatus(match);
}

function cleanEntries(match: MatchDoc, entries: unknown): Entry[] {
  if (!Array.isArray(entries)) throw new EngineError('Formato de ronda no válido.');
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const raw of entries as Array<Record<string, unknown>>) {
    const pid = String(raw?.player_id ?? '');
    if (raw?.value === null || raw?.value === undefined || raw?.value === '') continue;
    assertPlayer(match, pid);
    if (seen.has(pid)) continue;
    seen.add(pid);
    out.push({ player_id: pid, value: assertNumber(raw.value) });
  }
  out.sort(
    (a, b) =>
      match.players.findIndex((p) => p.id === a.player_id) -
      match.players.findIndex((p) => p.id === b.player_id),
  );
  return out;
}

export function addRound(match: MatchDoc, entries: unknown): MatchDoc {
  assertActive(match);
  match.starter_decided = true;
  const clean = cleanEntries(match, entries);
  if (!clean.length) throw new EngineError('Introduce al menos una puntuación.');
  const open = openRound(match);
  if (open) open.entries = clean;
  else match.rounds.push({ id: randomUUID(), entries: clean });
  return settleStatus(match);
}

export function editRound(match: MatchDoc, roundId: string, entries: unknown): MatchDoc {
  const idx = match.rounds.findIndex((r) => r.id === roundId);
  if (idx < 0) throw new EngineError('Ronda no encontrada.', 404);
  const clean = cleanEntries(match, entries);
  if (!clean.length && !isDiceMatrix(match)) match.rounds.splice(idx, 1);
  else match.rounds[idx].entries = clean;
  return settleStatus(match);
}

export function deleteRound(match: MatchDoc, roundId: string): MatchDoc {
  const idx = match.rounds.findIndex((r) => r.id === roundId);
  if (idx < 0) throw new EngineError('Ronda no encontrada.', 404);
  if (isDiceMatrix(match)) match.rounds[idx].entries = [];
  else match.rounds.splice(idx, 1);
  return settleStatus(match);
}

export function finishNow(match: MatchDoc, now = new Date()): MatchDoc {
  if (match.status === 'finished') return match;
  match.manually_finished = true;
  match.finished_at = now.toISOString();
  return settleStatus(match, now);
}

export function reopen(match: MatchDoc): MatchDoc {
  if (match.status !== 'finished') return match;
  if (endConditionMet(match)) {
    throw new EngineError(
      'La partida ya ha alcanzado su condición de fin. Edita las puntuaciones para continuar.',
    );
  }
  match.manually_finished = false;
  return settleStatus(match);
}
