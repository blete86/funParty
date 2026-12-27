import type { Game } from '../lib/types';

export const AI_PROMPT = (name: string, context?: string) => `Eres un experto en juegos de mesa y de cartas. Prepara la ficha oficial del juego "${name}" para la app Fun Party en español de España.
Responde SOLO con un objeto JSON válido (sin markdown ni comentarios) respetando estrictamente estos límites concisos:
- name (nombre oficial, máx 60 car.)
- emoji (1 emoji)
- color (hex "#RRGGBB" acorde a la caja)
- category (1-3 palabras, ej. "Cartas / Acción")
- description (1-2 frases cortas, máx 200 car.)
- manufacturer (editorial)
- duration_text (duración oficial corta, ej. "15–20 min")
- similar_games (array de 3 objetos {"name":"Nombre","reason":"1 frase corta"})
- objective (1 sola frase directa, máx 160 car.)
- setup (array de 3 a 5 pasos cortos de preparación, máx 140 car. por paso)
- rules (array de 4 a 7 pasos claros y concisos de cómo se juega, máx 175 car. por paso)
- scoring_notes (array de 2 a 5 notas concisas de puntuación)
- special_cards: si el juego tiene cartas especiales, de acción, personajes o fichas con habilidad (ej. UNO, UNO Flip, Exploding, Virus, Skull King, Flip 7, Cabo, Jungo...), incluye un array de 2 a 10 objetos con:
  {"id":"slug-unico","name":"Nombre de carta","badge":"Acción|Ataque|Defensa|Comodín|Habilidad","color":"#RRGGBB","motif":"reverse|skip|draw2|wild|wild4|flip|bomb|defuse|nope|attack|shuffle|peek|steal|shield|pirate|king|mermaid|organ|virus|medicine|swap|bonus|star","image":null,"short_effect":"qué hace en 1 línea (máx 110 car.)","detail_example":"aclaración o ejemplo práctico (máx 280 car.)"}. Si no tiene cartas/piezas especiales, pon [].
- mode ("points" | "trick_bid" | "countdown", usa "trick_bid" si se apuestan bazas y la diferencia suma penalización tipo Pili Pili)
- special_cards_shape ("rect" para cartas rectangulares 4:5 o "square" si el juego usa cartas/losetas cuadradas 1:1)
- win_condition ("high" | "low")
- end_type ("target" | "rounds" | "zero" | "manual")
- target_score (número o null), rounds_count (número o null), start_score_default (número, 0 salvo countdown)
- entry_mode ("round" | "free"), entry_label ("puntos", "victorias", "fichas"...), default_entry (1 solo si va por victorias rápidas de 1 toque, si no null)
- alert_margin (número), min_players, max_players, teams (boolean), aliases (array de 2-4 variantes habladas).
Si el juego no tiene puntos numéricos y gana el último superviviente o quien gana manos sueltas, usa victorias: entry_label "victorias", default_entry 1, end_type "target", target_score 3, entry_mode "free".${
  context ? `\n\nDatos verificados ya conocidos del juego (respétalos):\n${context}` : ''
}`;

export function buildRulesQaPrompt(game: Game, question: string): { system: string; prompt: string } {
  const cardsText = (game.special_cards ?? [])
    .map((c) => `- ${c.name} (${c.badge || 'Especial'}): ${c.short_effect}${c.detail_example ? ` | Detalle: ${c.detail_example}` : ''}`)
    .join('\n');

  const pdfExcerpt = (game.rules_pdf_text || '').trim().slice(0, 22000);

  const system =
    'Eres el árbitro oficial de reglas de juegos de mesa en Fun Party. Responde en español de España de forma clara, directa, amable y concisa (entre 2 y 5 frases cortas, ideal para leer y escuchar en voz alta en mitad de una partida). Basa tu respuesta prioritariamente en el reglamento oficial proporcionado; si un detalle es una variante casera frente a la regla oficial, acláralo brevemente.';

  const prompt = [
    `JUEGO: ${game.name}${game.manufacturer ? ` (${game.manufacturer})` : ''}`,
    `Jugadores: ${game.min_players}-${game.max_players} | Duración: ${game.duration_text || '—'}`,
    game.objective ? `Objetivo: ${game.objective}` : '',
    game.setup?.length ? `Preparación:\n${game.setup.map((s, i) => `${i + 1}. ${s}`).join('\n')}` : '',
    game.rules?.length ? `Reglas de la ficha:\n${game.rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}` : '',
    game.scoring_notes?.length ? `Puntuación:\n${game.scoring_notes.map((s) => `- ${s}`).join('\n')}` : '',
    cardsText ? `Cartas / Componentes especiales:\n${cardsText}` : '',
    pdfExcerpt ? `Texto extraído del reglamento oficial PDF:\n${pdfExcerpt}` : '',
    `\nPREGUNTA DEL JUGADOR: "${question.trim()}"`,
    'Respuesta directa:',
  ]
    .filter(Boolean)
    .join('\n\n');

  return { system, prompt };
}

export function parseJsonObject(text: string): Record<string, unknown> {
  const cleaned = String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;

  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('La IA no devolvió una ficha en formato JSON');

  let value: unknown;
  try {
    value = JSON.parse(candidate.slice(start, end + 1));
  } catch {
    throw new Error('La respuesta de la IA contenía un JSON mal formado');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('La respuesta de la IA no es un objeto JSON válido');
  }
  return value as Record<string, unknown>;
}


export function buildHowToPlaySimplePrompt(game: Game): { system: string; prompt: string } {
  const pdfExcerpt = (game.rules_pdf_text || '').trim().slice(0, 12000);
  const system =
    'Eres un amigo experto explicando un juego de mesa en 30 segundos antes de empezar la partida. Explica en español de España CÓMO SE JUEGA de forma súper sencilla, amena y resumida (máximo 4 o 5 frases cortas y fluidas, sin listas largas ni tecnicismos) para refrescar la memoria rápidamente: cuál es el objetivo, qué haces en tu turno y cómo se gana.';

  const prompt = [
    `Juego: ${game.name} (${game.min_players} a ${game.max_players} jugadores)`,
    game.description ? `Resumen: ${game.description}` : '',
    game.objective ? `Objetivo: ${game.objective}` : '',
    game.setup?.length ? `Preparación: ${game.setup.join(' ')}` : '',
    game.rules?.length ? `Cómo se juega: ${game.rules.join(' ')}` : '',
    game.scoring_notes?.length ? `Puntuación: ${game.scoring_notes.join(' ')}` : '',
    pdfExcerpt ? `Extracto reglamento: ${pdfExcerpt}` : '',
    'Explícame cómo se juega de forma sencilla y resumida para recordarlo:',
  ]
    .filter(Boolean)
    .join('\n');

  return { system, prompt };
}

export function buildCardsDealtPrompt(game: Game): { system: string; prompt: string } {
  const pdfExcerpt = (game.rules_pdf_text || '').trim().slice(0, 14000);
  const system =
    'Eres el árbitro de Fun Party. Responde en español de España en 1 o 2 frases muy claras y directas indicando exactamente CUÁNTAS CARTAS (o fichas) SE REPARTEN a cada jugador al preparar la partida y PARA CUÁNTOS JUGADORES es el juego (detallando si la cantidad cambia según el número de jugadores).';

  const prompt = [
    `Juego: ${game.name}`,
    `Rango oficial de jugadores: de ${game.min_players} a ${game.max_players} jugadores.`,
    game.setup?.length ? `Preparación en la ficha:\n${game.setup.join('\n')}` : '',
    game.rules?.length ? `Reglas en la ficha:\n${game.rules.join('\n')}` : '',
    pdfExcerpt ? `Extracto reglamento PDF:\n${pdfExcerpt}` : '',
    `Pregunta: ¿Cuántas cartas o fichas se reparten en ${game.name} y para cuántos jugadores es?`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { system, prompt };
}


export function buildCardEffectPrompt(
  cardName: string,
  game: Game | null,
  gameNameFallback: string,
): { system: string; prompt: string } {
  const gTitle = game?.name || gameNameFallback || 'el juego';
  const pdfExcerpt = (game?.rules_pdf_text || '').trim().slice(0, 16000);
  const cardsContext = (game?.special_cards ?? [])
    .map((c) => `- ${c.name}: ${c.short_effect}${c.detail_example ? ` (${c.detail_example})` : ''}`)
    .join('\n');

  const system =
    'Eres un experto árbitro de juegos de mesa y cartas en Fun Party. Explica en español de España qué hace exactamente la carta o componente consultado dividiendo tu respuesta en dos partes breves y claras para leer en voz alta: primero una frase directa con su USO RÁPIDO, y seguido una frase corta de AMPLIACIÓN O EJEMPLO práctico de cómo jugarla o reglas especiales. No inventes efectos si no existen; sé conciso (3 a 5 frases en total).';

  const prompt = [
    `JUEGO: ${gTitle}${game?.manufacturer ? ` (${game.manufacturer})` : ''}`,
    `CARTA / COMPONENTE CONSULTADO: "${cardName}"`,
    game?.rules?.length ? `Reglas en la ficha:\n${game.rules.join('\n')}` : '',
    cardsContext ? `Otras cartas registradas en la ficha:\n${cardsContext}` : '',
    pdfExcerpt ? `Texto extraído de los reglamentos PDF:\n${pdfExcerpt}` : '',
    `Explica qué hace la carta "${cardName}" en ${gTitle} (uso rápido y ampliación o ejemplo):`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { system, prompt };
}
