export type ScoreMode = 'points' | 'countdown' | 'dice_matrix';
export type WinCondition = 'high' | 'low';
export type EndType = 'target' | 'rounds' | 'manual' | 'zero';
export type EntryMode = 'round' | 'free';

export type SpecialCardMotif =
  | 'reverse'
  | 'skip'
  | 'draw2'
  | 'wild'
  | 'wild4'
  | 'flip'
  | 'bomb'
  | 'defuse'
  | 'nope'
  | 'attack'
  | 'shuffle'
  | 'peek'
  | 'steal'
  | 'shield'
  | 'pirate'
  | 'king'
  | 'mermaid'
  | 'organ'
  | 'virus'
  | 'medicine'
  | 'swap'
  | 'bonus'
  | 'star';

export interface RulePdfLink {
  id: string;
  title: string;
  url: string;
}

export interface SpecialCard {
  id: string;
  name: string;
  badge?: string;
  color?: string;
  motif?: SpecialCardMotif;
  image?: string | null;
  short_effect: string;
  detail_example?: string;
}

export interface MatchSettings {
  mode: ScoreMode;
  win_condition: WinCondition;
  end_type: EndType;
  target_score: number | null;
  rounds_count: number | null;
  start_score: number;
  entry_mode: EntryMode;
  entry_label: string;
  default_entry: number | null;
  alert_margin: number;
}

export interface MatchPlayer {
  id: string;
  name: string;
  avatar: string;
  color: string;
  member_ids: string[];
  member_names: string[];
}

export interface Entry {
  player_id: string;
  value: number;
}

export interface Round {
  id: string;
  entries: Entry[];
}

export type MatchStatus = 'active' | 'finished';

export interface MatchDoc {
  id: string;
  game_id: string;
  game_name: string;
  game_emoji: string;
  game_color: string;
  settings: MatchSettings;
  players: MatchPlayer[];
  rounds: Round[];
  turn_offset: number;
  starter_decided?: boolean;
  status: MatchStatus;
  manually_finished: boolean;
  winner_ids: string[];
  created_at: string;
  updated_at?: string;
  finished_at: string | null;
}

export interface RankingRow {
  player_id: string;
  total: number;
  position: number;
  delta: number | null;
}

export interface ChartPoint {
  round: number;
  totals: Record<string, number>;
}

export interface MatchView extends MatchDoc {
  totals: Record<string, number>;
  ranking: RankingRow[];
  current_round: number;
  current_player_id: string | null;
  round_complete: boolean;
  alerts: string[];
  chart: ChartPoint[];
}

export interface GameDoc {
  id: string;
  name: string;
  emoji: string;
  color: string;
  category: string;
  description: string;
  rules: string[];
  mode: ScoreMode;
  win_condition: WinCondition;
  end_type: EndType;
  target_score: number | null;
  target_by_players: Record<string, number>;
  rounds_count: number | null;
  start_scores: Record<string, number>;
  start_score_default: number;
  entry_mode: EntryMode;
  entry_label: string;
  default_entry: number | null;
  alert_margin: number;
  min_players: number;
  max_players: number;
  aliases: string[];
  manufacturer: string;
  objective: string;
  setup: string[];
  scoring_notes: string[];
  rules_url: string;
  rules_pdf_url?: string;
  /** Lista de enlaces PDF asociados (reglamento base, expansiones, FAQ, resumen...). */
  rules_pdfs?: RulePdfLink[];
  rules_pdf_text?: string;
  local_pdf_name?: string | null;
  /** Nombres de los archivos PDF subidos localmente a este juego en IndexedDB (`fun-party-pdfs`). */
  local_pdf_names?: string[];
  duration_text: string;
  similar_games: { name: string; reason: string }[];
  special_cards?: SpecialCard[];
  /** IDs de cartas especiales eliminadas explícitamente por el usuario para que jamás resuciten al sincronizar. */
  deleted_card_ids?: string[];
  /** URLs o huellas de imágenes eliminadas explícitamente por el usuario para que no vuelvan al sincronizar. */
  deleted_images?: string[];
  /** URLs de reglamentos PDF eliminados explícitamente por el usuario. */
  deleted_pdf_urls?: string[];
  image_url: string | null;
  images: string[];
  bgg_id: number | null;
  teams: boolean;
  is_custom: boolean;
  sort_order: number;
  hidden: boolean;
  ai_status: 'pending' | 'ready' | 'error' | null;
  ai_error: string | null;
  updated_at?: string;
}

export interface PlayerDoc {
  id: string;
  name: string;
  avatar: string;
  color: string;
  favorite: boolean;
  favorite_order: number | null;
  created_at: string;
  updated_at?: string;
}
