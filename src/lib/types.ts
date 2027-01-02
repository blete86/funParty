import type {
  CustomGameSection,
  CustomGameSectionStyle,
  Entry,
  MatchOrigin,
  RulePdfLink,
  SpecialCard,
  SpecialCardMotif,
  SpecialCardShape,
} from '../engine/types';

export type {
  CustomGameSection,
  CustomGameSectionStyle,
  Entry,
  MatchOrigin,
  RulePdfLink,
  SpecialCard,
  SpecialCardMotif,
  SpecialCardShape,
};
export type ScoreMode = 'points' | 'countdown' | 'dice_matrix' | 'trick_bid';
export type WinCondition = 'high' | 'low';
export type EndType = 'target' | 'rounds' | 'manual' | 'zero';
export type EntryMode = 'round' | 'free';

export interface Game {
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
  rules_pdfs?: RulePdfLink[];
  rules_pdf_text?: string;
  local_pdf_name?: string | null;
  local_pdf_names?: string[];
  duration_text: string;
  components_text?: string;
  custom_sections?: CustomGameSection[];
  similar_games: { name: string; reason: string }[];
  special_cards?: SpecialCard[];
  special_cards_shape?: SpecialCardShape;
  deleted_card_ids?: string[];
  deleted_images?: string[];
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
}

export interface Player {
  id: string;
  name: string;
  avatar: string;
  color: string;
  favorite: boolean;
  favorite_order: number | null;
  created_at: string;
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
  is_cpu?: boolean;
  cpu_level?: 'normal' | 'expert';
}

export interface Round {
  id: string;
  entries: Entry[];
  double_penalty?: boolean;
  cards_dealt?: number | null;
}

export interface Match {
  id: string;
  game_id: string;
  game_name: string;
  game_emoji: string;
  game_color: string;
  match_origin?: MatchOrigin;
  tiebreak_notes?: Record<string, number>;
  settings: MatchSettings;
  players: MatchPlayer[];
  rounds: Round[];
  turn_offset: number;
  starter_decided?: boolean;
  status: 'active' | 'finished';
  manually_finished: boolean;
  winner_ids: string[];
  created_at: string;
  finished_at: string | null;
  totals: Record<string, number>;
  ranking: { player_id: string; total: number; position: number; delta: number | null }[];
  current_round: number;
  current_player_id: string | null;
  round_complete: boolean;
  alerts: string[];
  chart: { round: number; totals: Record<string, number> }[];
}

export interface StatsPlayerRow {
  player_id: string;
  name: string;
  avatar: string;
  color: string;
  played: number;
  wins: number;
  win_rate: number;
  current_streak: number;
  best_streak: number;
  best_score?: number | null;
  by_game: { game_id: string; game_name: string; game_emoji: string; played: number; wins: number; best: number | null }[];
}

export interface StatsRecentRow {
  id: string;
  game_name: string;
  game_emoji: string;
  game_color: string;
  match_origin?: MatchOrigin;
  finished_at: string | null;
  winner_names: string[];
  rounds: number;
  top_score?: number | null;
  vs_cpu?: boolean;
}

export interface ArcadeStatsSection {
  total_matches: number;
  finished_matches: number;
  vs_cpu_matches: number;
  record_score: number | null;
  record_player_name: string | null;
  players: {
    player_id: string;
    name: string;
    avatar: string;
    color: string;
    played: number;
    wins: number;
    win_rate: number;
    best_score: number | null;
  }[];
  recent: StatsRecentRow[];
}

export interface Stats {
  reset_at: string | null;
  can_undo_reset: boolean;
  total_matches: number;
  finished_matches: number;
  active_matches: number;
  players: StatsPlayerRow[];
  games: {
    game_id: string;
    game_name: string;
    game_emoji: string;
    game_color: string;
    played: number;
    top_player_id: string | null;
    top_player_wins: number;
    record_score: number | null;
    record_player_name: string | null;
    win_condition: WinCondition;
    entry_label: string;
  }[];
  recent: StatsRecentRow[];
  /** Estadísticas diferenciadas de partidas individuales / Modo Jugar (ej. Dados interactivo con o sin CPU). */
  arcade: ArcadeStatsSection;
}

export interface NewMatchInput {
  game_id: string;
  match_origin?: MatchOrigin;
  players: { id: string; color?: string; name?: string; avatar?: string; is_cpu?: boolean; cpu_level?: 'normal' | 'expert' }[];
  teams?: string[][];
  settings?: Partial<Pick<MatchSettings, 'mode' | 'win_condition' | 'end_type' | 'target_score' | 'rounds_count' | 'start_score' | 'alert_margin'>>;
}
