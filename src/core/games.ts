import type {
  CustomGameSection,
  CustomGameSectionStyle,
  GameDoc,
  RulePdfLink,
  SpecialCard,
  SpecialCardMotif,
  SpecialCardShape,
} from '../engine/types';
import { ensureVibrantGameColor } from '../lib/utils';
import { int, str, strList } from './validate';

const MODES = ['points', 'countdown', 'dice_matrix', 'trick_bid'] as const;
const CARD_SHAPES: readonly SpecialCardShape[] = ['rect', 'square'] as const;
const SECTION_STYLES: readonly CustomGameSectionStyle[] = ['numbered', 'stars', 'callout', 'inline_box', 'bullets'] as const;
const WINS = ['high', 'low'] as const;
const ENDS = ['target', 'rounds', 'manual', 'zero'] as const;
const ENTRIES = ['round', 'free'] as const;
const MOTIFS: readonly SpecialCardMotif[] = [
  'reverse', 'skip', 'draw2', 'wild', 'wild4', 'flip', 'bomb', 'defuse', 'nope', 'attack',
  'shuffle', 'peek', 'steal', 'shield', 'pirate', 'king', 'mermaid', 'organ', 'virus',
  'medicine', 'swap', 'bonus', 'star',
] as const;

/** Huella ligera de una imagen (URL completa o cabecera+cola+longitud en Base64) para registrar borrados sin guardar megabytes eliminados. */
export function imageSyncFingerprint(src: string): string {
  const s = (src || '').trim();
  if (!s) return '';
  if (!s.startsWith('data:')) return s.slice(0, 1000);
  return `b64:${s.length}:${s.slice(0, 64)}:${s.slice(-48)}`;
}

const pickEnum = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

function numMap(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (v && typeof v === 'object') {
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      const n = int(val);
      if (n !== null && /^\d+$/.test(k)) out[k] = n;
    }
  }
  return out;
}

export function applyGameFields(base: GameDoc, body: Record<string, unknown>): GameDoc {
  const g: GameDoc = { ...base };
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
  if (has('name')) g.name = str(body.name, 80) || g.name;
  if (has('emoji')) g.emoji = str(body.emoji, 16) || g.emoji;
  if (has('color')) g.color = ensureVibrantGameColor(str(body.color, 9), g.name);
  g.color = ensureVibrantGameColor(g.color, g.name);
  for (const k of ['category', 'description', 'manufacturer', 'objective', 'rules_url', 'duration_text'] as const)
    if (has(k)) g[k] = str(body[k], 2000);
  if (has('components_text')) g.components_text = str(body.components_text, 80);
  if (has('rules_pdf_url')) g.rules_pdf_url = str(body.rules_pdf_url, 2000);
  if (has('rules_pdfs') && Array.isArray(body.rules_pdfs)) {
    const cleanPdfs: RulePdfLink[] = [];
    (body.rules_pdfs as Record<string, unknown>[]).forEach((raw, idx) => {
      const u = str(raw?.url, 2000);
      if (!u) return;
      cleanPdfs.push({
        id: str(raw?.id, 60) || `pdf-url-${idx + 1}-${Date.now().toString(36)}`,
        title: str(raw?.title, 120) || u.split('/').pop() || `Reglamento ${idx + 1}`,
        url: u,
      });
    });
    const prevPdfUrls = (base.rules_pdfs ?? []).map((p) => p.url);
    if (base.rules_pdf_url?.trim()) prevPdfUrls.push(base.rules_pdf_url.trim());
    const nextPdfs = cleanPdfs.slice(0, 20);
    const nextUrlSet = new Set(nextPdfs.map((p) => p.url));
    const delPdfSet = new Set(
      has('deleted_pdf_urls') ? strList(body.deleted_pdf_urls, 80, 1000) : (base.deleted_pdf_urls ?? []),
    );
    for (const oldU of prevPdfUrls) {
      if (oldU && !nextUrlSet.has(oldU)) delPdfSet.add(oldU);
    }
    for (const activeU of nextUrlSet) {
      delPdfSet.delete(activeU);
    }
    g.rules_pdfs = nextPdfs;
    g.deleted_pdf_urls = [...delPdfSet].slice(-80);
    if (!has('rules_pdf_url')) {
      g.rules_pdf_url = g.rules_pdfs[0]?.url ?? '';
    }
  } else if (has('rules_pdf_url')) {
    const u = g.rules_pdf_url?.trim() || '';
    if (!u) {
      g.rules_pdfs = [];
    } else if (!(g.rules_pdfs ?? []).some((x) => x.url === u)) {
      g.rules_pdfs = [
        { id: `pdf-url-main`, title: u.split('/').pop() || 'Reglamento oficial', url: u },
        ...(g.rules_pdfs ?? []),
      ];
    }
  }
  if (has('rules_pdf_text')) g.rules_pdf_text = str(body.rules_pdf_text, 75000);
  if (has('local_pdf_name')) g.local_pdf_name = body.local_pdf_name ? str(body.local_pdf_name, 160) : null;
  if (has('local_pdf_names')) {
    g.local_pdf_names = strList(body.local_pdf_names, 25, 180);
    g.local_pdf_name = g.local_pdf_names[0] ?? null;
  }
  if (has('entry_label')) g.entry_label = str(body.entry_label, 24) || 'puntos';
  for (const k of ['rules', 'setup', 'scoring_notes', 'aliases'] as const) if (has(k)) g[k] = strList(body[k]);
  if (has('mode')) g.mode = pickEnum(body.mode, MODES, g.mode);
  if (has('special_cards_shape')) g.special_cards_shape = pickEnum(body.special_cards_shape, CARD_SHAPES, g.special_cards_shape ?? 'rect');
  if (has('win_condition')) g.win_condition = pickEnum(body.win_condition, WINS, g.win_condition);
  if (has('end_type')) g.end_type = pickEnum(body.end_type, ENDS, g.end_type);
  if (has('entry_mode')) g.entry_mode = pickEnum(body.entry_mode, ENTRIES, g.entry_mode);
  if (has('target_score')) g.target_score = int(body.target_score);
  if (has('rounds_count')) g.rounds_count = int(body.rounds_count);
  if (has('start_score_default')) g.start_score_default = int(body.start_score_default, 0) ?? 0;
  if (has('default_entry')) g.default_entry = int(body.default_entry);
  if (has('alert_margin')) g.alert_margin = int(body.alert_margin, 0) ?? 0;
  if (has('min_players')) g.min_players = Math.max(1, int(body.min_players, 2) ?? 2);
  if (has('max_players')) g.max_players = Math.max(g.min_players, int(body.max_players, 8) ?? 8);
  if (has('target_by_players')) g.target_by_players = numMap(body.target_by_players);
  if (has('start_scores')) g.start_scores = numMap(body.start_scores);
  if (has('teams')) g.teams = Boolean(body.teams);
  if (has('hidden')) g.hidden = Boolean(body.hidden);
  if (has('deleted_images')) g.deleted_images = strList(body.deleted_images, 120, 1100);
  if (has('images')) {
    const prevImgs = base.images ?? [];
    const nextImgs = strList(body.images, 60, 3_000_000);
    const nextFpSet = new Set(nextImgs.map(imageSyncFingerprint));
    const delSet = new Set(g.deleted_images ?? base.deleted_images ?? []);
    for (const oldSrc of prevImgs) {
      const fp = imageSyncFingerprint(oldSrc);
      if (fp && !nextFpSet.has(fp)) delSet.add(fp);
    }
    for (const curFp of nextFpSet) {
      delSet.delete(curFp);
    }
    g.images = nextImgs;
    g.deleted_images = [...delSet].slice(-120);
  }
  if (has('image_url')) g.image_url = str(body.image_url, 3_000_000) || null;
  if (has('bgg_id')) g.bgg_id = int(body.bgg_id);
  if (has('custom_sections') && Array.isArray(body.custom_sections)) {
    const cleanSections: CustomGameSection[] = [];
    (body.custom_sections as Record<string, unknown>[]).forEach((raw, idx) => {
      const title = str(raw?.title, 90);
      const items = strList(raw?.items, 40, 800);
      if (!title && !items.length) return;
      const st = pickEnum(raw?.style, SECTION_STYLES, 'numbered');
      const rawCol = str(raw?.color, 12);
      cleanSections.push({
        id: str(raw?.id, 60) || `sec-${idx + 1}-${Date.now().toString(36)}`,
        title: title || `Apartado ${idx + 1}`,
        style: st,
        ...(rawCol ? { color: rawCol } : {}),
        items,
      });
    });
    g.custom_sections = cleanSections.slice(0, 25);
  }
  if (has('similar_games') && Array.isArray(body.similar_games)) {
    g.similar_games = (body.similar_games as Record<string, unknown>[])
      .map((x) => ({ name: str(x?.name, 80), reason: str(x?.reason, 300) }))
      .filter((x) => Boolean(x.name))
      .slice(0, 8);
  }
  if (has('special_cards') && Array.isArray(body.special_cards)) {
    const cleanCards: SpecialCard[] = [];
    (body.special_cards as Record<string, unknown>[]).forEach((raw, idx) => {
      const cname = str(raw?.name, 80);
      const shortEff = str(raw?.short_effect, 240);
      if (!cname || !shortEff) return;
      const motif = MOTIFS.includes(raw?.motif as SpecialCardMotif) ? (raw.motif as SpecialCardMotif) : undefined;
      cleanCards.push({
        id: str(raw?.id, 60) || `card-${idx + 1}-${Date.now().toString(36)}`,
        name: cname,
        ...(raw?.badge ? { badge: str(raw.badge, 32) } : {}),
        ...(raw?.color ? { color: str(raw.color, 12) } : {}),
        ...(motif ? { motif } : {}),
        image: raw?.image ? str(raw.image, 1_500_000) : null,
        short_effect: shortEff,
        ...(raw?.detail_example ? { detail_example: str(raw.detail_example, 1200) } : {}),
      });
    });
    const prevCards = base.special_cards ?? [];
    const nextCards = cleanCards.slice(0, 40);
    const nextIds = new Set(nextCards.map((c) => c.id));
    const delCardSet = new Set(
      has('deleted_card_ids')
        ? strList(body.deleted_card_ids, 150, 80)
        : (base.deleted_card_ids ?? []),
    );
    for (const oldCard of prevCards) {
      if (oldCard.id && !nextIds.has(oldCard.id)) {
        delCardSet.add(oldCard.id);
      }
    }
    for (const activeId of nextIds) {
      delCardSet.delete(activeId);
    }
    g.special_cards = nextCards;
    g.deleted_card_ids = [...delCardSet].slice(-150);
  } else if (has('deleted_card_ids')) {
    g.deleted_card_ids = strList(body.deleted_card_ids, 150, 80);
  }
  if (has('ai_status')) g.ai_status = (['pending', 'ready', 'error'] as const).find((s) => s === body.ai_status) ?? null;
  if (has('ai_error')) g.ai_error = str(body.ai_error, 500) || null;
  if (g.mode === 'countdown') g.end_type = 'zero';
  else if (g.mode === 'dice_matrix') {
    g.end_type = 'rounds';
    g.rounds_count = 6;
    g.win_condition = 'high';
    g.default_entry = null;
  } else if (g.mode === 'trick_bid') {
    g.entry_mode = 'round';
    g.win_condition = 'low';
    g.default_entry = null;
    if (g.end_type === 'zero') g.end_type = 'target';
    if (g.end_type === 'target' && (!g.target_score || g.target_score <= 0)) g.target_score = 8;
  } else if (g.end_type === 'zero') g.end_type = 'target';
  return g;
}

export function blankGame(id: string, sortOrder: number): GameDoc {
  return {
    id,
    name: '',
    emoji: '🎴',
    color: '#8B5CF6',
    category: '',
    description: '',
    rules: [],
    mode: 'points',
    win_condition: 'high',
    end_type: 'target',
    target_score: 100,
    target_by_players: {},
    rounds_count: null,
    start_scores: {},
    start_score_default: 0,
    entry_mode: 'round',
    entry_label: 'puntos',
    default_entry: null,
    alert_margin: 10,
    min_players: 2,
    max_players: 8,
    aliases: [],
    manufacturer: '',
    objective: '',
    setup: [],
    scoring_notes: [],
    rules_url: '',
    rules_pdf_url: '',
    rules_pdfs: [],
    rules_pdf_text: '',
    local_pdf_name: null,
    local_pdf_names: [],
    duration_text: '25 min',
    components_text: '',
    custom_sections: [],
    similar_games: [],
    special_cards: [],
    special_cards_shape: 'rect',
    deleted_card_ids: [],
    deleted_images: [],
    deleted_pdf_urls: [],
    image_url: null,
    images: [],
    bgg_id: null,
    teams: false,
    is_custom: true,
    sort_order: sortOrder,
    hidden: false,
    ai_status: null,
    ai_error: null,
  };
}

export const sortGames = (games: GameDoc[]) => [...games].sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
