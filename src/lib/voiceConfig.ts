/**
 * Configuración editable de Comandos de Voz guardada en IndexedDB (`settings`),
 * de modo que también se sincroniza cifrada entre PC y Móvil con Cloudflare KV.
 *
 * Permite al usuario desde Ajustes › Voz:
 *  1) Añadir sus propios comandos / frases personalizadas sin tener que modificar código:
 *     - Comandos directos (ej. "reparte otra" → Siguiente jugador, "quién va último" → ¿Quién va perdiendo?, "cantar puntos" → Leer todas las puntuaciones...).
 *     - Plantillas dinámicas con comodines `{jugador}`, `{jugadores}`, `{puntos}` y `{juego}`
 *       (ej. "enchufa {puntos} a todos", "castiga a {jugadores} con {puntos}", "ponle {puntos} a {jugador}").
 *     - Atajos con puntuación fija (ej. "chupito para {jugador}" → anota -5 o +10 puntos automáticamente).
 *  2) Activar, desactivar o eliminar cualquier comando (tanto los personalizados como desactivar cualquiera de los integrados).
 *  3) Ajustar la respuesta hablada (activar/desactivar voz de respuesta y velocidad).
 */
import { api } from './api';
import { uuid } from '../core/uuid';

export const VOICE_SETTINGS_KEY = 'voice_config_v1';
export const VOICE_CONFIG_EVENT = 'funparty:voice-config';

export type BuiltinCommandId =
  | 'score'
  | 'score_all'
  | 'score_multi'
  | 'all_scores'
  | 'who'
  | 'losing'
  | 'create'
  | 'finish'
  | 'undo'
  | 'skip'
  | 'summary'
  | 'rules';

export type CustomVoiceAction =
  | 'who'
  | 'losing'
  | 'all_scores'
  | 'undo'
  | 'skip'
  | 'finish'
  | 'summary'
  | 'rules'
  | 'score_player'
  | 'score_multi'
  | 'score_all'
  | 'create_game';

export interface CustomVoiceRule {
  id: string;
  /** Frase o plantilla, p. ej. "castiga a {jugador} con {puntos}" o "quien va farolillo" */
  phrase: string;
  action: CustomVoiceAction;
  /** Puntos fijos opcionales cuando la frase no lleva `{puntos}` (p. ej. "punto para {jugador}" -> 1) */
  fixedPoints?: number | null;
  enabled: boolean;
  created_at: string;
}

export interface VoiceUserConfig {
  ttsEnabled: boolean;
  ttsRate: number;
  disabledBuiltins: BuiltinCommandId[];
  customRules: CustomVoiceRule[];
}

export const DEFAULT_VOICE_CONFIG: VoiceUserConfig = {
  ttsEnabled: true,
  ttsRate: 1.05,
  disabledBuiltins: [],
  customRules: [],
};

export interface BuiltinCommandDoc {
  id: BuiltinCommandId;
  title: string;
  syntax: string;
  examples: string[];
}

export const BUILTIN_VOICE_DOCS: BuiltinCommandDoc[] = [
  {
    id: 'score',
    title: 'Anotar puntuación a un jugador',
    syntax: '[<Juego>,] [apunta] <Jugador>, <Puntos> puntos',
    examples: [
      'Diego, 12 puntos',
      'Apunta a Mariló menos 3 puntos',
      'La Cuenta, Pablo, 100 puntos',
    ],
  },
  {
    id: 'score_multi',
    title: 'Anotar a varios jugadores a la vez',
    syntax: 'Apunta a <Jugador 1>, <Jugador 2> y <Jugador N> <Puntos> puntos',
    examples: [
      'Apunta al jugador Ana y al jugador Luis y al jugador Pablo 25 puntos',
      'Apunta a Mariló, Fran y Alejandro menos 5 puntos',
    ],
  },
  {
    id: 'score_all',
    title: 'Anotar lo mismo a todos los jugadores',
    syntax: 'Apunta <Puntos> puntos a todos los jugadores',
    examples: [
      'Apunta 10 puntos a todos los jugadores',
      'Suma menos 2 puntos a todos',
      'Apunta 0 puntos a todos los jugadores',
    ],
  },
  {
    id: 'all_scores',
    title: 'Decir la puntuación de todos',
    syntax: 'Dime la puntuación de todos los jugadores',
    examples: [
      'Dime la puntuación de todos los jugadores',
      'Cómo vamos todos (lee la clasificación completa en orden)',
    ],
  },
  {
    id: 'who',
    title: '¿Quién va ganando?',
    syntax: '¿Quién gana? · ¿Quién va ganando?',
    examples: ['¿Quién va ganando?', '¿Quién va primero?'],
  },
  {
    id: 'losing',
    title: '¿Quién va perdiendo?',
    syntax: '¿Quién va perdiendo? · ¿Quién va último?',
    examples: ['¿Quién va perdiendo?', '¿Quién pierde ahora mismo?'],
  },
  {
    id: 'create',
    title: 'Crear partida',
    syntax: 'Crea una partida de <Juego> [para N jugadores] [con los jugadores habituales]',
    examples: [
      'Créame una partida de Skyjo con los jugadores habituales',
      'Nueva partida de La Cuenta para 4 jugadores',
      'Vamos a jugar a UNO',
    ],
  },
  {
    id: 'undo',
    title: 'Deshacer última anotación',
    syntax: 'Deshacer',
    examples: ['Deshacer', 'Borra la última'],
  },
  {
    id: 'skip',
    title: 'Siguiente jugador / Pasar turno',
    syntax: 'Siguiente jugador · Pasar turno',
    examples: ['Siguiente jugador', 'Pasar el turno'],
  },
  {
    id: 'finish',
    title: 'Finalizar partida',
    syntax: 'Finalizar partida',
    examples: ['Finalizar partida', 'Terminar la partida'],
  },
  {
    id: 'summary',
    title: 'Abrir resumen de clasificación',
    syntax: 'Resumen · Clasificación',
    examples: ['Resumen', 'Marcador'],
  },
  {
    id: 'rules',
    title: 'Abrir normas del juego',
    syntax: 'Normas · Reglas',
    examples: ['Normas', 'Reglamento'],
  },
];

export const CUSTOM_ACTION_META: Record<
  CustomVoiceAction,
  { label: string; hint: string; needsPlayers?: 'one' | 'multi'; needsPoints?: boolean; needsGame?: boolean }
> = {
  score_player: {
    label: 'Anotar puntos a 1 jugador',
    hint: 'Usa {jugador} y {puntos} (o deja puntos fijos). Ej: "enchufa {puntos} a {jugador}"',
    needsPlayers: 'one',
    needsPoints: true,
  },
  score_multi: {
    label: 'Anotar puntos a varios jugadores',
    hint: 'Usa {jugadores} y {puntos}. Ej: "castiga a {jugadores} con {puntos}"',
    needsPlayers: 'multi',
    needsPoints: true,
  },
  score_all: {
    label: 'Anotar puntos a TODOS los jugadores',
    hint: 'Usa {puntos} (o puntos fijos). Ej: "ronda blanca de {puntos} para todos"',
    needsPoints: true,
  },
  all_scores: {
    label: 'Decir la puntuación de todos los jugadores',
    hint: 'Frase libre. Ej: "canta los puntos" o "dime como vamos"',
  },
  who: {
    label: 'Decir quién va ganando',
    hint: 'Frase libre. Ej: "quien es el lider"',
  },
  losing: {
    label: 'Decir quién va perdiendo',
    hint: 'Frase libre. Ej: "quien es el farolillo rojo"',
  },
  undo: {
    label: 'Deshacer última anotación',
    hint: 'Frase libre. Ej: "me he equivocado"',
  },
  skip: {
    label: 'Pasar turno / Siguiente jugador',
    hint: 'Frase libre. Ej: "pasa palabra"',
  },
  finish: {
    label: 'Terminar la partida actual',
    hint: 'Frase libre. Ej: "se acabo la partida"',
  },
  summary: {
    label: 'Abrir panel Resumen',
    hint: 'Frase libre. Ej: "enseñame la tabla"',
  },
  rules: {
    label: 'Abrir panel Normas',
    hint: 'Frase libre. Ej: "abre el manual"',
  },
  create_game: {
    label: 'Crear partida de un juego (habituales)',
    hint: 'Usa {juego}. Ej: "saca el {juego}"',
    needsGame: true,
  },
};

let memoryCache: VoiceUserConfig | null = null;

export function parseVoiceConfigRaw(raw: string | null | undefined): VoiceUserConfig {
  if (!raw) return { ...DEFAULT_VOICE_CONFIG };
  try {
    const p = JSON.parse(raw) as Partial<VoiceUserConfig>;
    return {
      ttsEnabled: p.ttsEnabled !== false,
      ttsRate: typeof p.ttsRate === 'number' && p.ttsRate >= 0.7 && p.ttsRate <= 1.5 ? p.ttsRate : 1.05,
      disabledBuiltins: Array.isArray(p.disabledBuiltins) ? p.disabledBuiltins : [],
      customRules: Array.isArray(p.customRules) ? p.customRules : [],
    };
  } catch {
    return { ...DEFAULT_VOICE_CONFIG };
  }
}

export async function loadVoiceConfig(): Promise<VoiceUserConfig> {
  try {
    const raw = await api.settings.get(VOICE_SETTINGS_KEY);
    memoryCache = parseVoiceConfigRaw(raw);
    return memoryCache;
  } catch {
    return memoryCache ?? { ...DEFAULT_VOICE_CONFIG };
  }
}

export async function saveVoiceConfig(next: VoiceUserConfig): Promise<VoiceUserConfig> {
  memoryCache = next;
  await api.settings.set(VOICE_SETTINGS_KEY, JSON.stringify(next));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(VOICE_CONFIG_EVENT));
  }
  return next;
}

export function createCustomVoiceRule(input: {
  phrase: string;
  action: CustomVoiceAction;
  fixedPoints?: number | null;
}): CustomVoiceRule {
  return {
    id: uuid(),
    phrase: input.phrase.trim(),
    action: input.action,
    fixedPoints: input.fixedPoints ?? null,
    enabled: true,
    created_at: new Date().toISOString(),
  };
}
