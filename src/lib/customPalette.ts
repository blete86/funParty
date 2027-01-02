import { useEffect, useState } from 'react';
import { PLAYER_COLORS } from './constants';

const CUSTOM_PALETTE_KEY = 'funparty.custom_palette_colors.v1';
const CUSTOM_PALETTE_EVENT = 'funparty:custom-palette';
const MAX_SAVED_COLORS = 18;

export const QUICK_SECTION_COLORS = [
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#10B981',
  '#06B6D4',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
];

export function normalizeHexColor(raw: string | undefined | null): string | null {
  const s = (raw ?? '').trim().toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(s)) return s;
  return null;
}

export function loadSavedCustomColors(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(CUSTOM_PALETTE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    for (const item of parsed) {
      const hex = normalizeHexColor(typeof item === 'string' ? item : '');
      if (hex && !out.includes(hex)) out.push(hex);
    }
    return out.slice(0, MAX_SAVED_COLORS);
  } catch {
    return [];
  }
}

export function rememberCustomPaletteColor(rawHex: string | undefined | null, presetExclusions: string[] = []): string[] {
  const hex = normalizeHexColor(rawHex);
  const current = loadSavedCustomColors();
  if (!hex) return current;

  const excluded = new Set(presetExclusions.map((c) => c.toUpperCase()));
  if (excluded.has(hex)) return current;

  const next = [hex, ...current.filter((c) => c !== hex)].slice(0, MAX_SAVED_COLORS);
  try {
    globalThis.localStorage?.setItem(CUSTOM_PALETTE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(CUSTOM_PALETTE_EVENT));
  }
  return next;
}

export function rememberMultipleCustomColors(colors: (string | undefined | null)[], presetExclusions: string[] = []): void {
  const excluded = new Set([
    ...QUICK_SECTION_COLORS.map((c) => c.toUpperCase()),
    ...PLAYER_COLORS.map((c) => c.hex.toUpperCase()),
    ...presetExclusions.map((c) => c.toUpperCase()),
  ]);
  let list = loadSavedCustomColors();
  let changed = false;
  for (const raw of colors) {
    const hex = normalizeHexColor(raw);
    if (!hex || excluded.has(hex)) continue;
    if (!list.includes(hex)) {
      list = [hex, ...list];
      changed = true;
    }
  }
  if (changed) {
    const trimmed = list.slice(0, MAX_SAVED_COLORS);
    try {
      globalThis.localStorage?.setItem(CUSTOM_PALETTE_KEY, JSON.stringify(trimmed));
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(CUSTOM_PALETTE_EVENT));
    }
  }
}

export function useSavedCustomColors(): string[] {
  const [colors, setColors] = useState<string[]>(() => loadSavedCustomColors());

  useEffect(() => {
    const sync = () => setColors(loadSavedCustomColors());
    window.addEventListener(CUSTOM_PALETTE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CUSTOM_PALETTE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return colors;
}
