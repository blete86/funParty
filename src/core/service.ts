import type { DiceFaceKey } from '../engine/dice';
import {
  addRound,
  addScore,
  deleteRound,
  editRound,
  ensureDiceRounds,
  finishNow,
  reopen,
  setDiceCell,
  setMatchTiebreak,
  setStarterPlayer,
  settleStatus,
  submitTrickBidRound,
  type TrickBidRoundPayload,
  skipTurn,
  undoLast,
  viewMatch,
} from '../engine/scoring';
import type { GameDoc, MatchDoc, PlayerDoc } from '../engine/types';
import { DEFAULT_AVATAR, PLAYER_COLORS } from '../lib/constants';
import { ensureVibrantGameColor } from '../lib/utils';
import { HttpError, notFound } from './errors';
import { applyGameFields, blankGame, sortGames } from './games';
import { buildMatch, type SeatInput } from './matches';
import type { Repo } from './repo';
import { computeStats } from './stats';
import { uuid } from './uuid';
import { str } from './validate';

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

export function sortPlayers(players: PlayerDoc[]) {
  return [...players].sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    if (a.favorite && b.favorite) return (a.favorite_order ?? 0) - (b.favorite_order ?? 0);
    return a.created_at.localeCompare(b.created_at);
  });
}

type Body = Record<string, unknown> | undefined;

export function createService(repo: Repo, seedGames: () => GameDoc[]) {
  const mustGame = (id: string) => repo.get<GameDoc>('games', id) ?? (() => { throw notFound('Juego'); })();
  const mustPlayer = (id: string) => repo.get<PlayerDoc>('players', id) ?? (() => { throw notFound('Jugador'); })();
  const mustMatch = (id: string) => repo.get<MatchDoc>('matches', id) ?? (() => { throw notFound('Partida'); })();
  const nextOrder = () => Math.max(-1, ...repo.all<GameDoc>('games').map((g) => g.sort_order)) + 1;

  const renumberFavorites = () =>
    sortPlayers(repo.all<PlayerDoc>('players'))
      .filter((p) => p.favorite)
      .forEach((p, i) => {
        if (p.favorite_order !== i) repo.put('players', { ...p, favorite_order: i });
      });

  const mutate = (id: string, fn: (m: MatchDoc) => MatchDoc) => {
    const m = fn(mustMatch(id));
    repo.put('matches', m);
    return viewMatch(m);
  };

  return {
    seedIfEmpty() {
      const epochIso = '2025-01-01T00:00:00.000Z';
      const parseDeletedSeeds = (): Set<string> => {
        const out = new Set<string>();
        try {
          const raw = repo.getSetting('__deleted_seed_game_ids_v1');
          if (raw) {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) arr.forEach((x) => out.add(String(x)));
          }
        } catch {
          // ignore
        }
        try {
          const rawTombs = repo.getSetting('__sync_tombstones_v1');
          if (rawTombs) {
            const once = typeof rawTombs === 'string' ? JSON.parse(rawTombs) : rawTombs;
            const parsed = typeof once === 'string' ? JSON.parse(once) : once;
            if (parsed?.games && typeof parsed.games === 'object') {
              Object.keys(parsed.games).forEach((id) => out.add(id));
            }
          }
        } catch {
          // ignore
        }
        return out;
      };

      const deletedSeedIds = parseDeletedSeeds();
      const existingGames = repo.all<GameDoc>('games');
      const alreadySeededOnce = repo.getSetting('__initial_seed_done_v1') === '1';

      if (!existingGames.length && !alreadySeededOnce && deletedSeedIds.size === 0) {
        repo.transaction(() =>
          seedGames().forEach((g) =>
            repo.put('games', { ...g, updated_at: g.updated_at ?? epochIso }, { preserveTimestamp: true }),
          ),
        );
        repo.setSetting('__initial_seed_done_v1', '1', { silent: true });
        return true;
      }
      if (!alreadySeededOnce) {
        repo.setSetting('__initial_seed_done_v1', '1', { silent: true });
      }
      const migrationDone = repo.getSetting('__migrated_dados_matrix_v1');
      const existingCubilete = repo.get<GameDoc>('games', 'cubilete');
      const officialDados = seedGames().find((s) => s.id === 'cubilete');
      if (officialDados && existingCubilete && (!migrationDone || existingCubilete.mode !== 'dice_matrix')) {
        repo.put(
          'games',
          {
            ...officialDados,
            hidden: existingCubilete.hidden,
            images: existingCubilete.images?.length ? existingCubilete.images : officialDados.images,
            image_url: existingCubilete.image_url ?? officialDados.image_url,
            updated_at: existingCubilete.updated_at ?? epochIso,
          },
          { preserveTimestamp: true },
        );
        repo.setSetting('__migrated_dados_matrix_v1', '1', { silent: true });
      }
      const migrationCardsDone = repo.getSetting('__migrated_special_cards_v1');
      if (!migrationCardsDone) {
        const seeds = seedGames();
        repo.transaction(() => {
          for (const sg of seeds) {
            if (!sg.special_cards?.length) continue;
            const cur = repo.get<GameDoc>('games', sg.id);
            if (cur && (!cur.special_cards || cur.special_cards.length === 0) && !(cur.deleted_card_ids?.length)) {
              repo.put(
                'games',
                { ...cur, special_cards: sg.special_cards, updated_at: cur.updated_at ?? epochIso },
                { preserveTimestamp: true },
              );
            }
          }
        });
        repo.setSetting('__migrated_special_cards_v1', '1', { silent: true });
      }
      const migV50 = repo.getSetting('__migrated_trick_bid_v50');
      if (!migV50) {
        const curPili = repo.get<GameDoc>('games', 'pili-pili');
        if (curPili && curPili.mode !== 'trick_bid') {
          repo.put(
            'games',
            { ...curPili, mode: 'trick_bid', win_condition: 'low', entry_mode: 'round', updated_at: curPili.updated_at ?? epochIso },
            { preserveTimestamp: true },
          );
        }
        repo.setSetting('__migrated_trick_bid_v50', '1', { silent: true });
      }
      const migComponentsV55 = repo.getSetting('__migrated_components_text_v55');
      if (!migComponentsV55) {
        for (const sg of seedGames()) {
          if (!sg.components_text) continue;
          const cur = repo.get<GameDoc>('games', sg.id);
          if (cur && !cur.components_text) {
            repo.put(
              'games',
              { ...cur, components_text: sg.components_text, updated_at: cur.updated_at ?? epochIso },
              { preserveTimestamp: true },
            );
          }
        }
        repo.setSetting('__migrated_components_text_v55', '1', { silent: true });
      }
      // Insertar juegos nuevos del catálogo oficial solo si NO fueron eliminados explícitamente por el usuario
      const currentByNorm = new Set(repo.all<GameDoc>('games').map((x) => norm(x.name)));
      for (const sg of seedGames()) {
        if (deletedSeedIds.has(sg.id)) continue;
        if (!repo.get<GameDoc>('games', sg.id) && !currentByNorm.has(norm(sg.name))) {
          repo.put('games', { ...sg, updated_at: sg.updated_at ?? epochIso }, { preserveTimestamp: true });
        }
      }
      const domRecoveryDone = repo.getSetting('__recovered_domino_logo_v461');
      if (!domRecoveryDone) {
        const domSeed = seedGames().find((s) => s.id === 'domino');
        const domCur = repo.get<GameDoc>('games', 'domino');
        if (domSeed?.image_url && domCur && !domCur.image_url?.startsWith('data:')) {
          const mergedImgs = Array.from(new Set([domSeed.image_url, ...(domCur.images ?? [])]));
          repo.put(
            'games',
            { ...domCur, image_url: domSeed.image_url, images: mergedImgs, updated_at: domCur.updated_at ?? epochIso },
            { preserveTimestamp: true },
          );
        }
        repo.setSetting('__recovered_domino_logo_v461', '1', { silent: true });
      }
      // Reparar colores oscuros sin alterar la fecha de edición del usuario (preserveTimestamp: true)
      for (const g of repo.all<GameDoc>('games')) {
        const fixedColor = ensureVibrantGameColor(g.color, g.name);
        if (fixedColor !== g.color) {
          repo.put('games', { ...g, color: fixedColor, updated_at: g.updated_at ?? epochIso }, { preserveTimestamp: true });
        }
      }
      // Limpiar data:image truncados sin pisar updated_at
      for (const g of repo.all<GameDoc>('games')) {
        const isTruncatedDataUrl = (u: string | null | undefined) =>
          Boolean(u && u.startsWith('data:image/') && u.length === 1000);
        if ((g.images ?? []).some(isTruncatedDataUrl) || isTruncatedDataUrl(g.image_url)) {
          const validImgs = (g.images ?? []).filter((u) => !isTruncatedDataUrl(u));
          const validCover = isTruncatedDataUrl(g.image_url) ? (validImgs[0] ?? null) : g.image_url;
          repo.put(
            'games',
            { ...g, images: validImgs, image_url: validCover, updated_at: g.updated_at ?? epochIso },
            { preserveTimestamp: true },
          );
        }
      }
      return false;
    },

    games: {
      list: () => sortGames(repo.all<GameDoc>('games')),
      get: (id: string) => mustGame(id),
      create(body: Body) {
        const name = str(body?.name, 80);
        if (!name) throw new HttpError(400, 'El nombre es obligatorio');
        const g = applyGameFields(blankGame(uuid(), nextOrder()), body ?? {});
        g.name = name;
        g.updated_at = new Date().toISOString();
        repo.put('games', g);
        return g;
      },
      update(id: string, body: Body) {
        const g = applyGameFields(mustGame(id), body ?? {});
        g.updated_at = new Date().toISOString();
        repo.put('games', g);
        return g;
      },
      reset(id: string) {
        const g = mustGame(id);
        const official = seedGames().find((s) => s.id === g.id);
        if (!official) throw new HttpError(400, 'Este juego no tiene valores oficiales que restablecer');
        const restored: GameDoc = {
          ...official,
          hidden: g.hidden,
          images: g.images,
          image_url: g.image_url,
          deleted_card_ids: [],
          deleted_images: [],
          deleted_pdf_urls: [],
          updated_at: new Date().toISOString(),
        };
        repo.put('games', restored);
        return restored;
      },
      remove(id: string) {
        const g = mustGame(id);
        // Si es un juego del catálogo original, registramos su ID para que seedIfEmpty no lo vuelva a crear al recargar ni tras sincronizar
        if (seedGames().some((s) => s.id === g.id)) {
          try {
            const raw = repo.getSetting('__deleted_seed_game_ids_v1');
            const prev: string[] = raw ? (JSON.parse(raw) as string[]) : [];
            if (!prev.includes(g.id)) {
              repo.setSetting('__deleted_seed_game_ids_v1', JSON.stringify([...prev, g.id]));
            }
          } catch {
            repo.setSetting('__deleted_seed_game_ids_v1', JSON.stringify([g.id]));
          }
        }
        repo.delete('games', g.id);
        return { ok: true as const };
      },
    },

    players: {
      list: () => sortPlayers(repo.all<PlayerDoc>('players')),
      create(body: Body) {
        const name = str(body?.name, 40);
        if (!name) throw new HttpError(400, 'El nombre es obligatorio');
        const all = repo.all<PlayerDoc>('players');
        if (all.some((p) => norm(p.name) === norm(name))) throw new HttpError(400, 'Ya existe un jugador con ese nombre');
        const used = new Set(all.map((p) => p.color.toUpperCase()));
        const color =
          str(body?.color, 9) || (PLAYER_COLORS.find((c) => !used.has(c.hex.toUpperCase())) ?? PLAYER_COLORS[0]).hex;
        const favorite = Boolean(body?.favorite);
        const nowIso = new Date().toISOString();
        const player: PlayerDoc = {
          id: uuid(),
          name,
          avatar: str(body?.avatar, 16) || DEFAULT_AVATAR,
          color,
          favorite,
          favorite_order: favorite ? all.filter((p) => p.favorite).length : null,
          created_at: nowIso,
          updated_at: nowIso,
        };
        repo.put('players', player);
        return player;
      },
      update(id: string, body: Body) {
        const p = { ...mustPlayer(id) };
        const all = repo.all<PlayerDoc>('players');
        if (body?.name !== undefined) {
          const name = str(body.name, 40);
          if (!name) throw new HttpError(400, 'El nombre es obligatorio');
          if (all.some((o) => o.id !== p.id && norm(o.name) === norm(name)))
            throw new HttpError(400, 'Ya existe un jugador con ese nombre');
          p.name = name;
        }
        if (body?.avatar !== undefined) p.avatar = str(body.avatar, 16) || DEFAULT_AVATAR;
        if (body?.color !== undefined) p.color = str(body.color, 9) || p.color;
        if (body?.favorite !== undefined) {
          const fav = Boolean(body.favorite);
          if (fav && !p.favorite) p.favorite_order = all.filter((o) => o.favorite).length;
          if (!fav) p.favorite_order = null;
          p.favorite = fav;
        }
        p.updated_at = new Date().toISOString();
        repo.put('players', p);
        renumberFavorites();
        return mustPlayer(p.id);
      },
      order(ids: unknown) {
        const list: string[] = Array.isArray(ids) ? ids.map(String) : [];
        const nowIso = new Date().toISOString();
        repo.transaction(() =>
          list.forEach((id, i) => {
            const p = repo.get<PlayerDoc>('players', id);
            if (p?.favorite) repo.put('players', { ...p, favorite_order: i, updated_at: nowIso });
          }),
        );
        return sortPlayers(repo.all<PlayerDoc>('players'));
      },
      remove(id: string) {
        if (!repo.delete('players', id)) throw notFound('Jugador');
        renumberFavorites();
        return { ok: true as const };
      },
    },

    matches: {
      list: () => repo.all<MatchDoc>('matches').map(viewMatch),
      get: (id: string) => viewMatch(mustMatch(id)),
      create(body: Body) {
        const game = mustGame(String(body?.game_id ?? ''));
        const seats: SeatInput[] = Array.isArray(body?.players)
          ? (body.players as Array<Record<string, unknown> | string>).map((p) =>
              typeof p === 'string'
                ? { id: p }
                : {
                    id: String(p.id ?? ''),
                    color: p.color ? String(p.color) : undefined,
                    name: p.name ? String(p.name) : undefined,
                    avatar: p.avatar ? String(p.avatar) : undefined,
                    is_cpu: Boolean(p.is_cpu),
                    cpu_level: p.cpu_level === 'expert' ? 'expert' : p.cpu_level === 'normal' ? 'normal' : undefined,
                  },
            )
          : [];
        const teams: string[][] | null = Array.isArray(body?.teams)
          ? (body.teams as unknown[]).map((t) => (Array.isArray(t) ? t.map(String) : []))
          : null;
        const origin = body?.match_origin === 'arcade' ? 'arcade' : 'table';
        const match = buildMatch(
          game,
          repo.all<PlayerDoc>('players'),
          seats,
          teams,
          body?.settings as Record<string, unknown> | undefined,
          origin,
        );
        repo.put('matches', match);
        return viewMatch(match);
      },
      remove(id: string) {
        if (!repo.delete('matches', id)) throw notFound('Partida');
        return { ok: true as const };
      },
      score: (id: string, playerId: unknown, value: unknown) =>
        mutate(id, (m) => addScore(m, String(playerId ?? ''), value)),
      setDiceCell: (id: string, playerId: string, face: DiceFaceKey, count: number | null) =>
        mutate(id, (m) => setDiceCell(m, playerId, face, count)),
      submitTrickBid: (id: string, payload: TrickBidRoundPayload, editRoundId?: string | null) =>
        mutate(id, (m) => submitTrickBidRound(m, payload, editRoundId)),
      setTiebreak: (id: string, notes: Record<string, number | null>) =>
        mutate(id, (m) => setMatchTiebreak(m, notes)),
      setStarter: (id: string, starterPlayerId: string | null) =>
        mutate(id, (m) => setStarterPlayer(m, starterPlayerId)),
      skip: (id: string, targetPlayerId?: string) =>
        mutate(id, (m) => skipTurn(m, targetPlayerId)),
      undo: (id: string) => mutate(id, undoLast),
      addRound: (id: string, entries: unknown) => mutate(id, (m) => addRound(m, entries)),
      editRound: (id: string, rid: string, entries: unknown) => mutate(id, (m) => editRound(m, rid, entries)),
      deleteRound: (id: string, rid: string) => mutate(id, (m) => deleteRound(m, rid)),
      finish: (id: string) => mutate(id, (m) => finishNow(m)),
      reopen: (id: string) => mutate(id, reopen),
      rematch(id: string) {
        const old = mustMatch(id);
        const nowIso = new Date().toISOString();
        const match: MatchDoc = settleStatus({
          ...old,
          id: uuid(),
          players: old.players.map((p) => ({ ...p })),
          rounds: [],
          turn_offset: 0,
          starter_decided: false,
          status: 'active',
          manually_finished: false,
          winner_ids: [],
          created_at: nowIso,
          updated_at: nowIso,
          finished_at: null,
        });
        ensureDiceRounds(match);
        repo.put('matches', match);
        return viewMatch(match);
      },
    },

    stats: {
      get: () => computeStats(repo),
      reset() {
        repo.setSetting('stats_prev_reset_at', repo.getSetting('stats_reset_at') ?? '');
        repo.setSetting('stats_reset_at', new Date().toISOString());
        return computeStats(repo);
      },
      undoReset() {
        const prev = repo.getSetting('stats_prev_reset_at');
        if (prev === null) throw new HttpError(400, 'No hay ningún reinicio que deshacer');
        repo.setSetting('stats_reset_at', prev || null);
        repo.deleteSetting('stats_prev_reset_at');
        return computeStats(repo);
      },
    },
  };
}

export type Service = ReturnType<typeof createService>;
