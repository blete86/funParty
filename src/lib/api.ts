import type { DiceFaceKey } from '../engine/dice';
import type { TrickBidRoundPayload } from '../engine/scoring';
import type { Game, Match, NewMatchInput, Player, Stats } from './types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Api {
  games: {
    list: () => Promise<Game[]>;
    get: (id: string) => Promise<Game>;
    integrations: () => Promise<{ ai: boolean; bgg: boolean }>;
    create: (body: Partial<Game>) => Promise<Game>;
    createWithAi: (name: string) => Promise<Game>;
    aiSheet: (name: string, context?: string) => Promise<Partial<Game>>;
    update: (id: string, body: Partial<Game>) => Promise<Game>;
    reset: (id: string) => Promise<Game>;
    importBgg: (id: string, url: string) => Promise<Game>;
    remove: (id: string) => Promise<{ ok: true }>;
  };
  players: {
    list: () => Promise<Player[]>;
    create: (body: Partial<Player>) => Promise<Player>;
    update: (id: string, body: Partial<Player>) => Promise<Player>;
    order: (ids: string[]) => Promise<Player[]>;
    remove: (id: string) => Promise<{ ok: true }>;
  };
  matches: {
    list: () => Promise<Match[]>;
    get: (id: string) => Promise<Match>;
    create: (body: NewMatchInput) => Promise<Match>;
    remove: (id: string) => Promise<{ ok: true }>;
    score: (id: string, player_id: string, value: number) => Promise<Match>;
    setDiceCell: (id: string, player_id: string, face: DiceFaceKey, count: number | null) => Promise<Match>;
    submitTrickBid: (id: string, payload: TrickBidRoundPayload, edit_round_id?: string | null) => Promise<Match>;
    setTiebreak: (id: string, notes: Record<string, number | null>) => Promise<Match>;
    setStarter: (id: string, starter_player_id: string | null) => Promise<Match>;
    skip: (id: string, target_player_id?: string) => Promise<Match>;
    undo: (id: string) => Promise<Match>;
    addRound: (id: string, entries: { player_id: string; value: number | null }[]) => Promise<Match>;
    editRound: (id: string, rid: string, entries: { player_id: string; value: number | null }[]) => Promise<Match>;
    deleteRound: (id: string, rid: string) => Promise<Match>;
    finish: (id: string) => Promise<Match>;
    reopen: (id: string) => Promise<Match>;
    rematch: (id: string) => Promise<Match>;
  };
  stats: {
    get: () => Promise<Stats>;
    reset: () => Promise<Stats>;
    undoReset: () => Promise<Stats>;
  };
  settings: {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string | null) => Promise<void>;
  };
}

export const LOCAL_MODE = true;

const uninitialized = (): never => {
  throw new ApiError(500, 'IndexedDB aún no se ha inicializado');
};

export let api: Api = {
  games: {
    list: async () => uninitialized(),
    get: async () => uninitialized(),
    integrations: async () => ({ ai: false, bgg: false }),
    create: async () => uninitialized(),
    createWithAi: async () => uninitialized(),
    aiSheet: async () => uninitialized(),
    update: async () => uninitialized(),
    reset: async () => uninitialized(),
    importBgg: async () => uninitialized(),
    remove: async () => uninitialized(),
  },
  players: {
    list: async () => uninitialized(),
    create: async () => uninitialized(),
    update: async () => uninitialized(),
    order: async () => uninitialized(),
    remove: async () => uninitialized(),
  },
  matches: {
    list: async () => uninitialized(),
    get: async () => uninitialized(),
    create: async () => uninitialized(),
    remove: async () => uninitialized(),
    score: async () => uninitialized(),
    setDiceCell: async () => uninitialized(),
    submitTrickBid: async () => uninitialized(),
    setTiebreak: async () => uninitialized(),
    setStarter: async () => uninitialized(),
    skip: async () => uninitialized(),
    undo: async () => uninitialized(),
    addRound: async () => uninitialized(),
    editRound: async () => uninitialized(),
    deleteRound: async () => uninitialized(),
    finish: async () => uninitialized(),
    reopen: async () => uninitialized(),
    rematch: async () => uninitialized(),
  },
  stats: {
    get: async () => uninitialized(),
    reset: async () => uninitialized(),
    undoReset: async () => uninitialized(),
  },
  settings: {
    get: async () => null,
    set: async () => uninitialized(),
  },
};

export function setApi(a: Api) {
  api = a;
}
