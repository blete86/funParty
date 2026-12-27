import { api } from './api';

export type ArcadeGameId =
  | 'poker_dice'
  | 'yahtzee'
  | 'farkle'
  | 'martinetti'
  | 'flip7'
  | 'skyjo'
  | 'siete_media';

export interface ArcadeGameMeta {
  id: ArcadeGameId;
  catalogGameId: string; // ID en `games` para guardar estadísticas (o crear entrada ligera si no existe)
  title: string;
  subtitle: string;
  badge: string;
  playersLabel: string;
  color: string;
  secondaryColor: string;
  emoji: string;
}

export const ARCADE_GAMES: readonly ArcadeGameMeta[] = [
  {
    id: 'poker_dice',
    catalogGameId: 'cubilete',
    title: 'Dados de Póker',
    subtitle: 'Cubilete 3D de 6 rondas con Punto Rojo comodín, bloqueo de símbolo y plenos.',
    badge: 'Dados 3D',
    playersLabel: '1–8 Jug. / CPU',
    color: '#EF4444',
    secondaryColor: '#F59E0B',
    emoji: '🎲',
  },
  {
    id: 'yahtzee',
    catalogGameId: 'cubilete',
    title: 'Generala / Yahtzee',
    subtitle: '5 dados numéricos 3D: busca Full, Escalera, Póker y Generala en 11 categorías.',
    badge: 'Clásico 3D',
    playersLabel: '1–6 Jug. / CPU',
    color: '#3B82F6',
    secondaryColor: '#06B6D4',
    emoji: '🎯',
  },
  {
    id: 'farkle',
    catalogGameId: 'cubilete',
    title: 'Farkle · 5.000',
    subtitle: 'Tienta la suerte con 6 dados 3D: aparta 1s, 5s y tríos o arriésgalo todo.',
    badge: 'Riesgo 3D',
    playersLabel: '1–6 Jug. / CPU',
    color: '#F97316',
    secondaryColor: '#EAB308',
    emoji: '🔥',
  },
  {
    id: 'martinetti',
    catalogGameId: 'cubilete',
    title: 'Martinetti · Chicago',
    subtitle: 'Carrera de ida y vuelta del 1 al 12 con 3 dados 3D encadenando sumas y números.',
    badge: 'Carrera 3D',
    playersLabel: '1–6 Jug. / CPU',
    color: '#10B981',
    secondaryColor: '#14B8A6',
    emoji: '🏁',
  },
  {
    id: 'flip7',
    catalogGameId: 'flip7',
    title: 'Flip 7',
    subtitle: 'Levanta cartas sin repetir número, usa Escudos, ×2, Congelar y logra las 7 cartas.',
    badge: 'Cartas Reales',
    playersLabel: '1–8 Jug. / CPU',
    color: '#EC4899',
    secondaryColor: '#8B5CF6',
    emoji: '7️⃣',
  },
  {
    id: 'skyjo',
    catalogGameId: 'skyjo',
    title: 'Skyjo · Matriz 3×4',
    subtitle: 'Descubre y cambia cartas (−2 a 12), elimina columnas de 3 iguales y suma menos.',
    badge: 'Matriz Cartas',
    playersLabel: '1–4 Jug. / CPU',
    color: '#06B6D4',
    secondaryColor: '#3B82F6',
    emoji: '🌈',
  },
  {
    id: 'siete_media',
    catalogGameId: 'chinchon',
    title: 'Siete y Media Party',
    subtitle: 'Cartas españolas ilustradas: acércate a 7½ sin pasarte en 5 manos rápidas.',
    badge: 'Naipes',
    playersLabel: '1–6 Jug. / CPU',
    color: '#EAB308',
    secondaryColor: '#F43F5E',
    emoji: '👑',
  },
] as const;

const COVERS_STORAGE_KEY = 'funparty.arcade.covers.v1';
const SESSION_PREFIX = 'funparty.arcade.session.v1.';
export const ARCADE_STORE_EVENT = 'funparty:arcade-store';

export function loadArcadeCustomCovers(): Partial<Record<ArcadeGameId, string>> {
  try {
    const raw = localStorage.getItem(COVERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Partial<Record<ArcadeGameId, string>>) : {};
  } catch {
    return {};
  }
}

export async function saveArcadeCustomCover(gameId: ArcadeGameId, imageUrlOrData: string | null): Promise<void> {
  const cur = loadArcadeCustomCovers();
  if (!imageUrlOrData) {
    delete cur[gameId];
  } else {
    cur[gameId] = imageUrlOrData;
  }
  const json = JSON.stringify(cur);
  try {
    localStorage.setItem(COVERS_STORAGE_KEY, json);
  } catch {
    // ignore
  }
  try {
    await api.settings.set(COVERS_STORAGE_KEY, json);
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(ARCADE_STORE_EVENT));
  }
}

export async function hydrateArcadeCoversFromDb(): Promise<void> {
  try {
    const dbVal = await api.settings.get(COVERS_STORAGE_KEY);
    if (dbVal && !localStorage.getItem(COVERS_STORAGE_KEY)) {
      localStorage.setItem(COVERS_STORAGE_KEY, dbVal);
      window.dispatchEvent(new Event(ARCADE_STORE_EVENT));
    }
  } catch {
    // ignore
  }
}

export interface SavedArcadeSessionSummary {
  gameId: ArcadeGameId;
  savedAt: string;
  label: string; // ej. "Ronda 3 de 6 · Turno de Alejandro"
  playersText: string;
}

export interface SavedArcadeSessionEnvelope<T = unknown> {
  summary: SavedArcadeSessionSummary;
  state: T;
}

export function saveArcadeSession<T>(gameId: ArcadeGameId, label: string, playersText: string, state: T): void {
  try {
    const env: SavedArcadeSessionEnvelope<T> = {
      summary: {
        gameId,
        savedAt: new Date().toISOString(),
        label,
        playersText,
      },
      state,
    };
    localStorage.setItem(SESSION_PREFIX + gameId, JSON.stringify(env));
  } catch {
    // ignore quota
  }
}

export function loadArcadeSession<T>(gameId: ArcadeGameId): SavedArcadeSessionEnvelope<T> | null {
  try {
    const raw = localStorage.getItem(SESSION_PREFIX + gameId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedArcadeSessionEnvelope<T>;
    return parsed && parsed.state ? parsed : null;
  } catch {
    return null;
  }
}

export function clearArcadeSession(gameId: ArcadeGameId): void {
  try {
    localStorage.removeItem(SESSION_PREFIX + gameId);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(ARCADE_STORE_EVENT));
    }
  } catch {
    // ignore
  }
}

export function listAllActiveArcadeSessions(): SavedArcadeSessionSummary[] {
  const out: SavedArcadeSessionSummary[] = [];
  for (const g of ARCADE_GAMES) {
    const env = loadArcadeSession(g.id);
    if (env?.summary) out.push(env.summary);
  }
  out.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  return out;
}
