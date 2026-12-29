import { Bot, Check, Dices, Flame } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ARCADE_STORE_EVENT, clearArcadeSession, createArcadeSessionId, listArcadeSessionsForGame, loadArcadeGameConfig, loadArcadeSession, saveArcadeSession } from '../../lib/arcadeStore';
import { haptic, playVictorySound } from '../../lib/sound';
import { alpha, cn } from '../../lib/utils';
import { Die3DPip } from '../ArcadeVisuals3D';
import { PlayerAvatar } from '../PlayerAvatar';
import { Button } from '../ui/Button';
import {
  ArcadeMatchSetupCard,
  ArcadeTopBar,
  ArcadeVictoryBanner,
  playSoftDiceOrCardSound,
  recordArcadeResultInStats,
  type ArcadeSeat,
} from './ArcadeSetupAndFinish';

const randPip = () => Math.floor(Math.random() * 6) + 1;

// ============================================================================
// 1. GENERALA / YAHTZEE (5 Dados 3D · 11 Categorías)
// ============================================================================
type YahtzeeCatKey =
  | 'ones'
  | 'twos'
  | 'threes'
  | 'fours'
  | 'fives'
  | 'sixes'
  | 'three_kind'
  | 'four_kind'
  | 'full'
  | 'straight'
  | 'yahtzee';

const YAHTZEE_CATS: { key: YahtzeeCatKey; name: string; hint: string }[] = [
  { key: 'ones', name: 'Unos (1)', hint: 'Suma de todos los 1' },
  { key: 'twos', name: 'Doses (2)', hint: 'Suma de todos los 2' },
  { key: 'threes', name: 'Treses (3)', hint: 'Suma de todos los 3' },
  { key: 'fours', name: 'Cuatros (4)', hint: 'Suma de todos los 4' },
  { key: 'fives', name: 'Cincos (5)', hint: 'Suma de todos los 5' },
  { key: 'sixes', name: 'Seises (6)', hint: 'Suma de todos los 6' },
  { key: 'three_kind', name: 'Trío (3 iguales)', hint: 'Suma de los 5 dados' },
  { key: 'four_kind', name: 'Póker (4 iguales)', hint: 'Suma de los 5 dados' },
  { key: 'full', name: 'Full (3 + 2)', hint: '25 puntos fijos' },
  { key: 'straight', name: 'Escalera (5 seguidos)', hint: '35 puntos fijos' },
  { key: 'yahtzee', name: 'Generala (5 iguales)', hint: '50 puntos fijos' },
];

function evalYahtzeeCat(vals: number[], cat: YahtzeeCatKey): number {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  let sum = 0;
  for (const v of vals) {
    counts[v]++;
    sum += v;
  }
  const maxC = Math.max(...counts);
  const uniq = [...new Set(vals)].sort((a, b) => a - b).join('');

  switch (cat) {
    case 'ones':
      return counts[1] * 1;
    case 'twos':
      return counts[2] * 2;
    case 'threes':
      return counts[3] * 3;
    case 'fours':
      return counts[4] * 4;
    case 'fives':
      return counts[5] * 5;
    case 'sixes':
      return counts[6] * 6;
    case 'three_kind':
      return maxC >= 3 ? sum : 0;
    case 'four_kind':
      return maxC >= 4 ? sum : 0;
    case 'full':
      return maxC === 5 || (counts.includes(3) && counts.includes(2)) ? 25 : 0;
    case 'straight':
      return uniq === '12345' || uniq === '23456' || uniq === '13456' ? 35 : 0;
    case 'yahtzee':
      return maxC === 5 ? 50 : 0;
  }
}

interface YahtzeeSession {
  seats: ArcadeSeat[];
  scores: Record<string, Partial<Record<YahtzeeCatKey, number>>>;
  roundNum: number;
  turnIdx: number;
  rollsUsed: number;
  dice: { id: number; val: number; held: boolean }[];
  recordInStats: boolean;
  soundOn: boolean;
}

export function YahtzeeGame({
  initialSessionId,
  customCover,
  onBackToLobby,
}: {
  initialSessionId?: string | null;
  customCover?: string | null;
  onBackToLobby: () => void;
}) {
  const [sessionId, setSessionId] = useState<string>(() => initialSessionId || createArcadeSessionId('yahtzee'));
  const [savedList, setSavedList] = useState(() => listArcadeSessionsForGame('yahtzee'));
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');

  const [seats, setSeats] = useState<ArcadeSeat[]>([]);
  const [scores, setScores] = useState<Record<string, Partial<Record<YahtzeeCatKey, number>>>>({});
  const [roundNum, setRoundNum] = useState(1);
  const [turnIdx, setTurnIdx] = useState(0);
  const [rollsUsed, setRollsUsed] = useState(0);
  const [rolling, setRolling] = useState(false);
  const [dice, setDice] = useState(() => [0, 1, 2, 3, 4].map((i) => ({ id: i, val: i + 1, held: false })));
  const [recordInStats, setRecordInStats] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [savedDone, setSavedDone] = useState(false);
  const [cpuMsg, setCpuMsg] = useState<string | null>(null);
  const [yCfg, setYCfg] = useState(() => loadArcadeGameConfig('yahtzee'));
  useEffect(() => {
    const fn = () => setYCfg(loadArcadeGameConfig('yahtzee'));
    window.addEventListener(ARCADE_STORE_EVENT, fn);
    return () => window.removeEventListener(ARCADE_STORE_EVENT, fn);
  }, []);
  const maxRolls = yCfg.rollsPerTurn === 2 ? 2 : 3;
  const bonusThreshold = yCfg.upperBonusThreshold ?? 63;
  const bonusPts = yCfg.upperBonusPoints ?? 35;

  const curSeat = seats[turnIdx] ?? null;

  useEffect(() => {
    if (phase !== 'playing' || !seats.length) return;
    saveArcadeSession<YahtzeeSession>(
      'yahtzee',
      `Ronda ${roundNum} de ${YAHTZEE_CATS.length} · Turno de ${seats[turnIdx]?.name ?? ''}`,
      seats.map((s) => s.name).join(', '),
      { seats, scores, roundNum, turnIdx, rollsUsed, dice, recordInStats, soundOn },
      sessionId,
    );
  }, [sessionId, phase, seats, scores, roundNum, turnIdx, rollsUsed, dice, recordInStats, soundOn]);

  const totals = useMemo(() => {
    const out: Record<string, number> = {};
    for (const s of seats) {
      const row = scores[s.id] ?? {};
      const upper = (['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'] as YahtzeeCatKey[]).reduce(
        (a, k) => a + (row[k] ?? 0),
        0,
      );
      const bonus = upper >= bonusThreshold ? bonusPts : 0;
      const all = Object.values(row).reduce((a, b) => a + (b ?? 0), 0);
      out[s.id] = all + bonus;
    }
    return out;
  }, [seats, scores, bonusThreshold, bonusPts]);

  const ranking = useMemo(
    () => [...seats].map((s) => ({ seat: s, total: totals[s.id] ?? 0 })).sort((a, b) => b.total - a.total),
    [seats, totals],
  );

  function resetTurn() {
    setRollsUsed(0);
    setCpuMsg(null);
    setDice([0, 1, 2, 3, 4].map((i) => ({ id: i, val: (i % 6) + 1, held: false })));
  }

  function startNew(cfg: { seats: ArcadeSeat[]; recordInStats: boolean; soundOn: boolean }) {
    setSessionId(createArcadeSessionId('yahtzee'));
    const init: Record<string, Partial<Record<YahtzeeCatKey, number>>> = {};
    for (const s of cfg.seats) init[s.id] = {};
    setSeats(cfg.seats);
    setScores(init);
    setRecordInStats(cfg.recordInStats);
    setSoundOn(cfg.soundOn);
    setRoundNum(1);
    setTurnIdx(0);
    setSavedDone(false);
    resetTurn();
    setPhase('playing');
  }

  function roll(holdOverride?: Set<number>) {
    if (rolling || rollsUsed >= maxRolls) return;
    haptic(16);
    playSoftDiceOrCardSound(soundOn, 'dice');
    setRolling(true);
    setTimeout(() => {
      setDice((prev) =>
        prev.map((d) => {
          const keep = holdOverride ? holdOverride.has(d.id) : rollsUsed > 0 && d.held;
          return keep ? { ...d, held: true } : { ...d, val: randPip(), held: false };
        }),
      );
      setRollsUsed((r) => r + 1);
      setRolling(false);
    }, 340);
  }

  async function pickCategory(cat: YahtzeeCatKey) {
    if (!curSeat) return;
    const row = scores[curSeat.id] ?? {};
    if (row[cat] !== undefined) return;
    const pts = evalYahtzeeCat(
      dice.map((d) => d.val),
      cat,
    );
    haptic(14);
    const nextScores = { ...scores, [curSeat.id]: { ...row, [cat]: pts } };
    setScores(nextScores);
    if (!curSeat.isCpu) {
      toast.success(`${curSeat.name}: +${pts} pts en ${YAHTZEE_CATS.find((c) => c.key === cat)?.name}`);
    }

    if (turnIdx + 1 < seats.length) {
      setTurnIdx(turnIdx + 1);
      resetTurn();
    } else if (roundNum < YAHTZEE_CATS.length) {
      setRoundNum(roundNum + 1);
      setTurnIdx(0);
      resetTurn();
    } else {
      clearArcadeSession('yahtzee', sessionId);
      setSavedList(listArcadeSessionsForGame('yahtzee'));
      setPhase('finished');
      if (soundOn) playVictorySound();
      if (recordInStats) {
        const finalTots: Record<string, number> = {};
        for (const s of seats) {
          const r = nextScores[s.id] ?? {};
          const up = (['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'] as YahtzeeCatKey[]).reduce(
            (a, k) => a + (r[k] ?? 0),
            0,
          );
          finalTots[s.id] = Object.values(r).reduce((a, b) => a + (b ?? 0), 0) + (up >= bonusThreshold ? bonusPts : 0);
        }
        const id = await recordArcadeResultInStats({
          catalogGameId: 'cubilete',
          winCondition: 'high',
          seats,
          finalTotals: finalTots,
        });
        if (id) setSavedDone(true);
      }
    }
  }

  // CPU Yahtzee
  useEffect(() => {
    if (phase !== 'playing' || !curSeat?.isCpu || rolling) return;
    const used = scores[curSeat.id] ?? {};
    const avail = YAHTZEE_CATS.map((c) => c.key).filter((k) => used[k] === undefined);

    const t = setTimeout(() => {
      if (rollsUsed === 0) {
        setCpuMsg(`${curSeat.name} tira los 5 dados…`);
        roll(new Set());
        return;
      }
      const vals = dice.map((d) => d.val);
      // Si ya tiene Generala o Escalera o Full libre con puntos altos, se planta
      if (rollsUsed < maxRolls) {
        if ((used.yahtzee === undefined && evalYahtzeeCat(vals, 'yahtzee') === 50) ||
            (used.straight === undefined && evalYahtzeeCat(vals, 'straight') === 35)) {
          const cKey = used.yahtzee === undefined && evalYahtzeeCat(vals, 'yahtzee') === 50 ? 'yahtzee' : 'straight';
          void pickCategory(cKey);
          return;
        }
        // Apartar el valor más repetido
        const freq: Record<number, number> = {};
        for (const v of vals) freq[v] = (freq[v] ?? 0) + 1;
        const bestVal = Number(
          Object.entries(freq).sort((a, b) => b[1] - a[1] || Number(b[0]) - Number(a[0]))[0][0],
        );
        const holdSet = new Set(dice.filter((d) => d.val === bestVal).map((d) => d.id));
        const curHeld = new Set(dice.filter((d) => d.held).map((d) => d.id));
        const same = curHeld.size === holdSet.size && [...holdSet].every((id) => curHeld.has(id));
        if (!same) {
          setDice((prev) => prev.map((d) => ({ ...d, held: holdSet.has(d.id) })));
          setCpuMsg(`${curSeat.name} aparta los ${bestVal}s…`);
          return;
        }
        setCpuMsg(`${curSeat.name} lanza su ${rollsUsed + 1}ª tirada…`);
        roll(holdSet);
        return;
      }

      // Elegir mejor categoría disponible
      let bestCat = avail[0];
      let bestUtil = -Infinity;
      for (const k of avail) {
        let sc = evalYahtzeeCat(vals, k);
        if (k === 'yahtzee' && sc === 0 && avail.length > 1) sc -= 25;
        if (sc > bestUtil) {
          bestUtil = sc;
          bestCat = k;
        }
      }
      setCpuMsg(`${curSeat.name} anota en ${YAHTZEE_CATS.find((c) => c.key === bestCat)?.name}`);
      void pickCategory(bestCat);
    }, 680);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, curSeat?.id, rollsUsed, rolling, dice]);

  function resumeYahtzee(sid?: string) {
    const env = loadArcadeSession<YahtzeeSession>('yahtzee', sid);
    if (!env) return;
    setSessionId(env.summary.sessionId);
    setSeats(env.state.seats);
          setScores(env.state.scores);
          setRoundNum(env.state.roundNum);
          setTurnIdx(env.state.turnIdx);
          setRollsUsed(env.state.rollsUsed);
          setDice(env.state.dice);
          setRecordInStats(env.state.recordInStats);
    setSoundOn(env.state.soundOn);
    setPhase('playing');
  }

  useEffect(() => {
    if (initialSessionId && phase === 'setup') resumeYahtzee(initialSessionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSessionId]);

  if (phase === 'setup') {
    return (
      <ArcadeMatchSetupCard
        gameId="yahtzee"
        customCover={customCover}
        savedSessionsList={savedList}
        maxPlayers={6}
        onBackToLobby={onBackToLobby}
        onResumeSaved={(sid) => resumeYahtzee(sid)}
        onDiscardSaved={(sid) => {
          clearArcadeSession('yahtzee', sid);
          setSavedList(listArcadeSessionsForGame('yahtzee'));
        }}
        onStartNew={startNew}
        rulesHighlight={
          <p>
            <b>11 rondas · 3 tiradas por turno:</b> Rellena las 11 combinaciones clásicas (si sumas 63 o más entre Unos y
            Seises obtienes un <b>Bono automático de +35 puntos</b>).
          </p>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <ArcadeTopBar
        gameId="yahtzee"
        eyebrow={phase === 'finished' ? 'Partida finalizada' : `Ronda ${roundNum} de ${YAHTZEE_CATS.length} · Generala 3D`}
        title={phase === 'finished' ? `🏆 Ganador: ${ranking[0]?.seat.name}` : `Turno de ${curSeat?.name ?? ''}`}
        soundOn={soundOn}
        onToggleSound={() => setSoundOn((s) => !s)}
        onBackToLobby={onBackToLobby}
        onRestartSetup={() => {
          setSavedList(listArcadeSessionsForGame('yahtzee'));
          setPhase('setup');
        }}
      />

      {phase === 'finished' && (
        <ArcadeVictoryBanner
          ranking={ranking}
          savedToStats={savedDone}
          onRematch={() => startNew({ seats, recordInStats, soundOn })}
          onChangeSetup={() => setPhase('setup')}
          onBackToLobby={onBackToLobby}
        />
      )}

      {phase === 'playing' && curSeat && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="card flex flex-col justify-between space-y-4 p-4 lg:col-span-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <PlayerAvatar avatar={curSeat.avatar} color={curSeat.color} size="md" />
                <div>
                  <p className="font-extrabold text-zinc-50">{curSeat.name}</p>
                  <p className="text-xs text-zinc-400">Total: {totals[curSeat.id] ?? 0} pts</p>
                </div>
              </div>
              <span className="rounded-full border border-blue-400/40 bg-blue-500/15 px-3 py-1 font-mono text-xs font-bold text-blue-200">
                Tirada {rollsUsed}/{maxRolls}
              </span>
            </div>

            <div
              role={!curSeat.isCpu && rollsUsed === 0 && !rolling ? 'button' : undefined}
              tabIndex={!curSeat.isCpu && rollsUsed === 0 && !rolling ? 0 : undefined}
              onClick={() => {
                if (!curSeat.isCpu && rollsUsed === 0 && !rolling) roll();
              }}
              className={cn(
                'flex min-h-[185px] flex-wrap items-center justify-center gap-3 rounded-3xl border-2 border-blue-500/30 bg-gradient-to-b from-blue-950/50 to-zinc-950 p-4',
                !curSeat.isCpu && rollsUsed === 0 && !rolling && 'cursor-pointer hover:border-blue-400/70',
              )}
            >
              {rollsUsed === 0 && !rolling ? (
                <div className="space-y-2 text-center select-none">
                  <Dices className="mx-auto size-11 text-blue-400" />
                  <p className="text-sm font-bold text-zinc-200">Toca aquí o pulsa «Tirar los 5 dados» para empezar</p>
                </div>
              ) : (
                dice.map((d, i) => (
                  <button
                    key={d.id}
                    type="button"
                    disabled={curSeat.isCpu || rolling || rollsUsed === 0 || rollsUsed >= maxRolls}
                    onClick={() => {
                      haptic(8);
                      setDice((prev) => prev.map((x) => (x.id === d.id ? { ...x, held: !x.held } : x)));
                    }}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <Die3DPip
                      value={d.val}
                      held={d.held}
                      rolling={rolling && !(rollsUsed > 0 && d.held)}
                      delayIdx={i}
                    />
                    {rollsUsed < maxRolls && (
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[9px] font-black uppercase',
                          d.held ? 'bg-amber-400 text-zinc-950' : 'bg-white/10 text-zinc-300',
                        )}
                      >
                        {d.held ? 'Fijo' : 'Tirar'}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>

            {curSeat.isCpu ? (
              <div className="flex h-11 items-center justify-center gap-2 rounded-2xl border border-cyan-500/35 bg-cyan-500/10 text-xs font-bold text-cyan-200">
                <Bot className="size-4 animate-bounce" /> {cpuMsg || 'Pensando…'}
              </div>
            ) : (
              <Button
                className="h-12 w-full bg-blue-600 text-base hover:bg-blue-500"
                disabled={rolling || rollsUsed >= maxRolls || (rollsUsed > 0 && dice.every((d) => d.held))}
                onClick={() => roll()}
              >
                <Dices className="size-5" />
                {rollsUsed === 0 ? 'Tirar los 5 dados' : rollsUsed < maxRolls ? `Lanzar (${rollsUsed + 1}ª tirada)` : 'Elige categoría →'}
              </Button>
            )}
          </div>

          <div className="card max-h-[430px] space-y-1.5 overflow-y-auto p-3.5 lg:col-span-6">
            <p className="mb-1 text-xs font-extrabold tracking-wider text-zinc-300 uppercase">
              Categorías (toca una libre para anotar)
            </p>
            {YAHTZEE_CATS.map((cat) => {
              const usedVal = scores[curSeat.id]?.[cat.key];
              const isUsed = usedVal !== undefined;
              const live = rollsUsed > 0 ? evalYahtzeeCat(dice.map((d) => d.val), cat.key) : 0;
              const canPick = !curSeat.isCpu && rollsUsed > 0 && !rolling && !isUsed;

              return (
                <button
                  key={cat.key}
                  type="button"
                  disabled={!canPick}
                  onClick={() => void pickCategory(cat.key)}
                  className={cn(
                    'flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition-colors',
                    isUsed
                      ? 'border-line/40 bg-surface-2/20 opacity-50'
                      : canPick && live > 0
                        ? 'border-blue-400/50 bg-blue-500/15 hover:bg-blue-500/25'
                        : 'border-line bg-surface-2/40',
                  )}
                >
                  <div>
                    <p className="font-extrabold text-zinc-100">{cat.name}</p>
                    <p className="text-[10px] text-zinc-400">{cat.hint}</p>
                  </div>
                  <span
                    className={cn(
                      'rounded-lg px-2.5 py-1 font-mono font-extrabold',
                      isUsed ? 'bg-surface-3 text-zinc-400' : live > 0 ? 'bg-emerald-600 text-white' : 'bg-surface-3 text-zinc-400',
                    )}
                  >
                    {isUsed ? `✓ ${usedVal}` : `+${live}`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. FARKLE · 5.000 (6 Dados 3D · Push-your-luck / Tienta la suerte)
// ============================================================================
function scoreFarkleSelection(vals: number[]): { points: number; validAllUsed: boolean } {
  if (!vals.length) return { points: 0, validAllUsed: false };
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const v of vals) counts[v]++;

  if (vals.length === 6) {
    if (counts.slice(1).every((c) => c === 1)) return { points: 1500, validAllUsed: true };
    if (counts.filter((c) => c === 2).length === 3) return { points: 1500, validAllUsed: true };
  }

  let pts = 0;
  let usedDice = 0;
  for (let face = 1; face <= 6; face++) {
    const c = counts[face];
    if (c >= 3) {
      const base = face === 1 ? 1000 : face * 100;
      pts += base * Math.pow(2, c - 3);
      usedDice += c;
    } else if (face === 1 && c > 0) {
      pts += c * 100;
      usedDice += c;
    } else if (face === 5 && c > 0) {
      pts += c * 50;
      usedDice += c;
    }
  }
  return { points: pts, validAllUsed: pts > 0 && usedDice === vals.length };
}

function hasAnyFarkleScore(vals: number[]): boolean {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const v of vals) counts[v]++;
  if (counts[1] > 0 || counts[5] > 0) return true;
  if (counts.some((c) => c >= 3)) return true;
  if (vals.length === 6 && counts.filter((c) => c === 2).length === 3) return true;
  return false;
}

interface FarkleDie {
  id: number;
  val: number;
  bankedInTurn: boolean;
  selectedNow: boolean;
}

interface FarkleSession {
  seats: ArcadeSeat[];
  totals: Record<string, number>;
  turnIdx: number;
  turnPoints: number;
  rolledOnce: boolean;
  farkled: boolean;
  dice: FarkleDie[];
  targetGoal: number;
  recordInStats: boolean;
  soundOn: boolean;
}

export function FarkleGame({
  initialSessionId,
  customCover,
  onBackToLobby,
}: {
  initialSessionId?: string | null;
  customCover?: string | null;
  onBackToLobby: () => void;
}) {
  const [sessionId, setSessionId] = useState<string>(() => initialSessionId || createArcadeSessionId('farkle'));
  const [savedList, setSavedList] = useState(() => listArcadeSessionsForGame('farkle'));
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');

  const [seats, setSeats] = useState<ArcadeSeat[]>([]);
  const [totals, setTotals] = useState<Record<string, number>>({});
  const [turnIdx, setTurnIdx] = useState(0);
  const [turnPoints, setTurnPoints] = useState(0);
  const [rolledOnce, setRolledOnce] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [farkled, setFarkled] = useState(false);
  const [dice, setDice] = useState<FarkleDie[]>(() =>
    [0, 1, 2, 3, 4, 5].map((i) => ({ id: i, val: i + 1, bankedInTurn: false, selectedNow: false })),
  );
  const [fCfg, setFCfg] = useState(() => loadArcadeGameConfig('farkle'));
  useEffect(() => {
    const fn = () => setFCfg(loadArcadeGameConfig('farkle'));
    window.addEventListener(ARCADE_STORE_EVENT, fn);
    return () => window.removeEventListener(ARCADE_STORE_EVENT, fn);
  }, []);
  const targetGoal = fCfg.targetScore ?? 5000;
  const [recordInStats, setRecordInStats] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [savedDone, setSavedDone] = useState(false);
  const [cpuMsg, setCpuMsg] = useState<string | null>(null);

  const curSeat = seats[turnIdx] ?? null;

  useEffect(() => {
    if (phase !== 'playing' || !seats.length) return;
    saveArcadeSession<FarkleSession>(
      'farkle',
      `Meta ${targetGoal} pts · Turno de ${seats[turnIdx]?.name ?? ''}`,
      seats.map((s) => s.name).join(', '),
      { seats, totals, turnIdx, turnPoints, rolledOnce, farkled, dice, targetGoal, recordInStats, soundOn },
      sessionId,
    );
  }, [sessionId, phase, seats, totals, turnIdx, turnPoints, rolledOnce, farkled, dice, recordInStats, soundOn]);

  const ranking = useMemo(
    () => [...seats].map((s) => ({ seat: s, total: totals[s.id] ?? 0 })).sort((a, b) => b.total - a.total),
    [seats, totals],
  );

  const selectedVals = dice.filter((d) => !d.bankedInTurn && d.selectedNow).map((d) => d.val);
  const selEval = scoreFarkleSelection(selectedVals);

  function resetTurn() {
    setTurnPoints(0);
    setRolledOnce(false);
    setFarkled(false);
    setCpuMsg(null);
    setDice([0, 1, 2, 3, 4, 5].map((i) => ({ id: i, val: i + 1, bankedInTurn: false, selectedNow: false })));
  }

  function nextPlayer() {
    setTurnIdx((idx) => (idx + 1) % seats.length);
    resetTurn();
  }

  function startNew(cfg: { seats: ArcadeSeat[]; recordInStats: boolean; soundOn: boolean }) {
    setSessionId(createArcadeSessionId('farkle'));
    const init: Record<string, number> = {};
    for (const s of cfg.seats) init[s.id] = 0;
    setSeats(cfg.seats);
    setTotals(init);
    setRecordInStats(cfg.recordInStats);
    setSoundOn(cfg.soundOn);
    setTurnIdx(0);
    setSavedDone(false);
    resetTurn();
    setPhase('playing');
  }

  function rollActiveDice(lockCurrentSelectionFirst: boolean) {
    if (rolling) return;
    let addedPts = 0;
    let baseDice = dice;

    if (lockCurrentSelectionFirst) {
      if (!selEval.validAllUsed) {
        return toast.error('Selecciona solo dados que puntúen (1s, 5s, tríos o escalera).');
      }
      addedPts = selEval.points;
      baseDice = dice.map((d) => (d.selectedNow ? { ...d, bankedInTurn: true, selectedNow: false } : d));
      // Dados calientes: si los 6 dados quedaron apartados puntuando, ¡se liberan los 6 para seguir sumando!
      if (baseDice.every((d) => d.bankedInTurn)) {
        baseDice = baseDice.map((d) => ({ ...d, bankedInTurn: false, selectedNow: false }));
        if (!curSeat?.isCpu) toast.success('🔥 ¡6 dados calientes! Vuelves a tirar los 6 dados.');
      }
    }

    const nextTurnPts = turnPoints + addedPts;
    setTurnPoints(nextTurnPts);
    haptic(18);
    playSoftDiceOrCardSound(soundOn, 'dice');
    setRolling(true);

    setTimeout(() => {
      const rolled = baseDice.map((d) => (d.bankedInTurn ? d : { ...d, val: randPip(), selectedNow: false }));
      setDice(rolled);
      setRolledOnce(true);
      setRolling(false);

      const activeVals = rolled.filter((d) => !d.bankedInTurn).map((d) => d.val);
      if (!hasAnyFarkleScore(activeVals)) {
        setFarkled(true);
        setTurnPoints(0);
        if (!curSeat?.isCpu) toast.error('💥 ¡Farkle! Ningún dado puntúa (pierdes los puntos del turno).');
        setTimeout(() => nextPlayer(), 1300);
      }
    }, 360);
  }

  async function bankAndStand(extraFromSelection = 0) {
    if (!curSeat) return;
    const gain = turnPoints + extraFromSelection;
    if (gain <= 0) return;
    haptic(18);
    const newTot = (totals[curSeat.id] ?? 0) + gain;
    const nextTotals = { ...totals, [curSeat.id]: newTot };
    setTotals(nextTotals);

    if (!curSeat.isCpu) toast.success(`${curSeat.name} guarda +${gain} pts (Total: ${newTot})`);

    if (newTot >= targetGoal) {
      clearArcadeSession('farkle', sessionId);
      setSavedList(listArcadeSessionsForGame('farkle'));
      setPhase('finished');
      if (soundOn) playVictorySound();
      if (recordInStats) {
        const id = await recordArcadeResultInStats({
          catalogGameId: 'cubilete',
          winCondition: 'high',
          seats,
          finalTotals: nextTotals,
        });
        if (id) setSavedDone(true);
      }
      return;
    }
    nextPlayer();
  }

  // CPU Farkle
  useEffect(() => {
    if (phase !== 'playing' || !curSeat?.isCpu || rolling || farkled) return;
    const t = setTimeout(() => {
      if (!rolledOnce) {
        setCpuMsg(`${curSeat.name} lanza los 6 dados…`);
        rollActiveDice(false);
        return;
      }
      // Seleccionar todos los dados puntuables disponibles
      const unbanked = dice.filter((d) => !d.bankedInTurn);
      const counts = [0, 0, 0, 0, 0, 0, 0];
      for (const d of unbanked) counts[d.val]++;
      const pickIds = new Set<number>();
      const allScoring = scoreFarkleSelection(unbanked.map((d) => d.val)).validAllUsed;
      if (allScoring) {
        unbanked.forEach((d) => pickIds.add(d.id));
      } else {
        for (const d of unbanked) {
          if (counts[d.val] >= 3 || d.val === 1 || d.val === 5) pickIds.add(d.id);
        }
      }

      const curSel = new Set(unbanked.filter((d) => d.selectedNow).map((d) => d.id));
      const same = curSel.size === pickIds.size && [...pickIds].every((id) => curSel.has(id));
      if (!same) {
        setDice((prev) => prev.map((d) => (d.bankedInTurn ? d : { ...d, selectedNow: pickIds.has(d.id) })));
        setCpuMsg(`${curSeat.name} aparta dados puntuables…`);
        return;
      }

      const ptsNow = scoreFarkleSelection(unbanked.filter((d) => pickIds.has(d.id)).map((d) => d.val)).points;
      const totalTurnIfStand = turnPoints + ptsNow;
      const remainingDiceCount = unbanked.length - pickIds.size;
      const reachesWin = (totals[curSeat.id] ?? 0) + totalTurnIfStand >= targetGoal;

      if (reachesWin || (remainingDiceCount > 0 && remainingDiceCount <= 2 && totalTurnIfStand >= 350) || totalTurnIfStand >= 650) {
        setCpuMsg(`${curSeat.name} se planta y asegura +${totalTurnIfStand} pts`);
        void bankAndStand(ptsNow);
      } else {
        setCpuMsg(`${curSeat.name} arriesga y vuelve a tirar…`);
        rollActiveDice(true);
      }
    }, 760);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, curSeat?.id, rolledOnce, rolling, farkled, dice, turnPoints]);

  function resumeFarkle(sid?: string) {
    const env = loadArcadeSession<FarkleSession>('farkle', sid);
    if (!env) return;
    setSessionId(env.summary.sessionId);
          setSeats(env.state.seats);
          setTotals(env.state.totals);
          setTurnIdx(env.state.turnIdx);
          setTurnPoints(env.state.turnPoints);
          setRolledOnce(env.state.rolledOnce);
          setFarkled(env.state.farkled);
    setDice(env.state.dice);
    setRecordInStats(env.state.recordInStats);
    setSoundOn(env.state.soundOn);
    setPhase('playing');
  }

  useEffect(() => {
    if (initialSessionId && phase === 'setup') resumeFarkle(initialSessionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSessionId]);

  if (phase === 'setup') {
    return (
      <ArcadeMatchSetupCard
        gameId="farkle"
        customCover={customCover}
        savedSessionsList={savedList}
        maxPlayers={6}
        onBackToLobby={onBackToLobby}
        onResumeSaved={(sid) => resumeFarkle(sid)}
        onDiscardSaved={(sid) => {
          clearArcadeSession('farkle', sid);
          setSavedList(listArcadeSessionsForGame('farkle'));
        }}
        onStartNew={startNew}
        rulesHighlight={
          <p>
            <b>Meta 5.000 puntos:</b> Cada <b>1 = 100 pts</b>, cada <b>5 = 50 pts</b>, Trío de 1s = <b>1.000 pts</b>,
            otros Tríos = <b>cara × 100</b> (4 iguales duplica, Escalera 1-6 o 3 parejas = 1.500 pts). Si tiras y no
            sale nada puntuable haces <b>Farkle</b> y pierdes lo acumulado en ese turno.
          </p>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <ArcadeTopBar
        gameId="farkle"
        eyebrow={`Farkle · Meta ${targetGoal} pts`}
        title={phase === 'finished' ? `🏆 Ganador: ${ranking[0]?.seat.name}` : `Turno de ${curSeat?.name ?? ''}`}
        soundOn={soundOn}
        onToggleSound={() => setSoundOn((s) => !s)}
        onBackToLobby={onBackToLobby}
        onRestartSetup={() => {
          setSavedList(listArcadeSessionsForGame('farkle'));
          setPhase('setup');
        }}
      />

      {phase === 'finished' && (
        <ArcadeVictoryBanner
          ranking={ranking}
          savedToStats={savedDone}
          onRematch={() => startNew({ seats, recordInStats, soundOn })}
          onChangeSetup={() => setPhase('setup')}
          onBackToLobby={onBackToLobby}
        />
      )}

      {phase === 'playing' && curSeat && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {seats.map((s, idx) => (
              <div
                key={s.id}
                className={cn(
                  'flex items-center gap-2 rounded-2xl border px-3 py-2 text-xs',
                  idx === turnIdx ? 'border-2 bg-surface shadow-md' : 'border-line bg-surface-2/40 opacity-80',
                )}
                style={idx === turnIdx ? { borderColor: s.color } : undefined}
              >
                <PlayerAvatar avatar={s.avatar} color={s.color} size="sm" />
                <div>
                  <p className="font-bold text-zinc-100">{s.name}</p>
                  <p className="font-mono text-sm font-black" style={{ color: s.color }}>
                    {totals[s.id] ?? 0} / {targetGoal}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="card space-y-4 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-zinc-300">
                Puntos acumulados en este turno:{' '}
                <b className="font-mono text-base text-amber-300">
                  {turnPoints + (selEval.validAllUsed ? selEval.points : 0)} pts
                </b>
              </span>
              {selEval.points > 0 && (
                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-300">
                  Selección actual: +{selEval.points} pts {selEval.validAllUsed ? '✓' : '(quita dados que no puntúan)'}
                </span>
              )}
            </div>

            <div
              role={!curSeat.isCpu && !rolledOnce && !rolling ? 'button' : undefined}
              tabIndex={!curSeat.isCpu && !rolledOnce && !rolling ? 0 : undefined}
              onClick={() => {
                if (!curSeat.isCpu && !rolledOnce && !rolling) rollActiveDice(false);
              }}
              className={cn(
                'flex min-h-[185px] flex-wrap items-center justify-center gap-3 rounded-3xl border-2 border-orange-500/30 bg-gradient-to-b from-orange-950/40 to-zinc-950 p-4',
                !curSeat.isCpu && !rolledOnce && !rolling && 'cursor-pointer hover:border-orange-400/70',
              )}
            >
              {!rolledOnce && !rolling ? (
                <div className="space-y-2 text-center select-none">
                  <Dices className="mx-auto size-11 text-orange-400" />
                  <p className="text-sm font-bold text-zinc-200">Toca aquí o pulsa «Lanzar los 6 dados» para empezar</p>
                </div>
              ) : (
                dice.map((d, i) => (
                  <button
                    key={d.id}
                    type="button"
                    disabled={curSeat.isCpu || rolling || d.bankedInTurn || farkled}
                    onClick={() => {
                      haptic(8);
                      setDice((prev) => prev.map((x) => (x.id === d.id ? { ...x, selectedNow: !x.selectedNow } : x)));
                    }}
                    className={cn('flex flex-col items-center gap-1.5', d.bankedInTurn && 'opacity-55')}
                  >
                    <Die3DPip
                      value={d.val}
                      held={d.selectedNow}
                      banked={d.bankedInTurn}
                      accentHex="#F97316"
                      rolling={rolling && !d.bankedInTurn}
                      delayIdx={i}
                    />
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[9px] font-black uppercase',
                        d.bankedInTurn
                          ? 'bg-amber-700/60 text-amber-200'
                          : d.selectedNow
                            ? 'bg-amber-400 text-zinc-950'
                            : 'bg-white/10 text-zinc-300',
                      )}
                    >
                      {d.bankedInTurn ? 'Guardado' : d.selectedNow ? 'Apartado' : 'Mesa'}
                    </span>
                  </button>
                ))
              )}
            </div>

            {farkled ? (
              <div className="rounded-2xl border border-rose-500/50 bg-rose-500/15 py-3 text-center text-sm font-black text-rose-200">
                💥 ¡FARKLE! Sin combinación puntuable · Pasando turno…
              </div>
            ) : curSeat.isCpu ? (
              <div className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-cyan-500/35 bg-cyan-500/10 text-xs font-bold text-cyan-200">
                <Bot className="size-4 animate-bounce" /> {cpuMsg || 'Jugando…'}
              </div>
            ) : !rolledOnce ? (
              <Button className="h-12 w-full bg-orange-600 text-base hover:bg-orange-500" onClick={() => rollActiveDice(false)}>
                <Dices className="size-5" /> Lanzar los 6 dados
              </Button>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  className="h-12 bg-orange-600 hover:bg-orange-500"
                  disabled={rolling || !selEval.validAllUsed}
                  onClick={() => rollActiveDice(true)}
                >
                  <Flame className="size-4" /> Apartar (+{selEval.validAllUsed ? selEval.points : 0}) y seguir tirando
                </Button>
                <Button
                  variant="secondary"
                  className="h-12 border-emerald-500/50 bg-emerald-600/25 font-extrabold text-emerald-100 hover:bg-emerald-600/40"
                  disabled={rolling || !selEval.validAllUsed}
                  onClick={() => void bankAndStand(selEval.points)}
                >
                  <Check className="size-4" /> Plantarse y guardar +{turnPoints + (selEval.validAllUsed ? selEval.points : 0)} pts
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 3. MARTINETTI / CHICAGO (3 Dados 3D · Carrera Ida y Vuelta 1 → 12 → 1)
// ============================================================================
const MARTINETTI_ROUND_TRACK = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
const MARTINETTI_ONEWAY_TRACK = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function computeMartinettiAdvance(vals: [number, number, number], startIdx: number, track: number[]): number {
  const [a, b, c] = vals;
  // Todas las sumas alcanzables con subconjuntos de los 3 dados (un mismo dado puede usarse para distintos escalones sucesivos en Martinetti tradicional!)
  const reachable = new Set<number>([a, b, c, a + b, a + c, b + c, a + b + c]);
  let idx = startIdx;
  while (idx < track.length && reachable.has(track[idx])) {
    idx++;
  }
  return idx;
}

interface MartinettiSession {
  seats: ArcadeSeat[];
  progressIdx: Record<string, number>; // 0..23 (23 = completó toda la escalera!)
  turnIdx: number;
  dice: [number, number, number];
  lastGainSteps: number | null;
  recordInStats: boolean;
  soundOn: boolean;
}

export function MartinettiGame({
  initialSessionId,
  customCover,
  onBackToLobby,
}: {
  initialSessionId?: string | null;
  customCover?: string | null;
  onBackToLobby: () => void;
}) {
  const [sessionId, setSessionId] = useState<string>(() => initialSessionId || createArcadeSessionId('martinetti'));
  const [savedList, setSavedList] = useState(() => listArcadeSessionsForGame('martinetti'));
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');

  const [seats, setSeats] = useState<ArcadeSeat[]>([]);
  const [progressIdx, setProgressIdx] = useState<Record<string, number>>({});
  const [turnIdx, setTurnIdx] = useState(0);
  const [dice, setDice] = useState<[number, number, number]>([1, 2, 3]);
  const [rolling, setRolling] = useState(false);
  const [lastGainSteps, setLastGainSteps] = useState<number | null>(null);
  const [recordInStats, setRecordInStats] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [savedDone, setSavedDone] = useState(false);
  const [mCfg, setMCfg] = useState(() => loadArcadeGameConfig('martinetti'));
  useEffect(() => {
    const fn = () => setMCfg(loadArcadeGameConfig('martinetti'));
    window.addEventListener(ARCADE_STORE_EVENT, fn);
    return () => window.removeEventListener(ARCADE_STORE_EVENT, fn);
  }, []);
  const activeTrack = mCfg.roundTrip !== false ? MARTINETTI_ROUND_TRACK : MARTINETTI_ONEWAY_TRACK;

  const curSeat = seats[turnIdx] ?? null;

  useEffect(() => {
    if (phase !== 'playing' || !seats.length) return;
    saveArcadeSession<MartinettiSession>(
      'martinetti',
      `Carrera 1→12→1 · Turno de ${seats[turnIdx]?.name ?? ''}`,
      seats.map((s) => s.name).join(', '),
      { seats, progressIdx, turnIdx, dice, lastGainSteps, recordInStats, soundOn },
      sessionId,
    );
  }, [sessionId, phase, seats, progressIdx, turnIdx, dice, lastGainSteps, recordInStats, soundOn]);

  const ranking = useMemo(
    () =>
      [...seats]
        .map((s) => ({
          seat: s,
          total: Math.round(((progressIdx[s.id] ?? 0) / activeTrack.length) * 100),
        }))
        .sort((a, b) => b.total - a.total),
    [seats, progressIdx],
  );

  function startNew(cfg: { seats: ArcadeSeat[]; recordInStats: boolean; soundOn: boolean }) {
    setSessionId(createArcadeSessionId('martinetti'));
    const init: Record<string, number> = {};
    for (const s of cfg.seats) init[s.id] = 0;
    setSeats(cfg.seats);
    setProgressIdx(init);
    setRecordInStats(cfg.recordInStats);
    setSoundOn(cfg.soundOn);
    setTurnIdx(0);
    setLastGainSteps(null);
    setSavedDone(false);
    setPhase('playing');
  }

  function handleRoll() {
    if (!curSeat || rolling) return;
    haptic(18);
    playSoftDiceOrCardSound(soundOn, 'dice');
    setRolling(true);
    setLastGainSteps(null);

    setTimeout(async () => {
      const nextVals: [number, number, number] = [randPip(), randPip(), randPip()];
      setDice(nextVals);
      setRolling(false);

      const curStep = progressIdx[curSeat.id] ?? 0;
      const newStep = computeMartinettiAdvance(nextVals, curStep, activeTrack);
      const gained = newStep - curStep;
      setLastGainSteps(gained);

      if (gained > 0) {
        const nextMap = { ...progressIdx, [curSeat.id]: newStep };
        setProgressIdx(nextMap);

        if (newStep >= activeTrack.length) {
          clearArcadeSession('martinetti', sessionId);
          setSavedList(listArcadeSessionsForGame('martinetti'));
          setPhase('finished');
          if (soundOn) playVictorySound();
          if (recordInStats) {
            const pctTotals: Record<string, number> = {};
            for (const s of seats) pctTotals[s.id] = Math.round(((nextMap[s.id] ?? 0) / activeTrack.length) * 100);
            const id = await recordArcadeResultInStats({
              catalogGameId: 'cubilete',
              winCondition: 'high',
              seats,
              finalTotals: pctTotals,
            });
            if (id) setSavedDone(true);
          }
          return;
        }
        // En Martinetti, si avanzas al menos 1 casilla ¡conservas los dados y vuelves a tirar!
        if (!curSeat.isCpu) {
          toast.success(`¡Avanzas ${gained} ${gained === 1 ? 'casilla' : 'casillas'}! Vuelves a tirar.`);
        }
      } else {
        setTimeout(() => {
          setLastGainSteps(null);
          setTurnIdx((i) => (i + 1) % seats.length);
        }, 950);
      }
    }, 380);
  }

  useEffect(() => {
    if (phase !== 'playing' || !curSeat?.isCpu || rolling) return;
    if (lastGainSteps === 0) return; // esperando cambio de turno
    const t = setTimeout(() => handleRoll(), 850);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, curSeat?.id, rolling, progressIdx, lastGainSteps]);

  function resumeMartinetti(sid?: string) {
    const env = loadArcadeSession<MartinettiSession>('martinetti', sid);
    if (!env) return;
    setSessionId(env.summary.sessionId);
    setSeats(env.state.seats);
    setProgressIdx(env.state.progressIdx);
    setTurnIdx(env.state.turnIdx);
    setDice(env.state.dice);
    setLastGainSteps(null);
    setRecordInStats(env.state.recordInStats);
    setSoundOn(env.state.soundOn);
    setPhase('playing');
  }

  useEffect(() => {
    if (initialSessionId && phase === 'setup') resumeMartinetti(initialSessionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSessionId]);

  if (phase === 'setup') {
    return (
      <ArcadeMatchSetupCard
        gameId="martinetti"
        customCover={customCover}
        savedSessionsList={savedList}
        maxPlayers={6}
        onBackToLobby={onBackToLobby}
        onResumeSaved={(sid) => resumeMartinetti(sid)}
        onDiscardSaved={(sid) => {
          clearArcadeSession('martinetti', sid);
          setSavedList(listArcadeSessionsForGame('martinetti'));
        }}
        onStartNew={startNew}
        rulesHighlight={
          <p>
            <b>Escalera de ida y vuelta (1 → 12 → 1):</b> Tira los 3 dados para tachar tu objetivo actual usando un dado
            suelto o la suma de 2 o 3 dados. <b>¡Si aciertas, sigues tirando en racha!</b>
          </p>
        }
      />
    );
  }

  const curTargetNum = curSeat ? activeTrack[progressIdx[curSeat.id] ?? 0] : 1;

  return (
    <div className="space-y-4">
      <ArcadeTopBar
        gameId="martinetti"
        eyebrow={mCfg.roundTrip !== false ? 'Martinetti · Carrera 1 → 12 → 1' : 'Martinetti · Carrera 1 → 12'}
        title={
          phase === 'finished'
            ? `🏆 ¡${ranking[0]?.seat.name} completa la escalera!`
            : `Turno de ${curSeat?.name ?? ''} · Busca el número ${curTargetNum ?? '✓'}`
        }
        soundOn={soundOn}
        onToggleSound={() => setSoundOn((s) => !s)}
        onBackToLobby={onBackToLobby}
        onRestartSetup={() => {
          setSavedList(listArcadeSessionsForGame('martinetti'));
          setPhase('setup');
        }}
      />

      {phase === 'finished' && (
        <ArcadeVictoryBanner
          ranking={ranking}
          unitLabel="%"
          savedToStats={savedDone}
          onRematch={() => startNew({ seats, recordInStats, soundOn })}
          onChangeSetup={() => setPhase('setup')}
          onBackToLobby={onBackToLobby}
        />
      )}

      {phase === 'playing' && curSeat && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="card space-y-4 p-4 lg:col-span-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <PlayerAvatar avatar={curSeat.avatar} color={curSeat.color} size="md" />
                <div>
                  <p className="font-extrabold text-zinc-50">{curSeat.name}</p>
                  <p className="text-xs text-zinc-400">
                    Casilla {(progressIdx[curSeat.id] ?? 0) + 1} de {activeTrack.length}
                  </p>
                </div>
              </div>
              <span className="rounded-xl border border-emerald-400/50 bg-emerald-500/20 px-3 py-1.5 font-mono text-base font-black text-emerald-200">
                Objetivo: {curTargetNum}
              </span>
            </div>

            <div className="flex min-h-[160px] items-center justify-center gap-4 rounded-3xl border-2 border-emerald-500/30 bg-gradient-to-b from-emerald-950/45 to-zinc-950 p-4">
              {dice.map((v, i) => (
                <Die3DPip key={i} value={v} rolling={rolling} delayIdx={i} accentHex="#10B981" />
              ))}
            </div>

            {lastGainSteps !== null && (
              <p
                className={cn(
                  'rounded-xl py-2 text-center text-xs font-extrabold',
                  lastGainSteps > 0 ? 'bg-emerald-500/20 text-emerald-200' : 'bg-rose-500/15 text-rose-200',
                )}
              >
                {lastGainSteps > 0
                  ? `🔥 ¡Avanza ${lastGainSteps} ${lastGainSteps === 1 ? 'escalón' : 'escalones'} y repite tirada!`
                  : `No suma ${curTargetNum} · Pasa el turno…`}
              </p>
            )}

            {curSeat.isCpu ? (
              <div className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-cyan-500/35 bg-cyan-500/10 text-xs font-bold text-cyan-200">
                <Bot className="size-4 animate-bounce" /> {curSeat.name} lanza los 3 dados…
              </div>
            ) : (
              <Button
                className="h-12 w-full bg-emerald-600 text-base hover:bg-emerald-500"
                disabled={rolling || lastGainSteps === 0}
                onClick={handleRoll}
              >
                <Dices className="size-5" /> Lanzar los 3 dados (buscar el {curTargetNum})
              </Button>
            )}
          </div>

          <div className="card space-y-3 p-4 lg:col-span-6">
            <p className="text-xs font-extrabold tracking-wider text-zinc-300 uppercase">
              Progreso en la escalera (1 → 12 → 1)
            </p>
            {seats.map((s) => {
              const step = progressIdx[s.id] ?? 0;
              const pct = Math.round((step / activeTrack.length) * 100);
              const nextNum = activeTrack[step];
              return (
                <div key={s.id} className="space-y-1.5 rounded-2xl border border-line bg-surface-2/40 p-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-zinc-100">
                      {s.avatar} {s.name}
                    </span>
                    <span className="font-mono font-bold" style={{ color: s.color }}>
                      {nextNum ? `Busca el ${nextNum} (${pct}%)` : '¡Meta! 🏆'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {activeTrack.map((num, idx) => (
                      <span
                        key={idx}
                        className={cn(
                          'flex size-5 items-center justify-center rounded font-mono text-[9px] font-bold',
                          idx < step
                            ? 'bg-emerald-500 text-zinc-950'
                            : idx === step
                              ? 'border border-amber-400 bg-amber-500/25 text-amber-200'
                              : 'bg-surface-3 text-zinc-500',
                        )}
                      >
                        {num}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
