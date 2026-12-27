import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { Game, Match, MatchSettings } from './types';

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

/** Normaliza para comparar nombres sin tildes ni mayúsculas. */
export const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

type RuleInput = Pick<MatchSettings, 'mode' | 'win_condition' | 'end_type' | 'target_score' | 'rounds_count' | 'entry_label'> & {
  start: number;
};

/** Frase que resume cómo termina y quién gana (tal cual la redacta la app original). */
export function ruleText(s: RuleInput): string {
  if (s.mode === 'dice_matrix') return '6 rondas (1 por símbolo del dado). As = comodín. Gana quien sume MÁS puntos.';
  if (s.mode === 'trick_bid') {
    const endTxt =
      s.end_type === 'rounds'
        ? `Tras ${s.rounds_count ?? '?'} rondas`
        : s.end_type === 'manual'
          ? 'Fin manual'
          : `Fin cuando alguien llega a ${s.target_score ?? 8} ${s.entry_label}`;
    return `Apuesta bazas (0–7) vs ganadas (diferencia = +${s.entry_label}). ${endTxt}. Gana quien tenga MENOS ${s.entry_label}.`;
  }
  const who = `Gana quien tenga ${s.win_condition === 'high' ? 'MÁS' : 'MENOS'}.`;
  if (s.mode === 'countdown' || s.end_type === 'zero')
    return `Cada uno empieza con ${s.start} ${s.entry_label}. Fin cuando alguien llega a 0. ${who}`;
  if (s.end_type === 'rounds') return `Se juegan ${s.rounds_count ?? '?'} rondas. ${who}`;
  if (s.end_type === 'manual') return `Sin límite: termina cuando decidáis. ${who}`;
  return `Fin al llegar a ${s.target_score ?? '?'} ${s.entry_label}. ${who}`;
}

export const gameRule = (g: Game) =>
  ruleText({ ...g, end_type: g.mode === 'countdown' ? 'zero' : g.end_type, start: g.start_score_default });

export const matchRule = (m: Pick<Match, 'settings'>) => ruleText({ ...m.settings, start: m.settings.start_score });

/**
 * Botones rápidos (+N) del teclado. En la original se observaron:
 * objetivo 100 → +1 +5 +10 · objetivo 500 → +5 +10 +20 +50 · presupuesto 900 → +10 +50 +100 +200.
 */
export function quickSteps(s: MatchSettings): number[] {
  const scale = s.mode === 'countdown' ? s.start_score : s.end_type === 'target' ? s.target_score ?? 100 : 100;
  if (scale >= 800) return [10, 50, 100, 200];
  if (scale >= 300) return [5, 10, 20, 50];
  return [1, 5, 10];
}

/** "14 nov, 20:16" */
export function shortDate(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  const day = d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
  const time = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return `${day}, ${time}`;
}

/** "Alejandro", "Alejandro y Fran", "A, B y C" */
export function joinNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

/** Color con transparencia a partir de un hex (#RRGGBB). */
export function alpha(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ''));

/** Lee un archivo de imagen como data URL reducida (máx. 1024 px) para guardarla en la ficha. */
export function imageFileToDataUrl(file: File, max = 1024, quality = 0.86): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height, 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      // WebP conserva transparencia de PNGs (como logos sin fondo) pesando mucho menos que PNG; si el navegador no codifica WebP, respeta PNG o JPEG
      const isTransparentCandidate = /png|webp|gif|svg/i.test(file.type) || /\.(png|webp|gif|svg)$/i.test(file.name);
      const webp = canvas.toDataURL('image/webp', quality);
      if (webp.startsWith('data:image/webp')) {
        resolve(webp);
      } else if (isTransparentCandidate) {
        resolve(canvas.toDataURL('image/png'));
      } else {
        resolve(canvas.toDataURL('image/jpeg', quality));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer el archivo de imagen'));
    };
    img.src = url;
  });
}


const VIBRANT_FALLBACK_PALETTE = [
  '#10B981', // Esmeralda vibrante
  '#8B5CF6', // Violeta
  '#F43F5E', // Rubí
  '#F59E0B', // Ámbar
  '#06B6D4', // Cian
  '#EC4899', // Rosa
  '#3B82F6', // Azul eléctrico
  '#F97316', // Naranja
  '#84CC16', // Lima
  '#D946EF', // Fucsia
];

/**
 * Garantiza que el color principal de una ficha de juego sea SIEMPRE vivo y legible sobre fondos oscuros y claros.
 * Si una IA o importación puso negro/gris muy oscuro (ej. "#18181B" o "#000000") o blanco puro ("#FFFFFF"),
 * lo sustituye automáticamente por un acento vibrante determinista acorde al nombre del juego.
 */
export function ensureVibrantGameColor(hex: string | undefined | null, seedName = ''): string {
  const clean = String(hex ?? '').trim();
  const m = clean.match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (m) {
    const raw = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
    const r = parseInt(raw.slice(0, 2), 16) / 255;
    const g = parseInt(raw.slice(2, 4), 16) / 255;
    const b = parseInt(raw.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

    // Rechazar colores demasiado oscuros (l < 0.28, invisibles en tema oscuro como #18181B),
    // demasiado blancos (l > 0.84, rompen texto blanco del botón Jugar) o grises apagados (s < 0.22)
    if (l >= 0.28 && l <= 0.82 && s >= 0.22) {
      return `#${raw.toUpperCase()}`;
    }
  }

  let hash = 0;
  const key = seedName || 'funparty';
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return VIBRANT_FALLBACK_PALETTE[hash % VIBRANT_FALLBACK_PALETTE.length];
}
