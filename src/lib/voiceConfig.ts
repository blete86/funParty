/**
 * Configuración editable de Comandos de Voz guardada en IndexedDB (`settings`),
 * sincronizada también cifrada entre PC y Móvil con Cloudflare KV.
 */
import { api } from './api';
import { uuid } from '../core/uuid';

export const VOICE_SETTINGS_KEY = 'voice_config_v1';
export const VOICE_CONFIG_EVENT = 'funparty:voice-config';

export type BuiltinCommandId =
  | 'score'
  | 'dice_score'
  | 'subtract'
  | 'score_all'
  | 'score_multi'
  | 'points_to_win'
  | 'all_scores'
  | 'player_score'
  | 'leader_gap'
  | 'round_info'
  | 'who'
  | 'losing'
  | 'create'
  | 'draw_starter'
  | 'open_timer'
  | 'rematch'
  | 'finish'
  | 'undo'
  | 'skip'
  | 'summary'
  | 'rules'
  | 'rule_question'
  | 'how_to_play'
  | 'cards_dealt'
  | 'read_rules'
  | 'card_effect';

export type CustomVoiceAction =
  | 'who'
  | 'open_timer'
  | 'draw_starter'
  | 'losing'
  | 'points_to_win'
  | 'leader_gap'
  | 'round_info'
  | 'all_scores'
  | 'player_score'
  | 'undo'
  | 'skip'
  | 'finish'
  | 'rematch'
  | 'summary'
  | 'rules'
  | 'score_player'
  | 'subtract_player'
  | 'score_multi'
  | 'subtract_multi'
  | 'score_all'
  | 'create_game';

export interface CustomVoiceRule {
  id: string;
  phrase: string;
  action: CustomVoiceAction;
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
    id: 'card_effect',
    title: '¿Qué hace una carta o componente especial? (lee uso rápido y ampliación/ejemplo)',
    syntax: '¿Qué hace la carta <Carta> [del juego <Juego>]? · ¿Para qué sirve <Carta> [en <Juego>]? · Léeme la carta <Carta>',
    examples: [
      '¿Qué hace la carta "Transplante Alienígena" del juego Virus Halloween?',
      '¿Para qué sirve la carta Ladrón de Órganos en Virus?',
      'Explícame la carta Comodín +4 de UNO',
      '¿Cómo funciona la carta Sirena del juego Skull King?',
      'Léeme la carta Clon (si estás dentro de la partida o ficha del juego)',
    ],
  },
  {
    id: 'how_to_play',
    title: '¿Cómo se juega a un juego? (resumen sencillo con IA)',
    syntax: '¿Cómo se juega a <Juego>?',
    examples: [
      '¿Cómo se juega a Jungo?',
      '¿Cómo se juega al Skyjo?',
      'Explícame cómo se juega a Skull King',
    ],
  },
  {
    id: 'cards_dealt',
    title: '¿Cuántas cartas o fichas se reparten?',
    syntax: '¿Cuántas cartas se reparten en [el juego] <Juego>?',
    examples: [
      '¿Cuántas cartas se reparten en el juego Jungo?',
      '¿Cuántas cartas se reparten en Trio?',
      '¿Cuántas cartas se dan en UNO?',
    ],
  },
  {
    id: 'read_rules',
    title: 'Leer en voz alta la ficha completa de reglas',
    syntax: 'Léeme las reglas de <Juego>',
    examples: [
      'Léeme las reglas de Virus',
      'Léeme las normas de Exploding Minions',
      'Lee las reglas de Cabo',
    ],
  },
  {
    id: 'rule_question',
    title: 'Consultar dudas del reglamento a la IA',
    syntax: 'Duda: <tu pregunta> · En [el juego] <Juego>, <tu pregunta>',
    examples: [
      'Duda: ¿qué pasa si robo y no quiero quedarme la carta?',
      'En el juego UNO, ¿puedo tirar un +4 si tengo el mismo color?',
      'En Skyjo: ¿qué ocurre si cierro la ronda pero no soy el que menos tiene?',
      'Duda en Skull King: ¿quién gana si salen Pirata, Sirena y Skull King a la vez?',
    ],
  },
  {
    id: 'dice_score',
    title: 'Anotar casilla en Dados (Negros, Rojos, J, Q, K, As)',
    syntax: '[Dados,] [apunta] <Jugador>, <Nº> <negros | rojos | jotas | damas | reyes | ases>',
    examples: [
      'Pablo, 4 damas',
      'Apunta 5 reyes a Ana',
      'Mariló, cero jotas',
      'Luis, 3 ases (o 3 puntos rojos)',
      'Borra las damas de Pablo',
    ],
  },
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
    id: 'subtract',
    title: 'Quitar / restar puntos a uno o varios jugadores o a todos',
    syntax: 'Quita <Puntos> puntos a <Jugador | Jugador 1 y Jugador 2 | todos>',
    examples: [
      'Quita 15 puntos a Pablo',
      'Quita 10 puntos a Ana y a Luis',
      'Resta 5 puntos a todos los jugadores',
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
    id: 'points_to_win',
    title: '¿Cuántos puntos faltan para ganar / cerrar?',
    syntax: '[<Juego>,] ¿Cuántos puntos faltan para ganar? [a <Jugador>]',
    examples: [
      '¿Cuántos puntos faltan para ganar?',
      '¿Cuánto le falta a Pablo para ganar?',
      'UNO, ¿cuántos puntos faltan para ganar?',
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
    id: 'player_score',
    title: 'Consultar puntos de un jugador concreto',
    syntax: '¿Cuántos puntos lleva <Jugador>?',
    examples: ['¿Cuántos puntos tiene Mariló?', '¿Cuánto lleva Pablo?'],
  },
  {
    id: 'leader_gap',
    title: 'Ventaja del líder / diferencia de puntos',
    syntax: '¿De cuánto gana el primero? · ¿Qué diferencia hay?',
    examples: ['¿Por cuántos puntos gana el líder?', '¿Qué ventaja lleva el primero?'],
  },
  {
    id: 'round_info',
    title: '¿A quién le toca y por qué ronda vamos?',
    syntax: '¿A quién le toca? · ¿En qué ronda vamos?',
    examples: ['¿A quién le toca?', '¿Por qué ronda vamos?'],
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
    id: 'draw_starter',
    title: 'Sortear quién empieza la partida',
    syntax: 'Sortea quién empieza · ¿Quién sale primero?',
    examples: ['Sortea quién empieza', 'Elige al azar quién empieza'],
  },
  {
    id: 'open_timer',
    title: 'Abrir el Temporizador de mesa',
    syntax: 'Abrir temporizador · Reloj de cuenta atrás',
    examples: ['Abre el temporizador', 'Pon el reloj'],
  },
  {
    id: 'rematch',
    title: 'Revancha rápida (mismos jugadores y juego)',
    syntax: 'Revancha · Otra partida igual',
    examples: ['Revancha', 'Echamos la revancha'],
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
    label: 'Sumar/anotar puntos a 1 jugador',
    hint: 'Usa {jugador} y {puntos} (o deja puntos fijos). Ej: "enchufa {puntos} a {jugador}"',
    needsPlayers: 'one',
    needsPoints: true,
  },
  subtract_player: {
    label: 'Quitar/restar puntos a 1 jugador',
    hint: 'Usa {jugador} y {puntos} (o puntos fijos). Ej: "multa de {puntos} a {jugador}"',
    needsPlayers: 'one',
    needsPoints: true,
  },
  score_multi: {
    label: 'Sumar/anotar puntos a varios jugadores',
    hint: 'Usa {jugadores} y {puntos}. Ej: "premia a {jugadores} con {puntos}"',
    needsPlayers: 'multi',
    needsPoints: true,
  },
  subtract_multi: {
    label: 'Quitar/restar puntos a varios jugadores',
    hint: 'Usa {jugadores} y {puntos}. Ej: "penaliza a {jugadores} con {puntos}"',
    needsPlayers: 'multi',
    needsPoints: true,
  },
  score_all: {
    label: 'Anotar puntos a TODOS los jugadores',
    hint: 'Usa {puntos} (o puntos fijos). Ej: "ronda de {puntos} para todos"',
    needsPoints: true,
  },
  points_to_win: {
    label: 'Decir cuántos puntos faltan para ganar',
    hint: 'Frase libre. Ej: "cuanto queda para acabar"',
  },
  player_score: {
    label: 'Decir cuántos puntos lleva 1 jugador',
    hint: 'Usa {jugador}. Ej: "como va {jugador}"',
    needsPlayers: 'one',
  },
  leader_gap: {
    label: 'Decir la ventaja del primero sobre el segundo',
    hint: 'Frase libre. Ej: "cuanta ventaja saca el lider"',
  },
  round_info: {
    label: 'Decir ronda actual y a quién le toca',
    hint: 'Frase libre. Ej: "quien tira ahora"',
  },
  all_scores: {
    label: 'Decir la puntuación de todos los jugadores',
    hint: 'Frase libre. Ej: "canta los puntos"',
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
  draw_starter: {
    label: 'Sortear al azar quién empieza la partida',
    hint: 'Frase libre. Ej: "echa a suertes quien sale"',
  },
  open_timer: {
    label: 'Abrir pantalla del Temporizador',
    hint: 'Frase libre. Ej: "pon la cuenta atras"',
  },
  rematch: {
    label: 'Iniciar revancha con los mismos jugadores',
    hint: 'Frase libre. Ej: "otra igual"',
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
