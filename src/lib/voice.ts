/**
 * Intérprete de comandos de voz y texto en español para Fun Party.
 *
 * Incluye:
 *  - Comandos personalizados creados por el usuario en Ajustes › Voz (con comodines `{jugador}`, `{jugadores}`, `{puntos}`, `{juego}` o frases directas).
 *  - Posibilidad de desactivar cualquier comando integrado.
 *  - Nuevos comandos integrados:
 *      1) `score_all`: "apunta X puntos a todos los jugadores"
 *      2) `score_multi`: "apunta al jugador X y al jugador Y, y al jugador T... Z puntos"
 *      3) `losing`: "¿quién va perdiendo?" / "¿quién va último?"
 *      4) `all_scores`: "dime la puntuación de todos los jugadores"
 */
import type { Game } from './types';
import { norm } from './utils';
import type { BuiltinCommandId, CustomVoiceRule, VoiceUserConfig } from './voiceConfig';

export type VoiceCommand =
  | { type: 'undo' }
  | { type: 'skip' }
  | { type: 'finish' }
  | { type: 'who' }
  | { type: 'losing' }
  | { type: 'all_scores' }
  | { type: 'summary' }
  | { type: 'rules' }
  | { type: 'create'; game: Game | null; gameText: string; count: number | null; favorites: boolean }
  | { type: 'score'; game: Game | null; playerText: string; value: number }
  | { type: 'score_all'; game: Game | null; value: number }
  | { type: 'score_multi'; game: Game | null; playerTexts: string[]; value: number }
  | { type: 'unknown'; text: string };

const UNITS: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18,
  diecinueve: 19, veinte: 20, veintiuno: 21, veintiun: 21, veintidos: 22, veintitres: 23, veinticuatro: 24,
  veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40,
  cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200,
  trescientos: 300, cuatrocientos: 400, quinientos: 500, seiscientos: 600, setecientos: 700, ochocientos: 800,
  novecientos: 900, mil: 1000,
};

/** Convierte "treinta y cinco", "menos doce", "ciento veinte" o "1.000" en número. */
export function parseNumberWords(text: string): number | null {
  const rawTrim = text.trim();
  const negWord = /^(menos|negativo)\b/i.test(norm(rawTrim));
  const digits = rawTrim.replace(/(\d)[.](\d{3})\b/g, '$1$2').match(/-?\d+(?:[.,]\d+)?/);
  if (digits) {
    const val = Number(digits[0].replace(',', '.'));
    return negWord && val > 0 ? -val : val;
  }
  const t = norm(rawTrim).replace(/^(menos|negativo)\s+/, '');
  let total = 0;
  let current = 0;
  let found = false;
  for (const w of t.split(' ')) {
    if (w === 'y') continue;
    const v = UNITS[w];
    if (v === undefined) {
      if (found) break;
      continue;
    }
    found = true;
    if (v === 1000) {
      current = (current || 1) * 1000;
      total += current;
      current = 0;
    } else current += v;
  }
  if (!found) return null;
  const res = total + current;
  return negWord ? -res : res;
}

const NUMBER_WORD = Object.keys(UNITS).join('|');
const NUM_CORE_SOURCE = `(?:\d+(?:[.,]\d+)?|(?:\b(?:${NUMBER_WORD})\b(?:\s+y)?\s*)+)`;
const SIGNED_NUM_RE = new RegExp(
  `(?:(-)\s*|(menos\s+|negativo\s+))?(${NUM_CORE_SOURCE})`,
);
const UNIT_RE = /\b(puntos?|pts|euros?|€|victorias?|fichas?|manos?|pilis?|cabezas?)\b/g;

/** Limpia prefijos como "al jugador X", "a la jugadora Y", "para Z", "asl jugador T" (tolerando erratas de voz). */
function cleanPlayerChunk(chunk: string): string {
  return chunk
    .replace(UNIT_RE, ' ')
    .replace(
      /\b(apunta(?:r|le|les|me)?|anota(?:r|le|les|me)?|pon(?:er|le|les)?|suma(?:r|le|les)?|resta(?:r|le|les)?|quita(?:r|le|les)?|da(?:r|le|les)?|para|con|de|del|a|al|asl|el|la|los|las|jugador(?:a|es|as)?)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

/** Divide una lista hablada/escrita de varios jugadores: "al jugador Ana y al jugador Luis, y asl jugador T" -> ["ana", "luis", "t"] */
export function splitPlayerList(rawSegment: string): string[] {
  // Normalizamos separadores: comas, " y ", " e ", " tambiena "
  const parts = rawSegment
    .split(/(?:,|\s+y\s+|\s+e\s+|\s+tambien\s+)/i)
    .map((p) => cleanPlayerChunk(norm(p)))
    .filter(Boolean);
  return Array.from(new Set(parts));
}

/** Busca el juego cuyo nombre o alias aparece en el texto (el más largo gana). */
export function findGame(text: string, games: Game[]): { game: Game; matched: string } | null {
  const t = ` ${norm(text)} `;
  let best: { game: Game; matched: string } | null = null;
  for (const g of games) {
    for (const cand of [g.name, ...(g.aliases ?? [])]) {
      const c = norm(cand);
      if (!c) continue;
      if (t.includes(` ${c} `) && (!best || c.length > best.matched.length)) best = { game: g, matched: c };
    }
  }
  return best;
}

/** Extrae el número con signo de una cadena raw/normalizada (conservando el signo '-' si venía con dígitos). */
function extractSignedNumber(rawInput: string): { value: number; before: string; after: string } | null {
  // Normalizamos letras y tildes pero preservamos el guion '-' delante de dígitos y comas/separadores para listas
  const soft = rawInput
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/(\d)[.](\d{3})\b/g, '$1$2');

  // Preferir el número que va seguido de la unidad ("puntos", "euros"...) o, si no hay unidad, el último número de la frase
  // (para que nombres como "Jugador 1" o juegos como "Flip 7" no roben el número de puntos).
  const globalRe = new RegExp(
    `(?:(-)\s*|\b(menos|negativo)\s+)?(${NUM_CORE_SOURCE})(?:\s*(puntos?|pts|euros?|€|victorias?|fichas?|manos?|pilis?|cabezas?)\b)?`,
    'gi',
  );

  const matches = [...soft.matchAll(globalRe)].filter((m) => {
    const numTxt = (m[3] ?? '').trim();
    if (!numTxt) return false;
    // Evitar capturar el número que forma parte del nombre de un juego conocido como "flip 7" o "7 wonders" cuando hay otro número
    return parseNumberWords(numTxt) !== null;
  });

  if (!matches.length) return null;

  // Priorizar el que tenga unidad explícita ("puntos"); si varios o ninguno, elegir el último (en español los puntos suelen ir al final o tras el verbo)
  const withUnit = matches.filter((m) => Boolean(m[4]));
  const chosen = withUnit.length ? withUnit[withUnit.length - 1] : matches[matches.length - 1];

  const baseVal = parseNumberWords(chosen[3]);
  if (baseVal === null) return null;

  const isNeg = Boolean(chosen[1]) || Boolean(chosen[2]);
  const start = chosen.index ?? 0;
  const end = start + chosen[0].length;
  const before = soft.slice(0, start);
  const after = soft.slice(end);
  const restaVerb = /\b(resta(?:r|le|les)?|quita(?:r|le|les)?)\b/.test(before);

  const finalValue = isNeg || restaVerb ? -Math.abs(baseVal) : baseVal;
  return { value: finalValue, before, after };
}

// ------------------------------------------------------------ Motor de Reglas Personalizadas del Usuario
function matchCustomRule(
  rawInput: string,
  rule: CustomVoiceRule,
  games: Game[],
): VoiceCommand | null {
  if (!rule.enabled || !rule.phrase.trim()) return null;

  // Preparamos expresión regular a partir de la frase del usuario con comodines {jugador}, {jugadores}, {puntos}, {juego}
  const rawTemplate = rule.phrase
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  const tokenOrder: ('jugador' | 'jugadores' | 'puntos' | 'juego')[] = [];
  const escaped = rawTemplate
    .replace(/\{(jugador|jugadores|puntos|juego)\}/g, (_full, key) => {
      tokenOrder.push(key);
      return `__TOKEN_${key.toUpperCase()}__`;
    })
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\s+/g, '\\s+')
    .replace(/__TOKEN_PUNTOS__/g, '(.+?)')
    .replace(/__TOKEN_JUGADORES__/g, '(.+?)')
    .replace(/__TOKEN_JUGADOR__/g, '(.+?)')
    .replace(/__TOKEN_JUEGO__/g, '(.+?)');

  const candidate = rawInput
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^(oye |hey )?fun ?party[,\s]*/, '')
    .replace(/[¿?¡!.]+/g, '')
    .trim();

  const re = new RegExp(`^${escaped}(?:\\s+(?:puntos?|pts|euros?))?$`, 'i');
  const m = candidate.match(re);
  if (!m) return null;

  const captured: Record<string, string> = {};
  tokenOrder.forEach((tok, idx) => {
    captured[tok] = (m[idx + 1] ?? '').trim();
  });

  const resolvePoints = (): number | null => {
    if (captured.puntos) {
      const ext = extractSignedNumber(captured.puntos);
      if (ext) return ext.value;
      return parseNumberWords(captured.puntos);
    }
    if (typeof rule.fixedPoints === 'number' && Number.isFinite(rule.fixedPoints)) {
      return rule.fixedPoints;
    }
    return null;
  };

  switch (rule.action) {
    case 'who':
      return { type: 'who' };
    case 'losing':
      return { type: 'losing' };
    case 'all_scores':
      return { type: 'all_scores' };
    case 'undo':
      return { type: 'undo' };
    case 'skip':
      return { type: 'skip' };
    case 'finish':
      return { type: 'finish' };
    case 'summary':
      return { type: 'summary' };
    case 'rules':
      return { type: 'rules' };
    case 'score_all': {
      const pts = resolvePoints();
      if (pts === null) return null;
      return { type: 'score_all', game: null, value: pts };
    }
    case 'score_player': {
      const pts = resolvePoints();
      const pText = cleanPlayerChunk(norm(captured.jugador ?? ''));
      if (pts === null || !pText) return null;
      return { type: 'score', game: null, playerText: pText, value: pts };
    }
    case 'score_multi': {
      const pts = resolvePoints();
      const list = splitPlayerList(captured.jugadores ?? '');
      if (pts === null || !list.length) return null;
      return list.length === 1
        ? { type: 'score', game: null, playerText: list[0], value: pts }
        : { type: 'score_multi', game: null, playerTexts: list, value: pts };
    }
    case 'create_game': {
      const gText = norm(captured.juego ?? '');
      const found = findGame(gText, games);
      return { type: 'create', game: found?.game ?? null, gameText: gText, count: null, favorites: true };
    }
  }
}

export function parseCommand(
  raw: string,
  games: Game[],
  userConfig?: Pick<VoiceUserConfig, 'disabledBuiltins' | 'customRules'>,
): VoiceCommand {
  const cleanedWake = raw.replace(/^(?:oye\s+|hey\s+)?fun\s*party[,:\s]*/i, '').trim();
  const t = norm(cleanedWake);
  if (!t) return { type: 'unknown', text: raw };

  // 1) Evaluar primero los comandos personalizados del usuario (Ajustes › Voz)
  if (userConfig?.customRules?.length) {
    for (const rule of userConfig.customRules) {
      const matched = matchCustomRule(cleanedWake, rule, games);
      if (matched) return matched;
    }
  }

  const disabled = new Set<BuiltinCommandId>(userConfig?.disabledBuiltins ?? []);
  const allow = (id: BuiltinCommandId) => !disabled.has(id);

  // 2) Órdenes directas de control y consulta
  if (allow('undo') && /^(deshac|deshaz|borra (la )?ultima|anula (la )?ultima)/.test(t)) {
    return { type: 'undo' };
  }
  if (allow('skip') && /^(siguiente( jugador)?|pasa(r)? (el )?turno|salta(r)?( turno)?)$/.test(t)) {
    return { type: 'skip' };
  }
  if (allow('finish') && /^(finaliza|termina|acaba|cierra)(r)?( la)? partida/.test(t)) {
    return { type: 'finish' };
  }
  if (
    allow('losing') &&
    /(?:quien(?:es)?\s+(?:va(?:n)?\s+perdiendo|pierde(?:n)?|va(?:n)?\s+ultimo(?:s)?|va(?:n)?\s+en\s+ultimo\s+lugar|lleva(?:n)?\s+menos))/.test(
      t,
    )
  ) {
    return { type: 'losing' };
  }
  if (allow('who') && /quien(?:es)? (gana|va ganando|van ganando|va primero|lidera)/.test(t)) {
    return { type: 'who' };
  }
  if (
    allow('all_scores') &&
    /(?:(?:dime|lee(?:me)?|canta(?:me)?|di|cual es|como va(?:n)?)\s+(?:la\s+|las\s+)?(?:puntuacion(?:es)?|puntos|marcador|clasificacion)\s+(?:de\s+)?todos(?:\s+los\s+jugadores)?|(?:puntuacion(?:es)?|puntos)\s+de\s+todos(?:\s+los\s+jugadores)?|como\s+vamos\s+todos)/.test(
      t,
    )
  ) {
    return { type: 'all_scores' };
  }
  if (allow('summary') && /^(resumen|clasificacion|marcador)$/.test(t)) {
    return { type: 'summary' };
  }
  if (allow('rules') && /^(normas|reglas|reglamento)$/.test(t)) {
    return { type: 'rules' };
  }

  // 3) Crear partida
  if (allow('create')) {
    const create = t.match(
      /^(?:crea(?:me|r)?|nueva|empieza|empezar|inicia(?:r)?|vamos a jugar|juguemos)(?: una)?(?: nueva)?(?: partida)?(?: de| a| al)? (.+)$/,
    );
    if (create) {
      let rest = create[1];
      const fav = /con (los )?(jugadores )?habituales/.test(rest);
      rest = rest.replace(/con (los )?(jugadores )?habituales/, ' ');
      let count: number | null = null;
      const cm = rest.match(/para (.+?) jugador(es)?/);
      if (cm) {
        count = parseNumberWords(cm[1]);
        rest = rest.replace(cm[0], ' ');
      }
      const found = findGame(rest, games);
      return { type: 'create', game: found?.game ?? null, gameText: rest.trim(), count, favorites: fav };
    }
  }

  // 4) Comandos con puntuación numérica (todos los jugadores / múltiples jugadores / un jugador)
  // Si hay nombre de juego en la frase, lo detectamos y retiramos antes de extraer los puntos
  // (para que juegos con número en el nombre, como "Flip 7", no confundan al extractor).
  let workingRaw = cleanedWake;
  const gameFound = findGame(workingRaw, games);
  if (gameFound) {
    const gameWords = gameFound.matched.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s,!.]*');
    workingRaw = workingRaw.replace(new RegExp(`\b${gameWords}\b`, 'i'), ' ');
  }

  const numInfo = extractSignedNumber(workingRaw);
  if (numInfo) {
    const combinedRestRaw = `${numInfo.before} , ${numInfo.after}`;
    const normRest = norm(combinedRestRaw);

    // 4a) "apunta X puntos a todos los jugadores" / "a todos X puntos"
    if (
      allow('score_all') &&
      /\b(?:a\s+|para\s+)?todos(?:\s+los\s+jugadores)?\b/.test(normRest)
    ) {
      return { type: 'score_all', game: gameFound?.game ?? null, value: numInfo.value };
    }

    // 4b) Extraer lista de destinatarios (1 o N jugadores separados por coma / "y" / "e")
    const candidates = splitPlayerList(combinedRestRaw);

    if (candidates.length >= 2 && allow('score_multi')) {
      return {
        type: 'score_multi',
        game: gameFound?.game ?? null,
        playerTexts: candidates,
        value: numInfo.value,
      };
    }

    if (candidates.length >= 1 && allow('score')) {
      // Si score_multi estaba desactivado o solo había un jugador
      const single = cleanPlayerChunk(normRest);
      if (single) {
        return {
          type: 'score',
          game: gameFound?.game ?? null,
          playerText: candidates.length === 1 ? candidates[0] : single,
          value: numInfo.value,
        };
      }
    }
  }

  return { type: 'unknown', text: raw };
}

/** Busca un jugador por nombre aproximado (sin tildes; también por prefijo o miembro de equipo). */
export function matchName<T extends { name: string }>(text: string, items: T[]): T | null {
  const t = norm(text);
  if (!t) return null;
  return (
    items.find((i) => norm(i.name) === t) ??
    items.find((i) => norm(i.name).startsWith(t) || t.startsWith(norm(i.name))) ??
    items.find((i) => t.includes(norm(i.name)) || norm(i.name).includes(t)) ??
    items.find((i) => norm(i.name).split(' ').some((part) => part.length >= 2 && t.split(' ').includes(part))) ??
    null
  );
}
