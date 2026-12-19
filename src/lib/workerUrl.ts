const WORKER_URL_KEY = 'funparty.worker.url.v1';
export const WORKER_URL_EVENT = 'funparty:worker-url';

export function getCleanWorkerBaseUrl(rawInput?: string | null): string {
  let raw = '';
  if (rawInput !== undefined && rawInput !== null) {
    raw = String(rawInput).trim();
  } else {
    try {
      raw = (globalThis.localStorage?.getItem(WORKER_URL_KEY) ?? '').trim();
    } catch {
      raw = '';
    }
  }
  if (!raw) return '';
  let clean = raw
    .replace(/\{url\}/gi, '')
    .replace(/[?&]url=$/i, '')
    .replace(/\?$/, '')
    .replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(clean)) {
    clean = `https://${clean}`;
  }
  try {
    const u = new URL(clean);
    u.searchParams.delete('url');
    u.searchParams.delete('ping');
    u.searchParams.delete('vault');
    return `${u.origin}${u.pathname}`.replace(/\/+$/, '');
  } catch {
    return clean;
  }
}

export function setStoredWorkerBaseUrl(rawUrl: string) {
  const clean = rawUrl.trim() ? getCleanWorkerBaseUrl(rawUrl) : '';
  try {
    if (clean) globalThis.localStorage?.setItem(WORKER_URL_KEY, clean);
    else globalThis.localStorage?.removeItem(WORKER_URL_KEY);
  } catch {
    // ignore
  }
  globalThis.dispatchEvent?.(new Event(WORKER_URL_EVENT));
}
