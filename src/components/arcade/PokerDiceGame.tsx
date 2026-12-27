import { Bot, Check, Dices, Flame, Lock, Sparkles, Trophy } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { DICE_FACE_BY_KEY, DICE_FACES, type DiceFaceKey, type DiceFaceSpec } from '../../engine/dice';
import { keys, useInvalidate } from '../../hooks/queries';
import { api } from '../../lib/api';
import {
  clearArcadeSession,
  loadArcadeSession,
  saveArcadeSession,
} from '../../lib/arcadeStore';
import { haptic, playVictorySound } from '../../lib/sound';
import { alpha, cn } from '../../lib/utils';
import { Die3DPoker } from '../ArcadeVisuals3D';
import { PlayerAvatar } from '../PlayerAvatar';
import { Button } from '../ui/Button';
import {
  ArcadeMatchSetupCard,
  ArcadeTopBar,
  ArcadeVictoryBanner,
  playSoftDiceOrCardSound,
  type ArcadeSeat,
} from './ArcadeSetupAndFinish';

const ALL_FACE_KEYS: DiceFaceKey[] = ['black7', 'red8', 'j', 'q', 'k', 'ace'];

interface DieState {
  id: number;
  face: DiceFaceKey;
  held: boolean;
}

interface PokerDiceSessionState {
  seats: ArcadeSeat[];
  scoresMatrix: Record<string, Partial<Record<DiceFaceKey, number>>>;
  roundNum: number;
  turnIdx: number;
  rollsUsed: number;
  dice: DieState[];
  /** Símbolo (distinto del comodín Punto Rojo) ya comprometido en esta ronda desde tiradas anteriores. Una vez fijado, es el que se juega sí o sí. */
  committedTurnFace: DiceFaceKey | null;
  /** Dados apartados en tiradas previas de este mismo turno que ya no pueden desmarcarse cuando pertenecen al símbolo fijado. */
  lockedHoldIds: number[];
  bankedDiceCount: number;
  recordInStats: boolean;
  soundOn: boolean;
}

function randomFace(): DiceFaceKey {
  return ALL_FACE_KEYS[Math.floor(Math.random() * ALL_FACE_KEYS.length)];
}

/** Cuenta cuántos de los 5 dados sirven para `targetFace` (incluyendo `ace` Punto Rojo como comodín). */
function countMatchingInDice(dice: DieState[], targetFace: DiceFaceKey): number {
  if (targetFace === 'ace') {
    return dice.filter((d) => d.face === 'ace').length;
  }
  return dice.filter((d) => d.face === targetFace || d.face === 'ace').length;
}

/**
 * Comprueba si los 5 dados actuales son PLENO REAL de 5 iguales (figura disponible + comodines As).
 * Probabilidad real en una tirada limpia de 5 dados para una figura fija = (2/6)^5 = 0.41%, o con dados apartados solo si acaban saliendo los 5 reales.
 */
function detectHotDicePlenoFaces(
  dice: DieState[],
  usedFaces: Set<DiceFaceKey>,
  committedFace: DiceFaceKey | null,
): DiceFaceKey[] {
  const candidates = committedFace
    ? [committedFace]
    : ALL_FACE_KEYS.filter((fk) => !usedFaces.has(fk));

  return candidates.filter((fk) => countMatchingInDice(dice, fk) === 5);
}

/**
 * Motor probabilístico realista para la CPU (con 5 dados totalmente aleatorios e independientes `1/6`):
 * - Si ya comprometió un símbolo no-comodín en tirada previa (`committedTurnFace`), respeta estrictamente la regla oficial:
 *   jamás cambia a otro símbolo y solo aparta más dados de ese mismo símbolo o comodines Punto Rojo.
 * - Solo intenta un segundo lanzamiento tras pleno cuando realmente le han salido los 5 iguales por puro azar (1/6 por dado).
 */
function chooseCpuHoldPlan(
  dice: DieState[],
  usedFaces: Set<DiceFaceKey>,
  rollsLeft: number,
  committedFace: DiceFaceKey | null,
  lockedHoldIds: Set<number>,
  level: 'normal' | 'expert',
): { nextCommittedFace: DiceFaceKey | null; holdIds: Set<number>; shouldStandNow: boolean } {
  // Caso A: Ya había fijado un símbolo no-comodín en esta ronda -> obligado a seguir con él
  if (committedFace) {
    const holdIds = new Set<number>(lockedHoldIds);
    for (const d of dice) {
      if (d.face === committedFace || (committedFace !== 'ace' && d.face === 'ace')) {
        holdIds.add(d.id);
      }
    }
    // Si tiene 4 iguales y solo queda 1 dado suelto, siempre tira el 5º dado buscando mejorar (sin trucos, azar puro 2/6)
    const shouldStandNow = holdIds.size >= 5;
    return { nextCommittedFace: committedFace, holdIds, shouldStandNow };
  }

  // Caso B: Todavía no ha fijado símbolo no-comodín (1ª tirada, o en la anterior solo cogió comodines o nada)
  const available = ALL_FACE_KEYS.filter((f) => !usedFaces.has(f));
  const nonWildAvail = available.filter((f) => f !== 'ace');

  // Si en la mesa solo hay comodines útiles y ningún grupo decente de figura libre, puede apartar solo los comodines sin comprometer figura aún!
  const wildCount = dice.filter((d) => d.face === 'ace').length;

  let bestFace: DiceFaceKey = available[0] ?? 'black7';
  let bestUtility = -Infinity;

  for (const fk of available) {
    const spec = DICE_FACE_BY_KEY[fk];
    const naturalOfFk = fk === 'ace' ? wildCount : dice.filter((d) => d.face === fk).length;
    const totalMatches = fk === 'ace' ? wildCount : naturalOfFk + wildCount;
    const hitProb = fk === 'ace' ? 1 / 6 : 2 / 6;
    const expectedGain = (5 - totalMatches) * hitProb * (rollsLeft >= 2 ? 1.55 : 1);
    let utility = (totalMatches + expectedGain) * spec.multiplier;

    if (level === 'expert') {
      // Evita comprometer una figura alta si no tiene ni siquiera 1 dado natural de esa figura todavía
      if (fk !== 'ace' && naturalOfFk === 0) utility -= 8;
      if (fk === 'ace' && wildCount <= 1 && nonWildAvail.length >= 2) utility -= 5;
    }

    if (utility > bestUtility) {
      bestUtility = utility;
      bestFace = fk;
    }
  }

  // Si eligió As o no salió ningún dado natural de `bestFace`, aparta únicamente los comodines (dejando abierta la elección para la siguiente tirada!)
  const naturalBest = bestFace === 'ace' ? 0 : dice.filter((d) => d.face === bestFace).length;
  if (bestFace === 'ace' || naturalBest === 0) {
    const onlyWilds = new Set<number>();
    for (const d of dice) if (d.face === 'ace') onlyWilds.add(d.id);
    return {
      nextCommittedFace: null,
      holdIds: onlyWilds,
      shouldStandNow: onlyWilds.size === 5 && usedFaces.has('ace'),
    };
  }

  const holdIds = new Set<number>();
  for (const d of dice) {
    if (d.face === bestFace || d.face === 'ace') holdIds.add(d.id);
  }
  return {
    nextCommittedFace: bestFace,
    holdIds,
    shouldStandNow: holdIds.size >= 5,
  };
}

function chooseCpuCategoryWhenUncommitted(
  dice: DieState[],
  usedFaces: Set<DiceFaceKey>,
  bankedCount: number,
  level: 'normal' | 'expert',
): { face: DiceFaceKey; totalCount: number } {
  const available = ALL_FACE_KEYS.filter((f) => !usedFaces.has(f));
  let bestFace = available[0] ?? 'black7';
  let bestScore = -Infinity;

  for (const fk of available) {
    const cnt = bankedCount + countMatchingInDice(dice, fk);
    const mult = DICE_FACE_BY_KEY[fk].multiplier;
    let score = cnt * mult;
    if (level === 'expert' && available.length > 1 && cnt <= 1) {
      score -= mult * 2.4; // sacrifica Negros/Rojos cuando sale jugada floja
    }
    if (score > bestScore) {
      bestScore = score;
      bestFace = fk;
    }
  }

  return { face: bestFace, totalCount: bankedCount + countMatchingInDice(dice, bestFace) };
}

export function PokerDiceGame({
  customCover,
  onBackToLobby,
}: {
  customCover?: string | null;
  onBackToLobby: () => void;
}) {
  const invalidate = useInvalidate();
  const savedEnv = useMemo(() => loadArcadeSession<PokerDiceSessionState>('poker_dice'), []);

  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');
  const [hasSaved, setHasSaved] = useState<boolean>(Boolean(savedEnv));

  const [seats, setSeats] = useState<ArcadeSeat[]>([]);
  const [scoresMatrix, setScoresMatrix] = useState<Record<string, Partial<Record<DiceFaceKey, number>>>>({});
  const [roundNum, setRoundNum] = useState<number>(1);
  const [turnIdx, setTurnIdx] = useState<number>(0);
  const [rollsUsed, setRollsUsed] = useState<number>(0);
  const [rolling, setRolling] = useState<boolean>(false);
  const [dice, setDice] = useState<DieState[]>(() =>
    [0, 1, 2, 3, 4].map((i) => ({ id: i, face: ALL_FACE_KEYS[i % 6], held: false })),
  );

  // Regla oficial estricta: símbolo distinto al comodín fijado en esta ronda
  const [committedTurnFace, setCommittedTurnFace] = useState<DiceFaceKey | null>(null);
  const [lockedHoldIds, setLockedHoldIds] = useState<number[]>([]);
  const [bankedDiceCount, setBankedDiceCount] = useState<number>(0);
  const [cpuActionText, setCpuActionText] = useState<string | null>(null);
  const [recordInStats, setRecordInStats] = useState<boolean>(true);
  const [soundOn, setSoundOn] = useState<boolean>(true);
  const [savedToStatsDone, setSavedToStatsDone] = useState<boolean>(false);

  const currentSeat = seats[turnIdx] ?? null;
  const currentUsedSet = useMemo(
    () => new Set<DiceFaceKey>(currentSeat ? (Object.keys(scoresMatrix[currentSeat.id] ?? {}) as DiceFaceKey[]) : []),
    [currentSeat, scoresMatrix],
  );

  // Símbolo no-comodín actualmente seleccionado entre los dados apartados (`held`)
  const currentlyHeldNonWildFace: DiceFaceKey | null = useMemo(() => {
    if (committedTurnFace) return committedTurnFace;
    const found = dice.find((d) => d.held && d.face !== 'ace');
    return found ? found.face : null;
  }, [committedTurnFace, dice]);

  // Guardar automáticamente el progreso cada vez que cambia el estado de la partida activa
  useEffect(() => {
    if (phase !== 'playing' || !seats.length) return;
    const curName = seats[turnIdx]?.name ?? '';
    saveArcadeSession<PokerDiceSessionState>(
      'poker_dice',
      `Ronda ${roundNum} de 6 · Turno de ${curName}`,
      seats.map((s) => s.name).join(', '),
      {
        seats,
        scoresMatrix,
        roundNum,
        turnIdx,
        rollsUsed,
        dice,
        committedTurnFace,
        lockedHoldIds,
        bankedDiceCount,
        recordInStats,
        soundOn,
      },
    );
  }, [
    phase,
    seats,
    scoresMatrix,
    roundNum,
    turnIdx,
    rollsUsed,
    dice,
    committedTurnFace,
    lockedHoldIds,
    bankedDiceCount,
    recordInStats,
    soundOn,
  ]);

  const totalsBySeat = useMemo(() => {
    const out: Record<string, number> = {};
    for (const s of seats) {
      const row = scoresMatrix[s.id] ?? {};
      let sum = 0;
      for (const f of DICE_FACES) {
        const cnt = row[f.key];
        if (typeof cnt === 'number') sum += cnt * f.multiplier;
      }
      out[s.id] = sum;
    }
    return out;
  }, [seats, scoresMatrix]);

  const ranking = useMemo(
    () => [...seats].map((s) => ({ seat: s, total: totalsBySeat[s.id] ?? 0 })).sort((a, b) => b.total - a.total),
    [seats, totalsBySeat],
  );

  function resetTurnDice() {
    setRollsUsed(0);
    setBankedDiceCount(0);
    setCommittedTurnFace(null);
    setLockedHoldIds([]);
    setCpuActionText(null);
    setDice([0, 1, 2, 3, 4].map((i) => ({ id: i, face: ALL_FACE_KEYS[i % 6], held: false })));
  }

  function startNewMatch(cfg: { seats: ArcadeSeat[]; recordInStats: boolean; soundOn: boolean }) {
    const initMatrix: Record<string, Partial<Record<DiceFaceKey, number>>> = {};
    for (const s of cfg.seats) initMatrix[s.id] = {};
    setSeats(cfg.seats);
    setScoresMatrix(initMatrix);
    setRecordInStats(cfg.recordInStats);
    setSoundOn(cfg.soundOn);
    setRoundNum(1);
    setTurnIdx(0);
    setSavedToStatsDone(false);
    resetTurnDice();
    setPhase('playing');
  }

  function resumeSavedMatch() {
    const env = loadArcadeSession<PokerDiceSessionState>('poker_dice');
    if (!env) return;
    const st = env.state;
    setSeats(st.seats);
    setScoresMatrix(st.scoresMatrix);
    setRoundNum(st.roundNum);
    setTurnIdx(st.turnIdx);
    setRollsUsed(st.rollsUsed);
    setDice(st.dice);
    setCommittedTurnFace(st.committedTurnFace ?? null);
    setLockedHoldIds(st.lockedHoldIds ?? []);
    setBankedDiceCount(st.bankedDiceCount ?? 0);
    setRecordInStats(st.recordInStats);
    setSoundOn(st.soundOn);
    setSavedToStatsDone(false);
    setPhase('playing');
  }

  async function finalizeMatch(finalMatrix: Record<string, Partial<Record<DiceFaceKey, number>>>) {
    clearArcadeSession('poker_dice');
    setHasSaved(false);
    setPhase('finished');
    if (soundOn) playVictorySound();

    if (!recordInStats) return;
    try {
      const m = await api.matches.create({
        game_id: 'cubilete',
        match_origin: 'arcade',
        players: seats.map((s) => ({
          id: s.id,
          name: s.name,
          avatar: s.avatar,
          color: s.color,
          is_cpu: s.isCpu,
          cpu_level: s.cpuLevel,
        })),
      });
      for (const s of seats) {
        const row = finalMatrix[s.id] ?? {};
        for (const f of DICE_FACES) {
          await api.matches.setDiceCell(m.id, s.id, f.key, row[f.key] ?? 0);
        }
      }
      setSavedToStatsDone(true);
      await invalidate(keys.matches, keys.stats);
    } catch {
      // ignore
    }
  }

  function commitCategoryScore(faceKey: DiceFaceKey, explicitTotalCount?: number) {
    if (!currentSeat) return;
    const seatUsed = scoresMatrix[currentSeat.id] ?? {};
    if (seatUsed[faceKey] !== undefined) {
      return toast.error('Esa figura ya la jugaste en una ronda anterior.');
    }

    const totalDiceForFace =
      explicitTotalCount !== undefined
        ? explicitTotalCount
        : bankedDiceCount + countMatchingInDice(dice, faceKey);

    const spec = DICE_FACE_BY_KEY[faceKey];
    const pts = totalDiceForFace * spec.multiplier;
    haptic(16);

    const nextMatrix: Record<string, Partial<Record<DiceFaceKey, number>>> = {
      ...scoresMatrix,
      [currentSeat.id]: {
        ...seatUsed,
        [faceKey]: totalDiceForFace,
      },
    };
    setScoresMatrix(nextMatrix);

    if (!currentSeat.isCpu) {
      toast.success(`${currentSeat.name}: ${totalDiceForFace} en ${spec.shortName} (+${pts} pts)`);
    }

    if (turnIdx + 1 < seats.length) {
      setTurnIdx(turnIdx + 1);
      resetTurnDice();
    } else if (roundNum < 6) {
      setRoundNum(roundNum + 1);
      setTurnIdx(0);
      resetTurnDice();
    } else {
      void finalizeMatch(nextMatrix);
    }
  }

  function rollHumanOrCpuDice(explicitHoldIds?: Set<number>, explicitCommit?: DiceFaceKey | null) {
    if (rolling || rollsUsed >= 3) return;

    // Al lanzar la 2ª o 3ª tirada, si el jugador tenía apartado un símbolo no-comodín (ej. J), queda BLOQUEADO para toda esta ronda!
    let nextCommit = explicitCommit !== undefined ? explicitCommit : committedTurnFace;
    const nextLockedIds = new Set<number>(lockedHoldIds);

    if (rollsUsed > 0) {
      const heldDice = explicitHoldIds
        ? dice.filter((d) => explicitHoldIds.has(d.id))
        : dice.filter((d) => d.held);

      const nonWildHeld = heldDice.find((d) => d.face !== 'ace');
      if (!nextCommit && nonWildHeld) {
        nextCommit = nonWildHeld.face;
      }
      // Bloquear los dados ya apartados del símbolo comprometido (y sus comodines apartados) para que no pueda quitarse la J en la siguiente tirada
      if (nextCommit) {
        for (const hd of heldDice) {
          if (hd.face === nextCommit || hd.face === 'ace') {
            nextLockedIds.add(hd.id);
          }
        }
      }
    }

    setCommittedTurnFace(nextCommit ?? null);
    setLockedHoldIds([...nextLockedIds]);

    haptic(18);
    playSoftDiceOrCardSound(soundOn, 'dice');
    setRolling(true);

    const nextRollNumber = rollsUsed + 1;

    setTimeout(() => {
      const updatedDice = dice.map((d) => {
        const keep = explicitHoldIds
          ? explicitHoldIds.has(d.id)
          : rollsUsed > 0 && (d.held || nextLockedIds.has(d.id));
        return keep ? { ...d, held: true } : { ...d, face: randomFace(), held: false };
      });
      setDice(updatedDice);
      setRollsUsed(nextRollNumber);
      setRolling(false);

      // AUTO-SUMA DIRECTA AL TERMINAR LA 3ª TIRADA DE UN HUMANO SI YA TENÍA SÍMBOLO COMPROMETIDO (O SOLO LE QUEDA 1 CASILLA LIBRE)!
      if (currentSeat && !currentSeat.isCpu && nextRollNumber === 3) {
        const freeFaces = ALL_FACE_KEYS.filter((f) => !currentUsedSet.has(f));
        const autoFace = nextCommit ?? (freeFaces.length === 1 ? freeFaces[0] : null);
        if (autoFace) {
          // Pequeña pausa visual de 650ms para que el jugador vea el resultado del 3er lanzamiento antes de sumar solo!
          setTimeout(() => {
            const totalForAuto = bankedDiceCount + countMatchingInDice(updatedDice, autoFace);
            commitCategoryScore(autoFace, totalForAuto);
          }, 700);
        }
      }
    }, 360);
  }

  function toggleHoldDie(dieId: number) {
    if (!currentSeat || currentSeat.isCpu || rollsUsed === 0 || rollsUsed >= 3 || rolling) return;
    const targetDie = dice.find((d) => d.id === dieId);
    if (!targetDie) return;

    // 1) Si intenta desmarcar un dado que ya quedó fijado en una tirada previa (ej. cogió una J o comodín con J en la tirada 1), no se puede quitar!
    if (targetDie.held && lockedHoldIds.includes(dieId)) {
      toast.message(
        `Ya fijaste ${committedTurnFace ? DICE_FACE_BY_KEY[committedTurnFace].shortName : 'este dado'} en la tirada anterior y no puede quitarse en esta ronda.`,
      );
      return;
    }

    // 2) Si intenta apartar un dado NO comodín que YA jugó en una ronda anterior -> prohibido!
    if (!targetDie.held && targetDie.face !== 'ace' && currentUsedSet.has(targetDie.face)) {
      toast.message(`Ya jugaste ${DICE_FACE_BY_KEY[targetDie.face].shortName} en una ronda anterior.`);
      return;
    }

    // 3) Si ya tiene otro símbolo NO comodín cogido (en tirada previa o marcado ahora mismo), no puede mezclar dos símbolos distintos!
    if (!targetDie.held && targetDie.face !== 'ace') {
      const activeNonWild = committedTurnFace ?? dice.find((d) => d.held && d.face !== 'ace')?.face ?? null;
      if (activeNonWild && activeNonWild !== targetDie.face) {
        toast.message(
          committedTurnFace
            ? `En esta ronda ya vas a ${DICE_FACE_BY_KEY[committedTurnFace].shortName}; solo puedes añadir más ${DICE_FACE_BY_KEY[committedTurnFace].shortName} o Puntos Rojos comodín.`
            : `Ya tienes marcado ${DICE_FACE_BY_KEY[activeNonWild].shortName}. Desmárcalo primero si prefieres ir a ${DICE_FACE_BY_KEY[targetDie.face].shortName}.`,
        );
        return;
      }
    }

    haptic(8);
    setDice((prev) => prev.map((d) => (d.id === dieId ? { ...d, held: !d.held } : d)));
  }

  function handleBankHotDicePleno(chosenFace: DiceFaceKey) {
    if (rolling || rollsUsed === 0 || rollsUsed >= 3) return;
    haptic(25);
    playSoftDiceOrCardSound(soundOn, 'dice');
    setCommittedTurnFace(chosenFace);
    setLockedHoldIds([]);
    const nextBank = bankedDiceCount + 5;
    setBankedDiceCount(nextBank);
    const nextRollNum = rollsUsed + 1;
    toast.success(`🔥 ¡Pleno de 5 ${DICE_FACE_BY_KEY[chosenFace].shortName}! Tirando los 5 dados de nuevo…`);
    setRolling(true);

    setTimeout(() => {
      const freshDice = [0, 1, 2, 3, 4].map((i) => ({ id: i, face: randomFace(), held: false }));
      setDice(freshDice);
      setRollsUsed(nextRollNum);
      setRolling(false);

      // Si el pleno fue en la 2ª tirada, este nuevo lanzamiento es la 3ª y última tirada -> suma automáticamente tras ver los dados!
      if (currentSeat && !currentSeat.isCpu && nextRollNum === 3) {
        setTimeout(() => {
          commitCategoryScore(chosenFace, nextBank + countMatchingInDice(freshDice, chosenFace));
        }, 750);
      }
    }, 380);
  }

  // --- Turno automático de la CPU con probabilidades 100 % reales (1/6 por cara) ---
  useEffect(() => {
    if (phase !== 'playing' || !currentSeat?.isCpu || rolling) return;
    const lvl = currentSeat.cpuLevel ?? 'expert';
    const lockedSet = new Set<number>(lockedHoldIds);

    const timer = setTimeout(() => {
      if (rollsUsed === 0) {
        setCpuActionText(`${currentSeat.name} lanza los 5 dados (1ª tirada)…`);
        rollHumanOrCpuDice(new Set(), null);
        return;
      }

      // Comprobar pleno real (5 de 5 iguales, ~0.4% en primera tirada)
      const plenoHits = detectHotDicePlenoFaces(dice, currentUsedSet, committedTurnFace);
      if (plenoHits.length > 0 && rollsUsed < 3) {
        const chosenPleno = committedTurnFace ?? [...plenoHits].sort(
          (a, b) => DICE_FACE_BY_KEY[b].multiplier - DICE_FACE_BY_KEY[a].multiplier,
        )[0];
        // En la vida real, si sacas 5 Ases puros (30 pts) o 5 Reyes con 2-3 comodines, a veces te plantas o arriesgas; si ya va a esa figura, tira el pleno
        setCpuActionText(`🔥 ¡${currentSeat.name} logra pleno de 5 en ${DICE_FACE_BY_KEY[chosenPleno].shortName} y vuelve a tirar!`);
        handleBankHotDicePleno(chosenPleno);
        return;
      }

      if (rollsUsed < 3) {
        const plan = chooseCpuHoldPlan(dice, currentUsedSet, 3 - rollsUsed, committedTurnFace, lockedSet, lvl);
        if (plan.shouldStandNow) {
          const finalFace =
            plan.nextCommittedFace ??
            chooseCpuCategoryWhenUncommitted(dice, currentUsedSet, bankedDiceCount, lvl).face;
          const tot = bankedDiceCount + countMatchingInDice(dice, finalFace);
          setCpuActionText(`${currentSeat.name} se planta con ${tot} en ${DICE_FACE_BY_KEY[finalFace].shortName}`);
          commitCategoryScore(finalFace, tot);
          return;
        }

        const curHeld = new Set(dice.filter((d) => d.held).map((d) => d.id));
        const same = curHeld.size === plan.holdIds.size && [...plan.holdIds].every((id) => curHeld.has(id));
        if (!same && plan.holdIds.size > 0) {
          setDice((prev) => prev.map((d) => ({ ...d, held: plan.holdIds.has(d.id) })));
          setCpuActionText(
            plan.nextCommittedFace
              ? `${currentSeat.name} aparta ${plan.holdIds.size} para ${DICE_FACE_BY_KEY[plan.nextCommittedFace].shortName}…`
              : `${currentSeat.name} aparta ${plan.holdIds.size} comodín(es)…`,
          );
          return;
        }

        setCpuActionText(`${currentSeat.name} lanza su ${rollsUsed + 1}ª tirada…`);
        rollHumanOrCpuDice(plan.holdIds, plan.nextCommittedFace);
        return;
      }

      // Fin de las 3 tiradas de la CPU: si ya tenía símbolo comprometido, anota ese sí o sí!
      if (committedTurnFace) {
        const tot = bankedDiceCount + countMatchingInDice(dice, committedTurnFace);
        setCpuActionText(`${currentSeat.name} suma ${tot} en ${DICE_FACE_BY_KEY[committedTurnFace].shortName}`);
        commitCategoryScore(committedTurnFace, tot);
      } else {
        const pick = chooseCpuCategoryWhenUncommitted(dice, currentUsedSet, bankedDiceCount, lvl);
        setCpuActionText(`${currentSeat.name} elige ${DICE_FACE_BY_KEY[pick.face].shortName} (${pick.totalCount})`);
        commitCategoryScore(pick.face, pick.totalCount);
      }
    }, 700);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, currentSeat?.id, rollsUsed, rolling, dice, committedTurnFace, bankedDiceCount]);

  if (phase === 'setup') {
    const latestSaved = hasSaved ? loadArcadeSession<PokerDiceSessionState>('poker_dice')?.summary ?? null : null;
    return (
      <ArcadeMatchSetupCard
        gameId="poker_dice"
        customCover={customCover}
        savedSummary={latestSaved}
        maxPlayers={8}
        onBackToLobby={onBackToLobby}
        onResumeSaved={resumeSavedMatch}
        onDiscardSaved={() => {
          clearArcadeSession('poker_dice');
          setHasSaved(false);
          toast('Partida guardada descartada');
        }}
        onStartNew={startNewMatch}
        rulesHighlight={
          <div className="space-y-1.5">
            <p className="font-extrabold text-zinc-100">Reglas oficiales del Cubilete 3D:</p>
            <p>
              • <b>6 rondas · Hasta 3 tiradas por turno:</b> El <b>Punto Rojo (As)</b> es comodín para cualquier símbolo
              o figura propia (×6).
            </p>
            <p>
              • <b>Símbolo comprometido:</b> En cuanto apartas un símbolo distinto al comodín y lanzas la siguiente
              tirada, <b>ese símbolo queda fijado para toda la ronda</b> (no puedes quitártelo ni cambiar a otro) y se
              sumará automáticamente al terminar. Solo te preguntará dónde anotar si terminas únicamente con comodines o
              sin elegir nada.
            </p>
            <p>
              • <b>Aviso visual:</b> Los símbolos que ya hayas jugado en rondas anteriores aparecen atenuados con{' '}
              <b>🔒 Usado</b> al tirar los dados.
            </p>
          </div>
        }
      />
    );
  }

  // Determinar si el humano puede/necesita elegir casilla manualmente o si ya tiene símbolo decidido
  const activeTargetFace = currentlyHeldNonWildFace;
  const hotPlenoFaces =
    rollsUsed > 0 && rollsUsed < 3 && !rolling
      ? detectHotDicePlenoFaces(dice, currentUsedSet, activeTargetFace)
      : [];

  return (
    <div className="space-y-4">
      <ArcadeTopBar
        eyebrow={phase === 'finished' ? 'Partida finalizada' : `Ronda ${roundNum} de 6 · Dados de Póker 3D`}
        title={
          phase === 'finished'
            ? `🏆 Ganador: ${ranking[0]?.seat.name ?? '—'} (${ranking[0]?.total ?? 0} pts)`
            : `Turno de ${currentSeat?.name ?? ''}`
        }
        soundOn={soundOn}
        onToggleSound={() => setSoundOn((s) => !s)}
        onBackToLobby={onBackToLobby}
        onRestartSetup={() => {
          setHasSaved(Boolean(loadArcadeSession('poker_dice')));
          setPhase('setup');
        }}
      />

      {phase === 'finished' && (
        <ArcadeVictoryBanner
          ranking={ranking}
          unitLabel="pts"
          savedToStats={savedToStatsDone}
          onRematch={() => startNewMatch({ seats, recordInStats, soundOn })}
          onChangeSetup={() => setPhase('setup')}
          onBackToLobby={onBackToLobby}
        />
      )}

      {phase === 'playing' && currentSeat && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* IZQUIERDA: Tapete 3D */}
          <div className="card flex flex-col justify-between space-y-3.5 p-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <PlayerAvatar avatar={currentSeat.avatar} color={currentSeat.color} size="md" />
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-base font-extrabold text-zinc-50">{currentSeat.name}</span>
                    {committedTurnFace && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/20 px-2 py-0.5 text-[10px] font-black text-amber-200 uppercase">
                        <Lock className="size-2.5" /> Jugando a {DICE_FACE_BY_KEY[committedTurnFace].shortName}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400">
                    Total acumulado: <b className="font-mono text-zinc-100">{totalsBySeat[currentSeat.id] ?? 0}</b> pts
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {[1, 2, 3].map((n) => (
                  <span
                    key={n}
                    className={cn(
                      'inline-flex h-7 items-center rounded-full border px-2.5 font-mono text-xs font-bold',
                      rollsUsed >= n
                        ? 'border-violet-400 bg-violet-500/25 text-violet-200'
                        : 'border-line bg-surface-2 text-zinc-500',
                    )}
                  >
                    T{n}
                  </span>
                ))}
              </div>
            </div>

            {bankedDiceCount > 0 && committedTurnFace && (
              <div className="flex items-center justify-between rounded-2xl border border-amber-400/50 bg-amber-500/15 px-3.5 py-2 text-xs text-amber-200">
                <span className="flex items-center gap-1.5 font-extrabold">
                  <Flame className="size-4 text-amber-400" /> +{bankedDiceCount} dados acumulados en{' '}
                  {DICE_FACE_BY_KEY[committedTurnFace].shortName}
                </span>
                <span className="font-mono font-black">
                  Total ahora: {bankedDiceCount + countMatchingInDice(dice, committedTurnFace)}
                </span>
              </div>
            )}

            {/* Tapete verde de fieltro con dados en 3D */}
            <div
              className="relative flex min-h-[184px] flex-col items-center justify-center rounded-3xl border-2 border-emerald-500/30 p-4 shadow-inner"
              style={{
                background:
                  'radial-gradient(circle at 50% 42%, rgba(16, 185, 129, 0.24), rgba(6, 24, 18, 0.92) 82%)',
              }}
            >
              {rollsUsed === 0 && !rolling ? (
                <div className="space-y-2 text-center">
                  <Dices className="mx-auto size-12 text-emerald-400" />
                  <p className="text-sm font-bold text-zinc-100">
                    {currentSeat.isCpu
                      ? `${currentSeat.name} agita el cubilete…`
                      : 'Pulsa «Tirar los 5 dados» para empezar tu ronda'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
                    {dice.map((d, idx) => {
                      const isLockedHold = lockedHoldIds.includes(d.id);
                      const isRollingThis = rolling && !(rollsUsed > 0 && (d.held || isLockedHold));
                      const alreadyUsedPrev = d.face !== 'ace' && currentUsedSet.has(d.face);
                      const incompatibleNow =
                        d.face !== 'ace' &&
                        Boolean(activeTargetFace && activeTargetFace !== d.face);

                      return (
                        <button
                          key={d.id}
                          type="button"
                          disabled={currentSeat.isCpu || rolling || rollsUsed === 0}
                          onClick={() => toggleHoldDie(d.id)}
                          className="group flex flex-col items-center focus:outline-none"
                        >
                          <Die3DPoker
                            face={d.face}
                            held={d.held}
                            rolling={isRollingThis}
                            alreadyUsedInPrevRound={alreadyUsedPrev}
                            lockedOutThisTurn={incompatibleNow}
                            delayIdx={idx}
                          />
                          {rollsUsed > 0 && rollsUsed < 3 && (
                            <span
                              className={cn(
                                'mt-2 inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[9px] font-extrabold tracking-wider uppercase',
                                isLockedHold
                                  ? 'bg-amber-500 text-zinc-950'
                                  : d.held
                                    ? 'bg-amber-300 text-zinc-950'
                                    : alreadyUsedPrev
                                      ? 'bg-slate-800/80 text-slate-400 line-through'
                                      : 'bg-white/10 text-zinc-300 group-hover:bg-white/20',
                              )}
                            >
                              {isLockedHold ? (
                                <>
                                  <Lock className="size-2.5" /> Fijo
                                </>
                              ) : d.held ? (
                                'Apartado'
                              ) : alreadyUsedPrev ? (
                                'Ya jugado'
                              ) : (
                                'Tirar'
                              )}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {!currentSeat.isCpu && rollsUsed > 0 && rollsUsed < 3 && !rolling && (
                    <p className="mt-3 text-center text-[11px] text-emerald-100/80">
                      {committedTurnFace
                        ? `Vas fijo a ${DICE_FACE_BY_KEY[committedTurnFace].shortName}: puedes apartar nuevos ${DICE_FACE_BY_KEY[committedTurnFace].shortName} o Puntos Rojos comodín.`
                        : activeTargetFace
                          ? `Si tiras con ${DICE_FACE_BY_KEY[activeTargetFace].shortName} apartado, jugarás esta ronda a ${DICE_FACE_BY_KEY[activeTargetFace].shortName}.`
                          : 'Toca los dados que quieras apartar (los marcados con 🔒 Usado ya los jugaste en otra ronda).'}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Pleno de 5 iguales */}
            <AnimatePresence>
              {!currentSeat.isCpu && hotPlenoFaces.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  className="space-y-2 rounded-2xl border-2 border-amber-400 bg-amber-500/15 p-3"
                >
                  <p className="flex items-center gap-1.5 text-xs font-black text-amber-200">
                    <Sparkles className="size-4 text-amber-300" /> ¡PLENO DE 5 DADOS! Puedes acumular +5 y volver a tirar
                    los 5 dados:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {hotPlenoFaces.map((fk) => (
                      <button
                        key={fk}
                        type="button"
                        onClick={() => handleBankHotDicePleno(fk)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-400 px-3 text-xs font-black text-zinc-950 shadow hover:bg-amber-300"
                      >
                        <Flame className="size-3.5" /> Acumular +5 en {DICE_FACE_BY_KEY[fk].shortName} y seguir tirando
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Botones de acción del jugador humano o estado CPU */}
            {currentSeat.isCpu ? (
              <div className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-cyan-500/35 bg-cyan-500/10 px-4 text-xs font-bold text-cyan-200">
                <Bot className="size-4 animate-bounce text-cyan-400" />
                <span>{cpuActionText || `${currentSeat.name} evalúa los dados…`}</span>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {rollsUsed < 3 && (
                  <Button
                    className="h-12 flex-1 text-sm sm:text-base"
                    disabled={rolling || (rollsUsed > 0 && dice.every((d) => d.held))}
                    onClick={() => rollHumanOrCpuDice()}
                  >
                    <Dices className="size-5" />
                    {rollsUsed === 0
                      ? 'Tirar los 5 dados (1ª tirada)'
                      : dice.every((d) => d.held)
                        ? '5 dados apartados'
                        : `Volver a tirar no apartados (${rollsUsed + 1}ª tirada)`}
                  </Button>
                )}

                {/* Plantarse y sumar directamente en 1 toque cuando ya hay un símbolo elegido antes de la 3ª tirada! */}
                {rollsUsed > 0 && rollsUsed < 3 && activeTargetFace && !rolling && (
                  <Button
                    variant="secondary"
                    className="h-12 border-emerald-500/50 bg-emerald-600/25 text-xs font-extrabold text-emerald-100 hover:bg-emerald-600/40 sm:text-sm"
                    onClick={() => commitCategoryScore(activeTargetFace)}
                  >
                    <Check className="size-4 text-emerald-300" /> Plantarse y sumar{' '}
                    {(bankedDiceCount + countMatchingInDice(dice, activeTargetFace)) *
                      DICE_FACE_BY_KEY[activeTargetFace].multiplier}{' '}
                    pts en {DICE_FACE_BY_KEY[activeTargetFace].shortName}
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* DERECHA: Panel de Figuras (solo pide elegir si NO hay símbolo comprometido, ej. solo comodines o sin selección!) */}
          <div className="card space-y-2.5 p-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-extrabold tracking-wider text-zinc-200 uppercase">
                {committedTurnFace
                  ? `Figura fijada: ${DICE_FACE_BY_KEY[committedTurnFace].shortName}`
                  : rollsUsed === 3
                    ? '¿En qué figura libre quieres sumar?'
                    : 'Tus 6 figuras de la partida'}
              </p>
              <span className="text-[11px] text-zinc-400">
                {committedTurnFace ? 'Suma automática al acabar' : 'Toca para plantarte / anotar'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              {DICE_FACES.map((spec: DiceFaceSpec) => {
                const usedVal = scoresMatrix[currentSeat.id]?.[spec.key];
                const isUsed = usedVal !== undefined;
                const lockedOther = Boolean(committedTurnFace && committedTurnFace !== spec.key);
                const heldOther = Boolean(!committedTurnFace && activeTargetFace && activeTargetFace !== spec.key);
                const liveCount = rollsUsed === 0 ? 0 : bankedDiceCount + countMatchingInDice(dice, spec.key);
                const livePts = liveCount * spec.multiplier;
                const canClick =
                  !currentSeat.isCpu && rollsUsed > 0 && !rolling && !isUsed && !lockedOther && !heldOther;

                return (
                  <button
                    key={spec.key}
                    type="button"
                    disabled={!canClick}
                    onClick={() => commitCategoryScore(spec.key)}
                    className={cn(
                      'flex items-center justify-between gap-2.5 rounded-2xl border px-3 py-2 text-left transition-all',
                      isUsed
                        ? 'border-line/40 bg-surface-2/20 opacity-50'
                        : committedTurnFace === spec.key
                          ? 'border-2 border-amber-400 bg-amber-500/15 shadow-md'
                          : canClick
                            ? liveCount > 0
                              ? 'border-violet-500/50 bg-violet-500/12 hover:bg-violet-500/22'
                              : 'border-line bg-surface-2/50 hover:border-line-strong'
                            : 'border-line/50 bg-surface-2/25 opacity-45',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Die3DPoker face={spec.key} size="sm" alreadyUsedInPrevRound={isUsed} />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-extrabold text-zinc-100">
                          {spec.shortName} <span className="font-mono text-[11px] text-zinc-400">(×{spec.multiplier})</span>
                        </p>
                        <p className="truncate text-[11px] text-zinc-400">
                          {isUsed
                            ? `Ya jugada: ${usedVal} dados (${usedVal * spec.multiplier} pts)`
                            : lockedOther
                              ? `Ronda fijada en ${DICE_FACE_BY_KEY[committedTurnFace!].shortName}`
                              : heldOther
                                ? `Tienes apartado ${DICE_FACE_BY_KEY[activeTargetFace!].shortName}`
                                : rollsUsed === 0
                                  ? 'Disponible'
                                  : `${liveCount} ${liveCount === 1 ? 'dado' : 'dados'} (incl. comodín)`}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isUsed ? (
                        <span className="rounded-lg bg-surface-3 px-2 py-1 font-mono text-xs font-bold text-zinc-400">
                          🔒 {usedVal * spec.multiplier}
                        </span>
                      ) : (
                        <span
                          className={cn(
                            'inline-flex h-8 items-center rounded-xl px-2.5 font-mono text-xs font-extrabold',
                            rollsUsed > 0 && livePts > 0 && !lockedOther && !heldOther
                              ? 'bg-emerald-600 text-white'
                              : 'bg-surface-3 text-zinc-400',
                          )}
                        >
                          +{rollsUsed > 0 ? livePts : 0}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Marcador general de la partida */}
      <div className="card overflow-x-auto">
        <table className="w-full border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-line bg-surface-2/40">
              <th className="px-3 py-2 text-left text-[11px] font-bold text-zinc-400 uppercase">Figura</th>
              {seats.map((s, idx) => (
                <th
                  key={s.id}
                  className="px-2 py-2 text-center font-bold whitespace-nowrap"
                  style={
                    phase === 'playing' && idx === turnIdx
                      ? { background: alpha(s.color, 0.15), color: s.color }
                      : { color: s.color }
                  }
                >
                  <div className="inline-flex items-center gap-1">
                    <span>{s.avatar}</span>
                    <span>{s.name}</span>
                    {ranking[0]?.seat.id === s.id && (totalsBySeat[s.id] ?? 0) > 0 && (
                      <Trophy className="size-3 text-amber-400" />
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DICE_FACES.map((f) => (
              <tr key={f.key} className="border-b border-line/60">
                <td className="px-3 py-1.5 font-semibold text-zinc-300 whitespace-nowrap">
                  {f.shortName} <span className="font-mono text-[11px] text-zinc-500">×{f.multiplier}</span>
                </td>
                {seats.map((s) => {
                  const cnt = scoresMatrix[s.id]?.[f.key];
                  return (
                    <td key={s.id} className="px-2 py-1.5 text-center font-mono">
                      {cnt === undefined ? (
                        <span className="text-zinc-600">·</span>
                      ) : (
                        <span className="font-bold text-zinc-100">
                          {cnt * f.multiplier} <span className="text-[10px] text-zinc-500">({cnt}d)</span>
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="bg-surface-2/40">
              <td className="px-3 py-2.5 font-extrabold text-zinc-200">Total</td>
              {seats.map((s) => (
                <td key={s.id} className="px-2 py-2.5 text-center font-mono text-base font-black" style={{ color: s.color }}>
                  {totalsBySeat[s.id] ?? 0}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
