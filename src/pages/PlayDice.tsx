import {
  Bot,
  Check,
  Crown,
  Dices,
  Flame,
  Gamepad2,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { PageHeader } from '../components/AppShell';
import { PokerDieFaceIcon } from '../components/DiceMatrixBoard';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { Button } from '../components/ui/Button';
import { Segmented } from '../components/ui/Segmented';
import { DICE_FACE_BY_KEY, DICE_FACES, type DiceFaceKey, type DiceFaceSpec } from '../engine/dice';
import { keys, useInvalidate, usePlayers } from '../hooks/queries';
import { api } from '../lib/api';
import { PLAYER_COLORS } from '../lib/constants';
import { haptic, playWinnerFanfare } from '../lib/sound';
import { alpha, cn } from '../lib/utils';

const ALL_FACE_KEYS: DiceFaceKey[] = ['black7', 'red8', 'j', 'q', 'k', 'ace'];

const CPU_PROFILES = [
  { name: 'CPU Crupier', avatar: '🤖', color: '#06B6D4' },
  { name: 'CPU Tahúr', avatar: '🦊', color: '#F59E0B' },
  { name: 'CPU Reina', avatar: '👑', color: '#EC4899' },
  { name: 'CPU Audaz', avatar: '🐺', color: '#10B981' },
  { name: 'CPU As', avatar: '🎯', color: '#8B5CF6' },
  { name: 'CPU Sombra', avatar: '🕶️', color: '#3B82F6' },
];

interface ArcadeSeat {
  id: string;
  name: string;
  avatar: string;
  color: string;
  isCpu: boolean;
  cpuLevel?: 'normal' | 'expert';
}

interface DieState {
  id: number;
  face: DiceFaceKey;
  held: boolean;
}

function randomFace(): DiceFaceKey {
  return ALL_FACE_KEYS[Math.floor(Math.random() * ALL_FACE_KEYS.length)];
}

function playDiceShakeSound(enabled: boolean) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AC =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    [0, 0.055, 0.115].forEach((delay, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(190 + idx * 55 + Math.random() * 40, ctx.currentTime + delay);
      gain.gain.setValueAtTime(0.06, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.045);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.05);
    });
    setTimeout(() => void ctx.close().catch(() => {}), 350);
  } catch {
    // ignore
  }
}

/** Cuenta cuántos de los 5 dados actuales sirven para `targetFace` (incluyendo `ace` Punto Rojo como comodín). */
function countMatchingInDice(dice: DieState[], targetFace: DiceFaceKey): number {
  if (targetFace === 'ace') {
    return dice.filter((d) => d.face === 'ace').length;
  }
  return dice.filter((d) => d.face === targetFace || d.face === 'ace').length;
}

/**
 * Comprueba si los 5 dados en mesa hacen PLENO (5 iguales contando Punto Rojo comodín)
 * para alguna figura que el jugador aún tenga LIBRE (o para la figura ya bloqueada en un pleno previo de este turno).
 */
function detectHotDicePlenoFaces(
  dice: DieState[],
  usedFaces: Set<DiceFaceKey>,
  lockedPlenoFace: DiceFaceKey | null,
): DiceFaceKey[] {
  const candidates = lockedPlenoFace
    ? [lockedPlenoFace]
    : ALL_FACE_KEYS.filter((fk) => !usedFaces.has(fk));

  return candidates.filter((fk) => countMatchingInDice(dice, fk) === 5);
}

/** Motor probabilístico 100 % local (sin IA externa) para decisiones de la CPU. */
function chooseCpuHoldAndTarget(
  dice: DieState[],
  usedFaces: Set<DiceFaceKey>,
  rollsLeft: number,
  lockedPlenoFace: DiceFaceKey | null,
  level: 'normal' | 'expert',
): { targetFace: DiceFaceKey; holdIds: Set<number> } {
  const available = lockedPlenoFace
    ? [lockedPlenoFace]
    : ALL_FACE_KEYS.filter((f) => !usedFaces.has(f));

  let bestFace: DiceFaceKey = available[0] ?? 'ace';
  let bestUtility = -Infinity;

  for (const fk of available) {
    const spec = DICE_FACE_BY_KEY[fk];
    const currentMatches = countMatchingInDice(dice, fk);
    const hitProb = fk === 'ace' ? 1 / 6 : 2 / 6; // As es 1/6; cualquier otra figura tiene figura + comodín As = 2/6!
    const expectedFinal = currentMatches + (5 - currentMatches) * (1 - Math.pow(1 - hitProb, rollsLeft));

    let utility = expectedFinal * spec.multiplier;
    if (level === 'expert') {
      // En modo experto evita malgastar el As (×6) o K (×5) con pocos dados en rondas tempranas
      if (fk === 'ace' && currentMatches < 2 && available.length > 2) utility -= 4.5;
      if (fk === 'k' && currentMatches < 2 && available.length > 3) utility -= 2.5;
      // Bonifica la opción de lograr pleno de 5 dados calientes si quedan tiradas
      if (currentMatches >= 4 && rollsLeft >= 1) utility += spec.multiplier * 1.35;
    }

    if (utility > bestUtility) {
      bestUtility = utility;
      bestFace = fk;
    }
  }

  const holdIds = new Set<number>();
  for (const d of dice) {
    if (bestFace === 'ace') {
      if (d.face === 'ace') holdIds.add(d.id);
    } else if (d.face === bestFace || d.face === 'ace') {
      holdIds.add(d.id);
    }
  }
  return { targetFace: bestFace, holdIds };
}

function chooseCpuFinalCategory(
  dice: DieState[],
  usedFaces: Set<DiceFaceKey>,
  bankedCount: number,
  lockedPlenoFace: DiceFaceKey | null,
  level: 'normal' | 'expert',
): { face: DiceFaceKey; totalCount: number } {
  if (lockedPlenoFace) {
    return {
      face: lockedPlenoFace,
      totalCount: bankedCount + countMatchingInDice(dice, lockedPlenoFace),
    };
  }

  const available = ALL_FACE_KEYS.filter((f) => !usedFaces.has(f));
  let bestFace = available[0] ?? 'black7';
  let bestScore = -Infinity;

  for (const fk of available) {
    const cnt = countMatchingInDice(dice, fk);
    const mult = DICE_FACE_BY_KEY[fk].multiplier;
    let score = cnt * mult;

    if (level === 'expert' && available.length > 1) {
      // Si sacó 0 o 1 dado malo, prefiere sacrificar Negros (×1) o Rojos (×2) antes que quemar K (×5) o As (×6)
      const opportunityCost = mult * 2.1;
      score = cnt * mult - (cnt <= 1 ? opportunityCost : cnt === 2 ? opportunityCost * 0.35 : 0);
    }

    if (score > bestScore) {
      bestScore = score;
      bestFace = fk;
    }
  }

  return {
    face: bestFace,
    totalCount: bankedCount + countMatchingInDice(dice, bestFace),
  };
}

export default function PlayDicePage() {
  const { data: savedPlayers = [] } = usePlayers();
  const invalidate = useInvalidate();

  // --- Configuración previa a empezar ---
  const [phase, setPhase] = useState<'setup' | 'playing' | 'finished'>('setup');
  const [selectedHumanIds, setSelectedHumanIds] = useState<string[]>([]);
  const [guestName, setGuestName] = useState('');
  const [guests, setGuests] = useState<{ id: string; name: string; avatar: string; color: string }[]>([]);
  const [cpuCount, setCpuCount] = useState<number>(1);
  const [cpuLevel, setCpuLevel] = useState<'normal' | 'expert'>('expert');
  const [recordInStats, setRecordInStats] = useState<boolean>(true);
  const [soundOn, setSoundOn] = useState<boolean>(true);

  // Preseleccionar el primer jugador favorito/guardado la primera vez
  const initializedHumans = useRef(false);
  useEffect(() => {
    if (!initializedHumans.current && savedPlayers.length > 0) {
      initializedHumans.current = true;
      setSelectedHumanIds([savedPlayers[0].id]);
    }
  }, [savedPlayers]);

  // --- Estado de la partida en vivo ---
  const [seats, setSeats] = useState<ArcadeSeat[]>([]);
  const [scoresMatrix, setScoresMatrix] = useState<Record<string, Partial<Record<DiceFaceKey, number>>>>({});
  const [roundNum, setRoundNum] = useState<number>(1); // 1..6
  const [turnIdx, setTurnIdx] = useState<number>(0);
  const [rollsUsed, setRollsUsed] = useState<number>(0); // 0..3
  const [rolling, setRolling] = useState<boolean>(false);
  const [dice, setDice] = useState<DieState[]>(() =>
    [0, 1, 2, 3, 4].map((i) => ({ id: i, face: ALL_FACE_KEYS[i % 6], held: false })),
  );
  const [bankedDiceCount, setBankedDiceCount] = useState<number>(0);
  const [lockedPlenoFace, setLockedPlenoFace] = useState<DiceFaceKey | null>(null);
  const [cpuActionText, setCpuActionText] = useState<string | null>(null);
  const [savedMatchId, setSavedMatchId] = useState<string | null>(null);

  const currentSeat = seats[turnIdx] ?? null;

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

  const ranking = useMemo(() => {
    return [...seats]
      .map((s) => ({ seat: s, total: totalsBySeat[s.id] ?? 0 }))
      .sort((a, b) => b.total - a.total);
  }, [seats, totalsBySeat]);

  function toggleHuman(pid: string) {
    setSelectedHumanIds((prev) => (prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]));
  }

  function addGuestPlayer(e: React.FormEvent) {
    e.preventDefault();
    const clean = guestName.trim();
    if (!clean) return;
    const idx = guests.length + selectedHumanIds.length;
    setGuests((prev) => [
      ...prev,
      {
        id: `guest-${Date.now().toString(36)}`,
        name: clean,
        avatar: ['🎲', '😎', '🔥', '🌟', '🦁', '🚀'][idx % 6],
        color: PLAYER_COLORS[idx % PLAYER_COLORS.length].hex,
      },
    ]);
    setGuestName('');
  }

  function startGame() {
    const built: ArcadeSeat[] = [];
    for (const pid of selectedHumanIds) {
      const p = savedPlayers.find((x) => x.id === pid);
      if (p) {
        built.push({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, isCpu: false });
      }
    }
    for (const g of guests) {
      built.push({ ...g, isCpu: false });
    }
    // Si no eligió ningún humano ni invitado, creamos "Jugador 1" rápido
    if (built.length === 0 && cpuCount === 0) {
      return toast.error('Selecciona al menos 1 jugador humano o añade algún rival CPU.');
    }
    if (built.length === 0) {
      built.push({
        id: 'human-local-1',
        name: 'Jugador 1',
        avatar: '🎲',
        color: '#8B5CF6',
        isCpu: false,
      });
    }

    const usedColors = new Set(built.map((b) => b.color.toUpperCase()));
    for (let i = 0; i < cpuCount; i++) {
      const prof = CPU_PROFILES[i % CPU_PROFILES.length];
      let col = prof.color.toUpperCase();
      if (usedColors.has(col)) {
        col = (PLAYER_COLORS.find((c) => !usedColors.has(c.hex.toUpperCase())) ?? PLAYER_COLORS[i % PLAYER_COLORS.length]).hex;
      }
      usedColors.add(col);
      built.push({
        id: `cpu-bot-${i + 1}`,
        name: cpuCount === 1 ? 'CPU Rival' : prof.name,
        avatar: prof.avatar,
        color: col,
        isCpu: true,
        cpuLevel,
      });
    }

    const initMatrix: Record<string, Partial<Record<DiceFaceKey, number>>> = {};
    for (const s of built) initMatrix[s.id] = {};

    setSeats(built);
    setScoresMatrix(initMatrix);
    setRoundNum(1);
    setTurnIdx(0);
    resetTurnDice();
    setSavedMatchId(null);
    setPhase('playing');
  }

  function resetTurnDice() {
    setRollsUsed(0);
    setBankedDiceCount(0);
    setLockedPlenoFace(null);
    setCpuActionText(null);
    setDice([0, 1, 2, 3, 4].map((i) => ({ id: i, face: ALL_FACE_KEYS[i % 6], held: false })));
  }

  function rollDice(customHoldIds?: Set<number>) {
    if (rolling || rollsUsed >= 3) return;
    haptic(18);
    playDiceShakeSound(soundOn);
    setRolling(true);

    setTimeout(() => {
      setDice((prev) =>
        prev.map((d) => {
          const keep = customHoldIds ? customHoldIds.has(d.id) : rollsUsed > 0 && d.held;
          return keep ? { ...d, held: true } : { ...d, face: randomFace(), held: false };
        }),
      );
      setRollsUsed((r) => r + 1);
      setRolling(false);
    }, 340);
  }

  function toggleHoldDie(dieId: number) {
    if (!currentSeat || currentSeat.isCpu || rollsUsed === 0 || rollsUsed >= 3 || rolling) return;
    haptic(8);
    setDice((prev) =>
      prev.map((d) => {
        if (d.id !== dieId) return d;
        // Si ya acumuló un pleno caliente de una figura concreta en este turno, solo tiene sentido apartar dados de esa figura o comodines As
        if (!d.held && lockedPlenoFace) {
          const validForLocked =
            lockedPlenoFace === 'ace'
              ? d.face === 'ace'
              : d.face === lockedPlenoFace || d.face === 'ace';
          if (!validForLocked) {
            toast.message(`En este pleno acumulado estás sumando ${DICE_FACE_BY_KEY[lockedPlenoFace].shortName}`);
            return d;
          }
        }
        return { ...d, held: !d.held };
      }),
    );
  }

  function handleBankHotDicePleno(chosenFace: DiceFaceKey) {
    if (rolling || rollsUsed === 0 || rollsUsed >= 3) return;
    haptic(25);
    playDiceShakeSound(soundOn);
    setLockedPlenoFace(chosenFace);
    setBankedDiceCount((b) => b + 5);
    toast.success(`🔥 ¡Pleno de 5 ${DICE_FACE_BY_KEY[chosenFace].shortName} acumulados! Tirando los 5 dados de nuevo…`);
    setRolling(true);
    setTimeout(() => {
      setDice([0, 1, 2, 3, 4].map((i) => ({ id: i, face: randomFace(), held: false })));
      setRollsUsed((r) => r + 1);
      setRolling(false);
    }, 380);
  }

  async function finalizeMatchAndSaveIfEnabled(
    finalMatrix: Record<string, Partial<Record<DiceFaceKey, number>>>,
  ) {
    setPhase('finished');
    if (soundOn) playWinnerFanfare();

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
          const val = row[f.key] ?? 0;
          await api.matches.setDiceCell(m.id, s.id, f.key, val);
        }
      }
      setSavedMatchId(m.id);
      await invalidate(keys.matches, keys.stats);
    } catch {
      // No interrumpir celebración si hay jugadores invitados temporales
    }
  }

  function commitCategoryScore(faceKey: DiceFaceKey, explicitTotalCount?: number) {
    if (!currentSeat) return;
    const seatUsed = scoresMatrix[currentSeat.id] ?? {};
    if (seatUsed[faceKey] !== undefined) {
      return toast.error('Esa figura ya la usaste en una ronda anterior. Elige una figura libre.');
    }
    if (lockedPlenoFace && faceKey !== lockedPlenoFace) {
      return;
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

    // Avanzar al siguiente jugador o siguiente ronda
    if (turnIdx + 1 < seats.length) {
      setTurnIdx(turnIdx + 1);
      resetTurnDice();
    } else if (roundNum < 6) {
      setRoundNum(roundNum + 1);
      setTurnIdx(0);
      resetTurnDice();
    } else {
      void finalizeMatchAndSaveIfEnabled(nextMatrix);
    }
  }

  // --- Bucle automático y visual del turno de la CPU ---
  useEffect(() => {
    if (phase !== 'playing' || !currentSeat?.isCpu || rolling) return;

    const usedSet = new Set<DiceFaceKey>(
      Object.keys(scoresMatrix[currentSeat.id] ?? {}) as DiceFaceKey[],
    );
    const lvl = currentSeat.cpuLevel ?? 'expert';

    const timer = setTimeout(() => {
      // 1) Si aún no ha tirado en este turno -> 1ª tirada
      if (rollsUsed === 0) {
        setCpuActionText(`${currentSeat.name} agita el cubilete (1ª tirada)…`);
        rollDice(new Set());
        return;
      }

      // 2) Comprobar si acaba de lograr un Pleno caliente de 5 dados y aún le quedan tiradas!
      const plenoHits = detectHotDicePlenoFaces(dice, usedSet, lockedPlenoFace);
      if (plenoHits.length > 0 && rollsUsed < 3) {
        // Elige la figura de mayor multiplicador entre los plenos posibles
        const bestPleno = [...plenoHits].sort(
          (a, b) => DICE_FACE_BY_KEY[b].multiplier - DICE_FACE_BY_KEY[a].multiplier,
        )[0];
        setCpuActionText(
          `🔥 ¡${currentSeat.name} hace PLENO de 5 ${DICE_FACE_BY_KEY[bestPleno].shortName} y vuelve a tirar todo!`,
        );
        handleBankHotDicePleno(bestPleno);
        return;
      }

      // 3) Si le quedan tiradas (rollsUsed < 3), decidir qué apartar o si plantarse
      if (rollsUsed < 3) {
        const plan = chooseCpuHoldAndTarget(dice, usedSet, 3 - rollsUsed, lockedPlenoFace, lvl);
        // Si ya tiene los 5 apartados (y no era pleno válido, ej. 5 comodines cuando As ya estaba usado), se planta
        if (plan.holdIds.size >= 5) {
          const pick = chooseCpuFinalCategory(dice, usedSet, bankedDiceCount, lockedPlenoFace, lvl);
          setCpuActionText(
            `${currentSeat.name} anota ${pick.totalCount} en ${DICE_FACE_BY_KEY[pick.face].shortName}`,
          );
          commitCategoryScore(pick.face, pick.totalCount);
          return;
        }

        // Mostrar visualmente qué dados aparta antes de lanzar la siguiente tirada
        const currentHeldIds = new Set(dice.filter((d) => d.held).map((d) => d.id));
        const sameHolds =
          currentHeldIds.size === plan.holdIds.size &&
          [...plan.holdIds].every((id) => currentHeldIds.has(id));

        if (!sameHolds) {
          setDice((prev) => prev.map((d) => ({ ...d, held: plan.holdIds.has(d.id) })));
          setCpuActionText(
            `${currentSeat.name} aparta ${plan.holdIds.size} ${plan.holdIds.size === 1 ? 'dado' : 'dados'} buscando ${DICE_FACE_BY_KEY[plan.targetFace].shortName}…`,
          );
          return;
        }

        setCpuActionText(`${currentSeat.name} lanza su ${rollsUsed + 1}ª tirada…`);
        rollDice(plan.holdIds);
        return;
      }

      // 4) Ya agotó las 3 tiradas -> elegir mejor casilla libre y anotar
      const pick = chooseCpuFinalCategory(dice, usedSet, bankedDiceCount, lockedPlenoFace, lvl);
      const pts = pick.totalCount * DICE_FACE_BY_KEY[pick.face].multiplier;
      setCpuActionText(
        `${currentSeat.name} anota ${pick.totalCount} en ${DICE_FACE_BY_KEY[pick.face].shortName} (+${pts} pts)`,
      );
      commitCategoryScore(pick.face, pick.totalCount);
    }, 720);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, currentSeat?.id, rollsUsed, rolling, dice, bankedDiceCount, lockedPlenoFace]);

  // ========================== PANTALLA 1: CONFIGURACIÓN DE PARTIDA INTERACTIVA ==========================
  if (phase === 'setup') {
    return (
      <div className="space-y-4">
        <PageHeader
          eyebrow="Modo Jugar Interactivo"
          title="Jugar · Dados de Póker"
          subtitle="Tira los 5 dados en pantalla, aparta figuras y comodines (Punto Rojo), encadena plenos y compite contra amigos o la CPU."
        />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Selección de jugadores humanos */}
          <div className="card space-y-3 p-4 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="size-4 text-violet-400" />
                <h2 className="text-sm font-extrabold text-zinc-100">
                  1. Jugadores humanos ({selectedHumanIds.length + guests.length})
                </h2>
              </div>
              <span className="text-[11px] text-zinc-400">Puedes jugar solo vs CPU o varios amigos</span>
            </div>

            {savedPlayers.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {savedPlayers.map((p) => {
                  const active = selectedHumanIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleHuman(p.id)}
                      className={cn(
                        'inline-flex items-center gap-2 rounded-2xl border px-3 py-2 text-xs font-bold transition-all active:scale-95',
                        active
                          ? 'border-2 text-zinc-50 shadow-md'
                          : 'border-line bg-surface-2/40 text-zinc-400 hover:bg-surface-2',
                      )}
                      style={active ? { borderColor: p.color, background: alpha(p.color, 0.18) } : undefined}
                    >
                      <PlayerAvatar avatar={p.avatar} color={p.color} size="sm" />
                      <span>{p.name}</span>
                      {active && <Check className="size-3.5 text-emerald-400" />}
                    </button>
                  );
                })}
              </div>
            )}

            {guests.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {guests.map((g) => (
                  <span
                    key={g.id}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/15 px-2.5 py-1 text-xs font-bold text-zinc-100"
                  >
                    <span>{g.avatar}</span>
                    <span>{g.name}</span>
                    <button
                      type="button"
                      onClick={() => setGuests((prev) => prev.filter((x) => x.id !== g.id))}
                      className="ml-1 text-zinc-400 hover:text-rose-300"
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}

            <form onSubmit={addGuestPlayer} className="flex gap-2 pt-1">
              <input
                className="field h-10 flex-1 text-xs"
                placeholder="Añadir jugador rápido para esta partida..."
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
              />
              <Button type="submit" variant="secondary" className="h-10 shrink-0 text-xs" disabled={!guestName.trim()}>
                <UserPlus className="size-3.5" /> Añadir
              </Button>
            </form>
          </div>

          {/* Selección de rivales CPU y opciones */}
          <div className="card space-y-3.5 p-4 lg:col-span-5">
            <div className="flex items-center gap-2">
              <Bot className="size-4 text-cyan-400" />
              <h2 className="text-sm font-extrabold text-zinc-100">2. Rivales CPU (100 % local, sin gastar IA)</h2>
            </div>

            <div>
              <label className="label text-xs">Número de jugadores CPU</label>
              <div className="grid grid-cols-6 gap-1.5">
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCpuCount(n)}
                    className={cn(
                      'flex h-10 items-center justify-center rounded-xl border font-mono text-sm font-extrabold transition-all',
                      cpuCount === n
                        ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200 shadow-sm'
                        : 'border-line bg-surface-2/50 text-zinc-400 hover:bg-surface-2',
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {cpuCount > 0 && (
              <div>
                <label className="label text-xs">Nivel de estrategia de la CPU</label>
                <Segmented
                  value={cpuLevel}
                  onChange={(v) => setCpuLevel(v)}
                  options={[
                    { value: 'normal', label: 'Normal' },
                    { value: 'expert', label: 'Experto (Calculador)' },
                  ]}
                />
              </div>
            )}

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3 py-2.5 text-xs">
              <span className="pr-2 text-zinc-200">
                Guardar resultado en <b>Stats › Modo Jugar</b> (diferenciado de las partidas de mesa)
              </span>
              <input
                type="checkbox"
                checked={recordInStats}
                onChange={(e) => setRecordInStats(e.target.checked)}
                className="size-4 shrink-0 accent-violet-500"
              />
            </label>

            <Button className="h-12 w-full text-base" onClick={startGame}>
              <Play className="size-5 fill-current" /> ¡Empezar partida de Dados!
            </Button>
          </div>
        </div>

        {/* Recordatorio visual rápido de reglas y valores */}
        <div className="card p-4">
          <p className="mb-2.5 text-xs font-extrabold tracking-wider text-zinc-400 uppercase">
            Valores de las 6 figuras · Punto Rojo = Comodín universal o figura propia (×6)
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-6">
            {DICE_FACES.map((f) => (
              <div key={f.key} className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-2/35 p-2">
                <PokerDieFaceIcon face={f.key} className="size-9" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-zinc-100">{f.shortName}</p>
                  <p className="font-mono text-[11px] font-bold text-violet-300">×{f.multiplier} pts/dado</p>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2.5 text-xs leading-relaxed text-zinc-400">
            <b>6 rondas · Hasta 3 tiradas por turno:</b> Cada figura que anotes queda bloqueada para tus siguientes rondas.
            Si en tu 1ª o 2ª tirada consigues los <b>5 dados iguales</b> (contando Puntos Rojos comodín), ¡puedes{' '}
            <b className="text-amber-300">acumular esos +5 y volver a tirar los 5 dados</b> llegando hasta 15 dados en una
            ronda legendaria!
          </p>
        </div>
      </div>
    );
  }

  const currentUsedSet = new Set<DiceFaceKey>(
    currentSeat ? (Object.keys(scoresMatrix[currentSeat.id] ?? {}) as DiceFaceKey[]) : [],
  );
  const hotPlenoFaces =
    rollsUsed > 0 && rollsUsed < 3 && !rolling
      ? detectHotDicePlenoFaces(dice, currentUsedSet, lockedPlenoFace)
      : [];

  // ========================== PANTALLA 2 & 3: MESA DE JUEGO INTERACTIVA / FINAL ==========================
  return (
    <div className="space-y-4">
      {/* Cabecera compacta de la mesa de Dados */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line-strong bg-surface/90 px-3.5 py-2.5 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-xl bg-rose-500/20 text-rose-300">
            <Gamepad2 className="size-5" />
          </div>
          <div>
            <p className="text-[10px] font-extrabold tracking-[0.16em] text-rose-400 uppercase">
              {phase === 'finished' ? 'Partida finalizada' : `Ronda ${roundNum} de 6 · Póker de Dados`}
            </p>
            <h1 className="text-base font-extrabold text-zinc-50 sm:text-lg">
              {phase === 'finished'
                ? `🏆 Ganador: ${ranking[0]?.seat.name ?? '—'} (${ranking[0]?.total ?? 0} pts)`
                : `Turno de ${currentSeat?.name ?? ''}`}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSoundOn((s) => !s)}
            aria-label="Sonido de dados"
            className="flex size-9 items-center justify-center rounded-xl border border-line bg-surface-2 text-zinc-300 hover:bg-surface-3"
          >
            {soundOn ? <Volume2 className="size-4 text-violet-400" /> : <VolumeX className="size-4" />}
          </button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setPhase('setup');
              setCpuActionText(null);
            }}
          >
            <RotateCcw className="size-3.5" /> Nueva mesa
          </Button>
        </div>
      </div>

      {/* Podio final si terminó la partida */}
      {phase === 'finished' && (
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="card space-y-3 border-amber-500/40 bg-gradient-to-br from-amber-500/15 via-surface to-violet-500/10 p-5 text-center"
        >
          <Crown className="mx-auto size-10 text-amber-400" />
          <h2 className="text-2xl font-black text-zinc-50">
            ¡{ranking[0]?.seat.name} gana con {ranking[0]?.total} puntos!
          </h2>
          <div className="mx-auto flex max-w-lg flex-wrap justify-center gap-2 pt-1">
            {ranking.map((r, i) => (
              <div
                key={r.seat.id}
                className={cn(
                  'flex items-center gap-2 rounded-2xl border px-3.5 py-2 text-sm',
                  i === 0 ? 'border-amber-400 bg-amber-500/20 font-extrabold text-white' : 'border-line bg-surface-2/70',
                )}
              >
                <span className="font-mono text-xs text-zinc-400">{i + 1}º</span>
                <span>{r.seat.avatar}</span>
                <span>{r.seat.name}</span>
                <span className="font-mono font-black" style={{ color: r.seat.color }}>
                  {r.total} pts
                </span>
              </div>
            ))}
          </div>
          {savedMatchId && (
            <p className="text-xs text-emerald-300">
              ✓ Partida guardada en{' '}
              <Link to="/dashboard" className="font-bold underline">
                Stats › Modo Jugar (Partidas individuales)
              </Link>
            </p>
          )}
          <div className="flex justify-center gap-2 pt-2">
            <Button onClick={startGame}>
              <RotateCcw className="size-4" /> Jugar revancha
            </Button>
            <Button variant="secondary" onClick={() => setPhase('setup')}>
              Cambiar jugadores / CPU
            </Button>
          </div>
        </motion.div>
      )}

      {/* Zona principal en vivo: Tapete de Dados + Selector de Categoría Libre */}
      {phase === 'playing' && currentSeat && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* IZQUIERDA: Tapete del Cubilete y los 5 Dados */}
          <div className="card flex flex-col justify-between space-y-4 p-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <PlayerAvatar avatar={currentSeat.avatar} color={currentSeat.color} size="md" />
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-base font-extrabold text-zinc-50">{currentSeat.name}</span>
                    {currentSeat.isCpu && (
                      <span className="rounded-md bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-bold text-cyan-300 uppercase">
                        CPU {currentSeat.cpuLevel === 'expert' ? 'Experto' : 'Normal'}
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

            {bankedDiceCount > 0 && lockedPlenoFace && (
              <div className="flex items-center justify-between rounded-2xl border border-amber-400/50 bg-amber-500/15 px-3.5 py-2 text-xs text-amber-200">
                <span className="flex items-center gap-1.5 font-extrabold">
                  <Flame className="size-4 text-amber-400" /> ¡Dados calientes! Ya llevas +{bankedDiceCount} dados
                  acumulados en {DICE_FACE_BY_KEY[lockedPlenoFace].shortName}
                </span>
                <span className="font-mono font-black">
                  Total ahora: {bankedDiceCount + countMatchingInDice(dice, lockedPlenoFace)} dados
                </span>
              </div>
            )}

            {/* Tapete visual con los 5 dados animados */}
            <div
              className="relative flex min-h-[168px] flex-col items-center justify-center rounded-3xl border-2 border-line-strong/80 p-4 shadow-inner"
              style={{
                background:
                  'radial-gradient(circle at 50% 45%, rgba(16, 185, 129, 0.16), rgba(9, 11, 20, 0.85) 78%)',
              }}
            >
              {rollsUsed === 0 && !rolling ? (
                <div className="space-y-2 text-center">
                  <Dices className="mx-auto size-11 text-emerald-400/80" />
                  <p className="text-sm font-bold text-zinc-200">
                    {currentSeat.isCpu
                      ? `${currentSeat.name} se prepara para lanzar…`
                      : 'Pulsa «Tirar dados» para abrir tu turno'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
                    {dice.map((d, idx) => {
                      const isRollingThis = rolling && !(rollsUsed > 0 && d.held);
                      return (
                        <motion.button
                          key={d.id}
                          type="button"
                          disabled={currentSeat.isCpu || rolling || rollsUsed === 0}
                          onClick={() => toggleHoldDie(d.id)}
                          animate={
                            isRollingThis
                              ? {
                                  rotate: [0, -24, 28, -18, 16, 0],
                                  y: [0, -16, 6, -10, 0],
                                  scale: [1, 1.08, 0.95, 1.04, 1],
                                }
                              : {
                                  rotate: 0,
                                  y: d.held ? -7 : 0,
                                  scale: d.held ? 1.05 : 1,
                                }
                          }
                          transition={{
                            duration: isRollingThis ? 0.34 : 0.18,
                            delay: isRollingThis ? idx * 0.025 : 0,
                          }}
                          className={cn(
                            'group relative flex flex-col items-center rounded-2xl p-1 transition-shadow select-none',
                            d.held && 'ring-3 ring-amber-400 shadow-[0_10px_25px_-5px_rgba(251,191,36,0.55)]',
                          )}
                        >
                          <PokerDieFaceIcon face={d.face} className="size-15 rounded-2xl sm:size-17" />
                          {rollsUsed > 0 && rollsUsed < 3 && (
                            <span
                              className={cn(
                                'mt-1.5 rounded-full px-2 py-0.5 text-[9px] font-extrabold tracking-wider uppercase transition-colors',
                                d.held
                                  ? 'bg-amber-400 text-zinc-950'
                                  : 'bg-white/10 text-zinc-300 group-hover:bg-white/20',
                              )}
                            >
                              {d.held ? 'Apartado' : 'Tirar'}
                            </span>
                          )}
                        </motion.button>
                      );
                    })}
                  </div>

                  {!currentSeat.isCpu && rollsUsed > 0 && rollsUsed < 3 && !rolling && (
                    <p className="mt-3 text-center text-[11px] text-zinc-400">
                      Toca los dados que quieras <b>apartar</b> antes de volver a tirar (Punto Rojo = comodín).
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Banner de PLENO ACUMULABLE (5 dados iguales en 1ª o 2ª tirada) */}
            <AnimatePresence>
              {!currentSeat.isCpu && hotPlenoFaces.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  className="space-y-2 rounded-2xl border-2 border-amber-400 bg-amber-500/15 p-3"
                >
                  <p className="flex items-center gap-1.5 text-xs font-black text-amber-200">
                    <Sparkles className="size-4 text-amber-300" /> ¡PLENO DE 5 DADOS IGUALES! Puedes acumular +5 y
                    volver a lanzar los 5 dados:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {hotPlenoFaces.map((fk) => {
                      const sp = DICE_FACE_BY_KEY[fk];
                      return (
                        <button
                          key={fk}
                          type="button"
                          onClick={() => handleBankHotDicePleno(fk)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-400 px-3 text-xs font-black text-zinc-950 shadow hover:bg-amber-300"
                        >
                          <Flame className="size-3.5" /> Acumular +5 en {sp.shortName} y seguir tirando
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Controles de Tirada o Estado de la CPU */}
            {currentSeat.isCpu ? (
              <div className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-cyan-500/35 bg-cyan-500/10 px-4 text-xs font-bold text-cyan-200">
                <Bot className="size-4 animate-bounce text-cyan-400" />
                <span>{cpuActionText || `${currentSeat.name} está pensando su jugada…`}</span>
              </div>
            ) : (
              <div className="flex gap-2">
                <Button
                  className="h-12 flex-1 text-base"
                  disabled={rolling || rollsUsed >= 3}
                  onClick={() => rollDice()}
                >
                  <Dices className="size-5" />
                  {rollsUsed === 0
                    ? 'Tirar los 5 dados (1ª tirada)'
                    : rollsUsed < 3
                      ? dice.every((d) => d.held)
                        ? 'Desmarca algún dado para tirar'
                        : `Lanzar no apartados (${rollsUsed + 1}ª tirada)`
                      : '3 tiradas completadas · Elige casilla →'}
                </Button>
              </div>
            )}
          </div>

          {/* DERECHA: Casillas de Puntuación de este jugador (las usadas en rondas previas quedan bloqueadas) */}
          <div className="card space-y-2.5 p-4 lg:col-span-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold tracking-wider text-zinc-300 uppercase">
                Elige figura para anotar esta ronda
              </p>
              <span className="text-[11px] text-zinc-500">1 figura por ronda (sin repetir)</span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              {DICE_FACES.map((spec: DiceFaceSpec) => {
                const alreadyUsedVal = scoresMatrix[currentSeat.id]?.[spec.key];
                const isUsed = alreadyUsedVal !== undefined;
                const lockedOutByPleno = Boolean(lockedPlenoFace && lockedPlenoFace !== spec.key);
                const liveCount =
                  rollsUsed === 0 ? 0 : bankedDiceCount + countMatchingInDice(dice, spec.key);
                const livePoints = liveCount * spec.multiplier;
                const canClick = !currentSeat.isCpu && rollsUsed > 0 && !rolling && !isUsed && !lockedOutByPleno;

                return (
                  <button
                    key={spec.key}
                    type="button"
                    disabled={!canClick}
                    onClick={() => commitCategoryScore(spec.key)}
                    className={cn(
                      'flex items-center justify-between gap-2.5 rounded-2xl border px-3 py-2 text-left transition-all',
                      isUsed
                        ? 'border-line/50 bg-surface-2/25 opacity-55'
                        : canClick
                          ? liveCount > 0
                            ? 'border-violet-500/50 bg-violet-500/12 hover:bg-violet-500/22 active:scale-[0.99]'
                            : 'border-line bg-surface-2/50 hover:border-line-strong'
                          : 'border-line/60 bg-surface-2/35 opacity-60',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <PokerDieFaceIcon face={spec.key} className="size-10" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-extrabold text-zinc-100">
                          {spec.shortName}{' '}
                          <span className="font-mono text-[11px] text-zinc-400">(×{spec.multiplier})</span>
                        </p>
                        <p className="truncate text-[11px] text-zinc-400">
                          {isUsed
                            ? `Bloqueada · Anotaste ${alreadyUsedVal} (${alreadyUsedVal * spec.multiplier} pts)`
                            : lockedOutByPleno
                              ? 'Pleno fijado en otra figura'
                              : rollsUsed === 0
                                ? 'Tira primero los dados'
                                : `${liveCount} ${liveCount === 1 ? 'dado' : 'dados'} (incl. comodín)`}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      {isUsed ? (
                        <span className="rounded-lg bg-surface-3 px-2 py-1 font-mono text-xs font-bold text-zinc-400">
                          ✓ {alreadyUsedVal * spec.multiplier}
                        </span>
                      ) : (
                        <span
                          className={cn(
                            'inline-flex h-8 items-center rounded-xl px-2.5 font-mono text-xs font-extrabold',
                            rollsUsed > 0 && livePoints > 0
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : 'bg-surface-3 text-zinc-400',
                          )}
                        >
                          +{rollsUsed > 0 ? livePoints : 0} pts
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

      {/* Tabla general comparativa de todos los jugadores (Humanos + CPU) */}
      <div className="card overflow-x-auto">
        <table className="w-full border-collapse text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-line bg-surface-2/40">
              <th className="px-3 py-2.5 text-left text-[11px] font-bold text-zinc-400 uppercase">Figura</th>
              {seats.map((s, idx) => {
                const isNow = phase === 'playing' && idx === turnIdx;
                return (
                  <th
                    key={s.id}
                    className="px-2 py-2.5 text-center font-bold whitespace-nowrap"
                    style={isNow ? { background: alpha(s.color, 0.14), color: s.color } : { color: s.color }}
                  >
                    <div className="inline-flex items-center gap-1">
                      <span>{s.avatar}</span>
                      <span>{s.name}</span>
                      {ranking[0]?.seat.id === s.id && (totalsBySeat[s.id] ?? 0) > 0 && (
                        <Trophy className="size-3 text-amber-400" />
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {DICE_FACES.map((f) => (
              <tr key={f.key} className="border-b border-line/60">
                <td className="px-3 py-1.5 font-semibold text-zinc-300 whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <PokerDieFaceIcon face={f.key} className="size-8" />
                    <span>
                      {f.shortName} <span className="font-mono text-[11px] text-zinc-500">×{f.multiplier}</span>
                    </span>
                  </div>
                </td>
                {seats.map((s) => {
                  const cnt = scoresMatrix[s.id]?.[f.key];
                  return (
                    <td key={s.id} className="px-2 py-1.5 text-center font-mono">
                      {cnt === undefined ? (
                        <span className="text-zinc-600">·</span>
                      ) : (
                        <span className="font-bold text-zinc-100">
                          {cnt * f.multiplier}{' '}
                          <span className="text-[10px] font-normal text-zinc-500">({cnt}d)</span>
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="bg-surface-2/40">
              <td className="px-3 py-2.5 font-extrabold text-zinc-200">Total Puntos</td>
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
