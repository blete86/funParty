import { useEffect, useState } from 'react';
import { touchLastEditModification } from './editLock';
import type { GameDoc, MatchDoc, PlayerDoc } from '../engine/types';
import type { VaultDatabaseSnapshot } from './local/localRepo';

const UNDO_DB_NAME = 'fun-party-undo-v1';
const UNDO_STORE = 'entries';
const MAX_UNDO_STEPS = 25;

export const UNDO_HISTORY_EVENT = 'funparty:undo-history';

export type UndoActionPayload =
  | {
      kind: 'game_put';
      prevGame: GameDoc | null; // null = el juego acababa de crearse -> al deshacer lo borramos
      gameId: string;
    }
  | {
      kind: 'players_replace';
      prevPlayers: PlayerDoc[];
    }
  | {
      kind: 'match_restore';
      prevMatch: MatchDoc;
    }
  | {
      kind: 'setting_restore';
      settingKey: string;
      prevDbValue: string | null;
      localStorageKey?: string;
      prevLocalValue?: string | null;
    }
  | {
      kind: 'full_snapshot';
      snapshot: VaultDatabaseSnapshot;
    };

export interface UndoHistoryEntry {
  seq?: number;
  createdAt: string;
  label: string;
  category: 'juego' | 'jugador' | 'partida' | 'salon' | 'ajustes';
  payload: UndoActionPayload;
}

export interface UndoHistorySummary {
  seq: number;
  createdAt: string;
  label: string;
  category: UndoHistoryEntry['category'];
}

let suppressRecordingDepth = 0;

export function runWithoutUndoRecording<T>(fn: () => T): T {
  suppressRecordingDepth++;
  try {
    return fn();
  } finally {
    suppressRecordingDepth = Math.max(0, suppressRecordingDepth - 1);
  }
}

export async function runAsyncWithoutUndoRecording<T>(fn: () => Promise<T>): Promise<T> {
  suppressRecordingDepth++;
  try {
    return await fn();
  } finally {
    suppressRecordingDepth = Math.max(0, suppressRecordingDepth - 1);
  }
}

export function isUndoRecordingSuppressed(): boolean {
  return suppressRecordingDepth > 0;
}

function emitUndoChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(UNDO_HISTORY_EVENT));
  }
}

function openUndoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(UNDO_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(UNDO_STORE)) {
        req.result.createObjectStore(UNDO_STORE, { keyPath: 'seq', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function pushUndoEntry(entry: Omit<UndoHistoryEntry, 'seq' | 'createdAt'>): Promise<void> {
  touchLastEditModification();
  if (isUndoRecordingSuppressed()) return;
  try {
    const db = await openUndoDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(UNDO_STORE, 'readwrite');
      const os = tx.objectStore(UNDO_STORE);
      os.add({
        ...entry,
        createdAt: new Date().toISOString(),
      } satisfies UndoHistoryEntry);

      // Mantener solo los últimos MAX_UNDO_STEPS cambios para no ocupar memoria innecesaria
      const keysReq = os.getAllKeys();
      keysReq.onsuccess = () => {
        const keys = keysReq.result;
        if (keys.length > MAX_UNDO_STEPS) {
          const toDelete = keys.slice(0, keys.length - MAX_UNDO_STEPS);
          for (const k of toDelete) os.delete(k);
        }
      };
      tx.oncomplete = tx.onerror = tx.onabort = () => {
        db.close();
        resolve();
      };
    });
    emitUndoChanged();
  } catch {
    // ignore IndexedDB unavailable
  }
}

export async function listUndoSummaries(): Promise<UndoHistorySummary[]> {
  try {
    const db = await openUndoDb();
    return await new Promise((resolve) => {
      const list: UndoHistorySummary[] = [];
      const tx = db.transaction(UNDO_STORE, 'readonly');
      const req = tx.objectStore(UNDO_STORE).openCursor(null, 'prev');
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) {
          db.close();
          resolve(list);
          return;
        }
        const val = cur.value as UndoHistoryEntry;
        list.push({
          seq: Number(cur.primaryKey),
          createdAt: val.createdAt,
          label: val.label,
          category: val.category,
        });
        cur.continue();
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    });
  } catch {
    return [];
  }
}

export async function popUndoEntry(specificSeq?: number): Promise<UndoHistoryEntry | null> {
  try {
    const db = await openUndoDb();
    const entry = await new Promise<UndoHistoryEntry | null>((resolve) => {
      const tx = db.transaction(UNDO_STORE, 'readwrite');
      const os = tx.objectStore(UNDO_STORE);

      if (specificSeq !== undefined) {
        const getReq = os.get(specificSeq);
        getReq.onsuccess = () => {
          const found = (getReq.result as UndoHistoryEntry | undefined) ?? null;
          if (found) os.delete(specificSeq);
          resolve(found);
        };
        getReq.onerror = () => resolve(null);
      } else {
        const curReq = os.openCursor(null, 'prev');
        curReq.onsuccess = () => {
          const cur = curReq.result;
          if (!cur) return resolve(null);
          const found = cur.value as UndoHistoryEntry;
          cur.delete();
          resolve(found);
        };
        curReq.onerror = () => resolve(null);
      }
      tx.oncomplete = tx.onerror = () => db.close();
    });
    if (entry) touchLastEditModification();
    emitUndoChanged();
    return entry;
  } catch {
    return null;
  }
}

export async function clearAllUndoHistory(): Promise<void> {
  try {
    const db = await openUndoDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(UNDO_STORE, 'readwrite');
      tx.objectStore(UNDO_STORE).clear();
      tx.oncomplete = tx.onerror = () => {
        db.close();
        resolve();
      };
    });
    emitUndoChanged();
  } catch {
    // ignore
  }
}

export function useUndoSummaries(): UndoHistorySummary[] {
  const [items, setItems] = useState<UndoHistorySummary[]>([]);

  useEffect(() => {
    let mounted = true;
    const load = () => {
      void listUndoSummaries().then((res) => {
        if (mounted) setItems(res);
      });
    };
    load();
    window.addEventListener(UNDO_HISTORY_EVENT, load);
    return () => {
      mounted = false;
      window.removeEventListener(UNDO_HISTORY_EVENT, load);
    };
  }, []);

  return items;
}
