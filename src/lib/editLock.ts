import { useEffect, useState } from 'react';

const VIEW_ONLY_STORAGE_KEY = 'funparty.view_only_mode.v1';
const LAST_MODIFICATION_TS_KEY = 'funparty.last_edit_ts.v1';
const AUTO_LOCK_MINUTES_KEY = 'funparty.auto_view_only_minutes.v1';

/** 0 = desactivado (solo manual). Por defecto: 15 minutos. */
export const DEFAULT_AUTO_VIEW_ONLY_MINUTES = 15;

export const VIEW_ONLY_EVENT = 'funparty:view-only-mode';
export const AUTO_VIEW_ONLY_TRIGGERED_EVENT = 'funparty:auto-view-only-triggered';

function readRawViewOnlyFlag(): boolean {
  try {
    return globalThis.localStorage?.getItem(VIEW_ONLY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Devuelve los minutos configurados para pasar solo a Modo Visualización (0 = Nunca / solo manual). */
export function getAutoViewOnlyMinutes(): number {
  try {
    const raw = globalThis.localStorage?.getItem(AUTO_LOCK_MINUTES_KEY);
    if (raw === null || raw === '') return DEFAULT_AUTO_VIEW_ONLY_MINUTES;
    const n = Math.round(Number(raw));
    if (!Number.isFinite(n) || n < 0) return DEFAULT_AUTO_VIEW_ONLY_MINUTES;
    return Math.min(1440, n);
  } catch {
    return DEFAULT_AUTO_VIEW_ONLY_MINUTES;
  }
}

export function setAutoViewOnlyMinutes(minutes: number): number {
  const clean = !Number.isFinite(minutes) || minutes <= 0 ? 0 : Math.min(1440, Math.round(minutes));
  try {
    globalThis.localStorage?.setItem(AUTO_LOCK_MINUTES_KEY, String(clean));
    if (clean > 0) {
      globalThis.localStorage?.setItem(LAST_MODIFICATION_TS_KEY, String(Date.now()));
    }
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(VIEW_ONLY_EVENT));
  }
  return clean;
}

export function useAutoViewOnlyMinutes(): [number, (mins: number) => void] {
  const [mins, setMins] = useState<number>(() => getAutoViewOnlyMinutes());

  useEffect(() => {
    const sync = () => setMins(getAutoViewOnlyMinutes());
    window.addEventListener(VIEW_ONLY_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(VIEW_ONLY_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return [mins, (m: number) => setAutoViewOnlyMinutes(m)];
}

export function getLastModificationTimestamp(): number {
  try {
    const raw = globalThis.localStorage?.getItem(LAST_MODIFICATION_TS_KEY);
    const n = raw ? Number(raw) : NaN;
    if (Number.isFinite(n) && n > 0) return n;
    const now = Date.now();
    globalThis.localStorage?.setItem(LAST_MODIFICATION_TS_KEY, String(now));
    return now;
  } catch {
    return Date.now();
  }
}

/** Registra que se acaba de realizar una modificación en la app, reiniciando la cuenta atrás. */
export function touchLastEditModification(): void {
  try {
    globalThis.localStorage?.setItem(LAST_MODIFICATION_TS_KEY, String(Date.now()));
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(VIEW_ONLY_EVENT));
  }
}

/** Comprueba si ha expirado el tiempo configurado desde la última modificación y activa Modo Visualización. */
export function checkAndApplyAutoViewOnlyTimeout(silent = false): boolean {
  if (readRawViewOnlyFlag()) return true;
  const mins = getAutoViewOnlyMinutes();
  if (mins <= 0) return false; // 0 = bloqueo automático desactivado

  const timeoutMs = mins * 60 * 1000;
  const lastTs = getLastModificationTimestamp();
  if (Date.now() - lastTs >= timeoutMs) {
    try {
      globalThis.localStorage?.setItem(VIEW_ONLY_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(VIEW_ONLY_EVENT));
      if (!silent) {
        window.dispatchEvent(new Event(AUTO_VIEW_ONLY_TRIGGERED_EVENT));
      }
    }
    return true;
  }
  return false;
}

export function getRemainingEditMs(): number {
  if (readRawViewOnlyFlag()) return 0;
  const mins = getAutoViewOnlyMinutes();
  if (mins <= 0) return Infinity;
  const elapsed = Date.now() - getLastModificationTimestamp();
  return Math.max(0, mins * 60 * 1000 - elapsed);
}

export function isViewOnlyMode(): boolean {
  if (readRawViewOnlyFlag()) return true;
  return checkAndApplyAutoViewOnlyTimeout();
}

export function setViewOnlyMode(viewOnly: boolean): boolean {
  try {
    if (viewOnly) {
      globalThis.localStorage?.setItem(VIEW_ONLY_STORAGE_KEY, '1');
    } else {
      globalThis.localStorage?.removeItem(VIEW_ONLY_STORAGE_KEY);
      globalThis.localStorage?.setItem(LAST_MODIFICATION_TS_KEY, String(Date.now()));
    }
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(VIEW_ONLY_EVENT));
  }
  return viewOnly;
}

export function useViewOnlyMode(): [boolean, (next: boolean) => void] {
  const [viewOnly, setViewOnly] = useState<boolean>(() => isViewOnlyMode());

  useEffect(() => {
    const sync = () => setViewOnly(isViewOnlyMode());
    window.addEventListener(VIEW_ONLY_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(VIEW_ONLY_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return [viewOnly, setViewOnlyMode];
}

/** Devuelve los minutos restantes antes del bloqueo automático (o `null` si está en «Nunca»). */
export function useEditRemainingMinutes(): number | null {
  const [remMs, setRemMs] = useState<number>(() => getRemainingEditMs());

  useEffect(() => {
    const update = () => {
      checkAndApplyAutoViewOnlyTimeout();
      setRemMs(getRemainingEditMs());
    };
    update();
    const id = window.setInterval(update, 15_000);
    window.addEventListener(VIEW_ONLY_EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.clearInterval(id);
      window.removeEventListener(VIEW_ONLY_EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);

  if (!Number.isFinite(remMs)) return null;
  return Math.max(1, Math.ceil(remMs / 60_000));
}
