import type { MatchDoc, PlayerDoc, WinCondition } from '../engine/types';
import { viewMatch } from '../engine/scoring';
import type { ArcadeStatsSection } from '../lib/types';
import type { Repo } from './repo';

export function computeStats(store: Repo) {
  const resetAt = store.getSetting('stats_reset_at');
  const allMatches = store
    .all<MatchDoc>('matches')
    .filter((m) => !resetAt || m.created_at >= resetAt);

  // Separamos partidas de Marcador de Mesa ('table', por defecto) de las partidas individuales del apartado Jugar ('arcade')
  const tableMatches = allMatches.filter((m) => (m.match_origin ?? 'table') !== 'arcade');
  const arcadeMatches = allMatches.filter((m) => m.match_origin === 'arcade');

  const finishedChrono = tableMatches
    .filter((m) => m.status === 'finished')
    .sort((a, b) => (a.finished_at ?? a.created_at).localeCompare(b.finished_at ?? b.created_at));

  const players = store.all<PlayerDoc>('players');

  type PG = { game_id: string; game_name: string; game_emoji: string; played: number; wins: number; best: number | null };
  const per = new Map<
    string,
    { played: number; wins: number; currentStreak: number; bestStreak: number; byGame: Map<string, PG> }
  >();
  for (const p of players) {
    per.set(p.id, { played: 0, wins: 0, currentStreak: 0, bestStreak: 0, byGame: new Map() });
  }

  const gameAgg = new Map<
    string,
    {
      game_id: string;
      game_name: string;
      game_emoji: string;
      game_color: string;
      played: number;
      wins: Map<string, number>;
      record_score: number | null;
      record_player_name: string | null;
      win_condition: WinCondition;
      entry_label: string;
    }
  >();

  for (const m of finishedChrono) {
    const view = viewMatch(m);
    const ga =
      gameAgg.get(m.game_id) ??
      {
        game_id: m.game_id,
        game_name: m.game_name,
        game_emoji: m.game_emoji,
        game_color: m.game_color,
        played: 0,
        wins: new Map(),
        record_score: null,
        record_player_name: null,
        win_condition: m.settings.win_condition,
        entry_label: m.settings.entry_label,
      };
    ga.played += 1;

    for (const seat of m.players) {
      if (seat.is_cpu) continue;
      const ids = seat.member_ids.length ? seat.member_ids : [seat.id];
      const won = m.winner_ids.includes(seat.id);
      const total = view.totals[seat.id];

      const isNewRecord =
        ga.record_score === null ||
        (m.settings.win_condition === 'low' ? total < ga.record_score : total > ga.record_score);
      if (isNewRecord && Number.isFinite(total)) {
        ga.record_score = total;
        ga.record_player_name = seat.name;
      }

      for (const pid of ids) {
        const agg = per.get(pid);
        if (!agg) continue;
        agg.played += 1;
        if (won) {
          agg.wins += 1;
          agg.currentStreak += 1;
          if (agg.currentStreak > agg.bestStreak) agg.bestStreak = agg.currentStreak;
          ga.wins.set(pid, (ga.wins.get(pid) ?? 0) + 1);
        } else {
          agg.currentStreak = 0;
        }
        const g =
          agg.byGame.get(m.game_id) ??
          { game_id: m.game_id, game_name: m.game_name, game_emoji: m.game_emoji, played: 0, wins: 0, best: null };
        g.played += 1;
        if (won) g.wins += 1;
        const better = m.settings.win_condition === 'low' ? Math.min : Math.max;
        g.best = g.best === null ? total : better(g.best, total);
        agg.byGame.set(m.game_id, g);
      }
    }
    gameAgg.set(m.game_id, ga);
  }

  const playerStats = players
    .map((p) => {
      const a = per.get(p.id)!;
      return {
        player_id: p.id,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        played: a.played,
        wins: a.wins,
        win_rate: a.played ? Math.round((a.wins / a.played) * 100) : 0,
        current_streak: a.currentStreak,
        best_streak: a.bestStreak,
        by_game: [...a.byGame.values()],
      };
    })
    .sort((x, y) => y.wins - x.wins || x.name.localeCompare(y.name, 'es'));

  const games = [...gameAgg.values()]
    .map((g) => {
      let top: [string, number] | null = null;
      for (const entry of g.wins) if (!top || entry[1] > top[1]) top = entry;
      return {
        game_id: g.game_id,
        game_name: g.game_name,
        game_emoji: g.game_emoji,
        game_color: g.game_color,
        played: g.played,
        top_player_id: top?.[0] ?? null,
        top_player_wins: top?.[1] ?? 0,
        record_score: g.record_score,
        record_player_name: g.record_player_name,
        win_condition: g.win_condition,
        entry_label: g.entry_label,
      };
    })
    .sort((a, b) => b.played - a.played);

  const recent = [...finishedChrono]
    .sort((a, b) => (b.finished_at ?? '').localeCompare(a.finished_at ?? ''))
    .slice(0, 10)
    .map((m) => ({
      id: m.id,
      game_name: m.game_name,
      game_emoji: m.game_emoji,
      game_color: m.game_color,
      match_origin: 'table' as const,
      finished_at: m.finished_at,
      winner_names: m.players.filter((p) => m.winner_ids.includes(p.id)).map((p) => p.name),
      rounds: m.rounds.length,
    }));

  // --- Estadísticas diferenciadas del apartado JUGAR (Partidas individuales / vs CPU) ---
  const arcadeFinished = arcadeMatches
    .filter((m) => m.status === 'finished')
    .sort((a, b) => (a.finished_at ?? a.created_at).localeCompare(b.finished_at ?? b.created_at));

  const arcadePerPlayer = new Map<
    string,
    { player_id: string; name: string; avatar: string; color: string; played: number; wins: number; best_score: number | null }
  >();
  let arcadeRecordScore: number | null = null;
  let arcadeRecordName: string | null = null;
  let vsCpuCount = 0;

  for (const m of arcadeFinished) {
    const view = viewMatch(m);
    if (m.players.some((p) => p.is_cpu)) vsCpuCount += 1;

    for (const seat of m.players) {
      if (seat.is_cpu) continue; // Solo rankeamos jugadores humanos en la tabla individual
      const known = players.find((p) => p.id === seat.id);
      const key = known?.id ?? `guest:${seat.name.toLowerCase()}`;
      const row = arcadePerPlayer.get(key) ?? {
        player_id: key,
        name: known?.name ?? seat.name,
        avatar: known?.avatar ?? seat.avatar,
        color: known?.color ?? seat.color,
        played: 0,
        wins: 0,
        best_score: null,
      };
      row.played += 1;
      const won = m.winner_ids.includes(seat.id);
      if (won) row.wins += 1;
      const tot = view.totals[seat.id];
      if (Number.isFinite(tot)) {
        row.best_score = row.best_score === null ? tot : Math.max(row.best_score, tot);
        if (arcadeRecordScore === null || tot > arcadeRecordScore) {
          arcadeRecordScore = tot;
          arcadeRecordName = row.name;
        }
      }
      arcadePerPlayer.set(key, row);
    }
  }

  const arcade: ArcadeStatsSection = {
    total_matches: arcadeMatches.length,
    finished_matches: arcadeFinished.length,
    vs_cpu_matches: vsCpuCount,
    record_score: arcadeRecordScore,
    record_player_name: arcadeRecordName,
    players: [...arcadePerPlayer.values()]
      .map((r) => ({
        ...r,
        win_rate: r.played ? Math.round((r.wins / r.played) * 100) : 0,
      }))
      .sort((a, b) => b.wins - a.wins || (b.best_score ?? 0) - (a.best_score ?? 0)),
    recent: [...arcadeFinished]
      .sort((a, b) => (b.finished_at ?? '').localeCompare(a.finished_at ?? ''))
      .slice(0, 8)
      .map((m) => {
        const vw = viewMatch(m);
        const topScore = Math.max(0, ...Object.values(vw.totals));
        return {
          id: m.id,
          game_name: m.game_name,
          game_emoji: m.game_emoji,
          game_color: m.game_color,
          match_origin: 'arcade' as const,
          finished_at: m.finished_at,
          winner_names: m.players.filter((p) => m.winner_ids.includes(p.id)).map((p) => p.name),
          rounds: m.rounds.length,
          top_score: topScore,
          vs_cpu: m.players.some((p) => p.is_cpu),
        };
      }),
  };

  return {
    reset_at: resetAt,
    can_undo_reset: store.getSetting('stats_prev_reset_at') !== null,
    total_matches: tableMatches.length,
    finished_matches: finishedChrono.length,
    active_matches: tableMatches.filter((m) => m.status === 'active').length,
    players: playerStats,
    games,
    recent,
    arcade,
  };
}
