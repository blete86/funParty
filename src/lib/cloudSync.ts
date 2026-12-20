/**
 * Motor Criptográfico Zero-Knowledge (Web Crypto API: PBKDF2-SHA256 + AES-256-GCM)
 * y Sincronización Bidireccional Inteligente PC ↔ Móvil sobre Cloudflare Worker + KV (FUNPARTY_KV).
 *
 * Doble Cerradura:
 *  - Cerradura 1 (Borde Cloudflare): Cabecera X-Sync-Token validada en tiempo constante contra SYNC_SECRET.
 *  - Cerradura 2 (Dispositivo Local): PBKDF2-SHA256 (250.000 iteraciones) + AES-256-GCM con salt (16B) e IV (12B) aleatorios.
 *    Tu Contraseña Maestra jamás sale de tu navegador y Cloudflare KV solo almacena texto cifrado indescifrable.
 */
import type { GameDoc, MatchDoc, PlayerDoc, Round } from '../engine/types';
import { settleStatus } from '../engine/scoring';
import { exportAiVaultBundle, importAiVaultBundle } from './ai';
import { getBackup } from './local/backup';
import { onLocalRepoMutated, type TombstonesMap, type VaultDatabaseSnapshot } from './local/localRepo';
import { getCleanWorkerBaseUrl, setStoredWorkerBaseUrl } from './workerUrl';

export const FUNPARTY_WORKER_SNIPPET = '/**\n * Fun Party — Cloudflare Worker Dedicado v1.1:\n *   1. Bóveda Cifrada Zero-Knowledge PC ↔ Móvil en Cloudflare KV (PBKDF2 + AES-256-GCM):\n *      - Binding KV requerido en Settings → Bindings: FUNPARTY_KV\n *      - Variable Secreta requerida en Settings → Variables and Secrets: SYNC_SECRET\n *      - Guarda copia principal (fun_party_vault_v1) y respaldo previo automático (fun_party_vault_v1_prev).\n *   2. Puente CORS seguro para IA que bloquea peticiones directas desde navegador (ej. NVIDIA NIM integrate.api.nvidia.com).\n */\n\nconst VAULT_PRIMARY_KEY = "fun_party_vault_v1";\nconst VAULT_BACKUP_KEY = "fun_party_vault_v1_prev";\n\nconst ALLOWED_AI_HOSTS = new Set([\n  "integrate.api.nvidia.com",\n  "api.groq.com",\n]);\n\nfunction buildCorsHeaders(request, env) {\n  const configuredOrigin = env && env.ALLOWED_ORIGIN ? String(env.ALLOWED_ORIGIN).trim() : "*";\n  const allowOrigin = configuredOrigin || "*";\n  const reqHeaders =\n    request.headers.get("Access-Control-Request-Headers") ||\n    "Authorization, Content-Type, Accept, X-Sync-Token, X-Requested-With";\n\n  const headers = new Headers();\n  headers.set("Access-Control-Allow-Origin", allowOrigin);\n  headers.set("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, DELETE, OPTIONS");\n  headers.set("Access-Control-Allow-Headers", reqHeaders);\n  headers.set("Access-Control-Max-Age", "86400");\n  if (allowOrigin !== "*") {\n    headers.set("Vary", "Origin");\n  }\n  return headers;\n}\n\nfunction jsonResponse(obj, status = 200, corsHeaders = undefined) {\n  const headers = new Headers(corsHeaders);\n  headers.set("Content-Type", "application/json; charset=utf-8");\n  return new Response(JSON.stringify(obj), {\n    status,\n    headers,\n  });\n}\n\nfunction timingSafeEqualStr(a, b) {\n  if (typeof a !== "string" || typeof b !== "string") return false;\n  const enc = new TextEncoder();\n  const aBytes = enc.encode(a);\n  const bBytes = enc.encode(b);\n  if (aBytes.length !== bBytes.length || aBytes.length === 0) return false;\n  let diff = 0;\n  for (let i = 0; i < aBytes.length; i += 1) {\n    diff |= aBytes[i] ^ bBytes[i];\n  }\n  return diff === 0;\n}\n\nfunction getVaultKv(env) {\n  if (!env) return null;\n  return env.FUNPARTY_KV || null;\n}\n\nasync function handleEncryptedVault(request, reqUrl, env, corsHeaders) {\n  const kv = getVaultKv(env);\n  if (!kv) {\n    return jsonResponse(\n      {\n        ok: false,\n        code: "KV_NOT_BOUND",\n        error:\n          "Falta vincular el KV Namespace con el nombre de variable FUNPARTY_KV en la pestaña Bindings de tu Worker.",\n      },\n      500,\n      corsHeaders,\n    );\n  }\n\n  if (!env.SYNC_SECRET || String(env.SYNC_SECRET).trim().length < 6) {\n    return jsonResponse(\n      {\n        ok: false,\n        code: "SECRET_NOT_SET",\n        error:\n          "Falta configurar el secreto SYNC_SECRET (mínimo 6 caracteres) en Settings → Variables and Secrets de tu Worker.",\n      },\n      500,\n      corsHeaders,\n    );\n  }\n\n  const clientToken = (\n    request.headers.get("X-Sync-Token") ||\n    reqUrl.searchParams.get("_sync_token") ||\n    ""\n  ).trim();\n\n  if (!timingSafeEqualStr(clientToken, String(env.SYNC_SECRET).trim())) {\n    return jsonResponse(\n      {\n        ok: false,\n        code: "INVALID_TOKEN",\n        error: "Cerradura 1 rechazada: el Token del Worker (SYNC_SECRET) no coincide.",\n      },\n      401,\n      corsHeaders,\n    );\n  }\n\n  const usePrevBackup = reqUrl.searchParams.get("backup") === "1";\n  const targetKey = usePrevBackup ? VAULT_BACKUP_KEY : VAULT_PRIMARY_KEY;\n\n  if (request.method === "GET") {\n    const rawEnvelope = await kv.get(targetKey);\n    if (!rawEnvelope) {\n      return jsonResponse({ ok: true, empty: true, envelope: null }, 200, corsHeaders);\n    }\n    try {\n      const parsed = JSON.parse(rawEnvelope);\n      return jsonResponse({ ok: true, empty: false, envelope: parsed }, 200, corsHeaders);\n    } catch {\n      return jsonResponse({ ok: false, error: "El paquete almacenado en KV está corrupto." }, 500, corsHeaders);\n    }\n  }\n\n  if (request.method === "PUT" || request.method === "POST") {\n    let bodyText = "";\n    try {\n      bodyText = await request.text();\n    } catch {\n      return jsonResponse({ ok: false, error: "No se pudo leer el cuerpo cifrado." }, 400, corsHeaders);\n    }\n\n    if (!bodyText || bodyText.length > 24 * 1024 * 1024) {\n      return jsonResponse({ ok: false, error: "Tamaño de paquete inválido (máximo 24 MB)." }, 413, corsHeaders);\n    }\n\n    let parsed;\n    try {\n      parsed = JSON.parse(bodyText);\n    } catch {\n      return jsonResponse({ ok: false, error: "Formato JSON inválido." }, 400, corsHeaders);\n    }\n\n    if (!parsed || parsed.alg !== "AES-256-GCM" || !parsed.ct || !parsed.iv || !parsed.salt) {\n      return jsonResponse(\n        {\n          ok: false,\n          error: "Rechazado por seguridad: la bóveda solo admite bloques cifrados AES-256-GCM.",\n        },\n        400,\n        corsHeaders,\n      );\n    }\n\n    const existing = await kv.get(VAULT_PRIMARY_KEY);\n    if (existing) {\n      await kv.put(VAULT_BACKUP_KEY, existing);\n    }\n\n    const savedAt = new Date().toISOString();\n    await kv.put(\n      VAULT_PRIMARY_KEY,\n      JSON.stringify({\n        ...parsed,\n        serverSavedAt: savedAt,\n      }),\n    );\n\n    return jsonResponse(\n      {\n        ok: true,\n        savedAt,\n        hadPreviousBackup: Boolean(existing),\n      },\n      200,\n      corsHeaders,\n    );\n  }\n\n  if (request.method === "DELETE") {\n    await kv.delete(VAULT_PRIMARY_KEY);\n    if (reqUrl.searchParams.get("all") === "1") {\n      await kv.delete(VAULT_BACKUP_KEY);\n    }\n    return jsonResponse({ ok: true, deleted: true }, 200, corsHeaders);\n  }\n\n  return jsonResponse({ ok: false, error: "Método HTTP no soportado." }, 405, corsHeaders);\n}\n\nexport default {\n  async fetch(request, env) {\n    const corsHeaders = buildCorsHeaders(request, env);\n\n    if (request.method === "OPTIONS") {\n      return new Response(null, { status: 204, headers: corsHeaders });\n    }\n\n    if (env && env.ALLOWED_ORIGIN && String(env.ALLOWED_ORIGIN).trim() !== "*") {\n      const origin = request.headers.get("Origin");\n      if (origin && origin !== String(env.ALLOWED_ORIGIN).trim()) {\n        return jsonResponse({ ok: false, error: "Origen bloqueado por ALLOWED_ORIGIN" }, 403, corsHeaders);\n      }\n    }\n\n    const reqUrl = new URL(request.url);\n\n    if (reqUrl.searchParams.get("ping") === "1") {\n      const kv = getVaultKv(env);\n      return jsonResponse(\n        {\n          ok: true,\n          service: "fun-party-worker-vault-v1.1",\n          kvBound: Boolean(kv),\n          secretConfigured: Boolean(env && env.SYNC_SECRET && String(env.SYNC_SECRET).trim().length >= 6),\n          timestamp: new Date().toISOString(),\n        },\n        200,\n        corsHeaders,\n      );\n    }\n\n    if (reqUrl.searchParams.get("vault") === "1" || reqUrl.pathname.endsWith("/vault")) {\n      return handleEncryptedVault(request, reqUrl, env, corsHeaders);\n    }\n\n    let target = reqUrl.searchParams.get("url");\n    if (!target && /^\\/https?:\\/\\//i.test(reqUrl.pathname)) {\n      target = reqUrl.pathname.slice(1) + reqUrl.search;\n    }\n\n    if (!target || !/^https?:\\/\\//i.test(target)) {\n      const kv = getVaultKv(env);\n      return jsonResponse(\n        {\n          ok: true,\n          service: "fun-party-worker-vault-v1.1",\n          kvBound: Boolean(kv),\n          secretConfigured: Boolean(env && env.SYNC_SECRET && String(env.SYNC_SECRET).trim().length >= 6),\n          usage: "?ping=1 | ?vault=1 | ?url=https://integrate.api.nvidia.com/v1/...",\n        },\n        200,\n        corsHeaders,\n      );\n    }\n\n    let targetHostname = "";\n    try {\n      targetHostname = new URL(target).hostname.toLowerCase();\n    } catch {\n      targetHostname = "";\n    }\n\n    if (!ALLOWED_AI_HOSTS.has(targetHostname)) {\n      return jsonResponse(\n        { ok: false, error: "Host no autorizado en el proxy de Fun Party." },\n        403,\n        corsHeaders,\n      );\n    }\n\n    const upstreamHeaders = new Headers();\n    const authHeader = request.headers.get("Authorization");\n    const bearerParam = reqUrl.searchParams.get("_bearer");\n    if (bearerParam) upstreamHeaders.set("Authorization", "Bearer " + bearerParam);\n    else if (authHeader) upstreamHeaders.set("Authorization", authHeader);\n\n    const accept = request.headers.get("Accept");\n    if (accept) upstreamHeaders.set("Accept", accept);\n\n    const contentType = request.headers.get("Content-Type");\n    if (contentType) upstreamHeaders.set("Content-Type", contentType);\n\n    const forwardMethod = request.method === "POST" ? "POST" : "GET";\n\n    try {\n      const upstream = await fetch(target, {\n        method: forwardMethod,\n        headers: upstreamHeaders,\n        ...(forwardMethod === "POST" ? { body: await request.text() } : {}),\n        redirect: "follow",\n      });\n\n      const headers = new Headers(upstream.headers);\n      corsHeaders.forEach((value, key) => {\n        headers.set(key, value);\n      });\n      headers.set("Access-Control-Expose-Headers", "*");\n      headers.delete("Set-Cookie");\n\n      return new Response(upstream.body, {\n        status: upstream.status,\n        headers,\n      });\n    } catch (err) {\n      return jsonResponse(\n        { ok: false, error: String(err && err.message ? err.message : err) },\n        502,\n        corsHeaders,\n      );\n    }\n  },\n};\n';

const PBKDF2_ITERATIONS = 250000;

const SYNC_KEYS = {
  TOKEN: 'funparty.cloud.token.v1',
  PASS: 'funparty.cloud.master_pass.v1',
  REMEMBER: 'funparty.cloud.remember_pass.v1',
  INC_APIS: 'funparty.cloud.include_apis.v1',
  AUTO_SYNC: 'funparty.cloud.auto_sync.v1',
  LAST_SYNC: 'funparty.cloud.last_sync_iso.v1',
};

export interface CloudCredentials {
  workerBaseUrl: string;
  syncToken: string;
  masterPass: string;
  rememberMaster: boolean;
  includeApis: boolean;
  autoSync: boolean;
  lastSyncIso: string;
}

export interface CloudSyncStatus {
  syncing: boolean;
  configured: boolean;
  ready: boolean;
  autoSync: boolean;
  hasWorker: boolean;
  hasToken: boolean;
  hasPass: boolean;
  lastSyncIso: string;
  formattedLast: string;
  badgeText: string;
}

export interface VaultPayload extends VaultDatabaseSnapshot {
  schema: 'fun-party-vault-v1';
  apis?: ReturnType<typeof exportAiVaultBundle>;
}

interface EncryptedEnvelope {
  v: number;
  alg: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iter: number;
  salt: string;
  iv: string;
  ct: string;
  clientUpdatedAt: string;
  serverSavedAt?: string;
}

let sessionMasterPass = '';
let syncingNow = false;
const syncListeners = new Set<(st: CloudSyncStatus) => void>();

export function onCloudSyncStateChange(fn: (st: CloudSyncStatus) => void) {
  syncListeners.add(fn);
  return () => {
    syncListeners.delete(fn);
  };
}

function emitSyncState() {
  const st = getCloudSyncStatus();
  for (const fn of syncListeners) {
    try {
      fn(st);
    } catch {
      // ignore
    }
  }
}

export function loadCloudCredentials(): CloudCredentials {
  try {
    const rememberRaw = localStorage.getItem(SYNC_KEYS.REMEMBER);
    const rememberMaster = rememberRaw === null ? true : rememberRaw === '1';
    const incRaw = localStorage.getItem(SYNC_KEYS.INC_APIS);
    const includeApis = incRaw === null ? true : incRaw === '1';
    const autoRaw = localStorage.getItem(SYNC_KEYS.AUTO_SYNC);
    const autoSync = autoRaw === null ? true : autoRaw === '1';
    const syncToken = (localStorage.getItem(SYNC_KEYS.TOKEN) || '').trim();
    const storedPass = rememberMaster ? localStorage.getItem(SYNC_KEYS.PASS) || '' : '';
    const masterPass = sessionMasterPass || storedPass;
    const lastSyncIso = localStorage.getItem(SYNC_KEYS.LAST_SYNC) || '';

    return {
      workerBaseUrl: getCleanWorkerBaseUrl(),
      syncToken,
      masterPass,
      rememberMaster,
      includeApis,
      autoSync,
      lastSyncIso,
    };
  } catch {
    return {
      workerBaseUrl: getCleanWorkerBaseUrl(),
      syncToken: '',
      masterPass: sessionMasterPass || '',
      rememberMaster: true,
      includeApis: true,
      autoSync: true,
      lastSyncIso: '',
    };
  }
}

export function saveCloudCredentials(input: {
  workerBaseUrl: string;
  syncToken: string;
  masterPass: string;
  rememberMaster?: boolean;
  includeApis?: boolean;
  autoSync?: boolean;
}) {
  setStoredWorkerBaseUrl(input.workerBaseUrl);
  try {
    const cleanToken = (input.syncToken || '').trim();
    if (cleanToken) localStorage.setItem(SYNC_KEYS.TOKEN, cleanToken);
    else localStorage.removeItem(SYNC_KEYS.TOKEN);

    const remember = input.rememberMaster !== false;
    const incApis = input.includeApis !== false;
    const auto = input.autoSync !== false;
    localStorage.setItem(SYNC_KEYS.REMEMBER, remember ? '1' : '0');
    localStorage.setItem(SYNC_KEYS.INC_APIS, incApis ? '1' : '0');
    localStorage.setItem(SYNC_KEYS.AUTO_SYNC, auto ? '1' : '0');

    const cleanPass = (input.masterPass || '').trim();
    sessionMasterPass = cleanPass;
    if (remember && cleanPass) localStorage.setItem(SYNC_KEYS.PASS, cleanPass);
    else localStorage.removeItem(SYNC_KEYS.PASS);
  } catch {
    // ignore
  }
  emitSyncState();
}

export function getCloudSyncStatus(): CloudSyncStatus {
  const creds = loadCloudCredentials();
  const hasWorker = Boolean(creds.workerBaseUrl);
  const hasToken = Boolean(creds.syncToken);
  const hasPass = Boolean(creds.masterPass && creds.masterPass.length >= 8);
  const ready = hasWorker && hasToken && hasPass;
  const configured = hasWorker && hasToken;

  let formattedLast = '';
  if (creds.lastSyncIso) {
    const d = new Date(creds.lastSyncIso);
    if (!Number.isNaN(d.getTime())) {
      formattedLast = d.toLocaleString('es-ES', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }

  let badgeText = 'Configuración pendiente';
  if (ready) {
    badgeText = formattedLast
      ? `Cifrado AES-256 activo · Últ. Sync: ${formattedLast}`
      : 'Bóveda lista para sincronizar';
  } else if (configured) {
    badgeText = 'Falta Contraseña Maestra (mín. 8 caracteres)';
  }

  return {
    syncing: syncingNow,
    configured,
    ready,
    autoSync: creds.autoSync,
    hasWorker,
    hasToken,
    hasPass,
    lastSyncIso: creds.lastSyncIso,
    formattedLast,
    badgeText,
  };
}

// ------------------------------------------------------------ Criptografía Web Crypto AES-256-GCM
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesGcmKey(masterPassword: string, saltBytes: Uint8Array, iterations = PBKDF2_ITERATIONS) {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API requiere HTTPS (GitHub Pages) o localhost.');
  }
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(masterPassword),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptVaultPayload(plainObject: VaultPayload, masterPassword: string): Promise<EncryptedEnvelope> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesGcmKey(masterPassword, salt, PBKDF2_ITERATIONS);

  const plainBytes = new TextEncoder().encode(JSON.stringify(plainObject));
  const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, aesKey, plainBytes);

  return {
    v: 1,
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iter: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipherBuffer)),
    clientUpdatedAt: new Date().toISOString(),
  };
}

export async function decryptVaultEnvelope(envelope: EncryptedEnvelope, masterPassword: string): Promise<VaultPayload> {
  if (!envelope || envelope.alg !== 'AES-256-GCM' || !envelope.ct || !envelope.iv || !envelope.salt) {
    throw new Error('El paquete recibido de Cloudflare KV no tiene formato AES-256-GCM válido.');
  }
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ct = base64ToBytes(envelope.ct);
  const iter = Number(envelope.iter) || PBKDF2_ITERATIONS;

  const aesKey = await deriveAesGcmKey(masterPassword, salt, iter);
  let plainBuffer: ArrayBuffer;
  try {
    plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      aesKey,
      ct as BufferSource,
    );
  } catch {
    throw new Error('Cerradura 2 rechazada: Contraseña Maestra incorrecta o datos alterados.');
  }

  return JSON.parse(new TextDecoder().decode(plainBuffer)) as VaultPayload;
}

// ------------------------------------------------------------ Fusión Inteligente Bidireccional (Smart Merge)
function docTs(doc: { updated_at?: string; finished_at?: string | null; created_at?: string } | undefined | null): number {
  if (!doc) return 0;
  const raw = doc.updated_at || doc.finished_at || doc.created_at;
  if (!raw) return 1;
  const t = Date.parse(raw);
  return Number.isNaN(t) ? 1 : t;
}

function mergeTombMaps(a: Record<string, number> = {}, b: Record<string, number> = {}): Record<string, number> {
  const out = { ...b };
  for (const [id, ts] of Object.entries(a)) {
    if (!out[id] || ts > out[id]) out[id] = ts;
  }
  return out;
}

function mergeMatchesDocs(loc: MatchDoc, rem: MatchDoc): MatchDoc {
  const locT = docTs(loc);
  const remT = docTs(rem);
  // Fusionar rondas por id preservando orden y cambios más recientes; si un dispositivo añadió más rondas en la misma partida se conservan
  const newer = remT > locT ? rem : loc;
  const older = remT > locT ? loc : rem;

  const newerRoundIds = new Set(newer.rounds.map((r) => r.id));
  const extraOlderRounds: Round[] = older.rounds.filter((r) => !newerRoundIds.has(r.id));

  // Si ambos tienen exactamente la misma base y solo uno editó/borró rondas recientemente, respetamos la lista de `newer`,
  // salvo que `older` tuviera rondas nuevas añadidas concurrentemente con IDs distintos cuando ambos estaban activos.
  const mergedRounds =
    newer.status === 'active' && older.status === 'active' && extraOlderRounds.length > 0 && locT === remT
      ? [...newer.rounds, ...extraOlderRounds]
      : newer.rounds;

  const mergedBase: MatchDoc = {
    ...older,
    ...newer,
    rounds: mergedRounds,
    updated_at: new Date(Math.max(locT, remT)).toISOString(),
  };
  return settleStatus(structuredClone(mergedBase));
}

export function smartMergeFunPartySnapshots(localSnap: VaultPayload, remoteSnap: VaultPayload): {
  merged: VaultPayload;
  summary: { games: number; players: number; matches: number };
} {
  const tombs: TombstonesMap = {
    games: mergeTombMaps(localSnap.tombstones?.games, remoteSnap.tombstones?.games),
    players: mergeTombMaps(localSnap.tombstones?.players, remoteSnap.tombstones?.players),
    matches: mergeTombMaps(localSnap.tombstones?.matches, remoteSnap.tombstones?.matches),
  };

  const mergeCollection = <T extends { id: string; updated_at?: string; created_at?: string }>(
    locList: T[] = [],
    remList: T[] = [],
    tombMap: Record<string, number>,
    customMerge?: (l: T, r: T) => T,
  ): T[] => {
    const locMap = new Map(locList.map((x) => [x.id, x]));
    const remMap = new Map(remList.map((x) => [x.id, x]));
    const allIds = new Set([...locMap.keys(), ...remMap.keys()]);
    const out: T[] = [];

    for (const id of allIds) {
      const l = locMap.get(id);
      const r = remMap.get(id);
      const newest = Math.max(docTs(l), docTs(r));
      const tombTs = tombMap[id] ?? 0;
      if (tombTs > newest) continue;

      if (l && !r) out.push(l);
      else if (!l && r) out.push(r);
      else if (l && r) {
        out.push(customMerge ? customMerge(l, r) : docTs(r) > docTs(l) ? r : l);
      }
    }
    return out;
  };

  const games = mergeCollection<GameDoc>(localSnap.games, remoteSnap.games, tombs.games, (l, r) => {
    const newer = docTs(r) > docTs(l) ? r : l;
    const older = docTs(r) > docTs(l) ? l : r;
    const mergedImages = Array.from(new Set([...(newer.images ?? []), ...(older.images ?? [])]));
    return {
      ...older,
      ...newer,
      images: mergedImages,
      image_url: newer.image_url ?? older.image_url ?? mergedImages[0] ?? null,
    };
  });

  // Evitar colisión de nombres duplicados de jugadores creados por separado en PC y móvil
  const rawPlayers = mergeCollection<PlayerDoc>(localSnap.players, remoteSnap.players, tombs.players);
  const byNormName = new Map<string, PlayerDoc>();
  for (const p of rawPlayers) {
    const key = p.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const prev = byNormName.get(key);
    if (!prev || docTs(p) > docTs(prev)) byNormName.set(key, p);
  }
  const players = [...byNormName.values()];

  const matches = mergeCollection<MatchDoc>(
    localSnap.matches,
    remoteSnap.matches,
    tombs.matches,
    mergeMatchesDocs,
  );

  const mergedSettings: Record<string, string | null> = {
    ...(remoteSnap.settings ?? {}),
    ...(localSnap.settings ?? {}),
  };

  // Fusionar claves API sin perder ninguna de ningún dispositivo
  const mergedProviders = {
    ...(remoteSnap.apis?.providers ?? {}),
    ...(localSnap.apis?.providers ?? {}),
  };
  const mergedApis =
    localSnap.apis || remoteSnap.apis
      ? {
          preferred:
            localSnap.apis?.preferred && localSnap.apis.preferred !== 'auto'
              ? localSnap.apis.preferred
              : remoteSnap.apis?.preferred ?? 'auto',
          providers: mergedProviders,
        }
      : undefined;

  return {
    merged: {
      schema: 'fun-party-vault-v1',
      app: 'fun-party',
      version: 2,
      exported_at: new Date().toISOString(),
      games,
      players,
      matches,
      settings: mergedSettings,
      tombstones: tombs,
      apis: mergedApis,
    },
    summary: {
      games: games.length,
      players: players.length,
      matches: matches.length,
    },
  };
}

function buildLocalVaultPayload(includeApis: boolean): VaultPayload {
  const backup = getBackup();
  if (!backup) throw new Error('El almacenamiento IndexedDB no está disponible.');
  const snap = backup.export();
  return {
    schema: 'fun-party-vault-v1',
    ...snap,
    ...(includeApis ? { apis: exportAiVaultBundle() } : {}),
  };
}

async function applyVaultPayloadToLocal(payload: VaultPayload, includeApis: boolean, overwriteApis = false) {
  const backup = getBackup();
  if (!backup) throw new Error('El almacenamiento IndexedDB no está disponible.');
  await backup.import(payload);
  if (includeApis && payload.apis) {
    importAiVaultBundle(payload.apis, { overwriteExisting: overwriteApis });
  }
}

// ------------------------------------------------------------ Diagnóstico y Ejecución de Sincronización
export async function diagnoseCloudVault(override?: Partial<CloudCredentials>): Promise<string> {
  const creds = { ...loadCloudCredentials(), ...(override ?? {}) };
  const workerBaseUrl = getCleanWorkerBaseUrl(creds.workerBaseUrl);
  const syncToken = (creds.syncToken || '').trim();

  if (!workerBaseUrl) {
    throw new Error('Introduce primero la URL de tu Cloudflare Worker (ej. https://fun-party-sync.tuusuario.workers.dev).');
  }

  let pingData: { ok?: boolean; kvBound?: boolean; secretConfigured?: boolean };
  try {
    const pingResp = await fetch(`${workerBaseUrl}?ping=1`, { cache: 'no-store' });
    pingData = await pingResp.json();
  } catch {
    throw new Error('No se pudo conectar con la URL del Worker. Verifica que esté desplegado en dash.cloudflare.com.');
  }

  if (!pingData?.ok) {
    throw new Error('El Worker respondió, pero no tiene el código de Fun Party. Pulsa «Copiar código del Worker» y pégalo en Cloudflare.');
  }
  if (!pingData.kvBound) {
    throw new Error('⚠️ Worker activo, pero falta vincular el KV Namespace con el nombre FUNPARTY_KV en Settings → Bindings.');
  }
  if (!pingData.secretConfigured) {
    throw new Error('⚠️ KV vinculado, pero falta crear el secreto SYNC_SECRET en Settings → Variables and Secrets.');
  }
  if (!syncToken) {
    return '✅ Worker y FUNPARTY_KV verificados en Cloudflare. Escribe ahora tu SYNC_SECRET en Cerradura 1.';
  }

  const vaultResp = await fetch(`${workerBaseUrl}?vault=1`, {
    method: 'GET',
    headers: { 'X-Sync-Token': syncToken, Accept: 'application/json' },
    cache: 'no-store',
  });
  const vaultData = (await vaultResp.json()) as { ok?: boolean; empty?: boolean; error?: string; envelope?: EncryptedEnvelope };
  if (vaultResp.status === 401 || !vaultData.ok) {
    throw new Error(vaultData?.error || 'Cerradura 1 rechazada: SYNC_SECRET incorrecto.');
  }

  if (vaultData.empty) {
    return '✅ Conexión y Cerradura 1 verificadas al 100 %. La bóveda FUNPARTY_KV está limpia y lista para tu primera sincronización.';
  }

  const savedDate = vaultData.envelope?.serverSavedAt
    ? new Date(vaultData.envelope.serverSavedAt).toLocaleString('es-ES')
    : 'reciente';
  return `✅ Bóveda FUNPARTY_KV conectada y autenticada. Contiene una copia cifrada (${savedDate}).`;
}

export type SyncMode = 'merge' | 'push' | 'pull' | 'restore-prev';

export async function runEncryptedCloudSync(
  mode: SyncMode = 'merge',
  override?: Partial<CloudCredentials>,
  onRefreshQueries?: () => Promise<unknown> | void,
): Promise<string> {
  if (syncingNow) throw new Error('Ya hay una sincronización en curso.');

  const creds = { ...loadCloudCredentials(), ...(override ?? {}) };
  const workerBaseUrl = getCleanWorkerBaseUrl(creds.workerBaseUrl);
  const syncToken = (creds.syncToken || '').trim();
  const masterPass = (creds.masterPass || '').trim();
  const includeApis = creds.includeApis !== false;

  if (!workerBaseUrl) throw new Error('1️⃣ Configura primero la URL de tu Cloudflare Worker.');
  if (!syncToken) throw new Error('2️⃣ Introduce el Token del Worker (SYNC_SECRET) en Cerradura 1.');
  if (!masterPass || masterPass.length < 8) {
    throw new Error('3️⃣ Introduce tu Contraseña Maestra (mínimo 8 caracteres) en Cerradura 2.');
  }

  syncingNow = true;
  emitSyncState();

  try {
    const endpoint =
      mode === 'restore-prev' ? `${workerBaseUrl}?vault=1&backup=1` : `${workerBaseUrl}?vault=1`;

    if (mode === 'push') {
      const localSnap = buildLocalVaultPayload(includeApis);
      const encrypted = await encryptVaultPayload(localSnap, masterPass);
      const putResp = await fetch(`${workerBaseUrl}?vault=1`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Sync-Token': syncToken },
        body: JSON.stringify(encrypted),
      });
      const putData = (await putResp.json()) as { ok?: boolean; error?: string };
      if (!putResp.ok || !putData.ok) {
        throw new Error(putData?.error || 'Error subiendo la bóveda cifrada a Cloudflare KV.');
      }
      localStorage.setItem(SYNC_KEYS.LAST_SYNC, new Date().toISOString());
      return `⬆️ Subida cifrada completada (${localSnap.players.length} jugadores · ${localSnap.matches.length} partidas · ${localSnap.games.length} juegos).`;
    }

    const getResp = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json', 'X-Sync-Token': syncToken },
      cache: 'no-store',
    });
    const getData = (await getResp.json().catch(() => null)) as {
      ok?: boolean;
      empty?: boolean;
      error?: string;
      envelope?: EncryptedEnvelope;
    } | null;

    if (!getData || !getResp.ok || !getData.ok) {
      throw new Error(getData?.error || 'No se pudo leer la bóveda en Cloudflare KV.');
    }

    if (getData.empty || !getData.envelope) {
      if (mode === 'pull' || mode === 'restore-prev') {
        return mode === 'restore-prev'
          ? 'ℹ️ Todavía no hay una copia previa (_prev) en Cloudflare KV.'
          : 'ℹ️ La bóveda en la nube está vacía. Pulsa Sincronizar o Subir desde tu primer dispositivo.';
      }

      const localSnap = buildLocalVaultPayload(includeApis);
      const encrypted = await encryptVaultPayload(localSnap, masterPass);
      const initPut = await fetch(`${workerBaseUrl}?vault=1`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Sync-Token': syncToken },
        body: JSON.stringify(encrypted),
      });
      const initData = (await initPut.json()) as { ok?: boolean; error?: string };
      if (!initPut.ok || !initData.ok) {
        throw new Error(initData?.error || 'Error creando la primera bóveda en Cloudflare KV.');
      }
      localStorage.setItem(SYNC_KEYS.LAST_SYNC, new Date().toISOString());
      return `🔒 Primera bóveda cifrada creada (${localSnap.players.length} jugadores · ${localSnap.matches.length} partidas). Ya puedes sincronizar tu otro dispositivo.`;
    }

    const remoteSnap = await decryptVaultEnvelope(getData.envelope, masterPass);

    if (mode === 'pull' || mode === 'restore-prev') {
      await applyVaultPayloadToLocal(remoteSnap, includeApis, true);
      await onRefreshQueries?.();
      localStorage.setItem(SYNC_KEYS.LAST_SYNC, new Date().toISOString());
      return mode === 'restore-prev'
        ? `⏪ Copia previa de KV restaurada (${remoteSnap.players.length} jugadores · ${remoteSnap.matches.length} partidas).`
        : `⬇️ Bóveda descargada desde la nube (${remoteSnap.players.length} jugadores · ${remoteSnap.matches.length} partidas).`;
    }

    // Modo 'merge': fusión bidireccional inteligente + subida re-cifrada
    const localSnap = buildLocalVaultPayload(includeApis);
    const { merged, summary } = smartMergeFunPartySnapshots(localSnap, remoteSnap);

    await applyVaultPayloadToLocal(merged, includeApis, false);
    await onRefreshQueries?.();

    const reEncrypted = await encryptVaultPayload(merged, masterPass);
    const pushResp = await fetch(`${workerBaseUrl}?vault=1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Sync-Token': syncToken },
      body: JSON.stringify(reEncrypted),
    });
    const pushData = (await pushResp.json()) as { ok?: boolean; error?: string };
    if (!pushResp.ok || !pushData.ok) {
      throw new Error(pushData?.error || 'Fusionado en local, pero falló la actualización en Cloudflare KV.');
    }

    localStorage.setItem(SYNC_KEYS.LAST_SYNC, new Date().toISOString());
    return `☁️ Sincronizado PC ↔ Móvil (${summary.players} jugadores · ${summary.matches} partidas · ${summary.games} juegos).`;
  } finally {
    syncingNow = false;
    emitSyncState();
  }
}

// ------------------------------------------------------------ Ciclo de vida Auto-Sync (al abrir, al volver a la pestaña y tras cambios en IndexedDB)
let autoSyncInstalled = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastAutoSyncTs = 0;

export function initAutomaticCloudSync(onSyncedRefresh: () => Promise<unknown> | void) {
  if (autoSyncInstalled || typeof window === 'undefined') return;
  autoSyncInstalled = true;

  const scheduleDebouncedMerge = () => {
    const st = getCloudSyncStatus();
    if (!st.ready || !st.autoSync) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    const elapsed = Date.now() - lastAutoSyncTs;
    const waitMs = elapsed < 25_000 ? 25_000 - elapsed : 4_500;
    debounceTimer = setTimeout(async () => {
      const now = getCloudSyncStatus();
      if (!now.ready || !now.autoSync || syncingNow) return;
      lastAutoSyncTs = Date.now();
      try {
        await runEncryptedCloudSync('merge', undefined, onSyncedRefresh);
      } catch {
        // silencioso en segundo plano
      }
    }, waitMs);
  };

  onLocalRepoMutated(scheduleDebouncedMerge);

  const tryPullMergeOnWake = async (minStaleMs: number) => {
    const st = getCloudSyncStatus();
    if (!st.ready || !st.autoSync || syncingNow) return;
    const lastTs = st.lastSyncIso ? Date.parse(st.lastSyncIso) : 0;
    if (lastTs > 0 && Date.now() - lastTs < minStaleMs) return;
    lastAutoSyncTs = Date.now();
    try {
      await runEncryptedCloudSync('merge', undefined, onSyncedRefresh);
    } catch {
      // silencioso
    }
  };

  setTimeout(() => void tryPullMergeOnWake(45_000), 1500);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void tryPullMergeOnWake(120_000);
    }
  });
}
