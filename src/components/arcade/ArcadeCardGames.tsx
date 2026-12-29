import { Bot, Check, Hand, Layers, Shield, Sparkles, Target } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  ARCADE_STORE_EVENT,
  clearArcadeSession,
  createArcadeSessionId,
  listArcadeSessionsForGame,
  loadArcadeGameConfig,
  loadArcadeSession,
  loadGameCardImages,
  saveArcadeSession,
} from '../../lib/arcadeStore';
import { haptic, playVictorySound } from '../../lib/sound';
import { alpha, cn } from '../../lib/utils';
import { PlayerAvatar } from '../PlayerAvatar';
import { ResilientGameImg } from '../ResilientGameImg';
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
// 1. FLIP 7 INTERACTIVO (Con ×3 elegible + robo carta a carta con botón + multi-sesión)
// ============================================================================
interface Flip7Card {
  uid: string;
  slotKey: string;
  kind: 'num' | 'mult2' | 'plus' | 'shield' | 'freeze' | 'flip3';
  val: number;
  label: string;
  color: string;
}

function buildFlip7Deck(includeActions = true): Flip7Card[] {
  const deck: Flip7Card[] = [];
  let id = 1;
  const numColors = [
    '#38bdf8', '#60a5fa', '#34d399', '#10b981', '#84cc16', '#eab308',
    '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#d946ef', '#8b5cf6', '#6366f1',
  ];
  deck.push({ uid: `f7-${id++}`, slotKey: 'num-0', kind: 'num', val: 0, label: '0', color: numColors[0] });
  for (let n = 1; n <= 12; n++) {
    for (let k = 0; k < n; k++) {
      deck.push({ uid: `f7-${id++}`, slotKey: `num-${n}`, kind: 'num', val: n, label: String(n), color: numColors[n] });
    }
  }
  if (includeActions) {
    for (const bonus of [2, 4, 6, 8, 10]) {
      deck.push({
        uid: `f7-${id++}`,
        slotKey: `plus-${bonus}`,
        kind: 'plus',
        val: bonus,
        label: `+${bonus}`,
        color: '#eab308',
      });
    }
    deck.push({ uid: `f7-${id++}`, slotKey: 'mult2', kind: 'mult2', val: 2, label: '×2', color: '#f97316' });
    for (let s = 0; s < 3; s++) {
      deck.push({ uid: `f7-${id++}`, slotKey: 'shield', kind: 'shield', val: 0, label: '🛡️', color: '#10b981' });
      deck.push({ uid: `f7-${id++}`, slotKey: 'freeze', kind: 'freeze', val: 0, label: '❄️', color: '#06b6d4' });
      deck.push({ uid: `f7-${id++}`, slotKey: 'flip3', kind: 'flip3', val: 0, label: '×3', color: '#ec4899' });
    }
  }
  return shuffle(deck);
}

interface Flip7PlayerBoard {
  cards: Flip7Card[];
  status: 'active' | 'stood' | 'busted';
  hasShield: boolean;
}

/** Estado interactivo de la carta Flip Three (×3): primero elegir jugador objetivo, luego sacar 1 a 1 pulsando el botón. */
interface Flip3ResolutionState {
  drawerId: string;
  targetId: string | null; // null = esperando que `drawerId` elija si se lo queda o se lo pasa a otro jugador activo
  drawnSoFar: number; // 0, 1, 2 (hasta 3)
  queuedDrawers: string[]; // por si durante las 3 cartas aparece otro ×3
}

function calcFlip7RoundPoints(board: Flip7PlayerBoard, bonus7 = 15): number {
  if (board.status === 'busted') return 0;
  const nums = board.cards.filter((c) => c.kind === 'num');
  const sumNums = nums.reduce((a, c) => a + c.val, 0);
  const hasMult = board.cards.some((c) => c.kind === 'mult2');
  const plusSum = board.cards.filter((c) => c.kind === 'plus').reduce((a, c) => a + c.val, 0);
  const uniqueNums = new Set(nums.map((c) => c.val)).size;
  const flip7Bonus = uniqueNums >= 7 ? bonus7 : 0;
  return (hasMult ? sumNums * 2 : sumNums) + plusSum + flip7Bonus;
}

interface Flip7Session {
  seats: ArcadeSeat[];
  totals: Record<string, number>;
  roundNum: number;
  deck: Flip7Card[];
  boards: Record<string, Flip7PlayerBoard>;
  turnIdx: number;
  flip3State?: Flip3ResolutionState | null;
  recordInStats: boolean;
  soundOn: boolean;
}

export function Flip7ArcadeGame({
  initialSessionId,
  customCover,
  onBackToLobby,
}: {
  initialSessionId?: string | null;
  customCover?: string | null;
  onBackToLobby: () => void;
}) {
  const [sessionId, setSessionId] = useState<string>(() => initialSessionId || createArcadeSessionId('flip7'));
  const [savedList, setSavedList] = useState(() => listArcadeSessionsForGame('flip7'));
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');

  const [cfg, setCfg] = useState(() => loadArcadeGameConfig('flip7'));
  const [cardImgs, setCardImgs] = useState<Record<string, string>>(() => loadGameCardImages('flip7'));

  useEffect(() => {
    const sync = () => {
      setCfg(loadArcadeGameConfig('flip7'));
      setCardImgs(loadGameCardImages('flip7'));
    };
    window.addEventListener(ARCADE_STORE_EVENT, sync);
    return () => window.removeEventListener(ARCADE_STORE_EVENT, sync);
  }, []);

  const targetGoal = cfg.targetScore ?? 200;
  const flip7Bonus = cfg.flip7Bonus ?? 15;
  const includeActions = cfg.includeActionCards !== false;

  const [seats, setSeats] = useState<ArcadeSeat[]>([]);
  const [totals, setTotals] = useState<Record<string, number>>({});
  const [roundNum, setRoundNum] = useState(1);
  const [deck, setDeck] = useState<Flip7Card[]>([]);
  const [boards, setBoards] = useState<Record<string, Flip7PlayerBoard>>({});
  const [turnIdx, setTurnIdx] = useState(0);
  const [flip3State, setFlip3State] = useState<Flip3ResolutionState | null>(null);
  const [recordInStats, setRecordInStats] = useState(true);
  const [soundOn, setSoundOn] = useState(true);
  const [savedDone, setSavedDone] = useState(false);

  const curSeat = seats[turnIdx] ?? null;

  useEffect(() => {
    if (phase !== 'playing' || !seats.length) return;
    saveArcadeSession<Flip7Session>(
      'flip7',
      `Ronda ${roundNum} · Meta ${targetGoal} pts · Turno de ${seats[turnIdx]?.name ?? ''}`,
      seats.map((s) => s.name).join(', '),
      { seats, totals, roundNum, deck, boards, turnIdx, flip3State, recordInStats, soundOn },
      sessionId,
    );
  }, [sessionId, phase, seats, totals, roundNum, deck, boards, turnIdx, flip3State, recordInStats, soundOn, targetGoal]);

  const ranking = useMemo(
    () => [...seats].map((s) => ({ seat: s, total: totals[s.id] ?? 0 })).sort((a, b) => b.total - a.total),
    [seats, totals],
  );

  function dealFreshRound(seatList: ArcadeSeat[], existingDeck?: Flip7Card[]) {
    const d =
      existingDeck && existingDeck.length >= seatList.length * 3 ? [...existingDeck] : buildFlip7Deck(includeActions);
    const nextBoards: Record<string, Flip7PlayerBoard> = {};
    for (const s of seatList) {
      let first = d.pop()!;
      while (first.kind === 'freeze' || first.kind === 'flip3') {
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
    setFlip3State(null);
    setTurnIdx(0);
  }

  function startNew(c: { seats: ArcadeSeat[]; recordInStats: boolean; soundOn: boolean }) {
    setSessionId(createArcadeSessionId('flip7'));
    const initTots: Record<string, number> = {};
    for (const s of c.seats) initTots[s.id] = 0;
    setSeats(c.seats);
    setTotals(initTots);
    setRoundNum(1);
    setRecordInStats(c.recordInStats);
    setSoundOn(c.soundOn);
    setSavedDone(false);
    dealFreshRound(c.seats);
    setPhase('playing');
  }

  function resumeFlip7(sid?: string) {
    const env = loadArcadeSession<Flip7Session>('flip7', sid);
    if (!env) return;
    setSessionId(env.summary.sessionId);
    setSeats(env.state.seats);
    setTotals(env.state.totals);
    setRoundNum(env.state.roundNum);
    setDeck(env.state.deck);
    setBoards(env.state.boards);
    setTurnIdx(env.state.turnIdx);
    setFlip3State(env.state.flip3State ?? null);
    setRecordInStats(env.state.recordInStats);
    setSoundOn(env.state.soundOn);
    setPhase('playing');
  }

  useEffect(() => {
    if (initialSessionId && phase === 'setup') resumeFlip7(initialSessionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSessionId]);

  async function advanceOrCloseRound(
    nextBoards: Record<string, Flip7PlayerBoard>,
    nextDeck: Flip7Card[],
    forceEndFlip7 = false,
  ) {
    const activeIndices = seats
      .map((s, idx) => (nextBoards[s.id]?.status === 'active' ? idx : -1))
      .filter((idx) => idx >= 0);

    if (forceEndFlip7 || activeIndices.length === 0) {
      setFlip3State(null);
      const nextTots = { ...totals };
      for (const s of seats) {
        const b = nextBoards[s.id];
        nextTots[s.id] = (nextTots[s.id] ?? 0) + (b ? calcFlip7RoundPoints(b, flip7Bonus) : 0);
      }
      setTotals(nextTots);

      if (Object.values(nextTots).some((v) => v >= targetGoal)) {
        clearArcadeSession('flip7', sessionId);
        setSavedList(listArcadeSessionsForGame('flip7'));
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

    for (let step = 1; step <= seats.length; step++) {
      const cand = (turnIdx + step) % seats.length;
      if (nextBoards[seats[cand].id]?.status === 'active') {
        setTurnIdx(cand);
        return;
      }
    }
  }

  /** Roba exactamente 1 carta para `pid` y devuelve qué carta salió sin robar más de golpe. */
  function drawSingleCardForPlayer(
    pid: string,
    curBoards: Record<string, Flip7PlayerBoard>,
    curDeck: Flip7Card[],
  ): {
    nextBoards: Record<string, Flip7PlayerBoard>;
    nextDeck: Flip7Card[];
    drawn: Flip7Card;
    hitFlip7: boolean;
  } {
    const d = curDeck.length > 0 ? [...curDeck] : buildFlip7Deck(includeActions);
    const drawn = d.pop()!;
    const b = curBoards[pid];
    const nextB: Flip7PlayerBoard = { ...b, cards: [...b.cards, drawn] };
    const copyBoards = { ...curBoards, [pid]: nextB };
    let hitFlip7 = false;

    const pName = seats.find((x) => x.id === pid)?.name ?? '';

    if (drawn.kind === 'shield') {
      nextB.hasShield = true;
      toast.success(`🛡️ ¡Escudo Segunda Oportunidad para ${pName}!`);
    } else if (drawn.kind === 'freeze') {
      const rival = seats.find((s) => s.id !== pid && copyBoards[s.id]?.status === 'active');
      const targetId = rival?.id ?? pid;
      copyBoards[targetId] = { ...copyBoards[targetId], status: 'stood' };
      toast.message(`❄️ ¡Freeze! ${seats.find((s) => s.id === targetId)?.name} queda plantado.`);
    } else if (drawn.kind === 'num') {
      const prevNums = b.cards.filter((c) => c.kind === 'num').map((c) => c.val);
      if (prevNums.includes(drawn.val)) {
        if (b.hasShield) {
          nextB.cards = b.cards.filter((c) => c.kind !== 'shield');
          nextB.hasShield = false;
          toast.success(`🛡️ ¡El Escudo salvó a ${pName} del ${drawn.val} repetido!`);
        } else {
          nextB.status = 'busted';
          toast.error(`💥 ${pName} sacó ${drawn.val} repetido (explota con 0 pts).`);
        }
      } else {
        const uniqueCount = new Set([...prevNums, drawn.val]).size;
        if (uniqueCount >= 7) {
          nextB.status = 'stood';
          hitFlip7 = true;
          toast.success(`🔥 ¡FLIP 7 de ${pName}! (+${flip7Bonus} pts extra y cierra la ronda)`);
        }
      }
    }

    copyBoards[pid] = nextB;
    return { nextBoards: copyBoards, nextDeck: d, drawn, hitFlip7 };
  }

  /** Robo normal de turno ("Levantar carta") */
  function actionHit() {
    if (!curSeat || flip3State) return;
    const b = boards[curSeat.id];
    if (!b || b.status !== 'active') return;
    haptic(14);
    playSoftDiceOrCardSound(soundOn, 'card');

    const res = drawSingleCardForPlayer(curSeat.id, boards, deck);
    setDeck(res.nextDeck);
    setBoards(res.nextBoards);

    // Si salió ×3 (Flip Three), NO sacamos las 3 cartas de golpe: abrimos la elección de objetivo!
    if (res.drawn.kind === 'flip3') {
      toast.message(`×3 ¡Salió Flip Three! ${curSeat.name} elige quién tendrá que sacar 3 cartas una a una.`);
      setFlip3State({
        drawerId: curSeat.id,
        targetId: null,
        drawnSoFar: 0,
        queuedDrawers: [],
      });
      return;
    }

    void advanceOrCloseRound(res.nextBoards, res.nextDeck, res.hitFlip7);
  }

  /** Paso 1 del ×3: elegir a qué jugador activo (uno mismo u otro jugador activo) asignarle el ×3 */
  function chooseFlip3Target(targetPid: string) {
    if (!flip3State) return;
    haptic(12);
    const targetName = seats.find((s) => s.id === targetPid)?.name ?? '';
    const drawerName = seats.find((s) => s.id === flip3State.drawerId)?.name ?? '';
    if (targetPid === flip3State.drawerId) {
      toast.message(`×3 ${drawerName} decide quedarse el Levanta 3.`);
    } else {
      toast.message(`×3 ¡${drawerName} le pasa el Levanta 3 a ${targetName}!`);
    }
    setFlip3State({ ...flip3State, targetId: targetPid, drawnSoFar: 0 });
  }

  /** Paso 2 del ×3: pulsar el botón para sacar UNA sola carta (1 de 3, 2 de 3, 3 de 3) poco a poco */
  function drawNextFlip3StepCard() {
    if (!flip3State || !flip3State.targetId) return;
    const targetId = flip3State.targetId;
    const targetBoard = boards[targetId];
    if (!targetBoard || targetBoard.status !== 'active') {
      setFlip3State(null);
      void advanceOrCloseRound(boards, deck);
      return;
    }

    haptic(14);
    playSoftDiceOrCardSound(soundOn, 'card');

    const res = drawSingleCardForPlayer(targetId, boards, deck);
    setDeck(res.nextDeck);
    setBoards(res.nextBoards);

    if (res.hitFlip7) {
      setFlip3State(null);
      void advanceOrCloseRound(res.nextBoards, res.nextDeck, true);
      return;
    }

    // Si durante las 3 cartas sale otro ×3, lo ponemos en cola para elegir objetivo en cuanto acaben estas 3 cartas
    const nextQueue =
      res.drawn.kind === 'flip3' ? [...flip3State.queuedDrawers, targetId] : flip3State.queuedDrawers;
    if (res.drawn.kind === 'flip3') {
      toast.message('×3 ¡Otro Flip Three! Se resolverá justo al terminar este.');
    }

    const nextCount = flip3State.drawnSoFar + 1;
    const targetStillActive = res.nextBoards[targetId]?.status === 'active';

    // Si ya sacó las 3 cartas o el jugador objetivo explotó / quedó congelado:
    if (nextCount >= 3 || !targetStillActive) {
      const nextQueuedOwner = nextQueue.find((pid) => res.nextBoards[pid]?.status === 'active');
      const anyActiveLeft = seats.some((s) => res.nextBoards[s.id]?.status === 'active');
      if (nextQueuedOwner && anyActiveLeft) {
        setFlip3State({
          drawerId: nextQueuedOwner,
          targetId: null,
          drawnSoFar: 0,
          queuedDrawers: nextQueue.filter((x) => x !== nextQueuedOwner),
        });
        return;
      }
      setFlip3State(null);
      void advanceOrCloseRound(res.nextBoards, res.nextDeck, false);
      return;
    }

    setFlip3State({
      ...flip3State,
      drawnSoFar: nextCount,
      queuedDrawers: nextQueue,
    });
  }

  function actionStand() {
    if (!curSeat || flip3State) return;
    const b = boards[curSeat.id];
    if (!b || b.status !== 'active') return;
    haptic(12);
    const nextBoards = { ...boards, [curSeat.id]: { ...b, status: 'stood' as const } };
    setBoards(nextBoards);
    void advanceOrCloseRound(nextBoards, deck);
  }

  // Automatización CPU (incluyendo elección inteligente de objetivo cuando la CPU saca ×3, pero dejando siempre el botón manual cuando hay humano implicado!)
  useEffect(() => {
    if (phase !== 'playing') return;

    // Caso 1: Hay un ×3 activo
    if (flip3State) {
      const drawerSeat = seats.find((s) => s.id === flip3State.drawerId);
      // 1a) Si la CPU sacó el ×3 y aún no ha elegido objetivo: elige automáticamente a quién lanzárselo
      if (flip3State.targetId === null && drawerSeat?.isCpu) {
        const t = setTimeout(() => {
          const activeSeats = seats.filter((s) => boards[s.id]?.status === 'active');
          const selfBoard = boards[drawerSeat.id];
          const selfNums = selfBoard?.cards.filter((c) => c.kind === 'num') ?? [];
          const activeRivals = activeSeats.filter((s) => s.id !== drawerSeat.id);

          // Si la CPU tiene 0-1 cartas bajas o tiene Escudo, se lo queda para sumar puntos; si tiene riesgo, se lo lanza al rival con más puntos/riesgo!
          if ((selfBoard?.hasShield || selfNums.length <= 1) && activeRivals.length === 0) {
            chooseFlip3Target(drawerSeat.id);
          } else if (!selfBoard?.hasShield && selfNums.length >= 2 && activeRivals.length > 0) {
            const victim = [...activeRivals].sort(
              (a, b) => (totals[b.id] ?? 0) - (totals[a.id] ?? 0),
            )[0];
            chooseFlip3Target(victim.id);
          } else if (activeRivals.length > 0 && Math.random() < 0.7) {
            chooseFlip3Target(activeRivals[0].id);
          } else {
            chooseFlip3Target(drawerSeat.id);
          }
        }, 850);
        return () => clearTimeout(t);
      }

      // 1b) Si TANTO quien sacó el ×3 COMO quien recibe las 3 cartas son CPUs (y no hay humanos implicados en esa acción),
      // avanza carta a carta cada 950ms; pero si el jugador que sacó el ×3 o el que lo recibe es HUMANO, espera SIEMPRE a que pulse el botón «Sacar carta X de 3»!
      if (flip3State.targetId !== null) {
        const targetSeat = seats.find((s) => s.id === flip3State.targetId);
        const humanInvolved = !drawerSeat?.isCpu || !targetSeat?.isCpu;
        if (!humanInvolved) {
          const t = setTimeout(() => drawNextFlip3StepCard(), 950);
          return () => clearTimeout(t);
        }
      }
      return;
    }

    // Caso 2: Turno normal de una CPU
    if (!curSeat?.isCpu) return;
    const b = boards[curSeat.id];
    if (!b || b.status !== 'active') return;

    const t = setTimeout(() => {
      const nums = b.cards.filter((c) => c.kind === 'num').map((c) => c.val);
      const riskCards = nums.reduce((acc, v) => acc + Math.max(0, v - 1), 0);
      const curPts = calcFlip7RoundPoints(b, flip7Bonus);
      const shouldStand =
        !b.hasShield &&
        ((curPts >= 27 && nums.length >= 4) || riskCards >= 22 || (totals[curSeat.id] ?? 0) + curPts >= targetGoal);

      if (shouldStand) actionStand();
      else actionHit();
    }, 820);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, curSeat?.id, turnIdx, boards, flip3State]);

  if (phase === 'setup') {
    return (
      <ArcadeMatchSetupCard
        gameId="flip7"
        customCover={customCover}
        savedSessionsList={savedList}
        maxPlayers={8}
        onBackToLobby={onBackToLobby}
        onResumeSaved={(sid) => resumeFlip7(sid)}
        onDiscardSaved={(sid) => {
          clearArcadeSession('flip7', sid);
          setSavedList(listArcadeSessionsForGame('flip7'));
        }}
        onStartNew={startNew}
        rulesHighlight={
          <p>
            <b>Meta actual: {targetGoal} pts · Bono Flip 7: +{flip7Bonus} pts.</b> Cuando sale <b>×3 (Flip Three)</b>,
            eliges si te lo quedas o se lo pasas a otro jugador activo y se va sacando carta a carta pulsando el botón.
          </p>
        }
      />
    );
  }

  const activeTargetsForFlip3 = seats.filter((s) => boards[s.id]?.status === 'active');
  const flip3Drawer = flip3State ? seats.find((s) => s.id === flip3State.drawerId) : null;
  const flip3Target = flip3State?.targetId ? seats.find((s) => s.id === flip3State.targetId) : null;

  return (
    <div className="space-y-4">
      <ArcadeTopBar
        gameId="flip7"
        eyebrow={`Flip 7 · Ronda ${roundNum} · Meta ${targetGoal} pts`}
        title={phase === 'finished' ? `🏆 Ganador: ${ranking[0]?.seat.name}` : `Turno de ${curSeat?.name ?? ''}`}
        soundOn={soundOn}
        onToggleSound={() => setSoundOn((s) => !s)}
        onBackToLobby={onBackToLobby}
        onRestartSetup={() => {
          setSavedList(listArcadeSessionsForGame('flip7'));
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
          {/* PANEL ESPECIAL CUANDO SALE CARTA ×3 (FLIP THREE): ELEGIR OBJETIVO Y SACAR CARTA A CARTA CON BOTÓN */}
          {flip3State ? (
            <div className="card space-y-3 border-2 border-pink-500/70 bg-pink-500/12 p-4 shadow-lg">
              {flip3State.targetId === null ? (
                <>
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-9 items-center justify-center rounded-xl bg-pink-600 font-mono text-sm font-black text-white">
                      ×3
                    </span>
                    <div>
                      <p className="text-sm font-extrabold text-zinc-50">
                        ¡{flip3Drawer?.name} ha sacado Flip Three (×3)!
                      </p>
                      <p className="text-xs text-pink-200">
                        {flip3Drawer?.isCpu
                          ? `${flip3Drawer.name} está eligiendo a quién lanzarle las 3 cartas…`
                          : 'Elige si te quedas las 3 cartas tú o si se las pasas a otro jugador activo:'}
                      </p>
                    </div>
                  </div>

                  {!flip3Drawer?.isCpu && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {activeTargetsForFlip3.map((cand) => {
                        const isSelf = cand.id === flip3Drawer?.id;
                        return (
                          <button
                            key={cand.id}
                            type="button"
                            onClick={() => chooseFlip3Target(cand.id)}
                            className="inline-flex h-11 items-center gap-2 rounded-2xl border-2 px-3.5 text-xs font-extrabold text-white shadow transition-transform hover:scale-[1.02] active:scale-95"
                            style={{
                              borderColor: cand.color,
                              background: alpha(cand.color, 0.25),
                            }}
                          >
                            <Target className="size-4" style={{ color: cand.color }} />
                            <span>
                              {isSelf ? `Quedármelo yo (${cand.name})` : `Pasárselo a ${cand.name}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-10 items-center justify-center rounded-xl bg-pink-600 font-mono text-base font-black text-white shadow">
                      ×3
                    </span>
                    <div>
                      <p className="text-sm font-extrabold text-zinc-50">
                        Flip Three activo sobre <span style={{ color: flip3Target?.color }}>{flip3Target?.name}</span>
                      </p>
                      <p className="text-xs text-pink-200">
                        Progreso: <b>{flip3State.drawnSoFar} de 3</b> cartas sacadas · Ve pulsando para sacar cada carta
                      </p>
                    </div>
                  </div>

                  <Button
                    className="h-12 bg-pink-600 px-6 text-sm font-extrabold text-white shadow-md hover:bg-pink-500 sm:text-base"
                    onClick={drawNextFlip3StepCard}
                  >
                    <Layers className="size-4" /> Sacar carta {flip3State.drawnSoFar + 1} de 3 para {flip3Target?.name}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            /* Controles normales del turno */
            <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-2.5">
                <PlayerAvatar avatar={curSeat.avatar} color={curSeat.color} size="md" />
                <div>
                  <p className="font-extrabold text-zinc-50">Turno de {curSeat.name}</p>
                  <p className="text-xs text-zinc-400">
                    En mesa ahora:{' '}
                    <b className="font-mono text-emerald-300">
                      +{calcFlip7RoundPoints(boards[curSeat.id] ?? { cards: [], status: 'active', hasShield: false }, flip7Bonus)} pts
                    </b>{' '}
                    · Mazo: {deck.length} cartas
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
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {seats.map((s, idx) => {
              const b = boards[s.id] ?? { cards: [], status: 'active', hasShield: false };
              const isFlip3Target = flip3State?.targetId === s.id;
              const isTurn = isFlip3Target || (!flip3State && idx === turnIdx && b.status === 'active');
              const roundPts = calcFlip7RoundPoints(b, flip7Bonus);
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
                          <span className="font-mono text-xs text-zinc-400">
                            ({totals[s.id] ?? 0}/{targetGoal})
                          </span>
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
                        {b.status === 'busted'
                          ? '💥 Pasado (0)'
                          : b.status === 'stood'
                            ? `✓ Plantado (+${roundPts})`
                            : `+${roundPts} pts`}
                      </span>
                    </div>
                  </div>

                  <div className="flex min-h-[76px] flex-wrap gap-1.5">
                    {b.cards.map((c) => {
                      const slotKey =
                        c.slotKey || (c.kind === 'num' ? `num-${c.val}` : c.kind === 'plus' ? `plus-${c.val}` : c.kind);
                      const customImg = cardImgs[slotKey];
                      return (
                        <motion.div
                          key={c.uid}
                          initial={{ rotateY: 90, scale: 0.85 }}
                          animate={{ rotateY: 0, scale: 1 }}
                          transition={{ duration: 0.22 }}
                          className="relative h-[74px] w-[54px] shrink-0 overflow-hidden rounded-xl border-2 border-white/85 shadow-md select-none"
                          style={
                            customImg
                              ? undefined
                              : {
                                  background: `linear-gradient(155deg, ${c.color}, color-mix(in srgb, ${c.color} 60%, #090a10))`,
                                }
                          }
                        >
                          {customImg ? (
                            <ResilientGameImg src={customImg} alt={c.label} className="block h-full w-full object-fill" />
                          ) : (
                            <div className="flex h-full w-full flex-col items-center justify-between p-1 text-white">
                              <span className="self-start font-mono text-[8px] leading-none font-black">{c.label}</span>
                              <span className="font-mono text-base leading-none font-black">{c.label}</span>
                              <span className="self-end font-mono text-[8px] leading-none font-black">{c.label}</span>
                            </div>
                          )}
                        </motion.div>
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
// 2. SKYJO INTERACTIVO · MATRIZ 3×4 (Con multi-sesión + sonido de naipe en cada acción)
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

function checkSkyjoColumns(grid: SkyjoCell[], enabled = true): { cleaned: SkyjoCell[]; eliminatedCol: boolean } {
  const next = grid.map((c) => ({ ...c }));
  if (!enabled) return { cleaned: next, eliminatedCol: false };
  let eliminatedCol = false;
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
  initialSessionId,
  customCover,
  onBackToLobby,
}: {
  initialSessionId?: string | null;
  customCover?: string | null;
  onBackToLobby: () => void;
}) {
  const [sessionId, setSessionId] = useState<string>(() => initialSessionId || createArcadeSessionId('skyjo'));
  const [savedList, setSavedList] = useState(() => listArcadeSessionsForGame('skyjo'));
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');

  const [cfg, setCfg] = useState(() => loadArcadeGameConfig('skyjo'));
  const [cardImgs, setCardImgs] = useState<Record<string, string>>(() => loadGameCardImages('skyjo'));

  useEffect(() => {
    const sync = () => {
      setCfg(loadArcadeGameConfig('skyjo'));
      setCardImgs(loadGameCardImages('skyjo'));
    };
    window.addEventListener(ARCADE_STORE_EVENT, sync);
    return () => window.removeEventListener(ARCADE_STORE_EVENT, sync);
  }, []);

  const elimCols = cfg.eliminateColumnsOf3 !== false;
  const doubleOnFail = cfg.doublePenaltyOnFailClose !== false;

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
      sessionId,
    );
  }, [sessionId, phase, seats, grids, deck, discardTop, drawnCard, mustFlipAfterDiscard, turnIdx, closingSeatId, recordInStats, soundOn]);

  function startNew(c: { seats: ArcadeSeat[]; recordInStats: boolean; soundOn: boolean }) {
    setSessionId(createArcadeSessionId('skyjo'));
    const d = buildSkyjoDeck();
    const gMap: Record<string, SkyjoCell[]> = {};
    for (const s of c.seats) {
      const cells: SkyjoCell[] = [];
      for (let i = 0; i < 12; i++) {
        cells.push({ val: d.pop()!, faceUp: i === 0 || i === 5, removed: false });
      }
      gMap[s.id] = cells;
    }
    setSeats(c.seats);
    setGrids(gMap);
    setDiscardTop(d.pop()!);
    setDeck(d);
    setDrawnCard(null);
    setMustFlipAfterDiscard(false);
    setClosingSeatId(null);
    setTurnIdx(0);
    setRecordInStats(c.recordInStats);
    setSoundOn(c.soundOn);
    setSavedDone(false);
    setPhase('playing');
  }

  function resumeSkyjo(sid?: string) {
    const env = loadArcadeSession<SkyjoSession>('skyjo', sid);
    if (!env) return;
    setSessionId(env.summary.sessionId);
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
  }

  useEffect(() => {
    if (initialSessionId && phase === 'setup') resumeSkyjo(initialSessionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSessionId]);

  async function finishTurnWithGrid(seatId: string, updatedGrid: SkyjoCell[], newDiscard: number, nextDeck: number[]) {
    const { cleaned, eliminatedCol } = checkSkyjoColumns(updatedGrid, elimCols);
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
      const revealedAll: Record<string, SkyjoCell[]> = {};
      const rawSums: Record<string, number> = {};
      for (const s of seats) {
        const full = nextGrids[s.id].map((c) => ({ ...c, faceUp: true }));
        const afterCols = checkSkyjoColumns(full, elimCols).cleaned;
        revealedAll[s.id] = afterCols;
        rawSums[s.id] = afterCols.filter((c) => !c.removed).reduce((a, c) => a + c.val, 0);
      }
      if (doubleOnFail) {
        const closerSum = rawSums[nextClosing];
        const someoneLowerOrTied = seats.some((s) => s.id !== nextClosing && rawSums[s.id] <= closerSum);
        if (someoneLowerOrTied && closerSum > 0) {
          rawSums[nextClosing] = closerSum * 2;
          toast.message(`⚠️ Penalización ×2 a quien cerró por no tener la menor puntuación estricta.`);
        }
      }

      setGrids(revealedAll);
      setFinalScores(rawSums);
      clearArcadeSession('skyjo', sessionId);
      setSavedList(listArcadeSessionsForGame('skyjo'));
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
    playSoftDiceOrCardSound(soundOn, 'card');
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
      playSoftDiceOrCardSound(soundOn, 'card');
      const nextG = g.map((c, idx) => (idx === cellIdx ? { val: drawnCard, faceUp: true, removed: false } : c));
      void finishTurnWithGrid(curSeat.id, nextG, cell.val, deck);
      return;
    }

    if (mustFlipAfterDiscard && !cell.faceUp) {
      haptic(14);
      playSoftDiceOrCardSound(soundOn, 'card');
      const nextG = g.map((c, idx) => (idx === cellIdx ? { ...c, faceUp: true } : c));
      void finishTurnWithGrid(curSeat.id, nextG, discardTop, deck);
    }
  }

  useEffect(() => {
    if (phase !== 'playing' || !curSeat?.isCpu) return;
    const t = setTimeout(() => {
      const g = grids[curSeat.id];
      if (!g) return;

      let cardToPlay = discardTop;
      let nextD = [...deck];
      let tookDiscard = true;
      if (discardTop > 3) {
        tookDiscard = false;
        if (!nextD.length) nextD = buildSkyjoDeck();
        cardToPlay = nextD.pop()!;
      }
      playSoftDiceOrCardSound(soundOn, 'card');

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
        const targetIdx =
          highestUpIdx >= 0 && highestVal > Math.max(4, cardToPlay) ? highestUpIdx : (hiddenIndices[0] ?? highestUpIdx);
        const replacedVal = g[targetIdx].val;
        const nextG = g.map((c, i) => (i === targetIdx ? { val: cardToPlay, faceUp: true, removed: false } : c));
        void finishTurnWithGrid(curSeat.id, nextG, replacedVal, nextD);
      } else if (!tookDiscard && hiddenIndices.length > 0) {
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
    return (
      <ArcadeMatchSetupCard
        gameId="skyjo"
        customCover={customCover}
        savedSessionsList={savedList}
        maxPlayers={4}
        onBackToLobby={onBackToLobby}
        onResumeSaved={(sid) => resumeSkyjo(sid)}
        onDiscardSaved={(sid) => {
          clearArcadeSession('skyjo', sid);
          setSavedList(listArcadeSessionsForGame('skyjo'));
        }}
        onStartNew={startNew}
        rulesHighlight={
          <p>
            Puedes subir imágenes reales para cada carta única (reverso y números del <b>−2 al 12</b>) en{' '}
            <b>Ajustes y Cartas</b>.
          </p>
        }
      />
    );
  }

  const backCustom = cardImgs.back;
  const discardCustom = cardImgs[`val-${discardTop}`];
  const drawnCustom = drawnCard !== null ? cardImgs[`val-${drawnCard}`] : undefined;

  return (
    <div className="space-y-4">
      <ArcadeTopBar
        gameId="skyjo"
        eyebrow="Skyjo · Matriz 3×4 · Gana quien tenga MENOS"
        title={
          phase === 'finished'
            ? `🏆 Ganador: ${rankingLow[0]?.seat.name} (${rankingLow[0]?.total} pts)`
            : `Turno de ${curSeat?.name ?? ''}`
        }
        soundOn={soundOn}
        onToggleSound={() => setSoundOn((s) => !s)}
        onBackToLobby={onBackToLobby}
        onRestartSetup={() => {
          setSavedList(listArcadeSessionsForGame('skyjo'));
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
          <div className="card flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={curSeat.isCpu || drawnCard !== null || mustFlipAfterDiscard}
                onClick={drawFromDeck}
                className="relative flex h-20 w-15 flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-white/80 bg-gradient-to-br from-violet-600 to-indigo-900 text-white shadow-lg transition-transform hover:scale-105 disabled:opacity-45"
              >
                {backCustom ? (
                  <ResilientGameImg src={backCustom} alt="Mazo" className="block h-full w-full object-fill" />
                ) : (
                  <>
                    <span className="text-[10px] font-black uppercase">Mazo</span>
                    <span className="font-mono text-xs opacity-75">({deck.length})</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={curSeat.isCpu || drawnCard !== null || mustFlipAfterDiscard}
                onClick={takeDiscardToSwap}
                className={cn(
                  'relative flex h-20 w-15 flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-white bg-gradient-to-br font-mono text-xl font-black text-white shadow-lg transition-transform hover:scale-105 disabled:opacity-55',
                  !discardCustom && skyjoCardBg(discardTop),
                )}
              >
                {discardCustom ? (
                  <ResilientGameImg src={discardCustom} alt={String(discardTop)} className="block h-full w-full object-fill" />
                ) : (
                  <>
                    <span className="text-[8px] font-bold uppercase opacity-80">Descarte</span>
                    <span>{discardTop}</span>
                  </>
                )}
              </button>

              {drawnCard !== null && (
                <div className="flex items-center gap-2.5 rounded-2xl border border-amber-400/50 bg-amber-500/15 px-3 py-2">
                  <div
                    className={cn(
                      'relative flex h-16 w-12 items-center justify-center overflow-hidden rounded-xl border-2 border-white bg-gradient-to-br font-mono text-lg font-black text-white shadow',
                      !drawnCustom && skyjoCardBg(drawnCard),
                    )}
                  >
                    {drawnCustom ? (
                      <ResilientGameImg src={drawnCustom} alt={String(drawnCard)} className="block h-full w-full object-fill" />
                    ) : (
                      drawnCard
                    )}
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
                <span className="font-extrabold text-amber-300">
                  👉 Toca una carta oculta (?) de tu matriz para voltearla
                </span>
              ) : drawnCard === null ? (
                <span>
                  👉 Toca el <b>Mazo</b> o el <b>Descarte</b> para robar
                </span>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {seats.map((s, idx) => {
              const g = grids[s.id] ?? [];
              const isTurn = idx === turnIdx;
              const visibleSum = g.filter((c) => !c.removed && c.faceUp).reduce((a, c) => a + c.val, 0);

              return (
                <div key={s.id} className={cn('card space-y-2.5 p-3.5', isTurn && 'ring-2 ring-cyan-400')}>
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
                            className="flex h-16 items-center justify-center rounded-xl border border-dashed border-line text-[10px] text-zinc-600"
                          >
                            0 ✓
                          </div>
                        );
                      }
                      const clickable = isTurn && !s.isCpu && (drawnCard !== null || (mustFlipAfterDiscard && !cell.faceUp));
                      const cellCustom = cell.faceUp ? cardImgs[`val-${cell.val}`] : backCustom;

                      return (
                        <button
                          key={cIdx}
                          type="button"
                          disabled={!clickable}
                          onClick={() => clickCell(cIdx)}
                          className={cn(
                            'relative flex h-16 items-center justify-center overflow-hidden rounded-xl border-2 font-mono text-lg font-black text-white shadow transition-transform',
                            cell.faceUp
                              ? cn('border-white/85 bg-gradient-to-br', !cellCustom && skyjoCardBg(cell.val))
                              : 'border-white/30 bg-gradient-to-br from-slate-700 to-slate-900 text-slate-300',
                            clickable && 'cursor-pointer ring-2 ring-amber-300 hover:scale-105',
                          )}
                        >
                          {cellCustom ? (
                            <ResilientGameImg
                              src={cellCustom}
                              alt={cell.faceUp ? String(cell.val) : 'Oculta'}
                              className="block h-full w-full object-fill"
                            />
                          ) : cell.faceUp ? (
                            cell.val
                          ) : (
                            '?'
                          )}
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
// 3. SIETE Y MEDIA PARTY (Con multi-sesión + sonido realista de naipe)
// ============================================================================
interface SpanishCard {
  uid: string;
  suit: '🪙' | '🏆' | '⚔️' | '🪵';
  suitName: string;
  rank: number;
  label: string;
  pts: number;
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
  initialSessionId,
  customCover,
  onBackToLobby,
}: {
  initialSessionId?: string | null;
  customCover?: string | null;
  onBackToLobby: () => void;
}) {
  const [sessionId, setSessionId] = useState<string>(() => initialSessionId || createArcadeSessionId('siete_media'));
  const [savedList, setSavedList] = useState(() => listArcadeSessionsForGame('siete_media'));
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');

  const [cfg, setCfg] = useState(() => loadArcadeGameConfig('siete_media'));
  const [cardImgs, setCardImgs] = useState<Record<string, string>>(() => loadGameCardImages('siete_media'));

  useEffect(() => {
    const sync = () => {
      setCfg(loadArcadeGameConfig('siete_media'));
      setCardImgs(loadGameCardImages('siete_media'));
    };
    window.addEventListener(ARCADE_STORE_EVENT, sync);
    return () => window.removeEventListener(ARCADE_STORE_EVENT, sync);
  }, []);

  const totalHands = cfg.totalHands ?? 5;
  const exactBonus = cfg.exactBonusPoints ?? 20;
  const winHandPts = cfg.winHandPoints ?? 12;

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
      `Mano ${roundNum} de ${totalHands} · Turno de ${seats[turnIdx]?.name ?? ''}`,
      seats.map((s) => s.name).join(', '),
      { seats, totals, roundNum, deck, hands, turnIdx, recordInStats, soundOn },
      sessionId,
    );
  }, [sessionId, phase, seats, totals, roundNum, deck, hands, turnIdx, recordInStats, soundOn, totalHands]);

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

  function startNew(c: { seats: ArcadeSeat[]; recordInStats: boolean; soundOn: boolean }) {
    setSessionId(createArcadeSessionId('siete_media'));
    const init: Record<string, number> = {};
    for (const s of c.seats) init[s.id] = 0;
    setSeats(c.seats);
    setTotals(init);
    setRoundNum(1);
    setRecordInStats(c.recordInStats);
    setSoundOn(c.soundOn);
    setSavedDone(false);
    dealRound(c.seats);
    setPhase('playing');
  }

  function resumeSiete(sid?: string) {
    const env = loadArcadeSession<SieteSession>('siete_media', sid);
    if (!env) return;
    setSessionId(env.summary.sessionId);
    setSeats(env.state.seats);
    setTotals(env.state.totals);
    setRoundNum(env.state.roundNum);
    setDeck(env.state.deck);
    setHands(env.state.hands);
    setTurnIdx(env.state.turnIdx);
    setRecordInStats(env.state.recordInStats);
    setSoundOn(env.state.soundOn);
    setPhase('playing');
  }

  useEffect(() => {
    if (initialSessionId && phase === 'setup') resumeSiete(initialSessionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSessionId]);

  async function nextOrSettleRound(nextHands: Record<string, SieteHand>) {
    if (turnIdx + 1 < seats.length) {
      setTurnIdx(turnIdx + 1);
      return;
    }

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
        const gain = sum === 7.5 ? exactBonus : isBest ? winHandPts : Math.round(sum);
        nextTots[s.id] = (nextTots[s.id] ?? 0) + gain;
      }
    }
    setTotals(nextTots);

    if (roundNum >= totalHands) {
      clearArcadeSession('siete_media', sessionId);
      setSavedList(listArcadeSessionsForGame('siete_media'));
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

    toast.success(`Mano ${roundNum} cerrada · Repartiendo mano ${roundNum + 1} de ${totalHands}…`);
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
      toast.success(`👑 ¡SIETE Y MEDIA CLAVADAS de ${curSeat.name}! (+${exactBonus} pts)`);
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
    return (
      <ArcadeMatchSetupCard
        gameId="siete_media"
        customCover={customCover}
        savedSessionsList={savedList}
        maxPlayers={6}
        onBackToLobby={onBackToLobby}
        onResumeSaved={(sid) => resumeSiete(sid)}
        onDiscardSaved={(sid) => {
          clearArcadeSession('siete_media', sid);
          setSavedList(listArcadeSessionsForGame('siete_media'));
        }}
        onStartNew={startNew}
        rulesHighlight={
          <p>
            <b>{totalHands} manos · Mejor mano +{winHandPts} pts · 7½ exactas +{exactBonus} pts.</b> Puedes subir tus
            propias imágenes de baraja española en <b>Ajustes y Cartas</b>.
          </p>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <ArcadeTopBar
        gameId="siete_media"
        eyebrow={`Siete y Media Party · Mano ${roundNum} de ${totalHands}`}
        title={phase === 'finished' ? `🏆 Ganador: ${ranking[0]?.seat.name}` : `Turno de ${curSeat?.name ?? ''}`}
        soundOn={soundOn}
        onToggleSound={() => setSoundOn((s) => !s)}
        onBackToLobby={onBackToLobby}
        onRestartSetup={() => {
          setSavedList(listArcadeSessionsForGame('siete_media'));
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
                      {s.avatar} {s.name}{' '}
                      <span className="font-mono text-xs text-zinc-400">({totals[s.id] ?? 0} pts)</span>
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
                    {h.cards.map((c) => {
                      const customCard = cardImgs[c.uid];
                      return (
                        <motion.div
                          key={c.uid}
                          initial={{ rotateY: 90, scale: 0.9 }}
                          animate={{ rotateY: 0, scale: 1 }}
                          className="relative h-20 w-14 shrink-0 overflow-hidden rounded-xl border-2 border-amber-700/70 bg-[#fffbeb] text-amber-950 shadow-md select-none"
                        >
                          {customCard ? (
                            <ResilientGameImg src={customCard} alt={c.uid} className="block h-full w-full object-fill" />
                          ) : (
                            <div className="flex h-full w-full flex-col items-center justify-between p-1.5">
                              <span className="self-start font-mono text-[9px] leading-none font-black">{c.label}</span>
                              <span className="text-xl leading-none">{c.suit}</span>
                              <span className="self-end font-mono text-[9px] leading-none font-bold text-rose-700">
                                {c.pts === 0.5 ? '½' : c.pts}
                              </span>
                            </div>
                          )}
                        </motion.div>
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
