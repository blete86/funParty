import { useEffect, useState } from 'react';

const VIEW_ONLY_STORAGE_KEY = 'funparty.view_only_mode.v1';
export const VIEW_ONLY_EVENT = 'funparty:view-only-mode';

export function isViewOnlyMode(): boolean {
  try {
    return globalThis.localStorage?.getItem(VIEW_ONLY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setViewOnlyMode(viewOnly: boolean): boolean {
  try {
    if (viewOnly) {
      globalThis.localStorage?.setItem(VIEW_ONLY_STORAGE_KEY, '1');
    } else {
      globalThis.localStorage?.removeItem(VIEW_ONLY_STORAGE_KEY);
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
