import { createService } from '../../core/service';
import seedGames from '../../core/seed-games.json';
import type { GameDoc, MatchDoc, PlayerDoc } from '../../engine/types';
import { ApiError, type Api } from '../api';
import { ARCADE_STORE_EVENT } from '../arcadeStore';
import { isViewOnlyMode } from '../editLock';
import type { Game, Match, NewMatchInput, Player, Stats } from '../types';
import {
  popUndoEntry,
  pushUndoEntry,
  runAsyncWithoutUndoRecording,
  type UndoHistoryEntry,
} from '../undoHistory';
import { VOICE_CONFIG_EVENT } from '../voiceConfig';
import { LocalRepo, type VaultDatabaseSnapshot } from './localRepo';

const unavailable = (what: string) =>
  new ApiError(503, `${what} se gestiona directamente con las claves configuradas en tu navegador.`);

const blockedByViewOnly = () =>
  new ApiError(
    423,
    'Modo Visualización activo: desactívalo en Ajustes para poder editar.',
  );

function describeGameUpdate(prev: GameDoc, body: Partial<Game>): string {
  const gName = prev.name || 'juego';
  if (Array.isArray(body.custom_sections)) {
    return `Apartados personalizados actualizados en ${gName}`;
  }
  if (Array.isArray(body.special_cards)) {
    const prevCards = prev.special_cards ?? [];
    const nextCards = body.special_cards;
    if (nextCards.length < prevCards.length) {
      const nextIds = new Set(nextCards.map((c) => c.id));
      const deleted = prevCards.find((c) => !nextIds.has(c.id));
      if (deleted) return `Carta «${deleted.name}» eliminada en ${gName}`;
      return `Cartas especiales eliminadas en ${gName}`;
    }
    if (nextCards.length > prevCards.length) {
      const prevIds = new Set(prevCards.map((c) => c.id));
      const added = nextCards.find((c) => !prevIds.has(c.id));
      if (added) return `Carta «${added.name}» añadida en ${gName}`;
      return `Cartas especiales añadidas en ${gName}`;
    }
    return `Cartas especiales modificadas en ${gName}`;
  }
  if (body.special_cards_shape !== undefined && body.special_cards_shape !== prev.special_cards_shape) {
    return `Formato de cartas cambiado en ${gName}`;
  }
  if (body.hidden !== undefined && body.hidden !== prev.hidden) {
    return body.hidden ? `Juego «${gName}» ocultado` : `Juego «${gName}» mostrado`;
  }
  if (Array.isArray(body.images) || body.image_url !== undefined) {
    const prevLen = (prev.images ?? []).length;
    const nextLen = Array.isArray(body.images) ? body.images.length : prevLen;
    if (nextLen < prevLen) return `Imagen eliminada en ${gName}`;
    if (nextLen > prevLen) return `Imagen añadida en ${gName}`;
    return `Portada o galería modificada en ${gName}`;
  }
  if (body.rules_pdfs !== undefined || body.rules_pdf_url !== undefined || body.local_pdf_names !== undefined) {
    return `Reglamentos PDF actualizados en ${gName}`;
  }
  return `Ficha de «${gName}» modificada`;
}

let activeUndoExecutor: ((specificSeq?: number) => Promise<string>) | null = null;

/** Ejecuta el deshacer del último cambio (o de un cambio concreto de la lista) restaurando IndexedDB y espejos locales. */
export async function undoRecentAppChange(specificSeq?: number): Promise<string> {
  if (isViewOnlyMode()) {
    throw blockedByViewOnly();
  }
  if (!activeUndoExecutor) {
    throw new Error('El motor local aún no está listo.');
  }
  return activeUndoExecutor(specificSeq);
}

const MIRRORED_LOCALSTORAGE_SETTINGS = new Set([
  'funparty.arcade.covers.v1',
  'funparty.arcade.configs.v1',
  'funparty.arcade.card_images.v1',
]);

function describeSettingChange(key: string): { label: string; category: UndoHistoryEntry['category'] } | null {
  if (key === 'funparty.arcade.covers.v1') return { label: 'Icono personalizado modificado en Salón', category: 'salon' };
  if (key === 'funparty.arcade.configs.v1') return { label: 'Opciones o reglas modificadas en Salón', category: 'salon' };
  if (key === 'funparty.arcade.card_images.v1') return { label: 'Imagen de carta modificada en Salón', category: 'salon' };
  if (key === 'voice_config_v1') return { label: 'Comandos de voz personalizados modificados', category: 'ajustes' };
  if (key === 'stats_reset_at') return { label: 'Reinicio del contador de estadísticas', category: 'ajustes' };
  return null;
}

export async function createLocalApi(): Promise<Api & { backup: Backup; repo: LocalRepo }> {
  const repo = await LocalRepo.open();
  const svc = createService(repo, () => structuredClone(seedGames) as unknown as GameDoc[]);
  svc.seedIfEmpty();

  const run = <T>(fn: () => unknown): Promise<T> => {
    try {
      return Promise.resolve(structuredClone(fn()) as T);
    } catch (e) {
      const err = e as { status?: number; message?: string };
      return Promise.reject(new ApiError(err.status ?? 500, err.message ?? 'Error'));
    }
  };

  const guardEdit = () => {
    if (isViewOnlyMode()) throw blockedByViewOnly();
  };

  activeUndoExecutor = async (specificSeq?: number): Promise<string> => {
    const entry = await popUndoEntry(specificSeq);
    if (!entry) {
      throw new Error('No hay cambios recientes pendientes de deshacer.');
    }

    await runAsyncWithoutUndoRecording(async () => {
      const p = entry.payload;
      switch (p.kind) {
        case 'game_put': {
          if (p.prevGame === null) {
            repo.delete('games', p.gameId);
          } else {
            repo.put('games', p.prevGame);
            try {
              const rawDel = repo.getSetting('__deleted_seed_game_ids_v1');
              if (rawDel) {
                const list = (JSON.parse(rawDel) as string[]).filter((x) => x !== p.gameId);
                repo.setSetting('__deleted_seed_game_ids_v1', JSON.stringify(list), { silent: true });
              }
            } catch {
              // ignore
            }
          }
          await repo.flush();
          break;
        }
        case 'players_replace': {
          const current = repo.all<PlayerDoc>('players');
          const targetIds = new Set(p.prevPlayers.map((x) => x.id));
          for (const c of current) {
            if (!targetIds.has(c.id)) repo.delete('players', c.id);
          }
          for (const pl of p.prevPlayers) {
            repo.put('players', pl);
          }
          await repo.flush();
          break;
        }
        case 'match_restore': {
          repo.put('matches', p.prevMatch);
          await repo.flush();
          break;
        }
        case 'setting_restore': {
          if (p.prevDbValue === null) repo.deleteSetting(p.settingKey);
          else repo.setSetting(p.settingKey, p.prevDbValue);
          if (p.localStorageKey) {
            try {
              if (p.prevLocalValue === null || p.prevLocalValue === undefined) {
                localStorage.removeItem(p.localStorageKey);
              } else {
                localStorage.setItem(p.localStorageKey, p.prevLocalValue);
              }
            } catch {
              // ignore
            }
          }
          await repo.flush();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event(ARCADE_STORE_EVENT));
            window.dispatchEvent(new Event(VOICE_CONFIG_EVENT));
          }
          break;
        }
        case 'full_snapshot': {
          repo.importAll(p.snapshot);
          await repo.flush();
          break;
        }
      }
    });

    return `Deshecho: ${entry.label}`;
  };

  const backup: Backup = {
    persistent: repo.persistent,
    export: () => repo.exportAll(),
    import: async (data) => {
      await pushUndoEntry({
        label: 'Importación o sustitución de base de datos',
        category: 'ajustes',
        payload: { kind: 'full_snapshot', snapshot: repo.exportAll() },
      });
      repo.importAll(data as VaultDatabaseSnapshot);
      svc.seedIfEmpty();
      await repo.flush();
    },
  };

  return {
    repo,
    backup,
    games: {
      list: () => run<Game[]>(() => svc.games.list()),
      get: (id) => run<Game>(() => svc.games.get(id)),
      integrations: () => Promise.resolve({ ai: false, bgg: false }),
      create: async (body) => {
        try {
          guardEdit();
        } catch (err) {
          return Promise.reject(err);
        }
        const created = await run<Game>(() => svc.games.create(body as Record<string, unknown>));
        await pushUndoEntry({
          label: `Juego «${created.name}» creado`,
          category: 'juego',
          payload: { kind: 'game_put', prevGame: null, gameId: created.id },
        });
        return created;
      },
      createWithAi: () => Promise.reject(unavailable('La IA')),
      aiSheet: () => Promise.reject(unavailable('La IA')),
      update: async (id, body) => {
        try {
          guardEdit();
        } catch (err) {
          return Promise.reject(err);
        }
        const prev = repo.get<GameDoc>('games', id);
        const updated = await run<Game>(() => svc.games.update(id, body as Record<string, unknown>));
        if (prev) {
          await pushUndoEntry({
            label: describeGameUpdate(prev, body),
            category: 'juego',
            payload: { kind: 'game_put', prevGame: structuredClone(prev), gameId: id },
          });
        }
        return updated;
      },
      reset: async (id) => {
        try {
          guardEdit();
        } catch (err) {
          return Promise.reject(err);
        }
        const prev = repo.get<GameDoc>('games', id);
        const res = await run<Game>(() => svc.games.reset(id));
        if (prev) {
          await pushUndoEntry({
            label: `Valores de fábrica restablecidos en «${prev.name}»`,
            category: 'juego',
            payload: { kind: 'game_put', prevGame: structuredClone(prev), gameId: id },
          });
        }
        return res;
      },
      importBgg: () => Promise.reject(unavailable('Importar desde BoardGameGeek')),
      remove: async (id) => {
        try {
          guardEdit();
        } catch (err) {
          return Promise.reject(err);
        }
        const prev = repo.get<GameDoc>('games', id);
        const out = await run<{ ok: true }>(() => svc.games.remove(id));
        if (prev) {
          await pushUndoEntry({
            label: `Juego «${prev.name}» eliminado`,
            category: 'juego',
            payload: { kind: 'game_put', prevGame: structuredClone(prev), gameId: id },
          });
        }
        return out;
      },
    },
    players: {
      list: () => run<Player[]>(() => svc.players.list()),
      create: async (body) => {
        try {
          guardEdit();
        } catch (err) {
          return Promise.reject(err);
        }
        const prevPlayers = structuredClone(repo.all<PlayerDoc>('players'));
        const created = await run<Player>(() => svc.players.create(body as Record<string, unknown>));
        await pushUndoEntry({
          label: `Jugador «${created.name}» creado`,
          category: 'jugador',
          payload: { kind: 'players_replace', prevPlayers },
        });
        return created;
      },
      update: async (id, body) => {
        try {
          guardEdit();
        } catch (err) {
          return Promise.reject(err);
        }
        const prevPlayers = structuredClone(repo.all<PlayerDoc>('players'));
        const prevOne = prevPlayers.find((p) => p.id === id);
        const updated = await run<Player>(() => svc.players.update(id, body as Record<string, unknown>));
        await pushUndoEntry({
          label: `Jugador «${prevOne?.name ?? updated.name}» editado`,
          category: 'jugador',
          payload: { kind: 'players_replace', prevPlayers },
        });
        return updated;
      },
      order: async (ids) => {
        try {
          guardEdit();
        } catch (err) {
          return Promise.reject(err);
        }
        const prevPlayers = structuredClone(repo.all<PlayerDoc>('players'));
        const ordered = await run<Player[]>(() => svc.players.order(ids));
        await pushUndoEntry({
          label: 'Orden de jugadores habituales cambiado',
          category: 'jugador',
          payload: { kind: 'players_replace', prevPlayers },
        });
        return ordered;
      },
      remove: async (id) => {
        try {
          guardEdit();
        } catch (err) {
          return Promise.reject(err);
        }
        const prevPlayers = structuredClone(repo.all<PlayerDoc>('players'));
        const target = prevPlayers.find((p) => p.id === id);
        const out = await run<{ ok: true }>(() => svc.players.remove(id));
        await pushUndoEntry({
          label: `Jugador «${target?.name ?? 'jugador'}» eliminado`,
          category: 'jugador',
          payload: { kind: 'players_replace', prevPlayers },
        });
        return out;
      },
    },
    matches: {
      list: () => run<Match[]>(() => svc.matches.list()),
      get: (id) => run<Match>(() => svc.matches.get(id)),
      // JUGAR y CREAR PARTIDAS está 100 % PERMITIDO en Modo Visualización:
      create: (body: NewMatchInput) => run<Match>(() => svc.matches.create(body as unknown as Record<string, unknown>)),
      remove: async (id) => {
        try {
          guardEdit();
        } catch (err) {
          return Promise.reject(err);
        }
        const prevMatch = repo.get<MatchDoc>('matches', id);
        const out = await run<{ ok: true }>(() => svc.matches.remove(id));
        if (prevMatch) {
          await pushUndoEntry({
            label: `Partida de «${prevMatch.game_name}» eliminada`,
            category: 'partida',
            payload: { kind: 'match_restore', prevMatch: structuredClone(prevMatch) },
          });
        }
        return out;
      },
      score: (id, pid, value) => run<Match>(() => svc.matches.score(id, pid, value)),
      setDiceCell: (id, pid, face, count) => run<Match>(() => svc.matches.setDiceCell(id, pid, face, count)),
      submitTrickBid: (id, payload, editRid) => run<Match>(() => svc.matches.submitTrickBid(id, payload, editRid)),
      setTiebreak: (id, notes) => run<Match>(() => svc.matches.setTiebreak(id, notes)),
      setStarter: (id, starterPid) => run<Match>(() => svc.matches.setStarter(id, starterPid)),
      skip: (id, targetPid) => run<Match>(() => svc.matches.skip(id, targetPid)),
      undo: (id) => run<Match>(() => svc.matches.undo(id)),
      addRound: (id, entries) => run<Match>(() => svc.matches.addRound(id, entries)),
      editRound: (id, rid, entries) => run<Match>(() => svc.matches.editRound(id, rid, entries)),
      deleteRound: (id, rid) => run<Match>(() => svc.matches.deleteRound(id, rid)),
      finish: (id) => run<Match>(() => svc.matches.finish(id)),
      reopen: (id) => run<Match>(() => svc.matches.reopen(id)),
      rematch: (id) => run<Match>(() => svc.matches.rematch(id)),
    },
    stats: {
      get: () => run<Stats>(() => svc.stats.get()),
      reset: async () => {
        try {
          guardEdit();
        } catch (err) {
          return Promise.reject(err);
        }
        const prevReset = repo.getSetting('stats_reset_at');
        const res = await run<Stats>(() => svc.stats.reset());
        await pushUndoEntry({
          label: 'Reinicio de estadísticas del Dashboard',
          category: 'ajustes',
          payload: { kind: 'setting_restore', settingKey: 'stats_reset_at', prevDbValue: prevReset },
        });
        return res;
      },
      undoReset: () => run<Stats>(() => svc.stats.undoReset()),
    },
    settings: {
      get: (key) => Promise.resolve(repo.getSetting(key)),
      set: async (key, value) => {
        if (isViewOnlyMode() && !key.startsWith('__')) {
          throw blockedByViewOnly();
        }
        const prevDbValue = repo.getSetting(key);
        if (prevDbValue !== value) {
          const meta = describeSettingChange(key);
          if (meta) {
            await pushUndoEntry({
              label: meta.label,
              category: meta.category,
              payload: {
                kind: 'setting_restore',
                settingKey: key,
                prevDbValue,
                ...(MIRRORED_LOCALSTORAGE_SETTINGS.has(key)
                  ? { localStorageKey: key, prevLocalValue: prevDbValue }
                  : {}),
              },
            });
          }
        }
        if (value === null) repo.deleteSetting(key);
        else repo.setSetting(key, value);
        await repo.flush();
      },
    },
  };
}

export interface Backup {
  persistent: boolean;
  export: () => VaultDatabaseSnapshot;
  import: (data: unknown) => Promise<void>;
}
