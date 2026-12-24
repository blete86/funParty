/**
 * Intérprete de comandos de voz y texto en español para Fun Party.
 */
import type { DiceFaceKey } from '../engine/dice';
import type { Game, SpecialCard } from './types';
import { norm } from './utils';
import type { BuiltinCommandId, CustomVoiceRule, VoiceUserConfig } from './voiceConfig';

export type VoiceCommand =
  | { type: 'undo' }
  | { type: 'skip' }
  | { type: 'finish' }
  | { type: 'rematch' }
  | { type: 'draw_starter' }
  | { type: 'open_timer' }
  | { type: 'dice_score'; game: Game | null; playerText: string; face: DiceFaceKey; count: number | null }
  | { type: 'who' }
  | { type: 'losing' }
  | { type: 'all_scores' }
  | { type: 'points_to_win'; game: Game | null; playerText: string | null }
  | { type: 'player_score'; game: Game | null; playerText: string }
  | { type: 'leader_gap'; game: Game | null }
  | { type: 'round_info'; game: Game | null }
  | { type: 'summary' }
  | { type: 'rules' }
  | { type: 'create'; game: Game | null; gameText: string; count: number | null; favorites: boolean }
  | { type: 'score'; game: Game | null; playerText: string; value: number }
  | { type: 'score_all'; game: Game | null; value: number }
  | { type: 'score_multi'; game: Game | null; playerTexts: string[]; value: number }
  | { type: 'rule_question'; game: Game | null; gameHint: string | null; question: string }
  | { type: 'how_to_play'; game: Game | null; gameHint: string | null }
  | { type: 'cards_dealt'; game: Game | null; gameHint: string | null }
  | { type: 'read_rules'; game: Game | null; gameHint: string | null }
  | { type: 'card_effect'; game: Game | null; gameHint: string | null; cardText: string }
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

const UNIT_WORDS = new Set([
  'punto', 'puntos', 'pts', 'euro', 'euros', '€', 'victoria', 'victorias',
  'ficha', 'fichas', 'mano', 'manos', 'pili', 'pilis', 'cabeza', 'cabezas',
]);

const SUBTRACT_VERB_RE = /\b(quita(?:r|le|les|me)?|resta(?:r|le|les|me)?|descuenta(?:le|les)?|descontar|penaliza(?:r)?)\b/;

/** Convierte "treinta y cinco", "menos doce", "ciento veinte" o "1.000" en número. */
export function parseNumberWords(text: string): number | null {
  const rawTrim = text.trim();
  if (!rawTrim) return null;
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
    } else {
      current += v;
    }
  }
  if (!found) return null;
  const res = total + current;
  return negWord ? -res : res;
}

const UNIT_RE = /\b(puntos?|pts|euros?|€|victorias?|fichas?|manos?|pilis?|cabezas?)\b/g;

function cleanPlayerChunk(chunk: string): string {
  return chunk
    .replace(UNIT_RE, ' ')
    .replace(
      /\b(apunta(?:r|le|les|me)?|anota(?:r|le|les|me)?|pon(?:er|le|les)?|suma(?:r|le|les)?|resta(?:r|le|les|me)?|quita(?:r|le|les|me)?|descuenta(?:le|les)?|descontar|penaliza(?:r)?|da(?:r|le|les)?|para|con|de|del|a|al|asl|el|la|los|las|tal|jugador(?:a|es|as)?)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitPlayerList(rawSegment: string): string[] {
  const parts = rawSegment
    .split(/(?:,|\s+y\s+|\s+e\s+|\s+o\s+|\s+tambien\s+)/i)
    .map((p) => cleanPlayerChunk(norm(p)))
    .filter(Boolean);
  return Array.from(new Set(parts));
}

export function findGame(text: string, games: Game[]): { game: Game; matched: string } | null {
  const t = ` ${norm(text)} `;
  let best: { game: Game; matched: string } | null = null;
  for (const g of games) {
    for (const cand of [g.name, ...(g.aliases ?? [])]) {
      const c = norm(cand);
      if (!c) continue;
      if (t.includes(` ${c} `) && (!best || c.length > best.matched.length)) {
        best = { game: g, matched: c };
      }
    }
  }
  return best;
}

interface ExtractedNumber {
  value: number;
  isSubtractVerb: boolean;
  before: string;
  after: string;
}

function extractSignedNumber(rawInput: string): ExtractedNumber | null {
  const soft = rawInput
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/(\d)[.](\d{3})\b/g, '$1$2');

  const tokenRe = /-?\d+(?:[.,]\d+)?|[a-zñ€]+/g;
  const tokens: { text: string; start: number; end: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(soft)) !== null) {
    tokens.push({ text: m[0], start: m.index, end: m.index + m[0].length });
  }

  interface Candidate {
    value: number;
    hasExplicitMinus: boolean;
    hasUnitAfter: boolean;
    startIdx: number;
    endIdx: number;
  }

  const candidates: Candidate[] = [];
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    let hasMinus = false;
    let numStart = tok.start;
    let cursor = i;

    if (tok.text === 'menos' || tok.text === 'negativo') {
      if (i + 1 < tokens.length) {
        const nextTok = tokens[i + 1];
        if (/^-?\d/.test(nextTok.text) || UNITS[nextTok.text] !== undefined) {
          hasMinus = true;
          numStart = tok.start;
          cursor = i + 1;
        }
      }
    }

    const curTok = tokens[cursor];
    if (/^-?\d+(?:[.,]\d+)?$/.test(curTok.text)) {
      const prefixSlice = soft.slice(Math.max(0, curTok.start - 3), curTok.start);
      const looseMinus = /-\s*$/.test(prefixSlice);
      if (looseMinus && !hasMinus) {
        hasMinus = true;
        numStart = curTok.start - (prefixSlice.match(/-\s*$/)?.[0].length ?? 0);
      }
      const rawNum = Number(curTok.text.replace(',', '.'));
      if (curTok.text.startsWith('-')) hasMinus = true;
      let numEnd = curTok.end;
      let nextIdx = cursor + 1;
      let hasUnit = false;
      if (nextIdx < tokens.length && UNIT_WORDS.has(tokens[nextIdx].text)) {
        hasUnit = true;
        numEnd = tokens[nextIdx].end;
        nextIdx += 1;
      }
      candidates.push({
        value: Math.abs(rawNum),
        hasExplicitMinus: hasMinus,
        hasUnitAfter: hasUnit,
        startIdx: numStart,
        endIdx: numEnd,
      });
      i = nextIdx;
      continue;
    }

    if (UNITS[curTok.text] !== undefined) {
      let total = 0;
      let current = 0;
      let j = cursor;
      let lastNumTokEnd = curTok.end;
      while (j < tokens.length) {
        const w = tokens[j].text;
        if (w === 'y') {
          if (j + 1 < tokens.length && UNITS[tokens[j + 1].text] !== undefined) {
            j += 1;
            continue;
          }
          break;
        }
        const v = UNITS[w];
        if (v === undefined) break;
        if (v === 1000) {
          current = (current || 1) * 1000;
          total += current;
          current = 0;
        } else {
          current += v;
        }
        lastNumTokEnd = tokens[j].end;
        j += 1;
      }
      const val = total + current;
      let hasUnit = false;
      let numEnd = lastNumTokEnd;
      if (j < tokens.length && UNIT_WORDS.has(tokens[j].text)) {
        hasUnit = true;
        numEnd = tokens[j].end;
        j += 1;
      }
      candidates.push({
        value: val,
        hasExplicitMinus: hasMinus,
        hasUnitAfter: hasUnit,
        startIdx: numStart,
        endIdx: numEnd,
      });
      i = j;
      continue;
    }

    i += 1;
  }

  if (!candidates.length) return null;

  const withUnits = candidates.filter((c) => c.hasUnitAfter);
  const chosen = withUnits.length ? withUnits[withUnits.length - 1] : candidates[candidates.length - 1];

  const before = soft.slice(0, chosen.startIdx);
  const after = soft.slice(chosen.endIdx);
  const isSubtractVerb = SUBTRACT_VERB_RE.test(before) || SUBTRACT_VERB_RE.test(after);
  const isNegative = chosen.hasExplicitMinus || isSubtractVerb;

  return {
    value: isNegative ? -Math.abs(chosen.value) : chosen.value,
    isSubtractVerb,
    before,
    after,
  };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchCustomRule(
  rawInput: string,
  rule: CustomVoiceRule,
  games: Game[],
): VoiceCommand | null {
  if (!rule.enabled || !rule.phrase.trim()) return null;

  const rawTemplate = rule.phrase
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  const tokenOrder: ('jugador' | 'jugadores' | 'puntos' | 'juego')[] = [];
  const escaped = escapeRegExp(
    rawTemplate.replace(/\{(jugador|jugadores|puntos|juego)\}/g, (_full, key) => {
      tokenOrder.push(key);
      return `TOKENPLACEHOLDER${key.toUpperCase()}END`;
    }),
  )
    .replace(/\s+/g, '\\s+')
    .replace(/TOKENPLACEHOLDERPUNTOSEND/g, '(.+?)')
    .replace(/TOKENPLACEHOLDERJUGADORESEND/g, '(.+?)')
    .replace(/TOKENPLACEHOLDERJUGADOREND/g, '(.+?)')
    .replace(/TOKENPLACEHOLDERJUEGOEND/g, '(.+?)');

  const candidate = rawInput
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^(oye |hey )?fun ?party[,\s]*/, '')
    .replace(/[¿?¡!.]+/g, '')
    .trim();

  const re = new RegExp('^' + escaped + '(?:\\s+(?:puntos?|pts|euros?))?$', 'i');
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
    case 'points_to_win':
      return { type: 'points_to_win', game: null, playerText: null };
    case 'leader_gap':
      return { type: 'leader_gap', game: null };
    case 'round_info':
      return { type: 'round_info', game: null };
    case 'all_scores':
      return { type: 'all_scores' };
    case 'undo':
      return { type: 'undo' };
    case 'skip':
      return { type: 'skip' };
    case 'finish':
      return { type: 'finish' };
    case 'rematch':
      return { type: 'rematch' };
    case 'draw_starter':
      return { type: 'draw_starter' };
    case 'open_timer':
      return { type: 'open_timer' };
    case 'summary':
      return { type: 'summary' };
    case 'rules':
      return { type: 'rules' };
    case 'player_score': {
      const pText = cleanPlayerChunk(norm(captured.jugador ?? ''));
      if (!pText) return null;
      return { type: 'player_score', game: null, playerText: pText };
    }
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
    case 'subtract_player': {
      const pts = resolvePoints();
      const pText = cleanPlayerChunk(norm(captured.jugador ?? ''));
      if (pts === null || !pText) return null;
      return { type: 'score', game: null, playerText: pText, value: -Math.abs(pts) };
    }
    case 'score_multi': {
      const pts = resolvePoints();
      const list = splitPlayerList(captured.jugadores ?? '');
      if (pts === null || !list.length) return null;
      return list.length === 1
        ? { type: 'score', game: null, playerText: list[0], value: pts }
        : { type: 'score_multi', game: null, playerTexts: list, value: pts };
    }
    case 'subtract_multi': {
      const pts = resolvePoints();
      const list = splitPlayerList(captured.jugadores ?? '');
      if (pts === null || !list.length) return null;
      const neg = -Math.abs(pts);
      return list.length === 1
        ? { type: 'score', game: null, playerText: list[0], value: neg }
        : { type: 'score_multi', game: null, playerTexts: list, value: neg };
    }
    case 'create_game': {
      const gText = norm(captured.juego ?? '');
      const found = findGame(gText, games);
      return { type: 'create', game: found?.game ?? null, gameText: gText, count: null, favorites: true };
    }
  }
}


const DICE_VOICE_PATTERNS: { face: DiceFaceKey; re: RegExp }[] = [
  { face: 'ace', re: /\b(puntos?\s+rojos?|circulos?\s+rojos?|comodines?|comodin|ases|as)\b/ },
  { face: 'black7', re: /\b(puntitos?\s+negros?|puntos?\s+negros?|negros?|sietes?)\b/ },
  { face: 'red8', re: /\b(puntitos?\s+rojos?|rojos?|ochos?)\b/ },
  { face: 'j', re: /\b(jotas?|sotas?|letra\s+j|j)\b/ },
  { face: 'q', re: /\b(damas?|reinas?|caballos?|cus?|letra\s+q|q)\b/ },
  { face: 'k', re: /\b(reyes|rey|kas?|letra\s+k|k)\b/ },
];

function detectDiceFaceInText(normText: string): { face: DiceFaceKey; matched: string } | null {
  for (const item of DICE_VOICE_PATTERNS) {
    const m = normText.match(item.re);
    if (m) return { face: item.face, matched: m[0] };
  }
  return null;
}


function normalizeCardToken(s: string): string {
  return norm(
    s
      .replace(/\+\s*4\b/g, ' mas 4 ')
      .replace(/\+\s*2\b/g, ' mas 2 ')
      .replace(/\+\s*3\b/g, ' mas 3 ')
      .replace(/×\s*2\b/gi, ' por 2 ')
      .replace(/\btransplante\b/gi, 'trasplante'),
  )
    .replace(/\b(mas\s+cuatro)\b/g, 'mas 4')
    .replace(/\b(mas\s+dos)\b/g, 'mas 2')
    .replace(/\b(la|el|las|los|una|un|carta|cartas|ficha|fichas|pieza|piezas|componente|especial|especiales|de|del|al)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Busca una carta especial dentro de un juego tolerando comillas, paréntesis, plurales y variantes ortográficas (ej. transplante/trasplante, +4/más cuatro). */
export function findSpecialCardInGame(cardQuery: string, game: Pick<Game, 'special_cards'>): SpecialCard | null {
  const cards = game.special_cards ?? [];
  if (!cards.length) return null;

  const rawNorm = norm(cardQuery).replace(/\btransplante\b/g, 'trasplante').trim();
  const qClean = normalizeCardToken(cardQuery);
  if (!rawNorm && !qClean) return null;

  let best: { card: SpecialCard; score: number } | null = null;

  for (const c of cards) {
    const fullNorm = norm(c.name).replace(/\btransplante\b/g, 'trasplante');
    const noParens = norm(c.name.replace(/\([^)]*\)/g, ' ')).replace(/\btransplante\b/g, 'trasplante');
    const insideParens = Array.from(c.name.matchAll(/\(([^)]+)\)/g))
      .map((m) => norm(m[1]).replace(/\btransplante\b/g, 'trasplante'))
      .join(' ');
    const cClean = normalizeCardToken(c.name);

    let score = 0;
    if (fullNorm === rawNorm || (noParens && noParens === rawNorm) || (cClean && cClean === qClean)) {
      score = 100;
    } else if (insideParens && insideParens === rawNorm) {
      score = 95;
    } else if (
      (qClean.length >= 2 && cClean.includes(qClean)) ||
      (cClean.length >= 3 && qClean.includes(cClean)) ||
      (rawNorm.length >= 3 && fullNorm.includes(rawNorm))
    ) {
      score = 80;
    } else if (qClean) {
      const qWords = qClean.split(' ').filter((w) => w.length >= 2 || /\d/.test(w));
      const cWords = new Set(cClean.split(' ').filter(Boolean));
      const hits = qWords.filter((w) => cWords.has(w) || [...cWords].some((cw) => cw.length >= 4 && w.length >= 4 && (cw.startsWith(w.slice(0, 4)) || w.startsWith(cw.slice(0, 4)))));
      if (qWords.length > 0 && hits.length > 0) {
        const ratio = hits.length / Math.max(qWords.length, cWords.size);
        if (hits.length === qWords.length) score = 72;
        else if (ratio >= 0.5) score = Math.round(50 + ratio * 20);
      }
    }

    if (score > 0 && (!best || score > best.score)) {
      best = { card: c, score };
    }
  }

  return best && best.score >= 55 ? best.card : null;
}

function stripOuterPunct(s: string): string {
  return s
    .replace(/^[¿¡\s,:;-]+/, '')
    .replace(/[?¿!¡\s.,:;-]+$/, '')
    .trim();
}

function stripQuotesAndPunct(s: string): string {
  return s
    .replace(/^[¿¡"'«»“”‘’\s,:;-]+/, '')
    .replace(/[?¿!¡"'«»“”‘’\s.,:;-]+$/, '')
    .trim();
}

function cleanCardLabel(s: string): string {
  return stripQuotesAndPunct(
    stripQuotesAndPunct(s).replace(
      /^(?:la\s+|el\s+|una\s+|un\s+)?(?:carta|ficha|pieza|componente)(?:\s+especial|\s+de\s+accion|\s+de\s+acción)?(?:\s+llamada)?\s+/i,
      '',
    ),
  );
}

/** Separa `<Carta> del juego / en el juego / de / en <Juego>` identificando tanto juegos del catálogo como nombres nuevos. */
function splitCardAndGameTail(
  segment: string,
  games: Game[],
): { cardText: string; game: Game | null; gameHint: string | null } {
  // IMPORTANTE: conservar las comillas internas de la carta (no usar stripQuotesAndPunct aún) para que `"Carta" del juego X` conserve su comilla inicial!
  const rawSeg = stripOuterPunct(segment).replace(
    /^(?:la\s+|el\s+|una\s+|un\s+)?(?:carta|ficha|pieza|componente)(?:\s+especial|\s+de\s+accion|\s+de\s+acción)?(?:\s+llamada)?\s+/i,
    '',
  );

  // 1) Si la carta viene entre comillas («...», "...", “...”), es inequívoca!
  const quoted = rawSeg.match(
    /^["'«“]([^"'»”]{1,80})["'»”]\s*(?:(?:del|de\s+el|en\s+el|para\s+el)\s+juego\s+(.+)|(?:del|de|en)\s+(.+))?$/i,
  );
  if (quoted) {
    const cardText = cleanCardLabel(quoted[1]);
    const hint = stripQuotesAndPunct(quoted[2] || quoted[3] || '') || null;
    const foundG = hint ? findGame(hint, games)?.game ?? matchName(hint, games) : null;
    return { cardText, game: foundG, gameHint: hint };
  }

  const cleanSeg = cleanCardLabel(rawSeg);

  // 2) Separador explícito "del juego XXXX" / "en el juego XXXX" / "para el juego XXXX"
  const explicitGameSep = cleanSeg.match(/^(.+?)\s+(?:del|de\s+el|en\s+el|para\s+el)\s+juego\s+(.+)$/i);
  if (explicitGameSep) {
    const cardText = cleanCardLabel(explicitGameSep[1]);
    const hint = stripQuotesAndPunct(explicitGameSep[2]);
    const foundG = findGame(hint, games)?.game ?? matchName(hint, games);
    return { cardText, game: foundG, gameHint: hint || null };
  }

  // 3) Separador corto "... en <Juego>" o "... de / del <Juego>" probando si la cola coincide con un juego conocido
  for (const prepRe of [/\s+en\s+([^?¿!¡]+)$/i, /\s+(?:del|de)\s+([^?¿!¡]+)$/i]) {
    const m = cleanSeg.match(prepRe);
    if (m) {
      const possibleGameText = stripQuotesAndPunct(m[1]);
      const foundG = findGame(possibleGameText, games);
      const exactOrStrongGame =
        foundG &&
        (norm(possibleGameText) === foundG.matched ||
          norm(possibleGameText).startsWith(foundG.matched));
      if (exactOrStrongGame) {
        const leftCard = cleanCardLabel(cleanSeg.slice(0, m.index));
        if (leftCard) {
          return { cardText: leftCard, game: foundG.game, gameHint: possibleGameText };
        }
      }
      if (prepRe.source.includes('\\s+en\\s+')) {
        const leftCard = cleanCardLabel(cleanSeg.slice(0, m.index));
        if (leftCard && possibleGameText && !/\b(mano|mesa|turno|mazo|ronda|partida)\b/i.test(possibleGameText)) {
          return {
            cardText: leftCard,
            game: foundG?.game ?? matchName(possibleGameText, games),
            gameHint: possibleGameText,
          };
        }
      }
    }
  }

  return { cardText: cleanSeg, game: null, gameHint: null };
}

function parseCardEffectQuery(rawWake: string, games: Game[]): Extract<VoiceCommand, { type: 'card_effect' }> | null {
  const s = rawWake.trim();

  // Patrón A: Prefijo con el juego delante -> "En [el juego] <Juego>, ¿qué hace / para qué sirve / cómo funciona / léeme la carta <Carta>?"
  const gameFirst = s.match(
    /^[¿¡\s]*en\s+(?:el\s+juego\s+)?([^:,?¿]+?)\s*(?:[:,]\s*|\s+)[¿¡\s]*(?:(?:dime|explicame|explícame|cuentame|cuéntame|leeme|léeme|lee)\s+)?(?:(?:que|qué)\s+(?:hace|efecto\s+tiene|significa|es)|para\s+(?:que|qué)\s+(?:sirve|es|se\s+usa)|(?:como|cómo)\s+(?:funciona|se\s+usa|se\s+juega|actua|actúa)|(?:leeme|léeme|lee|explicame|explícame|dime))\s+(?:la\s+|el\s+)?(?:(?:carta|ficha|pieza|componente)(?:\s+especial)?(?:\s+de)?\s+)?(.+?)[?¿.!]*$/i,
  );
  if (gameFirst) {
    const gHint = stripQuotesAndPunct(gameFirst[1]);
    const cPart = cleanCardLabel(gameFirst[2]);
    const foundG = findGame(gHint, games)?.game ?? matchName(gHint, games);
    if (cPart && cPart.split(/\s+/).length <= 8 && !/\b(si\s+tengo|cuando\s+alguien|empatamos|puntos\s+faltan)\b/i.test(cPart)) {
      return {
        type: 'card_effect',
        game: foundG,
        gameHint: gHint || null,
        cardText: cPart,
      };
    }
  }

  // Patrón B: Con palabra explícita "carta / ficha / pieza / componente" (con `\s*` tras el verbo interrogativo!) ->
  // "¿Qué hace la carta X [del juego Y]?" / "¿Para qué sirve la carta X [en Y]?" / "¿Cómo funciona la carta X?" / "Explícame / Léeme la carta X [de Y]"
  const withCartaWord = s.match(
    /^[¿¡\s]*(?:por\s+favor\s+)?(?:(?:dime|explicame|explícame|cuentame|cuéntame|recuerdame|recuérdame)\s+)?(?:(?:(?:que|qué)\s+(?:hace|efecto\s+tiene|significa|dice|pone(?:\s+en)?)|(?:cual|cuál)\s+es\s+(?:el\s+efecto|la\s+funcion|la\s+función|el\s+uso)\s+de|para\s+(?:que|qué)\s+(?:sirve|es|se\s+usa|vale)|(?:como|cómo)\s+(?:funciona|se\s+usa|se\s+juega|actua|actúa)|(?:leeme|léeme|lee|explicame|explícame|dime|describe|busca)(?:\s+(?:que\s+hace|qué\s+hace|el\s+efecto\s+de|el\s+uso\s+de))?)\s+)?(?:la\s+|el\s+|una\s+|un\s+)?(?:carta|ficha|pieza|componente)(?:\s+especial|\s+de\s+accion|\s+de\s+acción)?(?:\s+llamada)?\s+(.+?)[?¿.!]*$/i,
  );
  if (withCartaWord) {
    const rest = withCartaWord[1].trim();
    if (!/\b(reparten|repartir|dan|quedan|faltan)\b/i.test(rest)) {
      const split = splitCardAndGameTail(rest, games);
      if (split.cardText) {
        return {
          type: 'card_effect',
          game: split.game,
          gameHint: split.gameHint,
          cardText: split.cardText,
        };
      }
    }
  }

  // Patrón C: Sin decir la palabra "carta", ej: "¿Qué hace «Transplante Alienígena» del juego Virus Halloween?" / "¿Para qué sirve el +4 en UNO?" / "¿Qué hace Ladrón de Órganos en Virus?"
  const withoutCartaWord = s.match(
    /^[¿¡\s]*(?:por\s+favor\s+)?(?:(?:dime|explicame|explícame)\s+)?(?:(?:que|qué)\s+(?:hace|efecto\s+tiene)|para\s+(?:que|qué)\s+sirve|(?:como|cómo)\s+funciona)\s+(?:el\s+|la\s+)?(.+?)[?¿.!]*$/i,
  );
  if (withoutCartaWord) {
    const split = splitCardAndGameTail(withoutCartaWord[1], games);
    if (split.cardText && split.cardText.split(/\s+/).length <= 8) {
      const matchesKnownCard =
        (split.game ? Boolean(findSpecialCardInGame(split.cardText, split.game)) : false) ||
        games.some((g) => Boolean(findSpecialCardInGame(split.cardText, g)));
      const hasExplicitGameOrQuotes =
        Boolean(split.gameHint) || /["'«»“”]/.test(withoutCartaWord[1]);
      if (matchesKnownCard || hasExplicitGameOrQuotes) {
        return {
          type: 'card_effect',
          game: split.game,
          gameHint: split.gameHint,
          cardText: split.cardText,
        };
      }
    }
  }

  return null;
}

export function parseCommand(
  raw: string,
  games: Game[],
  userConfig?: Pick<VoiceUserConfig, 'disabledBuiltins' | 'customRules'>,
): VoiceCommand {
  const cleanedWake = raw.replace(/^(?:oye\s+|hey\s+)?fun\s*party[,:\s]*/i, '').trim();
  const t = norm(cleanedWake);
  if (!t) return { type: 'unknown', text: raw };

  if (userConfig?.customRules?.length) {
    for (const rule of userConfig.customRules) {
      const matched = matchCustomRule(cleanedWake, rule, games);
      if (matched) return matched;
    }
  }

  const disabled = new Set<BuiltinCommandId>(userConfig?.disabledBuiltins ?? []);
  const allow = (id: BuiltinCommandId) => !disabled.has(id);

  // 0.0) ¿Qué hace la carta "XXXX" [del juego YYYY]? (lee uso rápido y ampliación/ejemplo)
  if (allow('card_effect')) {
    const cardCmd = parseCardEffectQuery(cleanedWake, games);
    if (cardCmd) return cardCmd;
  }

  // 0.A) "Léeme las reglas de XXXXX" / "Lee las normas de XXXXX"
  if (allow('read_rules')) {
    const readMatch = cleanedWake.match(
      /^(?:por\s+favor\s+)?(?:leeme|léeme|lee|canta(?:me)?|dime)\s+(?:las\s+|el\s+)?(?:reglas|normas|reglamento|instrucciones)(?:\s+(?:completas?\s+)?(?:de|del|para)(?:\s+(?:el\s+)?juego)?\s+([^?.!]+))?[?.!]*$/i,
    );
    if (readMatch) {
      const hintRaw = (readMatch[1] ?? '').trim();
      const isAllScores = /\btodos\b/i.test(hintRaw);
      if (!isAllScores) {
        const hint = hintRaw || null;
        const foundG = hint ? findGame(hint, games)?.game ?? matchName(hint, games) : null;
        return { type: 'read_rules', game: foundG, gameHint: hint };
      }
    }
  }

  // 0.B) "¿Cuántas cartas (o fichas) se reparten en [el juego] XXXX?"
  if (allow('cards_dealt')) {
    const dealMatch = cleanedWake.match(
      /^[¿¡\s]*(?:dime\s+)?(?:cuantas|cuántas|con\s+cuantas|con\s+cuántas)\s+(?:cartas|fichas|naipes)\s+(?:se\s+(?:reparten|dan|entregan|cogen|roban|juegan)|hay\s+que\s+(?:repartir|dar)|empezamos|recibe\s+cada\s+jugador)(?:\s+(?:en|para|a|al|de|del)(?:\s+(?:el\s+)?juego)?\s+([^?¿.!]+))?[?¿.!]*$/i,
    );
    if (dealMatch) {
      const hint = (dealMatch[1] ?? '').trim() || null;
      const foundG = hint ? findGame(hint, games)?.game ?? matchName(hint, games) : null;
      return { type: 'cards_dealt', game: foundG, gameHint: hint };
    }
  }

  // 0.C) "¿Cómo se juega a XXXX?" / "Explícame cómo se juega a XXXX"
  if (allow('how_to_play')) {
    const howMatch = cleanedWake.match(
      /^[¿¡\s]*(?:por\s+favor\s+)?(?:(?:explicame|explícame|cuentame|cuéntame|dime|recuerdame|recuérdame|resumeme|resúmeme)\s+)?(?:como|cómo)\s+se\s+juega(?:\s+(?:a|al|en|con)(?:\s+(?:el\s+|la\s+)?(?:juego(?:\s+de)?\s+)?)?([^?¿.!]+))?[?¿.!]*$/i,
    );
    if (howMatch) {
      const hint = (howMatch[1] ?? '').trim() || null;
      const foundG = hint ? findGame(hint, games)?.game ?? matchName(hint, games) : null;
      return { type: 'how_to_play', game: foundG, gameHint: hint };
    }
  }

  // 0) Consultas de reglamento a la IA: «Duda: ...» o «En [el juego] XXXX: ...»
  if (allow('rule_question')) {
    const dudaMatch = cleanedWake.match(/^(?:duda|pregunta(?:\s+de\s+reglas)?)(?:\s+(?:en|de|sobre)(?:\s+el\s+juego)?\s+([^:,?¿]+))?\s*[:,]?\s*(.+)$/i);
    if (dudaMatch && dudaMatch[2]?.trim().length >= 3) {
      const hint = dudaMatch[1]?.trim() || null;
      const foundG = hint ? findGame(hint, games)?.game ?? matchName(hint, games) : null;
      return {
        type: 'rule_question',
        game: foundG,
        gameHint: hint,
        question: dudaMatch[2].trim(),
      };
    }

    const enElJuegoMatch = cleanedWake.match(/^en\s+el\s+juego\s+([^:,?¿]+?)\s*(?:[:,]\s*|\s+(?=¿|que\b|qué\b|como\b|cómo\b|cuando\b|cuándo\b|puedo\b|se\s+puede\b|cuantas\b|cuántas\b|cuantos\b|cuántos\b|quien\b|quién\b|vale\b))(.+)$/i);
    if (enElJuegoMatch && enElJuegoMatch[2]?.trim().length >= 3) {
      const hint = enElJuegoMatch[1].trim();
      const foundG = findGame(hint, games)?.game ?? matchName(hint, games);
      return {
        type: 'rule_question',
        game: foundG,
        gameHint: hint,
        question: enElJuegoMatch[2].trim(),
      };
    }

    // Variante corta: «En <JuegoExistente>, ¿...?» (solo si el nombre tras "En" coincide con un juego del catálogo y la segunda parte es una pregunta de reglas, no "cuántos puntos faltan/lleva")
    const enShortMatch = cleanedWake.match(/^en\s+([^:,?¿]{2,40}?)\s*(?:[:,]\s*|\s+¿)(.+)$/i);
    if (enShortMatch) {
      const hint = enShortMatch[1].trim();
      const qBody = enShortMatch[2].trim();
      const qNorm = norm(qBody);
      const isScoreStatusQuery = /\b(cuantos?\s+puntos?\s+(?:faltan|lleva|tiene)|quien\s+va\s+(?:ganando|perdiendo)|a\s+quien\s+le\s+toca)\b/.test(qNorm);
      if (!isScoreStatusQuery) {
        const exactG = games.find(
          (g) => norm(g.name) === norm(hint) || g.aliases.some((a) => norm(a) === norm(hint)),
        );
        if (exactG && qBody.length >= 4) {
          return {
            type: 'rule_question',
            game: exactG,
            gameHint: hint,
            question: qBody,
          };
        }
      }
    }
  }


  if (allow('undo') && /^(deshac|deshaz|borra (la )?ultima|anula (la )?ultima)/.test(t)) {
    return { type: 'undo' };
  }
  if (allow('skip') && /^(siguiente( jugador)?|pasa(r)? (el )?turno|salta(r)?( turno)?)$/.test(t)) {
    return { type: 'skip' };
  }
  if (allow('finish') && /^(finaliza|termina|acaba|cierra)(r)?( la)? partida/.test(t)) {
    return { type: 'finish' };
  }
  if (allow('rematch') && /^(revancha|echamos (la |otra )?revancha|otra partida igual|repetir partida)$/.test(t)) {
    return { type: 'rematch' };
  }
  if (allow('open_timer') && /^(?:abre|abrir|pon|poner|ir a(?:l)?|mostrar)\s+(?:el\s+)?(?:temporizador|reloj|cronometro|cuenta atras)$|^(?:temporizador|cronometro)$/.test(t)) {
    return { type: 'open_timer' };
  }
  if (
    allow('draw_starter') &&
    /(?:sortea(?:r)?\s+quien\s+(?:empieza|sale)|elige\s+(?:al\s+azar\s+)?quien\s+(?:empieza|sale)|quien\s+empieza\s+al\s+azar|echa(?:r)?\s+a\s+suertes\s+quien\s+(?:empieza|sale))/.test(
      t,
    )
  ) {
    return { type: 'draw_starter' };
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

  // "¿Cuántos puntos faltan para ganar?"
  if (
    allow('points_to_win') &&
    /(?:cuanto(?:s|as)?(?:\s+[a-zñ]+){0,3}\s+falta(?:n)?|(?:puntos?|euros?|victorias?|rondas?)(?:\s+le|\s+les)?\s+falta(?:n)?|que(?:\s+le|\s+les)?\s+falta\s+para\s+(?:ganar|terminar|acabar|cerrar)|cuanto(?:\s+le|\s+les)?\s+queda\s+para\s+(?:ganar|terminar|acabar|cerrar))/.test(
      t,
    )
  ) {
    const gFound = findGame(cleanedWake, games);
    let rest = t;
    if (gFound) rest = ` ${rest} `.replace(` ${gFound.matched} `, ' ');
    rest = rest
      .replace(UNIT_RE, ' ')
      .replace(
        /\b(cuantos?|cuantas?|le|les|falta|faltan|queda|quedan|para|ganar|terminar|acabar|cerrar|llegar|la|partida|el|juego|en|a|al|jugador(?:a)?|quien)\b/g,
        ' ',
      )
      .replace(/\s+/g, ' ')
      .trim();
    return {
      type: 'points_to_win',
      game: gFound?.game ?? null,
      playerText: rest || null,
    };
  }

  // Ventaja del líder
  if (
    allow('leader_gap') &&
    /(?:(?:de|por)\s+cuanto(?:s)?\s+(?:puntos?\s+)?gana|(?:que|cual\s+es\s+la)\s+(?:diferencia|ventaja)|cuanta\s+ventaja\s+(?:lleva|saca|tiene))/.test(
      t,
    )
  ) {
    const gFound = findGame(cleanedWake, games);
    return { type: 'leader_gap', game: gFound?.game ?? null };
  }

  // ¿A quién le toca? / ¿Por qué ronda vamos?
  if (
    allow('round_info') &&
    /(?:a\s+quien\s+le\s+toca|de\s+quien\s+es\s+el\s+turno|quien\s+tira|(?:en|por)\s+que\s+ronda\s+vamos|que\s+ronda\s+es)/.test(
      t,
    )
  ) {
    const gFound = findGame(cleanedWake, games);
    return { type: 'round_info', game: gFound?.game ?? null };
  }

  if (
    allow('all_scores') &&
    /(?:(?:dime|lee(?:me)?|canta(?:me)?|di|cual es|como va(?:n)?)\s+(?:la\s+|las\s+)?(?:puntuacion(?:es)?|puntos|marcador|clasificacion)\s+(?:de\s+)?todos(?:\s+los\s+jugadores)?|(?:puntuacion(?:es)?|puntos)\s+de\s+todos(?:\s+los\s+jugadores)?|como\s+vamos\s+todos)/.test(
      t,
    )
  ) {
    return { type: 'all_scores' };
  }

  // "¿Cuántos puntos lleva <Jugador>?"
  if (allow('player_score')) {
    const ps = t.match(
      /^(?:cuantos?\s+(?:puntos?|euros?|victorias?|fichas?)\s+(?:tiene|lleva)|cuanto\s+(?:tiene|lleva)|como\s+va)\s+(.+)$/,
    );
    if (ps && !/\btodos\b/.test(ps[1])) {
      const gFound = findGame(ps[1], games);
      let pRaw = ps[1];
      if (gFound) pRaw = ` ${pRaw} `.replace(` ${gFound.matched} `, ' ');
      const pClean = cleanPlayerChunk(pRaw);
      if (pClean) {
        return { type: 'player_score', game: gFound?.game ?? null, playerText: pClean };
      }
    }
  }

  if (allow('summary') && /^(resumen|clasificacion|marcador)$/.test(t)) {
    return { type: 'summary' };
  }
  if (allow('rules') && /^(normas|reglas|reglamento)$/.test(t)) {
    return { type: 'rules' };
  }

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

  let workingRaw = cleanedWake;
  const gameFound = findGame(workingRaw, games);
  if (gameFound) {
    const softWork = workingRaw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const pattern = gameFound.matched
      .split(' ')
      .map((w) => escapeRegExp(w))
      .join('[\\s,!.]*');
    const gameRe = new RegExp('(?:^|[^a-z0-9ñ])(' + pattern + ')(?=$|[^a-z0-9ñ])', 'i');
    const gm = gameRe.exec(softWork);
    if (gm && gm[1]) {
      const gStart = gm.index + gm[0].indexOf(gm[1]);
      workingRaw = workingRaw.slice(0, gStart) + ' ' + workingRaw.slice(gStart + gm[1].length);
    }
  }

  if (allow('dice_score')) {
    if (/^(?:borra(?:r)?|vacia(?:r)?|limpia(?:r)?)\b/.test(t)) {
      const df = detectDiceFaceInText(t);
      if (df) {
        let restClear = ` ${t} `.replace(` ${df.matched} `, ' ');
        if (gameFound) restClear = ` ${restClear} `.replace(` ${gameFound.matched} `, ' ');
        const pClean = cleanPlayerChunk(
          restClear.replace(/\b(borra(?:r)?|vacia(?:r)?|limpia(?:r)?|casilla|dados?)\b/g, ' '),
        );
        if (pClean) {
          return { type: 'dice_score', game: gameFound?.game ?? null, playerText: pClean, face: df.face, count: null };
        }
      }
    }

    const numForDice = extractSignedNumber(workingRaw);
    if (numForDice && !numForDice.isSubtractVerb && numForDice.value >= 0) {
      const restDiceNorm = norm(`${numForDice.before} ${numForDice.after}`);
      const df = detectDiceFaceInText(restDiceNorm);
      if (df) {
        const withoutFace = ` ${restDiceNorm} `.replace(` ${df.matched} `, ' ').replace(/\bdados?\b/g, ' ');
        const pClean = cleanPlayerChunk(withoutFace);
        if (pClean && !/\btodos\b/.test(pClean)) {
          return {
            type: 'dice_score',
            game: gameFound?.game ?? null,
            playerText: pClean,
            face: df.face,
            count: Math.round(numForDice.value),
          };
        }
      }
    }
  }

  const numInfo = extractSignedNumber(workingRaw);
  if (numInfo) {
    if (numInfo.isSubtractVerb && !allow('subtract')) {
      return { type: 'unknown', text: raw };
    }

    const combinedRestRaw = `${numInfo.before} , ${numInfo.after}`;
    const normRest = norm(combinedRestRaw);

    if (
      (numInfo.isSubtractVerb ? allow('subtract') : allow('score_all')) &&
      /\b(?:a\s+|para\s+)?todos(?:\s+los\s+jugadores)?\b/.test(normRest)
    ) {
      return { type: 'score_all', game: gameFound?.game ?? null, value: numInfo.value };
    }

    const candidates = splitPlayerList(combinedRestRaw);

    if (candidates.length >= 2 && (numInfo.isSubtractVerb ? allow('subtract') : allow('score_multi'))) {
      return {
        type: 'score_multi',
        game: gameFound?.game ?? null,
        playerTexts: candidates,
        value: numInfo.value,
      };
    }

    if (candidates.length >= 1 && (numInfo.isSubtractVerb ? allow('subtract') : allow('score'))) {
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
