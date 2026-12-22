import type { Collection, Repo } from '../../core/repo';
import type { GameDoc, MatchDoc, PlayerDoc } from '../../engine/types';

const DB_NAME = 'fun-party';
const STORES = ['games', 'players', 'matches', 'settings'] as const;
type StoreName = (typeof STORES)[number];

const TOMBSTONES_SETTING_KEY = '__sync_tombstones_v1';

export interface TombstonesMap {
  games: Record<string, number>;
  players: Record<string, number>;
  matches: Record<string, number>;
}

export interface VaultDatabaseSnapshot {
  app: 'fun-party';
  version: 2;
  exported_at: string;
  games: GameDoc[];
  players: PlayerDoc[];
  matches: MatchDoc[];
  settings: Record<string, string | null>;
  tombstones: TombstonesMap;
}

const emptyTombstones = (): TombstonesMap => ({ games: {}, players: {}, matches: {} });

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      for (const s of STORES) {
        if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function readAll(db: IDBDatabase, store: StoreName): Promise<Map<string, string>> {
  return new Promise((resolve, reject) => {
    const map = new Map<string, string>();
    const req = db.transaction(store, 'readonly').objectStore(store).openCursor();
    req.onsuccess = () => {
      const cur = req.result;
      if (!cur) return resolve(map);
      map.set(String(cur.key), cur.value as string);
      cur.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

type MutationListener = () => void;
const mutationListeners = new Set<MutationListener>();

export function onLocalRepoMutated(fn: MutationListener): () => void {
  mutationListeners.add(fn);
  return () => mutationListeners.delete(fn);
}

function notifyRepoMutated() {
  for (const fn of mutationListeners) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

export class LocalRepo implements Repo {
  private data: Record<StoreName, Map<string, string>> = {
    games: new Map(),
    players: new Map(),
    matches: new Map(),
    settings: new Map(),
  };
  private db: IDBDatabase | null = null;
  private pending = new Set<Promise<void>>();
  private suppressNotify = false;
  persistent = false;

  static async open(): Promise<LocalRepo> {
    const repo = new LocalRepo();
    try {
      repo.db = await openDb();
      for (const s of STORES) repo.data[s] = await readAll(repo.db, s);
      repo.persistent = true;
    } catch (e) {
      console.warn('IndexedDB no disponible; los datos vivirán en memoria de la sesión', e);
    }
    return repo;
  }

  private write(store: StoreName, key: string, value: string | null) {
    if (!this.db) return;
    try {
      const tx = this.db.transaction(store, 'readwrite');
      const os = tx.objectStore(store);
      if (value === null) os.delete(key);
      else os.put(value, key);
      const done: Promise<void> = new Promise((resolve) => {
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      });
      this.pending.add(done);
      void done.then(() => this.pending.delete(done));
    } catch (e) {
      console.error('No se pudo guardar en IndexedDB', e);
    }
  }

  getTombstones(): TombstonesMap {
    const raw = this.getSetting(TOMBSTONES_SETTING_KEY);
    if (!raw) return emptyTombstones();
    try {
      const parsedOnce = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const parsed = (typeof parsedOnce === 'string' ? JSON.parse(parsedOnce) : parsedOnce) as Partial<TombstonesMap>;
      return {
        games: parsed?.games ?? {},
        players: parsed?.players ?? {},
        matches: parsed?.matches ?? {},
      };
    } catch {
      return emptyTombstones();
    }
  }

  setTombstones(tombs: TombstonesMap) {
    const v = JSON.stringify(JSON.stringify(tombs));
    this.data.settings.set(TOMBSTONES_SETTING_KEY, v);
    this.write('settings', TOMBSTONES_SETTING_KEY, v);
  }

  private recordTombstone(table: Collection, id: string, ts = Date.now()) {
    const tombs = this.getTombstones();
    tombs[table][id] = ts;
    this.setTombstones(tombs);
  }

  private clearTombstone(table: Collection, id: string) {
    const tombs = this.getTombstones();
    if (tombs[table][id]) {
      delete tombs[table][id];
      this.setTombstones(tombs);
    }
  }

  all<T>(table: Collection): T[] {
    const docs = [...this.data[table].values()].map((v) => JSON.parse(v) as T);
    if (table === 'matches') {
      (docs as unknown as { created_at: string }[]).sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    return docs;
  }

  get<T>(table: Collection, id: string): T | null {
    const v = this.data[table].get(id);
    return v ? (JSON.parse(v) as T) : null;
  }

  /**
   * Guarda un documento en memoria e IndexedDB.
   * Si `opts.preserveTimestamp` es true (migraciones internas de arranque), NO altera `updated_at` ni dispara auto-sync,
   * evitando que un dispositivo recién abierto machaque ediciones reales hechas antes en otro dispositivo!
   */
  put<T extends { id: string; created_at?: string; updated_at?: string }>(
    table: Collection,
    doc: T,
    opts?: { preserveTimestamp?: boolean },
  ) {
    const preserve = Boolean(this.suppressNotify || opts?.preserveTimestamp);
    const stamped: T = preserve
      ? { ...doc, updated_at: doc.updated_at ?? '2025-01-01T00:00:00.000Z' }
      : { ...doc, updated_at: new Date().toISOString() };
    const v = JSON.stringify(stamped);
    this.data[table].set(stamped.id, v);
    this.write(table, stamped.id, v);
    if (!preserve) {
      this.clearTombstone(table, stamped.id);
      notifyRepoMutated();
    }
  }

  delete(table: Collection, id: string) {
    const had = this.data[table].delete(id);
    if (had) {
      this.write(table, id, null);
      if (!this.suppressNotify) {
        this.recordTombstone(table, id, Date.now());
        notifyRepoMutated();
      }
    }
    return had;
  }

  getSetting(key: string) {
    const v = this.data.settings.get(key);
    return v === undefined ? null : (JSON.parse(v) as string | null);
  }

  setSetting(key: string, value: string | null, opts?: { silent?: boolean }) {
    const v = JSON.stringify(value);
    this.data.settings.set(key, v);
    this.write('settings', key, v);
    if (!this.suppressNotify && !opts?.silent && key !== TOMBSTONES_SETTING_KEY) {
      notifyRepoMutated();
    }
  }

  deleteSetting(key: string) {
    this.data.settings.delete(key);
    this.write('settings', key, null);
    if (!this.suppressNotify && key !== TOMBSTONES_SETTING_KEY) {
      notifyRepoMutated();
    }
  }

  async flush() {
    await Promise.all([...this.pending]);
  }

  transaction<T>(fn: () => T): T {
    return fn();
  }

  exportAll(): VaultDatabaseSnapshot {
    const parse = <T>(m: Map<string, string>) => [...m.values()].map((v) => JSON.parse(v) as T);
    const settingsObj: Record<string, string | null> = {};
    for (const [k, v] of this.data.settings) {
      if (k === TOMBSTONES_SETTING_KEY) continue;
      settingsObj[k] = JSON.parse(v) as string | null;
    }
    return {
      app: 'fun-party',
      version: 2,
      exported_at: new Date().toISOString(),
      games: parse<GameDoc>(this.data.games),
      players: parse<PlayerDoc>(this.data.players),
      matches: parse<MatchDoc>(this.data.matches),
      settings: settingsObj,
      tombstones: this.getTombstones(),
    };
  }

  importAll(backup: Partial<VaultDatabaseSnapshot> & { app?: string }) {
    if (backup?.app !== 'fun-party' || !Array.isArray(backup.games)) {
      throw new Error('El archivo o paquete no es una copia válida de Fun Party');
    }
    this.suppressNotify = true;
    try {
      for (const s of STORES) {
        for (const k of [...this.data[s].keys()]) this.write(s, k, null);
        this.data[s].clear();
      }
      for (const g of backup.games) this.put('games', g, { preserveTimestamp: true });
      for (const p of backup.players ?? []) this.put('players', p, { preserveTimestamp: true });
      for (const m of backup.matches ?? []) this.put('matches', m, { preserveTimestamp: true });
      for (const [k, v] of Object.entries(backup.settings ?? {})) {
        if (k !== TOMBSTONES_SETTING_KEY) this.setSetting(k, v ?? null, { silent: true });
      }
      if (backup.tombstones) {
        this.setTombstones({
          games: backup.tombstones.games ?? {},
          players: backup.tombstones.players ?? {},
          matches: backup.tombstones.matches ?? {},
        });
      }
    } finally {
      this.suppressNotify = false;
    }
  }
}
