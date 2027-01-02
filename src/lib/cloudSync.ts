import { touchLastEditModification } from './editLock';
/**
 * Motor Criptográfico Zero-Knowledge (Web Crypto API: PBKDF2-SHA256 + AES-256-GCM)
 * y Sincronización Integral PC ↔ Móvil sobre Cloudflare Worker + KV (FUNPARTY_KV).
 *
 * Sincroniza TODO el ecosistema de la app:
 *  - Catálogo completo de Juegos: carátulas/portadas (`image_url`), galerías de fotos (`images`, tanto URLs como fotos Base64 subidas),
 *    cartas y componentes especiales (`special_cards` con sus miniaturas personalizadas), normas, puntuación y enlaces PDF.
 *  - Archivos PDF locales comprimidos (`pdfs`), para que los reglamentos subidos en el PC estén también en el móvil.
 *  - Jugadores, Partidas en curso e historial, Comandos de voz personalizados, Apariencia (Tema/Colores/Logo) y Claves Multi-IA.
 */
import { imageSyncFingerprint } from '../core/games';
import seedGamesRaw from '../core/seed-games.json';
import { settleStatus } from '../engine/scoring';
import type { GameDoc, MatchDoc, PlayerDoc, Round, SpecialCard } from '../engine/types';
import { exportAiVaultBundle, importAiVaultBundle } from './ai';
import { logDiag } from './diagnostics';
import { getBackup } from './local/backup';
import { onLocalRepoMutated, type TombstonesMap, type VaultDatabaseSnapshot } from './local/localRepo';
import { deleteLocalPdfById, exportSyncablePdfsBundle, getDeletedLocalPdfIds, importSyncablePdfsBundle, setDeletedLocalPdfIds, type SyncedGamePdfItem } from './pdfStore';
import { getLatestLocalPreSyncMeta, loadLatestLocalPreSyncPayload, saveLocalPreSyncSnapshot, type LocalSafetyMeta } from './syncSafetyDb';
import { exportAppearanceForSync, importAppearanceFromSync, type BrandAppearanceState } from './themes';
import { getCleanWorkerBaseUrl, setStoredWorkerBaseUrl } from './workerUrl';

export const FUNPARTY_WORKER_SNIPPET = '/**\n * Fun Party — Cloudflare Worker Dedicado v1.5:\n *   1. Bóveda Cifrada Zero-Knowledge PC ↔ Móvil en Cloudflare KV (PBKDF2 + AES-256-GCM):\n *      - Binding KV requerido en Settings → Bindings: FUNPARTY_KV\n *      - Variable Secreta requerida en Settings → Variables and Secrets: SYNC_SECRET\n *   2. Puente CORS universal de lectura (GET) para BoardGameGeek (`api.geekdo.com`, `boardgamegeek.com`),\n *      tiendas de juegos (Zacatrus, Devir, Asmodee, Meeplay...) y POST seguro para IA (NVIDIA NIM, Groq).\n */\n\nconst VAULT_PRIMARY_KEY = "fun_party_vault_v1";\nconst VAULT_BACKUP_KEY = "fun_party_vault_v1_prev";\n\nconst ALLOWED_POST_AI_HOSTS = new Set([\n  "integrate.api.nvidia.com",\n  "api.groq.com",\n]);\n\nconst BROWSER_UA =\n  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";\n\nfunction buildCorsHeaders(request, env) {\n  const configuredOrigin = env && env.ALLOWED_ORIGIN ? String(env.ALLOWED_ORIGIN).trim() : "*";\n  const allowOrigin = configuredOrigin || "*";\n  const reqHeaders =\n    request.headers.get("Access-Control-Request-Headers") ||\n    "Authorization, Content-Type, Accept, X-Sync-Token, X-Requested-With";\n\n  const headers = new Headers();\n  headers.set("Access-Control-Allow-Origin", allowOrigin);\n  headers.set("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, DELETE, OPTIONS");\n  headers.set("Access-Control-Allow-Headers", reqHeaders);\n  headers.set("Access-Control-Max-Age", "86400");\n  if (allowOrigin !== "*") {\n    headers.set("Vary", "Origin");\n  }\n  return headers;\n}\n\nfunction jsonResponse(obj, status = 200, corsHeaders = undefined) {\n  const headers = new Headers(corsHeaders);\n  headers.set("Content-Type", "application/json; charset=utf-8");\n  return new Response(JSON.stringify(obj), { status, headers });\n}\n\nfunction timingSafeEqualStr(a, b) {\n  if (typeof a !== "string" || typeof b !== "string") return false;\n  const enc = new TextEncoder();\n  const aBytes = enc.encode(a);\n  const bBytes = enc.encode(b);\n  if (aBytes.length !== bBytes.length || aBytes.length === 0) return false;\n  let diff = 0;\n  for (let i = 0; i < aBytes.length; i += 1) diff |= aBytes[i] ^ bBytes[i];\n  return diff === 0;\n}\n\nfunction getVaultKv(env) {\n  return env && env.FUNPARTY_KV ? env.FUNPARTY_KV : null;\n}\n\nasync function handleEncryptedVault(request, reqUrl, env, corsHeaders) {\n  const kv = getVaultKv(env);\n  if (!kv) {\n    return jsonResponse(\n      { ok: false, code: "KV_NOT_BOUND", error: "Falta vincular el KV Namespace FUNPARTY_KV en Bindings." },\n      500,\n      corsHeaders,\n    );\n  }\n  if (!env.SYNC_SECRET || String(env.SYNC_SECRET).trim().length < 6) {\n    return jsonResponse(\n      { ok: false, code: "SECRET_NOT_SET", error: "Falta configurar el secreto SYNC_SECRET." },\n      500,\n      corsHeaders,\n    );\n  }\n  const clientToken = (request.headers.get("X-Sync-Token") || reqUrl.searchParams.get("_sync_token") || "").trim();\n  if (!timingSafeEqualStr(clientToken, String(env.SYNC_SECRET).trim())) {\n    return jsonResponse({ ok: false, code: "INVALID_TOKEN", error: "SYNC_SECRET incorrecto." }, 401, corsHeaders);\n  }\n  const targetKey = reqUrl.searchParams.get("backup") === "1" ? VAULT_BACKUP_KEY : VAULT_PRIMARY_KEY;\n\n  if (request.method === "GET") {\n    const rawEnvelope = await kv.get(targetKey);\n    if (!rawEnvelope) return jsonResponse({ ok: true, empty: true, envelope: null }, 200, corsHeaders);\n    try {\n      return jsonResponse({ ok: true, empty: false, envelope: JSON.parse(rawEnvelope) }, 200, corsHeaders);\n    } catch {\n      return jsonResponse({ ok: false, error: "Paquete KV corrupto." }, 500, corsHeaders);\n    }\n  }\n\n  if (request.method === "PUT" || request.method === "POST") {\n    const bodyText = await request.text();\n    if (!bodyText || bodyText.length > 24 * 1024 * 1024) {\n      return jsonResponse({ ok: false, error: "Tamaño inválido (máx. 24 MB)." }, 413, corsHeaders);\n    }\n    let parsed;\n    try {\n      parsed = JSON.parse(bodyText);\n    } catch {\n      return jsonResponse({ ok: false, error: "JSON inválido." }, 400, corsHeaders);\n    }\n    if (!parsed || parsed.alg !== "AES-256-GCM" || !parsed.ct || !parsed.iv || !parsed.salt) {\n      return jsonResponse({ ok: false, error: "Solo se admiten bloques AES-256-GCM." }, 400, corsHeaders);\n    }\n    const existing = await kv.get(VAULT_PRIMARY_KEY);\n    if (existing) await kv.put(VAULT_BACKUP_KEY, existing);\n    const savedAt = new Date().toISOString();\n    await kv.put(VAULT_PRIMARY_KEY, JSON.stringify({ ...parsed, serverSavedAt: savedAt }));\n    return jsonResponse({ ok: true, savedAt, hadPreviousBackup: Boolean(existing) }, 200, corsHeaders);\n  }\n\n  if (request.method === "DELETE") {\n    await kv.delete(VAULT_PRIMARY_KEY);\n    if (reqUrl.searchParams.get("all") === "1") await kv.delete(VAULT_BACKUP_KEY);\n    return jsonResponse({ ok: true, deleted: true }, 200, corsHeaders);\n  }\n\n  return jsonResponse({ ok: false, error: "Método HTTP no soportado." }, 405, corsHeaders);\n}\n\nexport default {\n  async fetch(request, env) {\n    const corsHeaders = buildCorsHeaders(request, env);\n    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });\n\n    if (env && env.ALLOWED_ORIGIN && String(env.ALLOWED_ORIGIN).trim() !== "*") {\n      const origin = request.headers.get("Origin");\n      if (origin && origin !== String(env.ALLOWED_ORIGIN).trim()) {\n        return jsonResponse({ ok: false, error: "Origen bloqueado por ALLOWED_ORIGIN" }, 403, corsHeaders);\n      }\n    }\n\n    const reqUrl = new URL(request.url);\n    if (reqUrl.searchParams.get("ping") === "1") {\n      const kv = getVaultKv(env);\n      return jsonResponse(\n        {\n          ok: true,\n          service: "fun-party-worker-vault-v1.5",\n          bggProxyReady: true,\n          kvBound: Boolean(kv),\n          secretConfigured: Boolean(env && env.SYNC_SECRET && String(env.SYNC_SECRET).trim().length >= 6),\n          timestamp: new Date().toISOString(),\n        },\n        200,\n        corsHeaders,\n      );\n    }\n\n    if (reqUrl.searchParams.get("vault") === "1" || reqUrl.pathname.endsWith("/vault")) {\n      return handleEncryptedVault(request, reqUrl, env, corsHeaders);\n    }\n\n    const target = reqUrl.searchParams.get("url") || "";\n    if (!/^https?:\\/\\//i.test(target)) {\n      return jsonResponse({ ok: false, error: "Falta parámetro url válido." }, 400, corsHeaders);\n    }\n\n    let targetUrlObj;\n    try {\n      targetUrlObj = new URL(target);\n    } catch {\n      return jsonResponse({ ok: false, error: "URL inválida." }, 400, corsHeaders);\n    }\n    const hostname = targetUrlObj.hostname.toLowerCase();\n\n    if (request.method === "POST" && !ALLOWED_POST_AI_HOSTS.has(hostname)) {\n      return jsonResponse({ ok: false, error: "Host POST no autorizado." }, 403, corsHeaders);\n    }\n    if (/^(localhost|127\\.|10\\.|192\\.168\\.|172\\.(1[6-9]|2\\d|3[01])\\.|0\\.)/.test(hostname)) {\n      return jsonResponse({ ok: false, error: "Host local no permitido." }, 403, corsHeaders);\n    }\n\n    const isAi = ALLOWED_POST_AI_HOSTS.has(hostname);\n    const upstreamHeaders = new Headers();\n    const authHeader = request.headers.get("Authorization");\n    if (authHeader && isAi) upstreamHeaders.set("Authorization", authHeader);\n\n    const accept = request.headers.get("Accept");\n    upstreamHeaders.set("Accept", accept || "application/json, text/html, */*");\n    upstreamHeaders.set("Accept-Language", "es-ES,es;q=0.95,en;q=0.8");\n    upstreamHeaders.set("User-Agent", BROWSER_UA);\n\n    if (!isAi) {\n      const refOrigin = hostname.includes("geekdo.com") ? "https://boardgamegeek.com" : targetUrlObj.origin;\n      upstreamHeaders.set("Referer", refOrigin + "/");\n      if (hostname.includes("geekdo.com") || hostname.includes("boardgamegeek.com")) {\n        upstreamHeaders.set("Origin", "https://boardgamegeek.com");\n      }\n    }\n\n    const contentType = request.headers.get("Content-Type");\n    if (contentType && request.method === "POST") upstreamHeaders.set("Content-Type", contentType);\n\n    const forwardMethod = request.method === "POST" ? "POST" : "GET";\n    try {\n      const upstream = await fetch(target, {\n        method: forwardMethod,\n        headers: upstreamHeaders,\n        ...(forwardMethod === "POST" ? { body: await request.text() } : {}),\n        redirect: "follow",\n      });\n      const headers = new Headers(upstream.headers);\n      corsHeaders.forEach((v, k) => headers.set(k, v));\n      headers.set("Access-Control-Expose-Headers", "*");\n      headers.delete("Set-Cookie");\n      return new Response(upstream.body, { status: upstream.status, headers });\n    } catch (err) {\n      return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) }, 502, corsHeaders);\n    }\n  },\n};\n';

const PBKDF2_ITERATIONS = 250000;

const SYNC_KEYS = {
  TOKEN: 'funparty.cloud.token.v1',
  PASS: 'funparty.cloud.master_pass.v1',
  REMEMBER: 'funparty.cloud.remember_pass.v1',
  INC_APIS: 'funparty.cloud.include_apis.v1',
  AUTO_SYNC: 'funparty.cloud.auto_sync.v2',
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
  settingsUpdatedAt?: string;
  apis?: ReturnType<typeof exportAiVaultBundle>;
  appearance?: BrandAppearanceState;
  pdfs?: SyncedGamePdfItem[];
  deletedPdfIds?: Record<string, number>;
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

const SEED_BY_ID = new Map<string, GameDoc>(
  (seedGamesRaw as unknown as GameDoc[]).map((g) => [g.id, g]),
);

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
    // Desactivado por defecto en v4.6.1 para que nunca sincronice silenciosamente al abrir sin permiso expreso
    const autoSync = autoRaw === '1';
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
      autoSync: false,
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
    const auto = Boolean(input.autoSync);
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

// ------------------------------------------------------------ Fusión Inteligente Bidireccional (Smart Merge v2)
function docTs(doc: { updated_at?: string; finished_at?: string | null; created_at?: string } | undefined | null): number {
  if (!doc) return 0;
  const raw = doc.updated_at || doc.finished_at || doc.created_at;
  if (!raw) return 1;
  const t = Date.parse(raw);
  return Number.isNaN(t) ? 1 : t;
}

function normGameKey(name: string): string {
  return (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

/**
 * Detecta si un juego del catálogo sigue exactamente con los datos por defecto de fábrica (`seed-games.json`),
 * es decir, que el usuario NO ha personalizado en ese dispositivo sus carátulas, fotos, cartas ni PDF.
 * Esto evita que un móvil recién actualizado (donde una migración de arranque tocó el registro por defecto)
 * machaque las carátulas, portadas y cartas personalizadas que el usuario trabajó en el PC!
 */
function hasUserCustomizationsOverSeed(g: GameDoc): boolean {
  const seed = SEED_BY_ID.get(g.id);
  if (!seed) return true; // Juego creado/importado por el usuario

  if ((g.image_url ?? null) !== (seed.image_url ?? null)) return true;
  if (JSON.stringify(g.images ?? []) !== JSON.stringify(seed.images ?? [])) return true;
  if (Boolean(g.rules_pdf_url?.trim()) || Boolean(g.rules_pdfs?.length) || Boolean(g.rules_pdf_text?.trim()) || Boolean(g.local_pdf_name) || Boolean(g.local_pdf_names?.length)) return true;
  if (Boolean(g.deleted_card_ids?.length) || Boolean(g.deleted_images?.length) || Boolean(g.deleted_pdf_urls?.length)) return true;
  if (JSON.stringify(g.special_cards ?? []) !== JSON.stringify(seed.special_cards ?? [])) return true;
  if ((g.components_text || '') !== (seed.components_text || '')) return true;
  if ((g.custom_sections?.length ?? 0) > 0) return true;
  if (g.description !== seed.description || g.objective !== seed.objective) return true;
  if (JSON.stringify(g.rules ?? []) !== JSON.stringify(seed.rules ?? [])) return true;
  if (JSON.stringify(g.setup ?? []) !== JSON.stringify(seed.setup ?? [])) return true;
  if (g.hidden !== seed.hidden) return true;
  return false;
}

function mergeSpecialCardsSmart(newerCards?: SpecialCard[], olderCards?: SpecialCard[]): SpecialCard[] {
  const nList = Array.isArray(newerCards) ? newerCards : [];
  const oList = Array.isArray(olderCards) ? olderCards : [];
  if (!nList.length) return oList;
  if (!oList.length) return nList;

  const olderById = new Map(oList.map((c) => [c.id, c]));
  return nList.map((nc) => {
    if (nc.image) return nc;
    const prev = olderById.get(nc.id);
    if (prev?.image) return { ...nc, image: prev.image };
    return nc;
  });
}

function gameRichnessScore(g: GameDoc): number {
  let score = 0;
  const seed = SEED_BY_ID.get(g.id);
  const seedImgs = new Set(seed?.images ?? []);
  if (g.image_url && g.image_url !== seed?.image_url) score += g.image_url.startsWith('data:') ? 6 : 4;
  for (const im of g.images ?? []) {
    if (!seedImgs.has(im)) score += im.startsWith('data:') ? 4 : 2;
  }
  for (const sc of g.special_cards ?? []) {
    score += 1;
    if (sc.image) score += 3;
  }
  if (g.rules_pdf_url?.trim()) score += 3;
  if (g.rules_pdf_text?.trim()) score += 3;
  return score;
}

function mergeTwoGameDocs(l: GameDoc, r: GameDoc, lastSyncTs = 0): GameDoc {
  const lCustom = hasUserCustomizationsOverSeed(l);
  const rCustom = hasUserCustomizationsOverSeed(r);

  const lTs = docTs(l);
  const rTs = docTs(r);

  let newer: GameDoc;
  let older: GameDoc;
  let newerIsLocal = false;

  if (rCustom && !lCustom) {
    newer = r;
    older = l;
    newerIsLocal = false;
  } else if (lCustom && !rCustom) {
    newer = l;
    older = r;
    newerIsLocal = true;
  } else if (Math.abs(rTs - lTs) < 1500) {
    const rRich = gameRichnessScore(r) >= gameRichnessScore(l);
    newer = rRich ? r : l;
    older = rRich ? l : r;
    newerIsLocal = !rRich;
  } else {
    newer = rTs > lTs ? r : l;
    older = rTs > lTs ? l : r;
    newerIsLocal = lTs > rTs;
  }

  const olderTs = newerIsLocal ? rTs : lTs;
  // ¿Fue `older` editado también de forma independiente después de la última sincronización de este dispositivo?
  // Si `olderTs <= lastSyncTs + 2000`, `older` es simplemente el estado antiguo previo a los cambios de `newer`,
  // por lo que NO debemos reinyectar elementos viejos de `older` que `newer` haya decidido quitar.
  const olderEditedConcurrently = lastSyncTs > 0 ? olderTs > lastSyncTs + 2000 : false;

  const seed = SEED_BY_ID.get(newer.id);
  const seedCardIds = new Set((seed?.special_cards ?? []).map((c) => c.id));
  const seedImgFps = new Set((seed?.images ?? []).map(imageSyncFingerprint));

  // 1) Tumbas (tombstones) de cartas especiales borradas
  const newerCards = Array.isArray(newer.special_cards) ? newer.special_cards : [];
  const newerCardIds = new Set(newerCards.map((c) => c.id));
  const mergedDeletedCardIds = new Set([
    ...(l.deleted_card_ids ?? []),
    ...(r.deleted_card_ids ?? []),
  ]);
  // Si la versión más reciente volvió a añadir explícitamente ese ID, limpiamos su tumba
  for (const activeId of newerCardIds) mergedDeletedCardIds.delete(activeId);

  const baseCards = mergeSpecialCardsSmart(newerCards, older.special_cards).filter(
    (c) => !mergedDeletedCardIds.has(c.id),
  );
  const baseCardIds = new Set(baseCards.map((c) => c.id));
  // Solo conservamos cartas extra de `older` si hubo edición concurrente en ambos dispositivos, no fueron borradas y no son cartas de fábrica ya quitadas
  const extraOlderCards = olderEditedConcurrently
    ? (older.special_cards ?? []).filter(
        (c) => !baseCardIds.has(c.id) && !mergedDeletedCardIds.has(c.id) && !seedCardIds.has(c.id),
      )
    : [];

  // 2) Tumbas (tombstones) de imágenes borradas
  const newerImgs = Array.isArray(newer.images) ? newer.images : [];
  const newerImgFps = new Set(newerImgs.map(imageSyncFingerprint));
  const mergedDeletedImages = new Set([
    ...(l.deleted_images ?? []),
    ...(r.deleted_images ?? []),
  ]);
  for (const fp of newerImgFps) if (fp) mergedDeletedImages.delete(fp);

  const cleanNewerImgs = newerImgs.filter((u) => !mergedDeletedImages.has(imageSyncFingerprint(u)));
  const cleanNewerFps = new Set(cleanNewerImgs.map(imageSyncFingerprint));
  const extraOlderImgs = olderEditedConcurrently
    ? (older.images ?? []).filter((u) => {
        const fp = imageSyncFingerprint(u);
        return Boolean(fp) && !cleanNewerFps.has(fp) && !mergedDeletedImages.has(fp) && !seedImgFps.has(fp);
      })
    : [];
  const authoritativeImages = [...cleanNewerImgs, ...extraOlderImgs];

  let authoritativeCover =
    newer.image_url !== undefined ? newer.image_url : (older.image_url ?? authoritativeImages[0] ?? null);
  if (authoritativeCover && mergedDeletedImages.has(imageSyncFingerprint(authoritativeCover))) {
    authoritativeCover = authoritativeImages[0] ?? null;
  }

  // 3) Tumbas (tombstones) de enlaces PDF borrados
  const newerPdfUrls = new Set((newer.rules_pdfs ?? []).map((p) => p.url));
  if (newer.rules_pdf_url?.trim()) newerPdfUrls.add(newer.rules_pdf_url.trim());
  const mergedDeletedPdfUrls = new Set([
    ...(l.deleted_pdf_urls ?? []),
    ...(r.deleted_pdf_urls ?? []),
  ]);
  for (const u of newerPdfUrls) mergedDeletedPdfUrls.delete(u);

  const combinedRulesPdfs = Array.from(
    new Map(
      [
        ...(olderEditedConcurrently ? (older.rules_pdfs ?? []) : []),
        ...(newer.rules_pdfs ?? []),
      ]
        .filter((item) => item?.url && !mergedDeletedPdfUrls.has(item.url))
        .map((item) => [item.url, item]),
    ).values(),
  );

  const candidatePrimaryPdfUrl = newer.rules_pdf_url || (olderEditedConcurrently ? older.rules_pdf_url : '') || combinedRulesPdfs[0]?.url || '';
  const cleanPrimaryPdfUrl = mergedDeletedPdfUrls.has(candidatePrimaryPdfUrl)
    ? (combinedRulesPdfs[0]?.url ?? '')
    : candidatePrimaryPdfUrl;

  return {
    ...older,
    ...newer,
    images: authoritativeImages,
    image_url: authoritativeCover,
    components_text: newer.components_text || older.components_text || '',
    custom_sections: newer.custom_sections ?? older.custom_sections ?? [],
    special_cards: [...baseCards, ...extraOlderCards],
    deleted_card_ids: [...mergedDeletedCardIds].slice(-150),
    deleted_images: [...mergedDeletedImages].slice(-120),
    deleted_pdf_urls: [...mergedDeletedPdfUrls].slice(-80),
    rules_pdf_url: cleanPrimaryPdfUrl,
    rules_pdfs: combinedRulesPdfs,
    rules_pdf_text: newer.rules_pdf_text ?? (olderEditedConcurrently ? older.rules_pdf_text : '') ?? '',
    local_pdf_names: newer.local_pdf_names ?? (olderEditedConcurrently ? older.local_pdf_names : []) ?? [],
    local_pdf_name: newer.local_pdf_name !== undefined ? newer.local_pdf_name : (older.local_pdf_name ?? null),
    updated_at: new Date(Math.max(lTs, rTs)).toISOString(),
  };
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
  const newer = remT >= locT ? rem : loc;
  const older = remT >= locT ? loc : rem;

  const newerRoundIds = new Set(newer.rounds.map((r) => r.id));
  const extraOlderRounds: Round[] = older.rounds.filter((r) => !newerRoundIds.has(r.id));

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

export function smartMergeFunPartySnapshots(localSnap: VaultPayload, remoteSnap: VaultPayload, lastSyncTs = 0): {
  merged: VaultPayload;
  summary: { games: number; players: number; matches: number; pdfs: number };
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
        out.push(customMerge ? customMerge(l, r) : docTs(r) >= docTs(l) ? r : l);
      }
    }
    return out;
  };

  const rawGames = mergeCollection<GameDoc>(localSnap.games, remoteSnap.games, tombs.games, (l, r) => mergeTwoGameDocs(l, r, lastSyncTs));

  // Deduplicar posibles juegos personalizados creados por separado con el mismo nombre exacto en PC y en Móvil (ej. "JUNGO" con dos UUIDs distintos)
  const gamesByNorm = new Map<string, GameDoc>();
  const finalGames: GameDoc[] = [];
  for (const g of rawGames) {
    if (SEED_BY_ID.has(g.id)) {
      finalGames.push(g);
      continue;
    }
    const k = normGameKey(g.name);
    if (!k) {
      finalGames.push(g);
      continue;
    }
    const prev = gamesByNorm.get(k);
    if (!prev) {
      gamesByNorm.set(k, g);
    } else {
      const combined = mergeTwoGameDocs(prev, g, lastSyncTs);
      gamesByNorm.set(k, combined);
    }
  }
  finalGames.push(...gamesByNorm.values());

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

  const remExportTs = remoteSnap.exported_at ? Date.parse(remoteSnap.exported_at) || 0 : 0;
  const locExportTs = localSnap.exported_at ? Date.parse(localSnap.exported_at) || 0 : 0;
  const mergedSettings: Record<string, string | null> =
    remExportTs >= locExportTs
      ? { ...(localSnap.settings ?? {}), ...(remoteSnap.settings ?? {}) }
      : { ...(remoteSnap.settings ?? {}), ...(localSnap.settings ?? {}) };

  const mergedDeletedPdfs = mergeTombMaps(localSnap.deletedPdfIds, remoteSnap.deletedPdfIds);
  const pdfMap = new Map<string, SyncedGamePdfItem>();
  for (const p of [...(localSnap.pdfs ?? []), ...(remoteSnap.pdfs ?? [])]) {
    if (!p?.gameId || !p?.base64) continue;
    const key = p.id || `legacy-${p.gameId}`;
    const pTs = p.savedAt ? Date.parse(p.savedAt) || 0 : 0;
    if ((mergedDeletedPdfs[key] ?? 0) > pTs) continue;
    const prev = pdfMap.get(key);
    const prevTs = prev?.savedAt ? Date.parse(prev.savedAt) || 0 : 0;
    if (!prev || pTs >= prevTs) pdfMap.set(key, { ...p, id: key });
  }
  const mergedPdfs = [...pdfMap.values()];

  const locApp = localSnap.appearance;
  const remApp = remoteSnap.appearance;
  const locAppTs = locApp?.updatedAt ? Date.parse(locApp.updatedAt) || 0 : 0;
  const remAppTs = remApp?.updatedAt ? Date.parse(remApp.updatedAt) || 0 : 0;
  const mergedAppearance = remApp && remAppTs >= locAppTs ? remApp : (locApp ?? remApp);

  const mergedProviders = {
    ...(remoteSnap.apis?.providers ?? {}),
    ...(localSnap.apis?.providers ?? {}),
  };
  const mergedApis =
    localSnap.apis || remoteSnap.apis
      ? {
          preferred:
            remExportTs >= locExportTs && remoteSnap.apis?.preferred
              ? remoteSnap.apis.preferred
              : (localSnap.apis?.preferred ?? remoteSnap.apis?.preferred ?? 'auto'),
          providers: mergedProviders,
        }
      : undefined;

  return {
    merged: {
      schema: 'fun-party-vault-v1',
      app: 'fun-party',
      version: 2,
      exported_at: new Date().toISOString(),
      games: finalGames,
      players,
      matches,
      settings: mergedSettings,
      tombstones: tombs,
      apis: mergedApis,
      appearance: mergedAppearance,
      pdfs: mergedPdfs,
      deletedPdfIds: mergedDeletedPdfs,
    },
    summary: {
      games: finalGames.length,
      players: players.length,
      matches: matches.length,
      pdfs: mergedPdfs.length,
    },
  };
}

async function buildLocalVaultPayload(includeApis: boolean): Promise<VaultPayload> {
  const backup = getBackup();
  if (!backup) throw new Error('El almacenamiento IndexedDB no está disponible.');
  const snap = backup.export();
  const pdfs = await exportSyncablePdfsBundle();
  return {
    schema: 'fun-party-vault-v1',
    ...snap,
    appearance: exportAppearanceForSync(),
    pdfs,
    deletedPdfIds: getDeletedLocalPdfIds(),
    ...(includeApis ? { apis: exportAiVaultBundle() } : {}),
  };
}

async function applyVaultPayloadToLocal(payload: VaultPayload, includeApis: boolean, forceOverwrite = false) {
  const backup = getBackup();
  if (!backup) throw new Error('El almacenamiento IndexedDB no está disponible.');
  await backup.import(payload);
  if (payload.deletedPdfIds) {
    const mergedDel = mergeTombMaps(getDeletedLocalPdfIds(), payload.deletedPdfIds);
    setDeletedLocalPdfIds(mergedDel);
    for (const delId of Object.keys(mergedDel)) {
      await deleteLocalPdfById(delId, { recordTombstone: false });
    }
  }
  if (payload.pdfs?.length) {
    await importSyncablePdfsBundle(payload.pdfs, forceOverwrite);
  }
  if (payload.appearance) {
    importAppearanceFromSync(payload.appearance, forceOverwrite);
  }
  if (includeApis && payload.apis) {
    importAiVaultBundle(payload.apis, { overwriteExisting: forceOverwrite });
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

  let pingData: { ok?: boolean; service?: string; bggProxyReady?: boolean; kvBound?: boolean; secretConfigured?: boolean };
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
    cache: 'no-store' as RequestCache,
  });
  const vaultData = (await vaultResp.json()) as { ok?: boolean; empty?: boolean; error?: string; envelope?: EncryptedEnvelope };
  if (vaultResp.status === 401 || !vaultData.ok) {
    throw new Error(vaultData?.error || 'Cerradura 1 rechazada: SYNC_SECRET incorrecto.');
  }

  const proxyWarn = pingData.bggProxyReady
    ? ''
    : ' ⚠️ AVISO: Tu Worker tiene código antiguo v1.1; actualízalo con «Copiar código» para BGG.';

  if (vaultData.empty) {
    return `✅ Conexión y Cerradura 1 verificadas al 100 %. La bóveda FUNPARTY_KV está limpia y lista para sincronizar.${proxyWarn}`;
  }

  const savedDate = vaultData.envelope?.serverSavedAt
    ? new Date(vaultData.envelope.serverSavedAt).toLocaleString('es-ES')
    : 'reciente';
  const sizeKb = vaultData.envelope?.ct ? Math.round((vaultData.envelope.ct.length * 0.75) / 1024) : 0;
  return `✅ Bóveda FUNPARTY_KV conectada (${savedDate} · ~${sizeKb} KB cifrados).${proxyWarn}`;
}

export type SyncMode = 'merge' | 'push' | 'pull' | 'restore-prev';

async function putEncryptedWithSizeFallback(
  workerBaseUrl: string,
  syncToken: string,
  payload: VaultPayload,
  masterPass: string,
): Promise<void> {
  let encrypted = await encryptVaultPayload(payload, masterPass);
  let bodyJson = JSON.stringify(encrypted);

  if (bodyJson.length > 23_500_000 && payload.pdfs?.length) {
    logDiag('warn', 'sync', 'payload-trim-pdfs', 'Paquete supera 23.5 MB; enviando fichas, portadas y cartas sin binarios PDF pesados');
    encrypted = await encryptVaultPayload({ ...payload, pdfs: [] }, masterPass);
    bodyJson = JSON.stringify(encrypted);
  }

  const putResp = await fetch(`${workerBaseUrl}?vault=1`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Sync-Token': syncToken },
    body: bodyJson,
  });
  const putData = (await putResp.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!putResp.ok || !putData?.ok) {
    throw new Error(putData?.error || `Error HTTP ${putResp.status} subiendo la bóveda cifrada a Cloudflare KV.`);
  }
}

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
  const t0 = performance.now();

  try {
    const endpoint =
      mode === 'restore-prev' ? `${workerBaseUrl}?vault=1&backup=1` : `${workerBaseUrl}?vault=1`;

    if (mode === 'push') {
      const localSnap = await buildLocalVaultPayload(includeApis);
      await putEncryptedWithSizeFallback(workerBaseUrl, syncToken, localSnap, masterPass);
      localStorage.setItem(SYNC_KEYS.LAST_SYNC, new Date().toISOString());
      logDiag('info', 'sync', 'push:ok', `Subida forzada completada (${localSnap.games.length} juegos)`, undefined, performance.now() - t0);
      return `⬆️ Subida cifrada completada (${localSnap.games.length} juegos con portadas/cartas · ${localSnap.players.length} jugadores · ${localSnap.matches.length} partidas).`;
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

      const localSnap = await buildLocalVaultPayload(includeApis);
      await putEncryptedWithSizeFallback(workerBaseUrl, syncToken, localSnap, masterPass);
      localStorage.setItem(SYNC_KEYS.LAST_SYNC, new Date().toISOString());
      return `🔒 Primera bóveda cifrada creada (${localSnap.games.length} juegos · ${localSnap.players.length} jugadores · ${localSnap.matches.length} partidas).`;
    }

    const remoteSnap = await decryptVaultEnvelope(getData.envelope, masterPass);

    if (mode === 'pull' || mode === 'restore-prev') {
      const preSnap = await buildLocalVaultPayload(includeApis);
      await saveLocalPreSyncSnapshot(preSnap, mode === 'restore-prev' ? 'Antes de restaurar copia _prev' : 'Antes de descargar desde la nube');
      await applyVaultPayloadToLocal(remoteSnap, includeApis, true);
      await onRefreshQueries?.();
      localStorage.setItem(SYNC_KEYS.LAST_SYNC, new Date().toISOString());
      logDiag('info', 'sync', `${mode}:ok`, `Descarga completa aplicada (${remoteSnap.games.length} juegos)`, undefined, performance.now() - t0);
      return mode === 'restore-prev'
        ? `⏪ Copia previa restaurada (${remoteSnap.games.length} juegos · ${remoteSnap.players.length} jugadores · ${remoteSnap.matches.length} partidas).`
        : `⬇️ Todo descargado desde la nube (${remoteSnap.games.length} juegos con portadas/cartas · ${remoteSnap.players.length} jugadores · ${remoteSnap.matches.length} partidas).`;
    }

    // Modo 'merge': guardamos SIEMPRE copia de rescate local en este dispositivo antes de tocar nada
    const localSnap = await buildLocalVaultPayload(includeApis);
    await saveLocalPreSyncSnapshot(localSnap, 'Antes de sincronización (fusión)');
    const prevSyncTs = creds.lastSyncIso ? Date.parse(creds.lastSyncIso) || 0 : 0;
    const { merged, summary } = smartMergeFunPartySnapshots(localSnap, remoteSnap, prevSyncTs);

    await applyVaultPayloadToLocal(merged, includeApis, false);
    await onRefreshQueries?.();

    await putEncryptedWithSizeFallback(workerBaseUrl, syncToken, merged, masterPass);

    localStorage.setItem(SYNC_KEYS.LAST_SYNC, new Date().toISOString());
    logDiag(
      'info',
      'sync',
      'merge:ok',
      `Sincronización completa: ${summary.games} juegos, ${summary.players} jugadores, ${summary.matches} partidas, ${summary.pdfs} PDFs`,
      summary,
      performance.now() - t0,
    );
    return `☁️ Todo sincronizado (${summary.games} juegos con portadas/cartas · ${summary.players} jugadores · ${summary.matches} partidas${summary.pdfs ? ` · ${summary.pdfs} PDFs` : ''}).`;
  } catch (err) {
    logDiag('error', 'sync', `${mode}:error`, (err as Error).message);
    throw err;
  } finally {
    syncingNow = false;
    emitSyncState();
  }
}

// ------------------------------------------------------------ Ciclo de vida Auto-Sync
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
    const waitMs = elapsed < 12_000 ? 12_000 - elapsed : 3_000;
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
      // Con el nuevo merge anti-regresión + copia local previa en fun-party-safety, ninguna foto o carta local se pierde jamás
      await runEncryptedCloudSync('merge', undefined, onSyncedRefresh);
    } catch {
      // silencioso
    }
  };

  setTimeout(() => void tryPullMergeOnWake(15_000), 1200);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void tryPullMergeOnWake(30_000);
    }
  });
}


export { getLatestLocalPreSyncMeta, type LocalSafetyMeta };

/** Restaura instantáneamente el estado exacto que tenía este dispositivo justo antes de la última sincronización. */
export async function undoLastLocalSync(
  onRefreshQueries?: () => Promise<unknown> | void,
): Promise<string> {
  const saved = await loadLatestLocalPreSyncPayload<VaultPayload>();
  if (!saved) {
    throw new Error('Todavía no hay ninguna copia local previa a sincronización en este dispositivo.');
  }
  await applyVaultPayloadToLocal(saved.payload, true, true);
  await onRefreshQueries?.();
  emitSyncState();
  const when = new Date(saved.meta.savedAt).toLocaleString('es-ES');
  logDiag('info', 'sync', 'local-undo:ok', `Restaurada copia local previa (${when})`);
  return `🛟 Estado local restaurado al momento previo a sincronizar (${when} · ${saved.meta.gamesCount} juegos · ${saved.meta.playersCount} jugadores · ${saved.meta.matchesCount} partidas).`;
}
