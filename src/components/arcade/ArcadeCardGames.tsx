import { Bot, Check, Hand, Layers, Shield, Sparkles } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { clearArcadeSession, loadArcadeSession, saveArcadeSession } from '../../lib/arcadeStore';
import { haptic, playVictorySound } from '../../lib/sound';
import { cn } from '../../lib/utils';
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

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ============================================================================
// 1. FLIP 7 INTERACTIVO (Mazo oficial · 7 números distintos = +15 pts · Meta 200)
// ============================================================================
interface Flip7Card {
  uid: string;
  kind: 'num' | 'mult2' | 'plus' | 'shield' | 'freeze';
  val: number;
  label: string;
  color: string;
}

function buildFlip7Deck(): Flip7Card[] {
  const deck: Flip7Card[] = [];
  let id = 1;
  const numColors = [
    '#38bdf8', '#60a5fa', '#34d399', '#10b981', '#84cc16', '#eab308',
    '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#d946ef', '#8b5cf6', '#6366f1',
  ];
  deck.push({ uid: `f7-${id++}`, kind: 'num', val: 0, label: '0', color: numColors[0] });
  for (let n = 1; n <= 12; n++) {
    for (let k = 0; k < n; k++) {
      deck.push({ uid: `f7-${id++}`, kind: 'num', val: n, label: String(n), color: numColors[n] });
    }
  }
  for (const bonus of [2, 4, 6, 8, 10]) {
    deck.push({ uid: `f7-${id++}`, kind: 'plus', val: bonus, label: `+${bonus}`, color: '#eab308' });
  }
  deck.push({ uid: `f7-${id++}`, kind: 'mult2', val: 2, label: '×2', color: '#f97316' });
  for (let s = 0; s < 3; s++) {
    deck.push({ uid: `f7-${id++}`, kind: 'shield', val: 0, label: '🛡️', color: '#10b981' });
    deck.push({ uid: `f7-${id++}`, kind: 'freeze', val: 0, label: '❄️', color: '#06b6d4' });
  }
  return shuffle(deck);
}

interface Flip7PlayerBoard {
  cards: Flip7Card[];
  status: 'active' | 'stood' | 'busted';
  hasShield: boolean;
}

function calcFlip7RoundPoints(board: Flip7PlayerBoard): number {
  if (board.status === 'busted') return 0;
  const nums = board.cards.filter((c) => c.kind === 'num');
  const sumNums = nums.reduce((a, c) => a + c.val, 0);
  const hasMult = board.cards.some((c) => c.kind === 'mult2');
  const plusSum = board.cards.filter((c) => c.kind === 'plus').reduce((a, c) => a + c.val, 0);
  const uniqueNums = new Set(nums.map((c) => c.val)).size;
  const flip7Bonus = uniqueNums >= 7 ? 15 : 0;
  return (hasMult ? sumNums * 2 : sumNums) + plusSum + flip7Bonus;
}

interface Flip7Session {
  seats: ArcadeSeat[];
  totals: Record<string, number>;
  roundNum: number;
  deck: Flip7Card[];
  boards: Record<string, Flip7PlayerBoard>;
  turnIdx: number;
  recordInStats: boolean;
  soundOn: boolean;
}

export function Flip7ArcadeGame({
  customCover,
  onBackToLobby,
}: {
  customCover?: string | null;
  onBackToLobby: () => void;
}) {
  const savedInit = useMemo(() => loadArcadeSession<Flip7Session>('flip7'), []);
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');
  const [hasSaved, setHasSaved] = useState(Boolean(savedInit));

  const [seats, setSeats] = useState<ArcadeSeat[]>([]);
  const [totals, setTotals] = useState<Record<string, number>>({});
  const [roundNum, setRoundNum] = useState(1);
  const [deck, setDeck] = useState<Flip7Card[]>([]);
  const [boards, setBoards] = useState<Record<string, Flip7PlayerBoard>>({});
  const [turnIdx, setTurnIdx] = useState(0);
  const [recordInStats, setRecordInStats] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [savedDone, setSavedDone] = useState(false);

  const curSeat = seats[turnIdx] ?? null;

  useEffect(() => {
    if (phase !== 'playing' || !seats.length) return;
    saveArcadeSession<Flip7Session>(
      'flip7',
      `Ronda ${roundNum} · Meta 200 pts · Turno de ${seats[turnIdx]?.name ?? ''}`,
      seats.map((s) => s.name).join(', '),
      { seats, totals, roundNum, deck, boards, turnIdx, recordInStats, soundOn },
    );
  }, [phase, seats, totals, roundNum, deck, boards, turnIdx, recordInStats, soundOn]);

  const ranking = useMemo(
    () => [...seats].map((s) => ({ seat: s, total: totals[s.id] ?? 0 })).sort((a, b) => b.total - a.total),
    [seats, totals],
  );

  function dealFreshRound(seatList: ArcadeSeat[], existingDeck?: Flip7Card[]) {
    let d = existingDeck && existingDeck.length >= seatList.length * 3 ? [...existingDeck] : buildFlip7Deck();
    const nextBoards: Record<string, Flip7PlayerBoard> = {};
    for (const s of seatList) {
      let first = d.pop()!;
      while (first.kind === 'freeze') {
        d.unshift(first);
        first = d.pop()!;
      }
      nextBoards[s.id] = {
        cards: [first],
        status: 'active',
        hasShield: first.kind === 'shield',
      };
    }
    setDeck(d);
    setBoards(nextBoards);
    setTurnIdx(0);
  }

  function startNew(cfg: { seats: ArcadeSeat[]; recordInStats: boolean; soundOn: boolean }) {
    const initTots: Record<string, number> = {};
    for (const s of cfg.seats) initTots[s.id] = 0;
    setSeats(cfg.seats);
    setTotals(initTots);
    setRoundNum(1);
    setRecordInStats(cfg.recordInStats);
    setSoundOn(cfg.soundOn);
    setSavedDone(false);
    dealFreshRound(cfg.seats);
    setPhase('playing');
  }

  async function advanceOrCloseRound(nextBoards: Record<string, Flip7PlayerBoard>, nextDeck: Flip7Card[], forceEndFlip7 = false) {
    const activeIndices = seats
      .map((s, idx) => (nextBoards[s.id]?.status === 'active' ? idx : -1))
      .filter((idx) => idx >= 0);

    if (forceEndFlip7 || activeIndices.length === 0) {
      const nextTots = { ...totals };
      for (const s of seats) {
        const b = nextBoards[s.id];
        nextTots[s.id] = (nextTots[s.id] ?? 0) + (b ? calcFlip7RoundPoints(b) : 0);
      }
      setTotals(nextTots);

      if (Object.values(nextTots).some((v) => v >= 200)) {
        clearArcadeSession('flip7');
        setHasSaved(false);
        setPhase('finished');
        if (soundOn) playVictorySound();
        if (recordInStats) {
          const id = await recordArcadeResultInStats({
            catalogGameId: 'flip7',
            winCondition: 'high',
            seats,
            finalTotals: nextTots,
          });
          if (id) setSavedDone(true);
        }
        return;
      }

      toast.success(`Ronda ${roundNum} completada · Repartiendo nueva mano…`);
      setTimeout(() => {
        setRoundNum((r) => r + 1);
        dealFreshRound(seats, nextDeck);
      }, 950);
      return;
    }

    // Buscar siguiente jugador activo en sentido horario
    for (let step = 1; step <= seats.length; step++) {
      const cand = (turnIdx + step) % seats.length;
      if (nextBoards[seats[cand].id]?.status === 'active') {
        setTurnIdx(cand);
        return;
      }
    }
  }

  function actionHit() {
    if (!curSeat) return;
    const b = boards[curSeat.id];
    if (!b || b.status !== 'active') return;
    haptic(14);
    playSoftDiceOrCardSound(soundOn, 'card');

    const d = deck.length > 0 ? [...deck] : buildFlip7Deck();
    const drawn = d.pop()!;
    setDeck(d);

    const nextB: Flip7PlayerBoard = { ...b, cards: [...b.cards, drawn] };
    let hitFlip7 = false;

    if (drawn.kind === 'shield') {
      nextB.hasShield = true;
      if (!curSeat.isCpu) toast.success('🛡️ ¡Escudo Segunda Oportunidad conseguido!');
    } else if (drawn.kind === 'freeze') {
      // Congela al líder rival activo (o a sí mismo si es el único activo)
      const rival = seats.find((s) => s.id !== curSeat.id && boards[s.id]?.status === 'active');
      const targetId = rival?.id ?? curSeat.id;
      const copyBoards = { ...boards, [curSeat.id]: nextB };
      copyBoards[targetId] = { ...copyBoards[targetId], status: 'stood' };
      toast.message(`❄️ ¡Freeze! ${seats.find((s) => s.id === targetId)?.name} queda plantado.`);
      setBoards(copyBoards);
      void advanceOrCloseRound(copyBoards, d);
      return;
    } else if (drawn.kind === 'num') {
      const prevNums = b.cards.filter((c) => c.kind === 'num').map((c) => c.val);
      if (prevNums.includes(drawn.val)) {
        if (b.hasShield) {
          // El escudo salva del duplicado descartando el duplicado!
          nextB.cards = b.cards.filter((c) => c.kind !== 'shield');
          nextB.hasShield = false;
          toast.success(`🛡️ ¡El Escudo salvó a ${curSeat.name} del ${drawn.val} repetido!`);
        } else {
          nextB.status = 'busted';
          if (!curSeat.isCpu) toast.error(`💥 ¡Número ${drawn.val} repetido! Pierdes los puntos de la ronda.`);
        }
      } else {
        const uniqueCount = new Set([...prevNums, drawn.val]).size;
        if (uniqueCount >= 7) {
          nextB.status = 'stood';
          hitFlip7 = true;
          toast.success(`🔥 ¡FLIP 7 de ${curSeat.name}! (+15 pts extra y cierra la ronda)`);
        }
      }
    }

    const nextBoards = { ...boards, [curSeat.id]: nextB };
    setBoards(nextBoards);
    void advanceOrCloseRound(nextBoards, d, hitFlip7);
  }

  function actionStand() {
    if (!curSeat) return;
    const b = boards[curSeat.id];
    if (!b || b.status !== 'active') return;
    haptic(12);
    const nextBoards = { ...boards, [curSeat.id]: { ...b, status: 'stood' as const } };
    setBoards(nextBoards);
    void advanceOrCloseRound(nextBoards, deck);
  }

  // CPU Flip 7
  useEffect(() => {
    if (phase !== 'playing' || !curSeat?.isCpu) return;
    const b = boards[curSeat.id];
    if (!b || b.status !== 'active') return;

    const t = setTimeout(() => {
      const nums = b.cards.filter((c) => c.kind === 'num').map((c) => c.val);
      const riskCards = nums.reduce((acc, v) => acc + Math.max(0, v - 1), 0);
      const curPts = calcFlip7RoundPoints(b);
      const shouldStand =
        !b.hasShield && ((curPts >= 27 && nums.length >= 4) || riskCards >= 22 || (totals[curSeat.id] ?? 0) + curPts >= 200);

      if (shouldStand) actionStand();
      else actionHit();
    }, 780);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, curSeat?.id, turnIdx, boards]);

  if (phase === 'setup') {
    const saved = hasSaved ? loadArcadeSession<Flip7Session>('flip7')?.summary ?? null : null;
    return (
      <ArcadeMatchSetupCard
        gameId="flip7"
        customCover={customCover}
        savedSummary={saved}
        maxPlayers={8}
        onBackToLobby={onBackToLobby}
        onResumeSaved={() => {
          const env = loadArcadeSession<Flip7Session>('flip7');
          if (!env) return;
          setSeats(env.state.seats);
          setTotals(env.state.totals);
          setRoundNum(env.state.roundNum);
          setDeck(env.state.deck);
          setBoards(env.state.boards);
          setTurnIdx(env.state.turnIdx);
          setRecordInStats(env.state.recordInStats);
          setSoundOn(env.state.soundOn);
          setPhase('playing');
        }}
        onDiscardSaved={() => {
          clearArcadeSession('flip7');
          setHasSaved(false);
        }}
        onStartNew={startNew}
        rulesHighlight={
          <p>
            <b>Mazo oficial Flip 7 (Meta 200 pts):</b> Hay un solo 1, dos 2… y doce 12. En tu turno elige{' '}
            <b>Robar carta</b> o <b>Plantarte</b>. Si repites un número que ya tienes delante explotas (0 pts), salvo que
            tengas un <b>Escudo 🛡️</b>. Si reúnes <b>7 números distintos</b> logras <b>+15 pts extra</b>.
          </p>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <ArcadeTopBar
        eyebrow={`Flip 7 · Ronda ${roundNum} · Meta 200 pts`}
        title={phase === 'finished' ? `🏆 Ganador: ${ranking[0]?.seat.name}` : `Turno de ${curSeat?.name ?? ''}`}
        soundOn={soundOn}
        onToggleSound={() => setSoundOn((s) => !s)}
        onBackToLobby={onBackToLobby}
        onRestartSetup={() => {
          setHasSaved(Boolean(loadArcadeSession('flip7')));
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
          {/* Controles principales de turno */}
          <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-2.5">
              <PlayerAvatar avatar={curSeat.avatar} color={curSeat.color} size="md" />
              <div>
                <p className="font-extrabold text-zinc-50">Turno de {curSeat.name}</p>
                <p className="text-xs text-zinc-400">
                  En mesa ahora: <b className="font-mono text-emerald-300">+{calcFlip7RoundPoints(boards[curSeat.id] ?? { cards: [], status: 'active', hasShield: false })} pts</b> · Mazo: {deck.length} cartas
                </p>
              </div>
            </div>

            {curSeat.isCpu ? (
              <span className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-bold text-cyan-200">
                <Bot className="size-4 animate-bounce" /> {curSeat.name} decide si levantar carta…
              </span>
            ) : (
              <div className="flex gap-2">
                <Button className="h-11 bg-pink-600 px-5 hover:bg-pink-500" onClick={actionHit}>
                  <Layers className="size-4" /> Levantar carta
                </Button>
                <Button variant="secondary" className="h-11 px-5" onClick={actionStand}>
                  <Hand className="size-4 text-emerald-400" /> Plantarse
                </Button>
              </div>
            )}
          </div>

          {/* Tapetes de todos los jugadores */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {seats.map((s, idx) => {
              const b = boards[s.id] ?? { cards: [], status: 'active', hasShield: false };
              const isTurn = idx === turnIdx && b.status === 'active';
              const roundPts = calcFlip7RoundPoints(b);
              const uniqueNums = new Set(b.cards.filter((c) => c.kind === 'num').map((c) => c.val)).size;

              return (
                <div
                  key={s.id}
                  className={cn(
                    'card space-y-2.5 p-3.5 transition-all',
                    isTurn && 'ring-2 ring-pink-500',
                    b.status === 'busted' && 'border-rose-500/40 bg-rose-950/15 opacity-75',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <PlayerAvatar avatar={s.avatar} color={s.color} size="sm" />
                      <div>
                        <p className="text-sm font-extrabold text-zinc-100">
                          {s.name}{' '}
                          <span className="font-mono text-xs text-zinc-400">({totals[s.id] ?? 0}/200)</span>
                        </p>
                        <p className="text-[10px] text-zinc-400">{uniqueNums}/7 números únicos</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {b.hasShield && (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          <Shield className="size-3" /> Escudo
                        </span>
                      )}
                      <span
                        className={cn(
                          'rounded-lg px-2 py-0.5 font-mono text-xs font-extrabold',
                          b.status === 'busted'
                            ? 'bg-rose-500/20 text-rose-300'
                            : b.status === 'stood'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-surface-3 text-zinc-200',
                        )}
                      >
                        {b.status === 'busted' ? '💥 Pasado (0)' : b.status === 'stood' ? `✓ Plantado (+${roundPts})` : `+${roundPts} pts`}
                      </span>
                    </div>
                  </div>

                  <div className="flex min-h-[70px] flex-wrap gap-1.5">
                    {b.cards.map((c) => (
                      <motion.div
                        key={c.uid}
                        initial={{ rotateY: 90, scale: 0.85 }}
                        animate={{ rotateY: 0, scale: 1 }}
                        transition={{ duration: 0.22 }}
                        style={{
                          background: `linear-gradient(155deg, ${c.color}, color-mix(in srgb, ${c.color} 60%, #090a10))`,
                        }}
                        className="flex h-16 w-12 flex-col items-center justify-between rounded-xl border-2 border-white/85 p-1 text-white shadow-md select-none"
                      >
                        <span className="self-start font-mono text-[8px] leading-none font-black">{c.label}</span>
                        <span className="font-mono text-base leading-none font-black">{c.label}</span>
                        <span className="self-end font-mono text-[8px] leading-none font-black">{c.label}</span>
                      </motion.div>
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

// ============================================================================
// 2. SKYJO INTERACTIVO · MATRIZ 3×4 (Elimina columnas de 3 iguales · Gana MENOS)
// ============================================================================
interface SkyjoCell {
  val: number;
  faceUp: boolean;
  removed: boolean;
}

function buildSkyjoDeck(): number[] {
  const d: number[] = [];
  for (let i = 0; i < 5; i++) d.push(-2);
  for (let i = 0; i < 15; i++) d.push(0);
  for (let v = -1; v <= 12; v++) {
    if (v === 0) continue;
    for (let i = 0; i < 10; i++) d.push(v);
  }
  return shuffle(d);
}

function skyjoCardBg(val: number): string {
  if (val < 0) return 'from-indigo-500 to-violet-700';
  if (val === 0) return 'from-sky-400 to-cyan-600';
  if (val <= 4) return 'from-emerald-400 to-emerald-700';
  if (val <= 8) return 'from-amber-400 to-amber-600';
  return 'from-rose-500 to-red-700';
}

function checkSkyjoColumns(grid: SkyjoCell[]): { cleaned: SkyjoCell[]; eliminatedCol: boolean } {
  const next = grid.map((c) => ({ ...c }));
  let eliminatedCol = false;
  // 4 columnas verticales: col 0..3 -> filas (col, col+4, col+8)
  for (let col = 0; col < 4; col++) {
    const a = next[col];
    const b = next[col + 4];
    const c = next[col + 8];
    if (!a.removed && a.faceUp && b.faceUp && c.faceUp && a.val === b.val && b.val === c.val) {
      a.removed = true;
      b.removed = true;
      c.removed = true;
      eliminatedCol = true;
    }
  }
  return { cleaned: next, eliminatedCol };
}

interface SkyjoSession {
  seats: ArcadeSeat[];
  grids: Record<string, SkyjoCell[]>;
  deck: number[];
  discardTop: number;
  drawnCard: number | null;
  mustFlipAfterDiscard: boolean;
  turnIdx: number;
  closingSeatId: string | null;
  recordInStats: boolean;
  soundOn: boolean;
}

export function SkyjoArcadeGame({
  customCover,
  onBackToLobby,
}: {
  customCover?: string | null;
  onBackToLobby: () => void;
}) {
  const savedInit = useMemo(() => loadArcadeSession<SkyjoSession>('skyjo'), []);
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');
  const [hasSaved, setHasSaved] = useState(Boolean(savedInit));

  const [seats, setSeats] = useState<ArcadeSeat[]>([]);
  const [grids, setGrids] = useState<Record<string, SkyjoCell[]>>({});
  const [deck, setDeck] = useState<number[]>([]);
  const [discardTop, setDiscardTop] = useState<number>(0);
  const [drawnCard, setDrawnCard] = useState<number | null>(null);
  const [mustFlipAfterDiscard, setMustFlipAfterDiscard] = useState(false);
  const [turnIdx, setTurnIdx] = useState(0);
  const [closingSeatId, setClosingSeatId] = useState<string | null>(null);
  const [finalScores, setFinalScores] = useState<Record<string, number>>({});
  const [recordInStats, setRecordInStats] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [savedDone, setSavedDone] = useState(false);

  const curSeat = seats[turnIdx] ?? null;

  useEffect(() => {
    if (phase !== 'playing' || !seats.length) return;
    saveArcadeSession<SkyjoSession>(
      'skyjo',
      `Matriz 3×4 · Turno de ${seats[turnIdx]?.name ?? ''}`,
      seats.map((s) => s.name).join(', '),
      {
        seats,
        grids,
        deck,
        discardTop,
        drawnCard,
        mustFlipAfterDiscard,
        turnIdx,
        closingSeatId,
        recordInStats,
        soundOn,
      },
    );
  }, [phase, seats, grids, deck, discardTop, drawnCard, mustFlipAfterDiscard, turnIdx, closingSeatId, recordInStats, soundOn]);

  function startNew(cfg: { seats: ArcadeSeat[]; recordInStats: boolean; soundOn: boolean }) {
    const d = buildSkyjoDeck();
    const gMap: Record<string, SkyjoCell[]> = {};
    for (const s of cfg.seats) {
      const cells: SkyjoCell[] = [];
      for (let i = 0; i < 12; i++) {
        cells.push({ val: d.pop()!, faceUp: i === 0 || i === 5, removed: false });
      }
      gMap[s.id] = cells;
    }
    setSeats(cfg.seats);
    setGrids(gMap);
    setDiscardTop(d.pop()!);
    setDeck(d);
    setDrawnCard(null);
    setMustFlipAfterDiscard(false);
    setClosingSeatId(null);
    setTurnIdx(0);
    setRecordInStats(cfg.recordInStats);
    setSoundOn(cfg.soundOn);
    setSavedDone(false);
    setPhase('playing');
  }

  async function finishTurnWithGrid(seatId: string, updatedGrid: SkyjoCell[], newDiscard: number, nextDeck: number[]) {
    const { cleaned, eliminatedCol } = checkSkyjoColumns(updatedGrid);
    if (eliminatedCol) toast.success('✨ ¡Columna de 3 iguales eliminada (0 pts)!');

    const nextGrids = { ...grids, [seatId]: cleaned };
    setGrids(nextGrids);
    setDiscardTop(newDiscard);
    setDeck(nextDeck);
    setDrawnCard(null);
    setMustFlipAfterDiscard(false);

    const allRevealed = cleaned.every((c) => c.removed || c.faceUp);
    let nextClosing = closingSeatId;
    if (allRevealed && !nextClosing) {
      nextClosing = seatId;
      setClosingSeatId(seatId);
      toast.message(`🔔 ¡${seats.find((s) => s.id === seatId)?.name} destapó toda su matriz! Último turno para los demás.`);
    }

    const nextIdx = (turnIdx + 1) % seats.length;
    if (nextClosing && seats[nextIdx].id === nextClosing) {
      // Fin de la partida: revelar todas las cartas y aplicar regla ×2 si quien cerró no es el menor estricto!
      const revealedAll: Record<string, SkyjoCell[]> = {};
      const rawSums: Record<string, number> = {};
      for (const s of seats) {
        const full = nextGrids[s.id].map((c) => ({ ...c, faceUp: true }));
        const afterCols = checkSkyjoColumns(full).cleaned;
        revealedAll[s.id] = afterCols;
        rawSums[s.id] = afterCols.filter((c) => !c.removed).reduce((a, c) => a + c.val, 0);
      }
      const closerSum = rawSums[nextClosing];
      const someoneLowerOrTied = seats.some((s) => s.id !== nextClosing && rawSums[s.id] <= closerSum);
      if (someoneLowerOrTied && closerSum > 0) {
        rawSums[nextClosing] = closerSum * 2;
        toast.message(`⚠️ Penalización ×2 a quien cerró por no tener la menor puntuación estricta.`);
      }

      setGrids(revealedAll);
      setFinalScores(rawSums);
      clearArcadeSession('skyjo');
      setHasSaved(false);
      setPhase('finished');
      if (soundOn) playVictorySound();

      if (recordInStats) {
        const id = await recordArcadeResultInStats({
          catalogGameId: 'skyjo',
          winCondition: 'low',
          seats,
          finalTotals: rawSums,
        });
        if (id) setSavedDone(true);
      }
      return;
    }

    setTurnIdx(nextIdx);
  }

  function drawFromDeck() {
    if (drawnCard !== null || mustFlipAfterDiscard) return;
    haptic(12);
    playSoftDiceOrCardSound(soundOn, 'card');
    const d = deck.length > 0 ? [...deck] : buildSkyjoDeck();
    const card = d.pop()!;
    setDeck(d);
    setDrawnCard(card);
  }

  function takeDiscardToSwap() {
    if (drawnCard !== null || mustFlipAfterDiscard) return;
    haptic(12);
    playSoftDiceOrCardSound(soundOn, 'card');
    setDrawnCard(discardTop);
  }

  function discardDrawnAndFlipOne() {
    if (drawnCard === null || !curSeat) return;
    const g = grids[curSeat.id];
    if (!g.some((c) => !c.removed && !c.faceUp)) {
      return toast.message('Ya no te quedan cartas boca abajo; intercámbiala por una de tu matriz.');
    }
    haptic(10);
    setDiscardTop(drawnCard);
    setDrawnCard(null);
    setMustFlipAfterDiscard(true);
  }

  function clickCell(cellIdx: number) {
    if (!curSeat || curSeat.isCpu) return;
    const g = grids[curSeat.id];
    const cell = g[cellIdx];
    if (!cell || cell.removed) return;

    if (drawnCard !== null) {
      haptic(14);
      const nextG = g.map((c, idx) => (idx === cellIdx ? { val: drawnCard, faceUp: true, removed: false } : c));
      void finishTurnWithGrid(curSeat.id, nextG, cell.val, deck);
      return;
    }

    if (mustFlipAfterDiscard && !cell.faceUp) {
      haptic(14);
      const nextG = g.map((c, idx) => (idx === cellIdx ? { ...c, faceUp: true } : c));
      void finishTurnWithGrid(curSeat.id, nextG, discardTop, deck);
    }
  }

  // CPU Skyjo
  useEffect(() => {
    if (phase !== 'playing' || !curSeat?.isCpu) return;
    const t = setTimeout(() => {
      const g = grids[curSeat.id];
      if (!g) return;

      // Decidir si tomar del descarte (si es <= 3) o robar del mazo
      let cardToPlay = discardTop;
      let nextD = [...deck];
      let tookDiscard = true;
      if (discardTop > 3) {
        tookDiscard = false;
        if (!nextD.length) nextD = buildSkyjoDeck();
        cardToPlay = nextD.pop()!;
      }
      playSoftDiceOrCardSound(soundOn, 'card');

      // Buscar la carta visible más alta para sustituirla si merece la pena
      let highestUpIdx = -1;
      let highestVal = -99;
      g.forEach((c, idx) => {
        if (!c.removed && c.faceUp && c.val > highestVal) {
          highestVal = c.val;
          highestUpIdx = idx;
        }
      });
      const hiddenIndices = g.map((c, i) => (!c.removed && !c.faceUp ? i : -1)).filter((i) => i >= 0);

      if (cardToPlay <= 4 || (highestUpIdx >= 0 && cardToPlay < highestVal - 2)) {
        const targetIdx = highestUpIdx >= 0 && highestVal > Math.max(4, cardToPlay) ? highestUpIdx : (hiddenIndices[0] ?? highestUpIdx);
        const replacedVal = g[targetIdx].val;
        const nextG = g.map((c, i) => (i === targetIdx ? { val: cardToPlay, faceUp: true, removed: false } : c));
        void finishTurnWithGrid(curSeat.id, nextG, replacedVal, nextD);
      } else if (!tookDiscard && hiddenIndices.length > 0) {
        // Descarta la carta alta robada y voltea una oculta
        const flipIdx = hiddenIndices[0];
        const nextG = g.map((c, i) => (i === flipIdx ? { ...c, faceUp: true } : c));
        void finishTurnWithGrid(curSeat.id, nextG, cardToPlay, nextD);
      } else {
        const targetIdx = highestUpIdx >= 0 ? highestUpIdx : hiddenIndices[0];
        const nextG = g.map((c, i) => (i === targetIdx ? { val: cardToPlay, faceUp: true, removed: false } : c));
        void finishTurnWithGrid(curSeat.id, nextG, g[targetIdx].val, nextD);
      }
    }, 850);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, curSeat?.id, turnIdx]);

  const rankingLow = useMemo(
    () => [...seats].map((s) => ({ seat: s, total: finalScores[s.id] ?? 0 })).sort((a, b) => a.total - b.total),
    [seats, finalScores],
  );

  if (phase === 'setup') {
    const saved = hasSaved ? loadArcadeSession<SkyjoSession>('skyjo')?.summary ?? null : null;
    return (
      <ArcadeMatchSetupCard
        gameId="skyjo"
        customCover={customCover}
        savedSummary={saved}
        maxPlayers={4}
        onBackToLobby={onBackToLobby}
        onResumeSaved={() => {
          const env = loadArcadeSession<SkyjoSession>('skyjo');
          if (!env) return;
          setSeats(env.state.seats);
          setGrids(env.state.grids);
          setDeck(env.state.deck);
          setDiscardTop(env.state.discardTop);
          setDrawnCard(env.state.drawnCard);
          setMustFlipAfterDiscard(env.state.mustFlipAfterDiscard);
          setTurnIdx(env.state.turnIdx);
          setClosingSeatId(env.state.closingSeatId);
          setRecordInStats(env.state.recordInStats);
          setSoundOn(env.state.soundOn);
          setPhase('playing');
        }}
        onDiscardSaved={() => {
          clearArcadeSession('skyjo');
          setHasSaved(false);
        }}
        onStartNew={startNew}
        rulesHighlight={
          <p>
            <b>Matriz 3×4 (−2 a 12):</b> En tu turno coge la carta del <b>Descarte</b> (para cambiarla por una de tu
            matriz) o roba del <b>Mazo</b> (puedes cambiarla o descartarla volteando una oculta). <b>3 números iguales en
            la misma columna vertical se eliminan (0 pts).</b> ¡Gana quien sume MENOS puntos!
          </p>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <ArcadeTopBar
        eyebrow="Skyjo · Matriz 3×4 · Gana quien tenga MENOS"
        title={phase === 'finished' ? `🏆 Ganador: ${rankingLow[0]?.seat.name} (${rankingLow[0]?.total} pts)` : `Turno de ${curSeat?.name ?? ''}`}
        soundOn={soundOn}
        onToggleSound={() => setSoundOn((s) => !s)}
        onBackToLobby={onBackToLobby}
        onRestartSetup={() => {
          setHasSaved(Boolean(loadArcadeSession('skyjo')));
          setPhase('setup');
        }}
      />

      {phase === 'finished' && (
        <ArcadeVictoryBanner
          ranking={rankingLow}
          savedToStats={savedDone}
          onRematch={() => startNew({ seats, recordInStats, soundOn })}
          onChangeSetup={() => setPhase('setup')}
          onBackToLobby={onBackToLobby}
        />
      )}

      {phase === 'playing' && curSeat && (
        <div className="space-y-4">
          {/* Mazo central y Descarte */}
          <div className="card flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={curSeat.isCpu || drawnCard !== null || mustFlipAfterDiscard}
                onClick={drawFromDeck}
                className="flex h-20 w-15 flex-col items-center justify-center rounded-xl border-2 border-white/80 bg-gradient-to-br from-violet-600 to-indigo-900 text-white shadow-lg transition-transform hover:scale-105 disabled:opacity-45"
              >
                <span className="text-[10px] font-black uppercase">Mazo</span>
                <span className="font-mono text-xs opacity-75">({deck.length})</span>
              </button>

              <button
                type="button"
                disabled={curSeat.isCpu || drawnCard !== null || mustFlipAfterDiscard}
                onClick={takeDiscardToSwap}
                className={cn(
                  'flex h-20 w-15 flex-col items-center justify-center rounded-xl border-2 border-white bg-gradient-to-br font-mono text-xl font-black text-white shadow-lg transition-transform hover:scale-105 disabled:opacity-55',
                  skyjoCardBg(discardTop),
                )}
              >
                <span className="text-[8px] font-bold uppercase opacity-80">Descarte</span>
                <span>{discardTop}</span>
              </button>

              {drawnCard !== null && (
                <div className="flex items-center gap-2.5 rounded-2xl border border-amber-400/50 bg-amber-500/15 px-3 py-2">
                  <div
                    className={cn(
                      'flex h-16 w-12 items-center justify-center rounded-xl border-2 border-white bg-gradient-to-br font-mono text-lg font-black text-white shadow',
                      skyjoCardBg(drawnCard),
                    )}
                  >
                    {drawnCard}
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-amber-100">Toca una carta de tu matriz para cambiarla</p>
                    <Button size="sm" variant="outline" onClick={discardDrawnAndFlipOne}>
                      O descartarla y voltear 1 oculta
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="text-xs text-zinc-300">
              {curSeat.isCpu ? (
                <span className="inline-flex items-center gap-1.5 font-bold text-cyan-300">
                  <Bot className="size-4 animate-bounce" /> {curSeat.name} está jugando su turno…
                </span>
              ) : mustFlipAfterDiscard ? (
                <span className="font-extrabold text-amber-300">👉 Toca una carta oculta (?) de tu matriz para voltearla</span>
              ) : drawnCard === null ? (
                <span>👉 Toca el <b>Mazo</b> o el <b>Descarte</b> para robar</span>
              ) : null}
            </div>
          </div>

          {/* Matrices 3x4 de los jugadores */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {seats.map((s, idx) => {
              const g = grids[s.id] ?? [];
              const isTurn = idx === turnIdx;
              const visibleSum = g.filter((c) => !c.removed && c.faceUp).reduce((a, c) => a + c.val, 0);

              return (
                <div
                  key={s.id}
                  className={cn('card space-y-2.5 p-3.5', isTurn && 'ring-2 ring-cyan-400')}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <PlayerAvatar avatar={s.avatar} color={s.color} size="sm" />
                      <span className="text-sm font-extrabold text-zinc-100">{s.name}</span>
                    </div>
                    <span className="rounded-lg bg-surface-2 px-2.5 py-0.5 font-mono text-xs font-bold text-cyan-300">
                      Visible: {visibleSum} pts
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    {g.map((cell, cIdx) => {
                      if (cell.removed) {
                        return (
                          <div
                            key={cIdx}
                            className="flex h-15 items-center justify-center rounded-xl border border-dashed border-line text-[10px] text-zinc-600"
                          >
                            0 ✓
                          </div>
                        );
                      }
                      const clickable = isTurn && !s.isCpu && (drawnCard !== null || (mustFlipAfterDiscard && !cell.faceUp));
                      return (
                        <button
                          key={cIdx}
                          type="button"
                          disabled={!clickable}
                          onClick={() => clickCell(cIdx)}
                          className={cn(
                            'flex h-15 items-center justify-center rounded-xl border-2 font-mono text-lg font-black text-white shadow transition-transform',
                            cell.faceUp
                              ? cn('border-white/85 bg-gradient-to-br', skyjoCardBg(cell.val))
                              : 'border-white/30 bg-gradient-to-br from-slate-700 to-slate-900 text-slate-300',
                            clickable && 'cursor-pointer ring-2 ring-amber-300 hover:scale-105',
                          )}
                        >
                          {cell.faceUp ? cell.val : '?'}
                        </button>
                      );
                    })}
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

// ============================================================================
// 3. SIETE Y MEDIA PARTY (Baraja Española · 5 Rondas · 7½ exacto paga Doble)
// ============================================================================
interface SpanishCard {
  uid: string;
  suit: '🪙' | '🏆' | '⚔️' | '🪵';
  suitName: string;
  rank: number; // 1..7, 10, 11, 12
  label: string;
  pts: number; // 1..7 o 0.5
}

function buildSpanishDeck(): SpanishCard[] {
  const suits: [SpanishCard['suit'], string][] = [
    ['🪙', 'Oros'],
    ['🏆', 'Copas'],
    ['⚔️', 'Espadas'],
    ['🪵', 'Bastos'],
  ];
  const ranks: [number, string, number][] = [
    [1, '1', 1],
    [2, '2', 2],
    [3, '3', 3],
    [4, '4', 4],
    [5, '5', 5],
    [6, '6', 6],
    [7, '7', 7],
    [10, 'Sota', 0.5],
    [11, 'Caballo', 0.5],
    [12, 'Rey', 0.5],
  ];
  const deck: SpanishCard[] = [];
  for (const [suit, suitName] of suits) {
    for (const [rank, label, pts] of ranks) {
      deck.push({ uid: `${suitName}-${rank}`, suit, suitName, rank, label, pts });
    }
  }
  return shuffle(deck);
}

interface SieteHand {
  cards: SpanishCard[];
  status: 'playing' | 'stood' | 'busted';
}

interface SieteSession {
  seats: ArcadeSeat[];
  totals: Record<string, number>;
  roundNum: number;
  deck: SpanishCard[];
  hands: Record<string, SieteHand>;
  turnIdx: number;
  recordInStats: boolean;
  soundOn: boolean;
}

export function SieteMediaArcadeGame({
  customCover,
  onBackToLobby,
}: {
  customCover?: string | null;
  onBackToLobby: () => void;
}) {
  const savedInit = useMemo(() => loadArcadeSession<SieteSession>('siete_media'), []);
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');
  const [hasSaved, setHasSaved] = useState(Boolean(savedInit));

  const [seats, setSeats] = useState<ArcadeSeat[]>([]);
  const [totals, setTotals] = useState<Record<string, number>>({});
  const [roundNum, setRoundNum] = useState(1);
  const [deck, setDeck] = useState<SpanishCard[]>([]);
  const [hands, setHands] = useState<Record<string, SieteHand>>({});
  const [turnIdx, setTurnIdx] = useState(0);
  const [recordInStats, setRecordInStats] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [savedDone, setSavedDone] = useState(false);

  const curSeat = seats[turnIdx] ?? null;

  useEffect(() => {
    if (phase !== 'playing' || !seats.length) return;
    saveArcadeSession<SieteSession>(
      'siete_media',
      `Mano ${roundNum} de 5 · Turno de ${seats[turnIdx]?.name ?? ''}`,
      seats.map((s) => s.name).join(', '),
      { seats, totals, roundNum, deck, hands, turnIdx, recordInStats, soundOn },
    );
  }, [phase, seats, totals, roundNum, deck, hands, turnIdx, recordInStats, soundOn]);

  const ranking = useMemo(
    () => [...seats].map((s) => ({ seat: s, total: totals[s.id] ?? 0 })).sort((a, b) => b.total - a.total),
    [seats, totals],
  );

  function sumHand(h?: SieteHand): number {
    return (h?.cards ?? []).reduce((a, c) => a + c.pts, 0);
  }

  function dealRound(seatList: ArcadeSeat[]) {
    const d = buildSpanishDeck();
    const hMap: Record<string, SieteHand> = {};
    for (const s of seatList) {
      hMap[s.id] = { cards: [d.pop()!], status: 'playing' };
    }
    setDeck(d);
    setHands(hMap);
    setTurnIdx(0);
  }

  function startNew(cfg: { seats: ArcadeSeat[]; recordInStats: boolean; soundOn: boolean }) {
    const init: Record<string, number> = {};
    for (const s of cfg.seats) init[s.id] = 0;
    setSeats(cfg.seats);
    setTotals(init);
    setRoundNum(1);
    setRecordInStats(cfg.recordInStats);
    setSoundOn(cfg.soundOn);
    setSavedDone(false);
    dealRound(cfg.seats);
    setPhase('playing');
  }

  async function nextOrSettleRound(nextHands: Record<string, SieteHand>) {
    if (turnIdx + 1 < seats.length) {
      setTurnIdx(turnIdx + 1);
      return;
    }

    // Todos jugaron la mano -> puntuar! Quien más se acerque a 7.5 sin pasarse gana +10 pts (+20 si clavó 7.5!), y los demás suman sus puntos válidos
    let bestValid = 0;
    for (const s of seats) {
      const sum = sumHand(nextHands[s.id]);
      if (sum <= 7.5 && sum > bestValid) bestValid = sum;
    }

    const nextTots = { ...totals };
    for (const s of seats) {
      const sum = sumHand(nextHands[s.id]);
      if (sum <= 7.5 && bestValid > 0) {
        const isBest = sum === bestValid;
        const gain = sum === 7.5 ? 20 : isBest ? 12 : Math.round(sum);
        nextTots[s.id] = (nextTots[s.id] ?? 0) + gain;
      }
    }
    setTotals(nextTots);

    if (roundNum >= 5) {
      clearArcadeSession('siete_media');
      setHasSaved(false);
      setPhase('finished');
      if (soundOn) playVictorySound();
      if (recordInStats) {
        const id = await recordArcadeResultInStats({
          catalogGameId: 'chinchon',
          winCondition: 'high',
          seats,
          finalTotals: nextTots,
        });
        if (id) setSavedDone(true);
      }
      return;
    }

    toast.success(`Mano ${roundNum} cerrada · Repartiendo mano ${roundNum + 1} de 5…`);
    setTimeout(() => {
      setRoundNum((r) => r + 1);
      dealRound(seats);
    }, 900);
  }

  function hitCard() {
    if (!curSeat) return;
    const h = hands[curSeat.id];
    if (!h || h.status !== 'playing') return;
    haptic(12);
    playSoftDiceOrCardSound(soundOn, 'card');

    const d = deck.length ? [...deck] : buildSpanishDeck();
    const card = d.pop()!;
    setDeck(d);

    const nextCards = [...h.cards, card];
    const sum = nextCards.reduce((a, c) => a + c.pts, 0);
    const nextStatus: SieteHand['status'] = sum > 7.5 ? 'busted' : sum === 7.5 ? 'stood' : 'playing';
    const nextHands = { ...hands, [curSeat.id]: { cards: nextCards, status: nextStatus } };
    setHands(nextHands);

    if (sum === 7.5) {
      toast.success(`👑 ¡SIETE Y MEDIA CLAVADAS de ${curSeat.name}! (+20 pts)`);
      void nextOrSettleRound(nextHands);
    } else if (sum > 7.5) {
      if (!curSeat.isCpu) toast.error(`💥 Te has pasado con ${sum} puntos`);
      void nextOrSettleRound(nextHands);
    }
  }

  function standHand() {
    if (!curSeat) return;
    haptic(10);
    const nextHands = { ...hands, [curSeat.id]: { ...hands[curSeat.id], status: 'stood' as const } };
    setHands(nextHands);
    void nextOrSettleRound(nextHands);
  }

  useEffect(() => {
    if (phase !== 'playing' || !curSeat?.isCpu) return;
    const h = hands[curSeat.id];
    if (!h || h.status !== 'playing') return;
    const t = setTimeout(() => {
      const sum = sumHand(h);
      if (sum < 5.5 || (sum === 5.5 && Math.random() < 0.45)) hitCard();
      else standHand();
    }, 750);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, curSeat?.id, turnIdx, hands]);

  if (phase === 'setup') {
    const saved = hasSaved ? loadArcadeSession<SieteSession>('siete_media')?.summary ?? null : null;
    return (
      <ArcadeMatchSetupCard
        gameId="siete_media"
        customCover={customCover}
        savedSummary={saved}
        maxPlayers={6}
        onBackToLobby={onBackToLobby}
        onResumeSaved={() => {
          const env = loadArcadeSession<SieteSession>('siete_media');
          if (!env) return;
          setSeats(env.state.seats);
          setTotals(env.state.totals);
          setRoundNum(env.state.roundNum);
          setDeck(env.state.deck);
          setHands(env.state.hands);
          setTurnIdx(env.state.turnIdx);
          setRecordInStats(env.state.recordInStats);
          setSoundOn(env.state.soundOn);
          setPhase('playing');
        }}
        onDiscardSaved={() => {
          clearArcadeSession('siete_media');
          setHasSaved(false);
        }}
        onStartNew={startNew}
        rulesHighlight={
          <p>
            <b>5 manos rápidas con Baraja Española:</b> Cartas del 1 al 7 valen su número y Sota, Caballo y Rey valen{' '}
            <b>media (0.5)</b>. La mejor mano de cada ronda sin pasarse lleva <b>+12 pts</b>, ¡y clavar <b>7½ exactas</b>{' '}
            vale <b>+20 pts</b>!
          </p>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <ArcadeTopBar
        eyebrow={`Siete y Media Party · Mano ${roundNum} de 5`}
        title={phase === 'finished' ? `🏆 Ganador: ${ranking[0]?.seat.name}` : `Turno de ${curSeat?.name ?? ''}`}
        soundOn={soundOn}
        onToggleSound={() => setSoundOn((s) => !s)}
        onBackToLobby={onBackToLobby}
        onRestartSetup={() => {
          setHasSaved(Boolean(loadArcadeSession('siete_media')));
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
          <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-center gap-2.5">
              <PlayerAvatar avatar={curSeat.avatar} color={curSeat.color} size="md" />
              <div>
                <p className="font-extrabold text-zinc-50">{curSeat.name}</p>
                <p className="text-xs text-zinc-400">
                  Suma actual: <b className="font-mono text-amber-300">{sumHand(hands[curSeat.id])} / 7.5</b>
                </p>
              </div>
            </div>

            {curSeat.isCpu ? (
              <span className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-bold text-cyan-200">
                <Bot className="size-4 animate-bounce" /> {curSeat.name} jugando…
              </span>
            ) : (
              <div className="flex gap-2">
                <Button className="h-11 bg-amber-600 px-5 hover:bg-amber-500" onClick={hitCard}>
                  <Sparkles className="size-4" /> Pedir carta
                </Button>
                <Button variant="secondary" className="h-11 px-5" onClick={standHand}>
                  <Check className="size-4 text-emerald-400" /> Plantarse
                </Button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {seats.map((s, idx) => {
              const h = hands[s.id] ?? { cards: [], status: 'playing' };
              const sum = sumHand(h);
              const isTurn = idx === turnIdx && h.status === 'playing';

              return (
                <div key={s.id} className={cn('card space-y-2.5 p-3.5', isTurn && 'ring-2 ring-amber-400')}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-extrabold text-zinc-100">
                      {s.avatar} {s.name} <span className="font-mono text-xs text-zinc-400">({totals[s.id] ?? 0} pts)</span>
                    </span>
                    <span
                      className={cn(
                        'rounded-lg px-2 py-0.5 font-mono text-xs font-black',
                        h.status === 'busted'
                          ? 'bg-rose-500/20 text-rose-300'
                          : sum === 7.5
                            ? 'bg-amber-500/25 text-amber-200'
                            : 'bg-surface-3 text-zinc-200',
                      )}
                    >
                      {h.status === 'busted' ? `💥 ${sum} (Pasado)` : sum === 7.5 ? '👑 ¡7 y Media!' : `${sum} pts`}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {h.cards.map((c) => (
                      <motion.div
                        key={c.uid}
                        initial={{ rotateY: 90, scale: 0.9 }}
                        animate={{ rotateY: 0, scale: 1 }}
                        className="flex h-18 w-13 flex-col items-center justify-between rounded-xl border-2 border-amber-700/70 bg-[#fffbeb] p-1.5 text-amber-950 shadow-md select-none"
                      >
                        <span className="self-start font-mono text-[9px] leading-none font-black">{c.label}</span>
                        <span className="text-xl leading-none">{c.suit}</span>
                        <span className="self-end font-mono text-[9px] leading-none font-bold text-rose-700">
                          {c.pts === 0.5 ? '½' : c.pts}
                        </span>
                      </motion.div>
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
