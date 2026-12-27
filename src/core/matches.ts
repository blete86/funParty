import { ensureDiceRounds } from '../engine/scoring';
import type { GameDoc, MatchDoc, MatchOrigin, MatchPlayer, MatchSettings, PlayerDoc } from '../engine/types';
import { PLAYER_COLORS } from '../lib/constants';
import { HttpError } from './errors';
import { uuid } from './uuid';
import { int } from './validate';

export function settingsFor(game: GameDoc, seats: number): MatchSettings {
  const key = String(seats);
  return {
    mode: game.mode,
    win_condition: game.win_condition,
    end_type: game.mode === 'countdown' ? 'zero' : game.mode === 'dice_matrix' ? 'rounds' : game.end_type,
    target_score: game.target_by_players?.[key] ?? game.target_score,
    rounds_count: game.mode === 'dice_matrix' ? 6 : game.rounds_count,
    start_score: game.start_scores?.[key] ?? game.start_score_default ?? 0,
    entry_mode: game.entry_mode,
    entry_label: game.entry_label || 'puntos',
    default_entry: game.default_entry,
    alert_margin: game.alert_margin ?? 0,
  };
}

export function applyOverrides(s: MatchSettings, o: Record<string, unknown> | undefined): MatchSettings {
  if (!o) return s;
  const out = { ...s };
  if (o.win_condition === 'high' || o.win_condition === 'low') out.win_condition = o.win_condition;
  if (out.mode === 'dice_matrix') { out.end_type = 'rounds'; out.rounds_count = 6; }
  else if (out.mode !== 'countdown' && ['target', 'rounds', 'manual'].includes(String(o.end_type)))
    out.end_type = o.end_type as MatchSettings['end_type'];
  if (o.target_score !== undefined) out.target_score = int(o.target_score);
  if (o.rounds_count !== undefined) out.rounds_count = int(o.rounds_count);
  if (o.start_score !== undefined) out.start_score = int(o.start_score, out.start_score) ?? out.start_score;
  if (o.alert_margin !== undefined) out.alert_margin = int(o.alert_margin, 0) ?? 0;
  if (out.end_type === 'target' && (out.target_score == null || out.target_score <= 0))
    throw new HttpError(400, 'Indica la puntuación objetivo');
  if (out.end_type === 'rounds' && (out.rounds_count == null || out.rounds_count <= 0))
    throw new HttpError(400, 'Indica el número de rondas');
  return out;
}

export interface SeatInput {
  id: string;
  color?: string;
  name?: string;
  avatar?: string;
  is_cpu?: boolean;
  cpu_level?: 'normal' | 'expert';
}

export function buildMatch(
  game: GameDoc,
  players: PlayerDoc[],
  seats: SeatInput[],
  teams: string[][] | null,
  overrides?: Record<string, unknown>,
  matchOrigin: MatchOrigin = 'table',
): MatchDoc {
  if (!seats.length) throw new HttpError(400, 'Añade jugadores');
  const byId = new Map(players.map((p) => [p.id, p]));
  const usedColors = new Set<string>();
  const people: MatchPlayer[] = seats.map((s, idx) => {
    const p = byId.get(s.id);
    if (!p && !s.is_cpu && !s.name) throw new HttpError(400, 'Jugador no encontrado');
    const rawColor = (s.color || p?.color || PLAYER_COLORS[idx % PLAYER_COLORS.length].hex).toUpperCase();
    let color = rawColor;
    if (usedColors.has(color)) color = (PLAYER_COLORS.find((c) => !usedColors.has(c.hex)) ?? PLAYER_COLORS[0]).hex;
    usedColors.add(color);
    return {
      id: p?.id || s.id || `cpu-${idx + 1}`,
      name: p?.name || s.name || `CPU ${idx + 1}`,
      avatar: p?.avatar || s.avatar || '🤖',
      color,
      member_ids: [],
      member_names: [],
      ...(s.is_cpu ? { is_cpu: true, cpu_level: s.cpu_level ?? 'normal' } : {}),
    };
  });
  if (new Set(people.map((p) => p.id)).size !== people.length) throw new HttpError(400, 'Hay jugadores repetidos');

  let matchPlayers = people;
  if (game.teams && teams && teams.length) {
    const lookup = new Map(people.map((p) => [p.id, p]));
    matchPlayers = teams.map((ids) => {
      const members = ids.map((id) => lookup.get(id)).filter((m): m is MatchPlayer => Boolean(m));
      if (members.length < 1) throw new HttpError(400, 'Equipo vacío');
      return {
        id: `team-${uuid()}`,
        name: members.map((m) => m.name).join(' y '),
        avatar: members[0].avatar,
        color: members[0].color,
        member_ids: members.map((m) => m.id),
        member_names: members.map((m) => m.name),
      };
    });
  }

  const minAllowed = matchOrigin === 'arcade' ? 1 : game.min_players;
  if (seats.length < minAllowed) throw new HttpError(400, `Mínimo ${minAllowed} jugadores`);
  if (seats.length > game.max_players) throw new HttpError(400, `Máximo ${game.max_players} jugadores`);

  const settings = applyOverrides(settingsFor(game, seats.length), overrides);
  const nowIso = new Date().toISOString();
  const doc: MatchDoc = {
    id: uuid(),
    game_id: game.id,
    game_name: game.name,
    game_emoji: game.emoji,
    game_color: game.color,
    match_origin: matchOrigin,
    settings,
    players: matchPlayers,
    rounds: [],
    turn_offset: 0,
    status: 'active',
    manually_finished: false,
    winner_ids: [],
    created_at: nowIso,
    updated_at: nowIso,
    starter_decided: false,
    finished_at: null,
  };
  ensureDiceRounds(doc);
  return doc;
}
