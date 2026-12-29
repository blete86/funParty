import { useEffect, useState } from 'react';

const VIEW_ONLY_STORAGE_KEY = 'funparty.view_only_mode.v1';
const LAST_MODIFICATION_TS_KEY = 'funparty.last_edit_ts.v1';

/** 15 minutos exactos sin modificaciones en la app -> pasa automáticamente a Modo Visualización. */
export const AUTO_VIEW_ONLY_TIMEOUT_MS = 15 * 60 * 1000;

export const VIEW_ONLY_EVENT = 'funparty:view-only-mode';
export const AUTO_VIEW_ONLY_TRIGGERED_EVENT = 'funparty:auto-view-only-triggered';

function readRawViewOnlyFlag(): boolean {
  try {
    return globalThis.localStorage?.getItem(VIEW_ONLY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function getLastModificationTimestamp(): number {
  try {
    const raw = globalThis.localStorage?.getItem(LAST_MODIFICATION_TS_KEY);
    const n = raw ? Number(raw) : NaN;
    if (Number.isFinite(n) && n > 0) return n;
    // Si aún no había marca guardada y está en modo edición, iniciamos la ventana de 15 min desde ahora
    const now = Date.now();
    globalThis.localStorage?.setItem(LAST_MODIFICATION_TS_KEY, String(now));
    return now;
  } catch {
    return Date.now();
  }
}

/** Registra que se acaba de realizar una modificación en la app, reiniciando la cuenta atrás de 15 minutos. */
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

/** Comprueba si han transcurrido >= 15 min desde la última modificación y activa Modo Visualización automáticamente. */
export function checkAndApplyAutoViewOnlyTimeout(silent = false): boolean {
  if (readRawViewOnlyFlag()) return true;
  const lastTs = getLastModificationTimestamp();
  if (Date.now() - lastTs >= AUTO_VIEW_ONLY_TIMEOUT_MS) {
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
  const elapsed = Date.now() - getLastModificationTimestamp();
  return Math.max(0, AUTO_VIEW_ONLY_TIMEOUT_MS - elapsed);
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
      // Al desbloquear manualmente a Modo Edición, damos un margen limpio de 15 minutos desde este instante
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

/** Devuelve los minutos restantes antes del bloqueo automático a Modo Visualización (actualizado en vivo). */
export function useEditRemainingMinutes(): number {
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

  return Math.max(1, Math.ceil(remMs / 60_000));
}
