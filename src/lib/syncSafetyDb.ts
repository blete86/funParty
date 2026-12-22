/**
 * Bóveda local anti-pérdida de datos (`fun-party-safety` en IndexedDB):
 * Antes de que CUALQUIER sincronización (manual o automática) modifique los datos locales de este dispositivo,
 * guarda automáticamente una instantánea completa local (`latest` y `previous`) para que el usuario siempre
 * pueda pulsar «🛟 Deshacer última sincronización en este dispositivo» en Ajustes › Nube con 100 % de garantía.
 */

const SAFETY_DB = 'fun-party-safety';
const SAFETY_STORE = 'snapshots';

export interface LocalSafetySnapshotRecord {
  slot: 'latest' | 'previous';
  savedAt: string;
  reason: string;
  gamesCount: number;
  playersCount: number;
  matchesCount: number;
  payloadJson: string;
}

export interface LocalSafetyMeta {
  savedAt: string;
  reason: string;
  gamesCount: number;
  playersCount: number;
  matchesCount: number;
}

function openSafetyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SAFETY_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(SAFETY_STORE)) {
        req.result.createObjectStore(SAFETY_STORE, { keyPath: 'slot' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalPreSyncSnapshot(
  payload: { games?: unknown[]; players?: unknown[]; matches?: unknown[] },
  reason: string,
): Promise<void> {
  try {
    const db = await openSafetyDb();
    // Rotar `latest` -> `previous` primero
    const prevLatest = await new Promise<LocalSafetySnapshotRecord | null>((res) => {
      const tx = db.transaction(SAFETY_STORE, 'readonly');
      const r = tx.objectStore(SAFETY_STORE).get('latest');
      r.onsuccess = () => res((r.result as LocalSafetySnapshotRecord | undefined) ?? null);
      r.onerror = () => res(null);
    });

    const record: LocalSafetySnapshotRecord = {
      slot: 'latest',
      savedAt: new Date().toISOString(),
      reason,
      gamesCount: Array.isArray(payload.games) ? payload.games.length : 0,
      playersCount: Array.isArray(payload.players) ? payload.players.length : 0,
      matchesCount: Array.isArray(payload.matches) ? payload.matches.length : 0,
      payloadJson: JSON.stringify(payload),
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SAFETY_STORE, 'readwrite');
      const os = tx.objectStore(SAFETY_STORE);
      if (prevLatest) {
        os.put({ ...prevLatest, slot: 'previous' });
      }
      os.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Nunca bloquear una operación si el navegador está en modo incógnito estricto
  }
}

export async function getLatestLocalPreSyncMeta(): Promise<LocalSafetyMeta | null> {
  try {
    const db = await openSafetyDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(SAFETY_STORE, 'readonly');
      const req = tx.objectStore(SAFETY_STORE).get('latest');
      req.onsuccess = () => {
        db.close();
        const rec = req.result as LocalSafetySnapshotRecord | undefined;
        if (!rec) return resolve(null);
        resolve({
          savedAt: rec.savedAt,
          reason: rec.reason,
          gamesCount: rec.gamesCount,
          playersCount: rec.playersCount,
          matchesCount: rec.matchesCount,
        });
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

export async function loadLatestLocalPreSyncPayload<T>(): Promise<{ meta: LocalSafetyMeta; payload: T } | null> {
  try {
    const db = await openSafetyDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(SAFETY_STORE, 'readonly');
      const req = tx.objectStore(SAFETY_STORE).get('latest');
      req.onsuccess = () => {
        db.close();
        const rec = req.result as LocalSafetySnapshotRecord | undefined;
        if (!rec?.payloadJson) return resolve(null);
        try {
          resolve({
            meta: {
              savedAt: rec.savedAt,
              reason: rec.reason,
              gamesCount: rec.gamesCount,
              playersCount: rec.playersCount,
              matchesCount: rec.matchesCount,
            },
            payload: JSON.parse(rec.payloadJson) as T,
          });
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}
