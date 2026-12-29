import { touchLastEditModification } from './editLock';
import { useEffect, useState } from 'react';

export type LayoutMode = 'mobile' | 'tablet' | 'tv';

export interface DisplayPrefs {
  layoutMode: LayoutMode;
  wakeLockDefault: boolean;
  oledDimSeconds: number;
  soundEffectsEnabled: boolean;
  hapticsEnabled: boolean;
}

const STORAGE_KEY = 'funparty.display.prefs.v1';
export const DISPLAY_PREFS_EVENT = 'funparty:display-prefs';

export const DEFAULT_DISPLAY_PREFS: DisplayPrefs = {
  layoutMode: 'mobile',
  wakeLockDefault: true,
  oledDimSeconds: 45,
  soundEffectsEnabled: true,
  hapticsEnabled: true,
};

export const OLED_TIMEOUT_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'Sin pantalla negra (siempre visible)' },
  { value: 15, label: 'A los 15 segundos' },
  { value: 30, label: 'A los 30 segundos' },
  { value: 45, label: 'A los 45 segundos' },
  { value: 60, label: 'Al minuto (60 s)' },
  { value: 120, label: 'A los 2 minutos' },
  { value: 300, label: 'A los 5 minutos' },
];

export function loadDisplayPrefs(): DisplayPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DISPLAY_PREFS };
    const p = JSON.parse(raw) as Partial<DisplayPrefs>;
    const mode: LayoutMode = p.layoutMode === 'tablet' || p.layoutMode === 'tv' ? p.layoutMode : 'mobile';
    return {
      layoutMode: mode,
      wakeLockDefault: p.wakeLockDefault !== false,
      oledDimSeconds: typeof p.oledDimSeconds === 'number' && p.oledDimSeconds >= 0 ? p.oledDimSeconds : 45,
      soundEffectsEnabled: p.soundEffectsEnabled !== false,
      hapticsEnabled: p.hapticsEnabled !== false,
    };
  } catch {
    return { ...DEFAULT_DISPLAY_PREFS };
  }
}

export function saveDisplayPrefs(next: Partial<DisplayPrefs>): DisplayPrefs {
  touchLastEditModification();
  const merged: DisplayPrefs = { ...loadDisplayPrefs(), ...next };
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DISPLAY_PREFS_EVENT));
  }
  return merged;
}

export async function applyLayoutModeOrientation(mode: LayoutMode) {
  saveDisplayPrefs({ layoutMode: mode });
  if (typeof window === 'undefined') return;
  const scr = window.screen as Screen & {
    orientation?: ScreenOrientation & { lock?: (o: string) => Promise<void>; unlock?: () => void };
  };
  try {
    if (mode === 'tablet' || mode === 'tv') {
      if (document.fullscreenEnabled && !document.fullscreenElement && mode === 'tv') {
        await document.documentElement.requestFullscreen().catch(() => {});
      }
      await scr.orientation?.lock?.('landscape').catch(() => {});
    } else {
      scr.orientation?.unlock?.();
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
    }
  } catch {
    // fallback handled by portrait overlay prompt
  }
}

export function useDisplayPrefs(): DisplayPrefs {
  const [prefs, setPrefs] = useState<DisplayPrefs>(() => loadDisplayPrefs());
  useEffect(() => {
    const sync = () => setPrefs(loadDisplayPrefs());
    window.addEventListener(DISPLAY_PREFS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(DISPLAY_PREFS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return prefs;
}
