import { api } from './api';
import { isViewOnlyMode } from './editLock';

export type ArcadeGameId =
  | 'poker_dice'
  | 'yahtzee'
  | 'farkle'
  | 'martinetti'
  | 'flip7'
  | 'skyjo'
  | 'siete_media';

export interface ArcadeRulesSpec {
  objective: string;
  setup: string[];
  howToPlay: string[];
  scoring: string[];
}

export interface ArcadeUniqueCardSlot {
  key: string;
  label: string;
  group: string;
  defaultColor: string;
  badgeText: string;
}

export interface ArcadeGameMeta {
  id: ArcadeGameId;
  catalogGameId: string;
  title: string;
  subtitle: string;
  badge: string;
  playersLabel: string;
  color: string;
  secondaryColor: string;
  emoji: string;
  isCardGame?: boolean;
  defaultRules: ArcadeRulesSpec;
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
    defaultRules: {
      objective: 'Lograr la mayor puntuación total al cabo de 6 rondas (una por cada figura del dado de póker) sin repetir figura.',
      setup: [
        'Se juega con 5 dados de póker españoles: Negros (×1), Rojos (×2), J (×3), Q (×4), K (×5) y Punto Rojo / As (×6).',
        'Elige los jugadores humanos y/o rivales CPU. Cada jugador completará sus 6 casillas a lo largo de las 6 rondas.',
      ],
      howToPlay: [
        'En tu turno dispones de hasta 3 tiradas con los 5 dados (toca el tapete verde o el botón para lanzar).',
        'El Punto Rojo (As) es comodín universal para cualquier figura o puede jugarse como figura propia (×6).',
        'Regla de compromiso: si apartas un símbolo distinto al comodín (ej. J) y vuelves a tirar, quedas fijo a ese símbolo en esa ronda y ya no puedes cambiarlo por otro.',
        'Los símbolos que ya puntuaste en rondas anteriores aparecen marcados con 🔒 Usado para que los identifiques al instante.',
        'Si logras los 5 dados iguales antes de agotar tus tiradas, puedes acumular +5 («dados calientes») y volver a lanzar los 5 dados.',
      ],
      scoring: [
        'Negros = 1 pto/dado · Rojos = 2 pts/dado · J = 3 pts/dado · Q = 4 pts/dado · K = 5 pts/dado · Punto Rojo (As) = 6 pts/dado.',
        'Al terminar la 3ª tirada los dados permanecen visibles en mesa hasta que pulses «Continuar». Gana quien sume más puntos tras las 6 rondas.',
      ],
    },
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
    defaultRules: {
      objective: 'Conseguir la máxima puntuación rellenando las 11 categorías de combinaciones con 5 dados numéricos.',
      setup: [
        'Se utilizan 5 dados clásicos numerados del 1 al 6.',
        'La partida dura 11 rondas: en cada ronda cada jugador rellena exactamente 1 categoría libre.',
      ],
      howToPlay: [
        'Tienes hasta 3 tiradas por turno. Tras la 1ª y 2ª tirada puedes fijar los dados que te interesen y relanzar el resto.',
        'En cualquier momento tras tirar (o al agotar las 3 tiradas) toca una categoría disponible de la tabla derecha para anotar tus puntos.',
        'Si ninguna combinación encaja, debes tachar (anotar 0) en alguna categoría libre que prefieras sacrificar.',
      ],
      scoring: [
        'Unos a Seises: suma únicamente los dados de ese número. Si entre esas 6 filas alcanzas 63 o más puntos, ganas un Bono extra de +35 puntos.',
        'Trío (3 iguales) y Póker (4 iguales): suman el valor de los 5 dados.',
        'Full (3 iguales + pareja) = 25 pts · Escalera (5 consecutivos) = 35 pts · Generala (5 iguales) = 50 pts.',
      ],
    },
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
    defaultRules: {
      objective: 'Ser el primer jugador en alcanzar o superar la meta de puntos (5.000 por defecto) asegurando puntos en el banco sin hacer Farkle.',
      setup: [
        'Se juega con 6 dados numéricos del 1 al 6.',
        'Todos empiezan con 0 puntos en su marcador general.',
      ],
      howToPlay: [
        'Lanza los 6 dados. Después de cada lanzamiento debes apartar al menos 1 dado o combinación que puntúe.',
        'Una vez apartados, decides: «Plantarte» para guardar los puntos del turno en tu marcador seguro, o «Seguir tirando» los dados restantes para sumar más.',
        'Dados calientes: si logras que tus 6 dados puntúen, recuperas los 6 dados y puedes seguir tirando acumulando aún más.',
        '¡Cuidado! Si lanzas y ninguno de los dados recién tirados puntúa (ni 1, ni 5, ni trío), haces FARKLE y pierdes todos los puntos no guardados de ese turno.',
      ],
      scoring: [
        'Cada 1 suelto = 100 pts · Cada 5 suelto = 50 pts.',
        'Trío de 1s = 1.000 pts · Otros tríos (2, 3, 4, 5, 6) = número × 100 pts (ej. tres 4s = 400 pts).',
        '4 iguales = doble del trío · 5 iguales = ×4 del trío · Escalera 1-6 o 3 parejas en una tirada de 6 dados = 1.500 pts.',
      ],
    },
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
    defaultRules: {
      objective: 'Ser el primero en completar toda la escalera ascendente del 1 al 12 y descendente del 12 al 1.',
      setup: [
        'Se utilizan 3 dados numéricos del 1 al 6.',
        'Todos los jugadores comienzan buscando la primera casilla (el número 1).',
      ],
      howToPlay: [
        'En tu turno lanzas los 3 dados. Para avanzar tu casilla objetivo actual puedes usar el valor de 1 dado suelto, la suma de 2 dados o la suma de los 3 dados.',
        'En una misma tirada puedes tachar varios escalones seguidos si los dados permiten formar también los siguientes números.',
        '¡Racha continua! Siempre que avances al menos una casilla, conservas los dados y vuelves a tirar inmediatamente.',
        'Cuando una tirada no permite formar tu número objetivo actual, pasa el turno al siguiente jugador.',
      ],
      scoring: [
        'Gana automáticamente quien tache el último 1 de regreso (100 % del recorrido).',
      ],
    },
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
    isCardGame: true,
    defaultRules: {
      objective: 'Alcanzar la puntuación objetivo (200 puntos por defecto) levantando cartas de valor creciente sin repetir ningún número en tu fila.',
      setup: [
        'El mazo piramidal contiene un 0, un 1, dos 2, tres 3… hasta doce 12 (cuanto más alto es el número, más fácil es que salga repetido), más modificadores y acciones.',
        'Al inicio de cada ronda se reparte 1 carta boca arriba a cada jugador.',
      ],
      howToPlay: [
        'En tu turno eliges entre «Levantar carta» del mazo o «Plantarte» para asegurar los puntos que tienes delante.',
        'Si levantas un número que YA tienes en tu mesa, explotas y ganas 0 puntos en esa ronda (salvo que tengas un Escudo Segunda Oportunidad 🛡️, que descarta el duplicado y te salva).',
        'Si sale ❄️ Freeze (Congelar), planta inmediatamente a un rival activo (o a ti si quedas solo). Si sale ×3 (Flip Three), decides si quedártelo tú o pasárselo a otro jugador activo, y se van sacando las 3 cartas una a una pulsando el botón.',
        'Si logras reunir 7 números distintos sin explotar, haces ¡FLIP 7!, cierras la ronda en el acto y ganas +15 puntos extra.',
      ],
      scoring: [
        'Si te plantas sin explotar: suma tus cartas numéricas (multiplicadas por ×2 si tienes la carta ×2) + tus bonos fijos (+2 a +10) + bono Flip 7 (+15 si tienes 7 números únicos).',
      ],
    },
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
    isCardGame: true,
    defaultRules: {
      objective: 'Terminar con la MENOR suma de puntos posible en tu cuadrícula de 3×4 cartas.',
      setup: [
        'El mazo incluye cartas desde −2 hasta 12. Cada jugador recibe una matriz de 12 cartas (3 filas × 4 columnas) con 2 cartas destapadas al inicio.',
      ],
      howToPlay: [
        'En tu turno elige una de dos opciones: (A) Tomar la carta visible del Descarte y cambiarla por cualquier carta (tapada o destapada) de tu matriz.',
        '(B) Robar la carta superior oculta del Mazo: tras verla, puedes cambiarla por una de tu matriz O descartarla directamente y voltear 1 carta oculta de tu matriz.',
        'Regla de columna: si en cualquier momento las 3 cartas destapadas de una misma columna vertical tienen exactamente el mismo número, toda esa columna se elimina (0 puntos).',
        'Cuando un jugador destapa su última carta oculta, todos los demás juegan 1 último turno y se revelan todas las matrices.',
      ],
      scoring: [
        'Se suman los valores de las cartas que sigan en tu matriz. ¡Atención! Quien cerró destapando su última carta debe tener la suma MÁS BAJA estricta de la mesa; si alguien le empata o mejora, su suma positiva se duplica (×2).',
      ],
    },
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
    isCardGame: true,
    defaultRules: {
      objective: 'Sumar más puntos de campeonato a lo largo de las manos acercándote a 7 y media sin pasarte.',
      setup: [
        'Baraja española de 40 cartas (del 1 al 7 y Sota, Caballo y Rey de Oros, Copas, Espadas y Bastos).',
        'Cada jugador recibe 1 carta inicial al comenzar cada mano.',
      ],
      howToPlay: [
        'En tu turno puedes «Pedir carta» tantas veces como quieras o «Plantarte».',
        'Las cartas del 1 al 7 valen su número nominal (1 a 7 puntos); las figuras (Sota, Caballo y Rey) valen media (0,5 puntos).',
        'Si superas 7,5 puntos te pasas y no puntúas en esa mano.',
      ],
      scoring: [
        'Al cerrar cada mano: quien haya clavado 7½ exactas recibe +20 puntos (bono especial); la mejor mano válida sin llegar a 7½ recibe +12 puntos, y el resto de jugadores no pasados suman el valor entero de su mano.',
      ],
    },
  },
] as const;

/** Catálogo de cartas ÚNICAS personalizables por juego (sin duplicar copias idénticas del mazo). */
export const ARCADE_UNIQUE_CARDS: Record<'flip7' | 'skyjo' | 'siete_media', ArcadeUniqueCardSlot[]> = {
  flip7: [
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({
      key: `num-${n}`,
      label: `Carta Número ${n}`,
      group: 'Números (0 al 12)',
      defaultColor: [
        '#38bdf8', '#60a5fa', '#34d399', '#10b981', '#84cc16', '#eab308',
        '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#d946ef', '#8b5cf6', '#6366f1',
      ][n],
      badgeText: String(n),
    })),
    ...[2, 4, 6, 8, 10].map((b) => ({
      key: `plus-${b}`,
      label: `Bono +${b}`,
      group: 'Modificadores y Acciones',
      defaultColor: '#eab308',
      badgeText: `+${b}`,
    })),
    { key: 'mult2', label: 'Multiplicador ×2', group: 'Modificadores y Acciones', defaultColor: '#f97316', badgeText: '×2' },
    { key: 'shield', label: 'Second Chance (Escudo)', group: 'Modificadores y Acciones', defaultColor: '#10b981', badgeText: '🛡️' },
    { key: 'freeze', label: 'Freeze (Congelar)', group: 'Modificadores y Acciones', defaultColor: '#06b6d4', badgeText: '❄️' },
    { key: 'flip3', label: 'Flip Three (Levanta 3)', group: 'Modificadores y Acciones', defaultColor: '#ec4899', badgeText: '×3' },
  ],
  skyjo: [
    { key: 'back', label: 'Reverso de carta (Oculta / Mazo)', group: 'Reverso', defaultColor: '#475569', badgeText: '?' },
    ...[-2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((v) => ({
      key: `val-${v}`,
      label: `Carta ${v}`,
      group: 'Valores (−2 al 12)',
      defaultColor: v < 0 ? '#6366f1' : v === 0 ? '#0ea5e9' : v <= 4 ? '#10b981' : v <= 8 ? '#f59e0b' : '#ef4444',
      badgeText: String(v),
    })),
  ],
  siete_media: [
    { key: 'back', label: 'Reverso de Baraja Española', group: 'General', defaultColor: '#b45309', badgeText: '🎴' },
    ...(['Oros', 'Copas', 'Espadas', 'Bastos'] as const).flatMap((suit) => {
      const suitEmoji = suit === 'Oros' ? '🪙' : suit === 'Copas' ? '🏆' : suit === 'Espadas' ? '⚔️' : '🪵';
      const col = suit === 'Oros' ? '#eab308' : suit === 'Copas' ? '#ef4444' : suit === 'Espadas' ? '#3b82f6' : '#10b981';
      return (
        [
          [1, '1 (As)'],
          [2, '2'],
          [3, '3'],
          [4, '4'],
          [5, '5'],
          [6, '6'],
          [7, '7'],
          [10, '10 (Sota)'],
          [11, '11 (Caballo)'],
          [12, '12 (Rey)'],
        ] as const
      ).map(([rank, rName]) => ({
        key: `${suit}-${rank}`,
        label: `${rName} de ${suit}`,
        group: `${suitEmoji} ${suit}`,
        defaultColor: col,
        badgeText: `${rank}${suitEmoji}`,
      }));
    }),
  ],
};

// ---------------------------------------------------------------------------
// Configuración y Reglas Personalizables por Juego del Salón
// ---------------------------------------------------------------------------
export interface ArcadeGameConfig {
  // Reglas editables (si están definidas sobrescriben defaultRules)
  customRules?: ArcadeRulesSpec | null;
  // Opciones específicas por juego
  rollsPerTurn?: number; // poker_dice (2-3), yahtzee (2-3)
  allowHotDicePleno?: boolean; // poker_dice
  upperBonusThreshold?: number; // yahtzee (63)
  upperBonusPoints?: number; // yahtzee (35)
  targetScore?: number; // farkle (5000), flip7 (200), skyjo (100)
  roundTrip?: boolean; // martinetti (true = 1->12->1, false = 1->12)
  flip7Bonus?: number; // flip7 (15)
  includeActionCards?: boolean; // flip7 (true)
  doublePenaltyOnFailClose?: boolean; // skyjo (true)
  eliminateColumnsOf3?: boolean; // skyjo (true)
  totalHands?: number; // siete_media (5)
  exactBonusPoints?: number; // siete_media (20)
  winHandPoints?: number; // siete_media (12)
}

export const DEFAULT_ARCADE_CONFIGS: Record<ArcadeGameId, ArcadeGameConfig> = {
  poker_dice: { rollsPerTurn: 3, allowHotDicePleno: true },
  yahtzee: { rollsPerTurn: 3, upperBonusThreshold: 63, upperBonusPoints: 35 },
  farkle: { targetScore: 5000 },
  martinetti: { roundTrip: true },
  flip7: { targetScore: 200, flip7Bonus: 15, includeActionCards: true },
  skyjo: { doublePenaltyOnFailClose: true, eliminateColumnsOf3: true },
  siete_media: { totalHands: 5, exactBonusPoints: 20, winHandPoints: 12 },
};

const COVERS_STORAGE_KEY = 'funparty.arcade.covers.v1';
const CONFIGS_STORAGE_KEY = 'funparty.arcade.configs.v1';
const CARD_IMAGES_STORAGE_KEY = 'funparty.arcade.card_images.v1';
const SESSION_PREFIX = 'funparty.arcade.session.v1.';
export const ARCADE_STORE_EVENT = 'funparty:arcade-store';

function emitArcadeStoreChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(ARCADE_STORE_EVENT));
  }
}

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
  if (isViewOnlyMode()) throw new Error('Modo Visualización activo: desactívalo en Ajustes para editar.');
  const cur = loadArcadeCustomCovers();
  if (!imageUrlOrData) delete cur[gameId];
  else cur[gameId] = imageUrlOrData;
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
  emitArcadeStoreChanged();
}

export function loadAllArcadeConfigs(): Record<ArcadeGameId, ArcadeGameConfig> {
  const out = { ...DEFAULT_ARCADE_CONFIGS };
  try {
    const raw = localStorage.getItem(CONFIGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<ArcadeGameId, ArcadeGameConfig>>;
      for (const k of Object.keys(DEFAULT_ARCADE_CONFIGS) as ArcadeGameId[]) {
        if (parsed?.[k]) out[k] = { ...DEFAULT_ARCADE_CONFIGS[k], ...parsed[k] };
      }
    }
  } catch {
    // ignore
  }
  return out;
}

export function loadArcadeGameConfig(gameId: ArcadeGameId): ArcadeGameConfig {
  return loadAllArcadeConfigs()[gameId] ?? DEFAULT_ARCADE_CONFIGS[gameId];
}

export function getEffectiveArcadeRules(gameId: ArcadeGameId): ArcadeRulesSpec {
  const meta = ARCADE_GAMES.find((g) => g.id === gameId)!;
  const cfg = loadArcadeGameConfig(gameId);
  return cfg.customRules ?? meta.defaultRules;
}

export async function saveArcadeGameConfig(gameId: ArcadeGameId, patch: Partial<ArcadeGameConfig>): Promise<ArcadeGameConfig> {
  if (isViewOnlyMode()) throw new Error('Modo Visualización activo: desactívalo en Ajustes para editar.');
  const all = loadAllArcadeConfigs();
  const next: ArcadeGameConfig = { ...all[gameId], ...patch };
  all[gameId] = next;
  const json = JSON.stringify(all);
  try {
    localStorage.setItem(CONFIGS_STORAGE_KEY, json);
  } catch {
    // ignore
  }
  try {
    await api.settings.set(CONFIGS_STORAGE_KEY, json);
  } catch {
    // ignore
  }
  emitArcadeStoreChanged();
  return next;
}

export async function resetArcadeGameConfig(gameId: ArcadeGameId): Promise<ArcadeGameConfig> {
  if (isViewOnlyMode()) throw new Error('Modo Visualización activo: desactívalo en Ajustes para editar.');
  const all = loadAllArcadeConfigs();
  all[gameId] = { ...DEFAULT_ARCADE_CONFIGS[gameId], customRules: null };
  const json = JSON.stringify(all);
  try {
    localStorage.setItem(CONFIGS_STORAGE_KEY, json);
  } catch {
    // ignore
  }
  try {
    await api.settings.set(CONFIGS_STORAGE_KEY, json);
  } catch {
    // ignore
  }
  emitArcadeStoreChanged();
  return all[gameId];
}

/** Imágenes personalizadas de cartas únicas: `{ flip7: { "num-6": "data:image/..." }, skyjo: { ... } }` */
export type ArcadeCardImagesMap = Partial<Record<ArcadeGameId, Record<string, string>>>;

export function loadAllArcadeCardImages(): ArcadeCardImagesMap {
  try {
    const raw = localStorage.getItem(CARD_IMAGES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ArcadeCardImagesMap) : {};
  } catch {
    return {};
  }
}

export function loadGameCardImages(gameId: ArcadeGameId): Record<string, string> {
  return loadAllArcadeCardImages()[gameId] ?? {};
}

export async function saveGameCardImage(
  gameId: ArcadeGameId,
  cardKey: string,
  imageUrlOrData: string | null,
): Promise<Record<string, string>> {
  if (isViewOnlyMode()) throw new Error('Modo Visualización activo: desactívalo en Ajustes para editar.');
  const all = loadAllArcadeCardImages();
  const curGame = { ...(all[gameId] ?? {}) };
  if (!imageUrlOrData) delete curGame[cardKey];
  else curGame[cardKey] = imageUrlOrData;
  all[gameId] = curGame;
  const json = JSON.stringify(all);
  try {
    localStorage.setItem(CARD_IMAGES_STORAGE_KEY, json);
  } catch {
    // ignore
  }
  try {
    await api.settings.set(CARD_IMAGES_STORAGE_KEY, json);
  } catch {
    // ignore
  }
  emitArcadeStoreChanged();
  return curGame;
}

export async function hydrateArcadeCoversFromDb(): Promise<void> {
  try {
    for (const key of [COVERS_STORAGE_KEY, CONFIGS_STORAGE_KEY, CARD_IMAGES_STORAGE_KEY]) {
      const dbVal = await api.settings.get(key);
      if (dbVal && !localStorage.getItem(key)) {
        localStorage.setItem(key, dbVal);
      }
    }
    emitArcadeStoreChanged();
  } catch {
    // ignore
  }
}

export interface SavedArcadeSessionSummary {
  sessionId: string;
  gameId: ArcadeGameId;
  savedAt: string;
  label: string;
  playersText: string;
}

export interface SavedArcadeSessionEnvelope<T = unknown> {
  summary: SavedArcadeSessionSummary;
  state: T;
}

const MULTI_SESSIONS_KEY = 'funparty.arcade.sessions_multi.v2';
let v1SessionsMigrated = false;

export function createArcadeSessionId(gameId: ArcadeGameId): string {
  return `sess-${gameId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function readAllMultiSessionsRaw(): Record<string, SavedArcadeSessionEnvelope<unknown>> {
  const map: Record<string, SavedArcadeSessionEnvelope<unknown>> = {};
  try {
    const raw = localStorage.getItem(MULTI_SESSIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, SavedArcadeSessionEnvelope<unknown>>;
      if (parsed && typeof parsed === 'object') {
        Object.assign(map, parsed);
      }
    }
  } catch {
    // ignore
  }

  // Migrar cualquier partida en curso guardada con el formato v1 anterior para no perderla
  if (!v1SessionsMigrated) {
    v1SessionsMigrated = true;
    let dirty = false;
    try {
      for (const g of ARCADE_GAMES) {
        const legacyRaw = localStorage.getItem(SESSION_PREFIX + g.id);
        if (!legacyRaw) continue;
        const legacyParsed = JSON.parse(legacyRaw) as {
          summary?: { gameId: ArcadeGameId; savedAt?: string; label?: string; playersText?: string };
          state?: unknown;
        };
        if (legacyParsed?.state && legacyParsed?.summary) {
          const sid = `sess-${g.id}-migrated`;
          if (!map[sid]) {
            map[sid] = {
              summary: {
                sessionId: sid,
                gameId: g.id,
                savedAt: legacyParsed.summary.savedAt || new Date().toISOString(),
                label: legacyParsed.summary.label || 'Partida en curso',
                playersText: legacyParsed.summary.playersText || '',
              },
              state: legacyParsed.state,
            };
            dirty = true;
          }
        }
        localStorage.removeItem(SESSION_PREFIX + g.id);
      }
      if (dirty) {
        localStorage.setItem(MULTI_SESSIONS_KEY, JSON.stringify(map));
      }
    } catch {
      // ignore
    }
  }

  return map;
}

function writeAllMultiSessionsRaw(map: Record<string, SavedArcadeSessionEnvelope<unknown>>): void {
  try {
    localStorage.setItem(MULTI_SESSIONS_KEY, JSON.stringify(map));
  } catch {
    // ignore quota
  }
}

export function saveArcadeSession<T>(
  gameId: ArcadeGameId,
  label: string,
  playersText: string,
  state: T,
  sessionId?: string,
): string {
  const sid = sessionId || createArcadeSessionId(gameId);
  const all = readAllMultiSessionsRaw();
  all[sid] = {
    summary: {
      sessionId: sid,
      gameId,
      savedAt: new Date().toISOString(),
      label,
      playersText,
    },
    state,
  };
  writeAllMultiSessionsRaw(all);
  return sid;
}

export function listArcadeSessionsForGame(gameId: ArcadeGameId): SavedArcadeSessionSummary[] {
  const all = readAllMultiSessionsRaw();
  return Object.values(all)
    .filter((env) => env?.summary?.gameId === gameId)
    .map((env) => env.summary)
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export function loadArcadeSession<T>(
  gameId: ArcadeGameId,
  sessionId?: string | null,
): SavedArcadeSessionEnvelope<T> | null {
  const all = readAllMultiSessionsRaw();
  if (sessionId && all[sessionId] && all[sessionId].summary.gameId === gameId) {
    return all[sessionId] as SavedArcadeSessionEnvelope<T>;
  }
  const forGame = Object.values(all)
    .filter((env) => env?.summary?.gameId === gameId)
    .sort((a, b) => b.summary.savedAt.localeCompare(a.summary.savedAt));
  return (forGame[0] as SavedArcadeSessionEnvelope<T> | undefined) ?? null;
}

export function clearArcadeSession(gameId: ArcadeGameId, sessionId?: string | null): void {
  const all = readAllMultiSessionsRaw();
  if (sessionId) {
    delete all[sessionId];
  } else {
    for (const [k, v] of Object.entries(all)) {
      if (v?.summary?.gameId === gameId) delete all[k];
    }
  }
  writeAllMultiSessionsRaw(all);
  emitArcadeStoreChanged();
}

export function listAllActiveArcadeSessions(): SavedArcadeSessionSummary[] {
  const all = readAllMultiSessionsRaw();
  return Object.values(all)
    .filter((env) => Boolean(env?.summary?.gameId))
    .map((env) => env.summary)
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}
