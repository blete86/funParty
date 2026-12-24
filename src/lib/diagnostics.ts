/**
 * Sistema de Telemetría y Logs de Diagnóstico Local (100 % en el dispositivo, sin enviar nada a terceros).
 * Captura:
 * - Cada petición de búsqueda de juegos e imágenes (URL objetivo, proxy utilizado, código HTTP, ms de latencia,
 *   Content-Type, primeros caracteres recibidos, si hubo bloqueo CORS o anti-bot Cloudflare, nº de imágenes extraídas).
 * - Fallos de carga de etiquetas `<img>` (URL rota o bloqueada por hotlink/CORS).
 * - Eventos de IA (proveedor, modelo, éxito/error) y de Sincronización en la nube (sin guardar jamás claves ni tokens secretos).
 * - Permite filtrar, copiar y exportar un archivo `.json` o `.txt` completo desde Ajustes › Logs.
 */
import { useEffect, useState } from 'react';
import { getCleanWorkerBaseUrl } from './workerUrl';

export type LogLevel = 'info' | 'warn' | 'error';
export type LogCategory = 'bgg' | 'images' | 'proxy' | 'img-render' | 'ai' | 'sync' | 'system';

export interface DiagnosticLogEntry {
  id: string;
  ts: string;
  level: LogLevel;
  category: LogCategory;
  action: string;
  message: string;
  durationMs?: number;
  details?: Record<string, unknown>;
}

const STORAGE_KEY = 'funparty.diag.logs.v1';
export const DIAG_LOG_EVENT = 'funparty:diag-logs';
const MAX_ENTRIES = 350;

let memoryLogs: DiagnosticLogEntry[] | null = null;

/** Oculta tokens o claves sensibles en URLs o textos antes de registrarlos en el log. */
export function redactSecrets(raw: unknown): string {
  const s = typeof raw === 'string' ? raw : JSON.stringify(raw ?? '');
  return s
    .replace(/([?&](?:key|_sync_token|api_key|token|_bearer)=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._\-]+/gi, '$1[REDACTED]')
    .replace(/(AIza|gsk_|nvapi-|sk-ant-|sk-)[A-Za-z0-9._\-]{8,}/g, '$1[REDACTED]');
}

function sanitizeDetails(details?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!details) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    if (/secret|password|apikey|api_key|token/i.test(k)) {
      clean[k] = v ? '[CONFIGURADO - OCULTO]' : '[VACÍO]';
    } else if (typeof v === 'string') {
      clean[k] = redactSecrets(v).slice(0, 1200);
    } else {
      try {
        clean[k] = JSON.parse(redactSecrets(JSON.stringify(v)));
      } catch {
        clean[k] = String(v);
      }
    }
  }
  return clean;
}

export function getDiagnosticLogs(): DiagnosticLogEntry[] {
  if (memoryLogs) return memoryLogs;
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memoryLogs = parsed;
        return memoryLogs;
      }
    }
  } catch {
    // ignore
  }
  memoryLogs = [];
  return memoryLogs;
}

function persistLogs(list: DiagnosticLogEntry[]) {
  memoryLogs = list.slice(-MAX_ENTRIES);
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(memoryLogs));
  } catch {
    // Si localStorage está lleno, recortamos a los últimos 120 eventos
    memoryLogs = list.slice(-120);
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(memoryLogs));
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DIAG_LOG_EVENT));
  }
}

export function logDiag(
  level: LogLevel,
  category: LogCategory,
  action: string,
  message: string,
  details?: Record<string, unknown>,
  durationMs?: number,
) {
  const entry: DiagnosticLogEntry = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    ts: new Date().toISOString(),
    level,
    category,
    action,
    message: redactSecrets(message),
    ...(durationMs !== undefined ? { durationMs: Math.round(durationMs) } : {}),
    ...(details ? { details: sanitizeDetails(details) } : {}),
  };
  const next = [...getDiagnosticLogs(), entry];
  persistLogs(next);
}

export function clearDiagnosticLogs() {
  memoryLogs = [];
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DIAG_LOG_EVENT));
  }
}

export function buildDiagnosticReportObject() {
  const workerBase = getCleanWorkerBaseUrl();
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const scr = typeof window !== 'undefined' ? window.screen : null;
  return {
    report_schema: 'fun-party-diagnostics-v1',
    app_version: '4.9.1',
    generated_at: new Date().toISOString(),
    environment: {
      url: typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : '',
      online: nav?.onLine ?? null,
      userAgent: nav?.userAgent ?? '',
      language: nav?.language ?? '',
      viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '',
      screen: scr ? `${scr.width}x${scr.height}` : '',
      standalone_pwa:
        typeof window !== 'undefined'
          ? window.matchMedia?.('(display-mode: standalone)')?.matches ?? false
          : false,
      worker_configured: Boolean(workerBase),
      worker_url: workerBase ? redactSecrets(workerBase) : '(no configurado)',
      service_worker_active: Boolean(nav && 'serviceWorker' in nav && nav.serviceWorker.controller),
    },
    summary: {
      total_entries: getDiagnosticLogs().length,
      errors: getDiagnosticLogs().filter((e) => e.level === 'error').length,
      warnings: getDiagnosticLogs().filter((e) => e.level === 'warn').length,
      by_category: getDiagnosticLogs().reduce<Record<string, number>>((acc, e) => {
        acc[e.category] = (acc[e.category] ?? 0) + 1;
        return acc;
      }, {}),
    },
    entries: getDiagnosticLogs(),
  };
}

export function buildDiagnosticReportText(): string {
  const rep = buildDiagnosticReportObject();
  const lines: string[] = [
    '==========================================================',
    `FUN PARTY — INFORME DE DIAGNÓSTICO Y LOGS (v${rep.app_version})`,
    `Generado: ${rep.generated_at}`,
    '==========================================================',
    `URL App:            ${rep.environment.url}`,
    `Online:             ${rep.environment.online}`,
    `Modo PWA instalada: ${rep.environment.standalone_pwa}`,
    `Service Worker:     ${rep.environment.service_worker_active}`,
    `Worker Cloudflare:  ${rep.environment.worker_url}`,
    `Pantalla/Viewport:  ${rep.environment.screen} / ${rep.environment.viewport}`,
    `Navegador (UA):     ${rep.environment.userAgent}`,
    `Resumen eventos:    ${rep.summary.total_entries} total (${rep.summary.errors} errores, ${rep.summary.warnings} avisos)`,
    '----------------------------------------------------------',
    '',
  ];

  for (const e of rep.entries) {
    const dur = e.durationMs !== undefined ? ` (${e.durationMs} ms)` : '';
    lines.push(`[${e.ts}] [${e.level.toUpperCase()}] [${e.category}] ${e.action}${dur}`);
    lines.push(`  Mensaje: ${e.message}`);
    if (e.details && Object.keys(e.details).length > 0) {
      lines.push(`  Detalles: ${JSON.stringify(e.details)}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function useDiagnosticLogs(): DiagnosticLogEntry[] {
  const [logs, setLogs] = useState<DiagnosticLogEntry[]>(() => getDiagnosticLogs());
  useEffect(() => {
    const sync = () => setLogs([...getDiagnosticLogs()]);
    window.addEventListener(DIAG_LOG_EVENT, sync);
    return () => window.removeEventListener(DIAG_LOG_EVENT, sync);
  }, []);
  return logs;
}

// Captura global de errores no controlados para que ningún fallo silencioso se escape del log
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason instanceof Error ? `${ev.reason.name}: ${ev.reason.message}` : String(ev.reason);
    logDiag('error', 'system', 'unhandledrejection', reason);
  });
}
