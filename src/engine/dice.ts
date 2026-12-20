export type DiceFaceKey = 'black7' | 'red8' | 'j' | 'q' | 'k' | 'ace';

export interface DiceFaceSpec {
  key: DiceFaceKey;
  roundId: string;
  multiplier: number;
  name: string;
  shortName: string;
  voiceWords: string[];
}

export const DICE_FACES: readonly DiceFaceSpec[] = [
  {
    key: 'black7',
    roundId: 'dice-1',
    multiplier: 1,
    name: 'Negros (7 puntos negros)',
    shortName: 'Negros',
    voiceWords: ['negros', 'negro', 'sietes', 'siete', 'puntitos negros', 'puntos negros'],
  },
  {
    key: 'red8',
    roundId: 'dice-2',
    multiplier: 2,
    name: 'Rojos (8 puntos rojos)',
    shortName: 'Rojos',
    voiceWords: ['rojos', 'rojo', 'ochos', 'ocho', 'puntitos rojos', 'puntos rojos'],
  },
  {
    key: 'j',
    roundId: 'dice-3',
    multiplier: 3,
    name: 'J (Sota)',
    shortName: 'J',
    voiceWords: ['jotas', 'jota', 'sotas', 'sota', 'j'],
  },
  {
    key: 'q',
    roundId: 'dice-4',
    multiplier: 4,
    name: 'Q (Reina)',
    shortName: 'Q',
    voiceWords: ['damas', 'dama', 'reinas', 'reina', 'caballos', 'caballo', 'cus', 'cu', 'q'],
  },
  {
    key: 'k',
    roundId: 'dice-5',
    multiplier: 5,
    name: 'K (Rey)',
    shortName: 'K',
    voiceWords: ['reyes', 'rey', 'kas', 'ka', 'k'],
  },
  {
    key: 'ace',
    roundId: 'dice-6',
    multiplier: 6,
    name: 'Punto rojo (As)',
    shortName: 'As',
    voiceWords: ['ases', 'as', 'puntos rojos', 'punto rojo', 'circulos rojos', 'circulo rojo', 'comodines', 'comodin'],
  },
] as const;

export const DICE_FACE_BY_KEY: Record<DiceFaceKey, DiceFaceSpec> = Object.fromEntries(
  DICE_FACES.map((f) => [f.key, f]),
) as Record<DiceFaceKey, DiceFaceSpec>;

export const DICE_FACE_BY_ROUND_ID: Record<string, DiceFaceSpec> = Object.fromEntries(
  DICE_FACES.map((f) => [f.roundId, f]),
);
