import type { Game, SpecialCard } from './types';
import { APP_VERSION, TEMPLATE_SCHEMA_VERSION } from './version';

const MASTER_TEMPLATE = {
  "_schema": "fun-party-game-template-v3",
  "_app": "Fun Party",
  "_app_version": "5.5.0",
  "_instrucciones_para_la_IA": {
    "rol_y_objetivo": "Actúa como un experto documentalista de juegos de mesa y cartas. Tu tarea es rellenar esta plantilla JSON con los datos oficiales, verificados y en español de España del juego (o juegos) que te pida el usuario, para importarlos directamente en la aplicación Fun Party.",
    "entrega_obligatoria": "DEBES DEVOLVER EL RESULTADO COMO UN ARCHIVO .JSON DESCARGABLE (por ejemplo: nombre-del-juego-funparty.json) codificado en UTF-8, con JSON 100 % válido (sin comentarios // ni comas finales). Conserva la matriz \"games\" con 1 objeto por cada juego solicitado (puedes eliminar este bloque \"_instrucciones_para_la_IA\" o dejarlo, la app acepta ambos).",
    "fuentes_de_busqueda": "NO te limites a una sola web: investiga libremente en cualquier fuente fiable disponible (webs oficiales del fabricante/editorial, reglamentos PDF oficiales, tiendas especializadas, reseñas detalladas con fotos de componentes, bases de datos lúdicas, etc.) hasta verificar las reglas exactas, imágenes reales y cartas especiales.",
    "limites_estrictos_de_extension_para_cuadrar_con_la_app": {
      "name": "Nombre comercial oficial del juego (máx. 60 caracteres).",
      "emoji": "Exactamente 1 emoji representativo del tema del juego.",
      "color": "Color de ACENTO VIVO y LUMINOSO en formato hexadecimal \"#RRGGBB\" acorde al arte del juego (ej. \"#10B981\" esmeralda, \"#F59E0B\" ámbar, \"#E11D48\" rubí, \"#8B5CF6\" violeta, \"#06B6D4\" cian). PROHIBIDO usar negro, carbón, gris oscuro o blanco (NUNCA uses \"#000000\", \"#18181B\", \"#111111\" ni \"#FFFFFF\"), porque este color tiñe los botones de Jugar, números de pasos y estrellas sobre fondo oscuro.",
      "category": "Categoría muy corta de 1 a 3 palabras (máx. 28 caracteres, ej. \"Cartas / Acción\", \"Bazas / Piratas\", \"Dados\").",
      "manufacturer": "Nombre de la editorial o fabricante principal (máx. 50 caracteres, ej. \"Cocktail Games / Zacatrus\").",
      "duration_text": "Duración media oficial indicada por el fabricante (formato corto, ej. \"15 min\" o \"20–30 min\").",
      "min_players_y_max_players": "Números enteros reales según la caja oficial (ej. min_players: 2, max_players: 6).",
      "teams": "Booleano (true solo si el juego es estrictamente por parejas/equipos; false en caso contrario).",
      "description": "Resumen atractivo de 1 o 2 frases cortas (MÁXIMO 200 caracteres en total).",
      "objective": "1 sola frase directa explicando cómo se gana (MÁXIMO 160 caracteres).",
      "setup": "Array de ENTRE 3 Y 5 pasos breves de preparación de la mesa. PROHIBIDO textos largos: máximo 140 caracteres por paso.",
      "rules": "Array de ENTRE 4 Y 7 pasos claros, ordenados y directos explicando el turno y desarrollo. PROHIBIDO reglamentos eternos: máximo 175 caracteres por paso.",
      "scoring_notes": "Array de ENTRE 2 Y 5 notas concisas sobre cómo se puntúa o desempata (máximo 150 caracteres por nota).",
      "similar_games": "Array de EXACTAMENTE 3 juegos similares: [{\"name\": \"Título\", \"reason\": \"1 frase de máx. 110 caracteres\"}].",
      "aliases": "Array de 2 a 5 variantes o sinónimos de cómo pronunciaría el usuario el juego por voz en español.",
      "components_text": "Cantidad oficial de cartas, dados o fichas del juego en formato corto (ej. \"108 cartas\", \"168 cartas\", \"5 dados\", \"28 fichas\").",
      "custom_sections": "Array opcional de apartados adicionales (ej. variantes oficiales, desempates especiales o modos extra) que aparecerán debajo de \"En Fun Party\" al pulsar «Ver más»: [{\"id\": \"sec-1\", \"title\": \"Variante Oficial\", \"style\": \"numbered\" | \"stars\" | \"callout\" | \"inline_box\" | \"bullets\", \"color\": \"#F59E0B\", \"items\": [\"Paso o nota 1\", \"Paso o nota 2\"]}]. Si no hacen falta, pon []."
    },
    "configuracion_del_motor_de_puntuacion": {
      "mode": "Usa \"points\" si se suman/restan puntos, cacharros o victorias; \"trick_bid\" si cada jugador apuesta cuántas bazas cree que va a ganar (0 a 7+) y recibe puntos de penalización por la diferencia entre su apuesta y las bazas ganadas (como Pili Pili o Pili Pili Extra Spicy); \"countdown\" si se empieza con un saldo/presupuesto que baja hasta 0; \"dice_matrix\" solo para póker de dados por símbolos.",
      "win_condition": "Usa \"high\" si gana quien tenga MÁS puntos/victorias; \"low\" si gana quien tenga MENOS puntos (ej. Skyjo, Chinchón, Cabo).",
      "end_type": "Usa \"target\" si acaba al alcanzar target_score; \"rounds\" si dura un nº fijo de rondas (rounds_count); \"zero\" si acaba al llegar a 0 (modo countdown); \"manual\" si termina cuando decidan los jugadores.",
      "target_score": "Número entero objetivo (ej. 500 en UNO, 100 en Skyjo, 3 si va por victorias de ronda) o null si no aplica.",
      "rounds_count": "Número entero de rondas fijas (ej. 10 en Skull King, 3 en Sushi Go!) o null si no aplica.",
      "start_score_default": "0 en juegos normales; o saldo inicial (ej. 100) si mode es \"countdown\".",
      "entry_mode": "Usa \"round\" si al acabar cada ronda se anotan los puntos de todos los jugadores; usa \"free\" si se anota a un jugador suelto en cualquier momento (ej. quien gana una mano rápida suma +1 victoria).",
      "entry_label": "Unidad corta en plural (\"puntos\", \"victorias\", \"monedas\", \"fichas\").",
      "default_entry": "Pon 1 SOLO si el juego consiste en sumar 1 victoria rápida con un botón directo; pon null si hay que teclear números de puntos.",
      "alert_margin": "Margen numérico para avisar cuando alguien esté cerca de cerrar/ganar (ej. 20 en juegos a 100-500 pts, 0 si no aplica)."
    },
    "imagenes_y_reglamento_pdf": {
      "image_url": "URL directa (https://...) verificada y pública de la PORTADA de la caja del juego (preferiblemente .jpg, .png o .webp, sin marcas de agua ni banners). Si no puedes verificar una URL real activa, pon null (NUNCA inventes URLs falsas).",
      "images": "Array de entre 1 y 8 URLs directas verificadas: la primera debe ser la portada de la caja y el resto fotos reales de las PIEZAS DEL INTERIOR (cartas desplegadas, dados, fichas o tablero). NUNCA inventes URLs que den error 404.",
      "rules_url": "URL de la página oficial del juego o su ficha de referencia.",
      "rules_pdf_url": "URL directa a un archivo .pdf público con el reglamento oficial (preferiblemente en español; si solo existe en inglés, válido). Si no existe URL directa verificada a un .pdf, déjalo en \"\".",
      "bgg_id": "Número entero con el ID oficial del juego en BoardGameGeek si existe (ej. 424816 para Jungo), o null si no tiene. Si dejas \"image_url\": null e \"images\": [], Fun Party usará automáticamente \"bgg_id\", \"rules_url\" y \"name\" al importar este JSON para buscar y descargar la portada real de la caja y las fotos de los componentes.",
      "rules_pdfs": "Array opcional de enlaces directos a archivos .pdf oficiales (reglamento base, expansiones, FAQ o guía rápida): [{\"id\": \"pdf-base\", \"title\": \"Reglamento Base\", \"url\": \"https://.../reglas.pdf\"}]. Si no hay URLs .pdf verificadas, pon []."
    },
    "cartas_especiales_o_componentes_clave": {
      "cuando_incluirlas": "Si el juego tiene cartas especiales, de acción, personajes con habilidad o fichas con efecto (ej. UNO, UNO Flip, Exploding Kittens/Minions, Virus!, Skull King, Cabo, Flip 7, Love Letter, Jungo, etc.), rellena el array \"special_cards\" con TODAS las cartas/piezas especiales relevantes (entre 2 y 12 cartas). Si es un juego abstracto sin cartas/piezas especiales, deja \"special_cards\": [].",
      "formato_de_cada_carta": {
        "id": "Identificador único corto en kebab-case (ej. \"uno-cambio-sentido\").",
        "name": "Nombre oficial de la carta o componente en español (máx. 45 caracteres).",
        "badge": "Etiqueta de 1 palabra del tipo de carta (ej. \"Acción\", \"Ataque\", \"Defensa\", \"Comodín\", \"Triunfo\", \"Habilidad\").",
        "color": "Color hexadecimal representativo de esa carta (\"#EF4444\" rojo, \"#3B82F6\" azul, \"#10B981\" verde, \"#F59E0B\" ámbar, \"#8B5CF6\" violeta, \"#18181B\" negro, \"#EC4899\" rosa, \"#06B6D4\" cian).",
        "motif": "Elige SIEMPRE uno de estos iconos vectoriales integrados para que la app dibuje una miniatura perfecta si no hay foto real: \"reverse\" | \"skip\" | \"draw2\" | \"wild\" | \"wild4\" | \"flip\" | \"bomb\" | \"defuse\" | \"nope\" | \"attack\" | \"shuffle\" | \"peek\" | \"steal\" | \"shield\" | \"pirate\" | \"king\" | \"mermaid\" | \"organ\" | \"virus\" | \"medicine\" | \"swap\" | \"bonus\" | \"star\".",
        "image": "URL directa (https://...) a la imagen recortada de esa carta concreta SOLO si es 100 % real y pública; en caso de duda pon null (la app generará automáticamente una miniatura ilustrada de naipe usando \"motif\" y \"color\", y el usuario podrá arrastrar su propia foto si quiere).",
        "short_effect": "Resumen ultra directo de qué hace la carta en pocas palabras (MÁXIMO 115 caracteres) para verlo de un vistazo durante la partida.",
        "detail_example": "Explicación ampliada de reglas de borde y 1 ejemplo rápido de jugada (MÁXIMO 320 caracteres) que se mostrará al pulsar «Ver más»."
      },
      "special_cards_shape": "Elige \"rect\" si las cartas del juego son rectangulares estándar (proporción fija 4:5, por defecto) o \"square\" si las cartas/losetas son cuadradas (proporción fija 1:1, ej. Friegas Tú)."
    }
  },
  "games": [
    {
      "name": "NOMBRE DEL JUEGO AQUÍ",
      "emoji": "🃏",
      "color": "#8B5CF6",
      "category": "Cartas / Acción",
      "manufacturer": "Nombre de la Editorial",
      "duration_text": "15–20 min",
      "min_players": 2,
      "max_players": 6,
      "teams": false,
      "description": "Breve descripción de 1 o 2 frases sobre la experiencia y mecánica principal del juego.",
      "objective": "Frase directa de 1 línea indicando la condición exacta para ganar la partida.",
      "setup": [
        "Paso 1 corto de preparación (ej. Baraja el mazo y reparte 7 cartas a cada jugador).",
        "Paso 2 corto de preparación (ej. Coloca el mazo en el centro y voltea la primera carta).",
        "Paso 3 corto de preparación (ej. Sortead en Fun Party quién empieza la primera ronda)."
      ],
      "rules": [
        "En tu turno realiza la acción principal explicada en menos de 175 caracteres.",
        "Explica de forma clara qué opciones tiene el jugador (jugar combo, robar, pasar, usar acción).",
        "Explica cómo interactúan las cartas especiales o reacciones fuera de turno si existen.",
        "Explica exactamente cuándo y cómo se cierra la ronda."
      ],
      "scoring_notes": [
        "Indica cuántos puntos vale cada tipo de carta o cómo se otorga la victoria de ronda.",
        "Indica cómo se resuelve un posible empate al final de la partida."
      ],
      "mode": "points",
      "win_condition": "high",
      "end_type": "target",
      "target_score": 200,
      "target_by_players": {},
      "rounds_count": null,
      "start_score_default": 0,
      "start_scores": {},
      "entry_mode": "round",
      "entry_label": "puntos",
      "default_entry": null,
      "alert_margin": 30,
      "aliases": [
        "nombre del juego",
        "variante hablada"
      ],
      "similar_games": [
        {
          "name": "Juego Similar 1",
          "reason": "Comparte la mecánica ágil de descarte y combos."
        },
        {
          "name": "Juego Similar 2",
          "reason": "Interacción constante y partidas de 15 minutos."
        },
        {
          "name": "Juego Similar 3",
          "reason": "Tensión similar al decidir cuándo cerrar la mano."
        }
      ],
      "image_url": null,
      "images": [],
      "rules_url": "",
      "rules_pdf_url": "",
      "bgg_id": null,
      "special_cards": [
        {
          "id": "ejemplo-carta-1",
          "name": "Nombre de Carta Especial",
          "badge": "Acción",
          "color": "#EF4444",
          "motif": "skip",
          "image": null,
          "short_effect": "Efecto corto de 1 línea para consultar de un vistazo durante la partida.",
          "detail_example": "Aclaración de reglas o ejemplo práctico que aparece al pulsar el botón Ver más."
        }
      ],
      "rules_pdfs": [],
      "special_cards_shape": "rect",
      "components_text": "108 cartas",
      "custom_sections": []
    }
  ]
} as const;

export function buildMasterGameTemplateObject() {
  return JSON.parse(JSON.stringify(MASTER_TEMPLATE));
}

export function exportGamesToJsonObject(games: Game[]) {
  return {
    _schema: TEMPLATE_SCHEMA_VERSION,
    _app: 'Fun Party',
    _app_version: APP_VERSION,
    exported_at: new Date().toISOString(),
    games: games.map((g) => ({
      name: g.name,
      emoji: g.emoji,
      color: g.color,
      category: g.category,
      manufacturer: g.manufacturer,
      duration_text: g.duration_text || '25 min',
      min_players: g.min_players,
      max_players: g.max_players,
      teams: g.teams,
      description: g.description,
      objective: g.objective,
      setup: g.setup,
      rules: g.rules,
      scoring_notes: g.scoring_notes,
      mode: g.mode,
      win_condition: g.win_condition,
      end_type: g.end_type,
      target_score: g.target_score,
      target_by_players: g.target_by_players ?? {},
      rounds_count: g.rounds_count,
      start_score_default: g.start_score_default,
      start_scores: g.start_scores ?? {},
      entry_mode: g.entry_mode,
      entry_label: g.entry_label,
      default_entry: g.default_entry,
      alert_margin: g.alert_margin,
      aliases: g.aliases,
      similar_games: g.similar_games ?? [],
      image_url: g.image_url,
      images: g.images ?? [],
      rules_url: g.rules_url ?? '',
      rules_pdf_url: g.rules_pdf_url ?? '',
      rules_pdfs: g.rules_pdfs ?? [],
      rules_pdf_text: g.rules_pdf_text ?? '',
      bgg_id: g.bgg_id,
      special_cards_shape: g.special_cards_shape ?? 'rect',
      special_cards: (g.special_cards ?? []) as SpecialCard[],
    })),
  };
}

export function parseImportedGamesJson(rawInput: unknown): Record<string, unknown>[] {
  let obj: unknown = rawInput;
  if (typeof rawInput === 'string') {
    const cleaned = rawInput
      .replace(/^\uFEFF/, '')
      .replace(/```(?:json)?\s*([\s\S]*?)```/i, '$1')
      .trim();
    obj = JSON.parse(cleaned);
  }
  if (!obj || typeof obj !== 'object') {
    throw new Error('El archivo JSON no contiene un objeto válido.');
  }

  const candidates: unknown[] = Array.isArray(obj)
    ? obj
    : Array.isArray((obj as { games?: unknown[] }).games)
      ? (obj as { games: unknown[] }).games
      : [obj];

  const valid = candidates.filter((item): item is Record<string, unknown> => {
    if (!item || typeof item !== 'object') return false;
    const n = String((item as { name?: unknown }).name ?? '').trim();
    return Boolean(n) && n !== 'NOMBRE DEL JUEGO AQUÍ';
  });

  if (!valid.length) {
    throw new Error(
      'No se encontró ningún juego relleno en el JSON (asegúrate de que la IA haya sustituido "NOMBRE DEL JUEGO AQUÍ" por los datos reales).',
    );
  }
  return valid;
}
