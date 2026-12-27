import { ImagePlus, Lock, Upload, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import type { DiceFaceKey } from '../engine/dice';
import { ARCADE_GAMES, saveArcadeCustomCover, type ArcadeGameId } from '../lib/arcadeStore';
import { alpha, cn } from '../lib/utils';
import { ResilientGameImg } from './ResilientGameImg';
import { fitCardImageToShape } from './SpecialCardsSection';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';

const POKER_NEIGHBORS: Record<DiceFaceKey, { top: DiceFaceKey; right: DiceFaceKey; back: DiceFaceKey; left: DiceFaceKey; bottom: DiceFaceKey }> = {
  black7: { top: 'ace', right: 'k', back: 'q', left: 'j', bottom: 'red8' },
  red8: { top: 'k', right: 'ace', back: 'j', left: 'q', bottom: 'black7' },
  j: { top: 'ace', right: 'black7', back: 'k', left: 'red8', bottom: 'q' },
  q: { top: 'red8', right: 'j', back: 'ace', left: 'k', bottom: 'black7' },
  k: { top: 'black7', right: 'q', back: 'red8', left: 'ace', bottom: 'j' },
  ace: { top: 'k', right: 'q', back: 'black7', left: 'red8', bottom: 'j' },
};

function PokerFaceSvg({ face }: { face: DiceFaceKey }) {
  return (
    <svg viewBox="0 0 64 64" className="h-[78%] w-[78%] select-none" aria-hidden>
      {face === 'black7' && (
        <g fill="#0f172a">
          <circle cx="16" cy="15" r="5" />
          <circle cx="16" cy="32" r="5" />
          <circle cx="16" cy="49" r="5" />
          <circle cx="32" cy="32" r="5" />
          <circle cx="48" cy="15" r="5" />
          <circle cx="48" cy="32" r="5" />
          <circle cx="48" cy="49" r="5" />
        </g>
      )}
      {face === 'red8' && (
        <g fill="#dc2626">
          <circle cx="15.5" cy="15" r="4.7" />
          <circle cx="15.5" cy="32" r="4.7" />
          <circle cx="15.5" cy="49" r="4.7" />
          <circle cx="32" cy="22.5" r="4.7" />
          <circle cx="32" cy="41.5" r="4.7" />
          <circle cx="48.5" cy="15" r="4.7" />
          <circle cx="48.5" cy="32" r="4.7" />
          <circle cx="48.5" cy="49" r="4.7" />
        </g>
      )}
      {face === 'j' && (
        <text x="32" y="47" textAnchor="middle" fill="#0f172a" fontFamily="Georgia, serif" fontWeight="900" fontSize="42">
          J
        </text>
      )}
      {face === 'q' && (
        <text x="32" y="46" textAnchor="middle" fill="#0f172a" fontFamily="Georgia, serif" fontWeight="900" fontSize="40">
          Q
        </text>
      )}
      {face === 'k' && (
        <text x="32" y="47" textAnchor="middle" fill="#dc2626" fontFamily="Georgia, serif" fontWeight="900" fontSize="42">
          K
        </text>
      )}
      {face === 'ace' && (
        <>
          <circle cx="32" cy="32" r="14.5" fill="#dc2626" />
          <circle cx="27.5" cy="27" r="3.8" fill="#fca5a5" opacity="0.55" />
        </>
      )}
    </svg>
  );
}

/**
 * Dado cúbico real en 3D (6 caras físicas en perspectiva con cara frontal, cara superior iluminada y cara lateral sombreada).
 * Elimina el aspecto plano de ficha y gira en los 3 ejes al lanzar.
 */
export function Die3DPoker({
  face,
  held = false,
  rolling = false,
  alreadyUsedInPrevRound = false,
  lockedOutThisTurn = false,
  size = 'lg',
  delayIdx = 0,
}: {
  face: DiceFaceKey;
  held?: boolean;
  rolling?: boolean;
  alreadyUsedInPrevRound?: boolean;
  lockedOutThisTurn?: boolean;
  size?: 'sm' | 'md' | 'lg';
  delayIdx?: number;
}) {
  const px = size === 'sm' ? 36 : size === 'md' ? 48 : 58;
  const half = px / 2;
  const radius = size === 'sm' ? 6 : 9;

  const dimmedUsed = face !== 'ace' && alreadyUsedInPrevRound;
  const dimmedIncompatible = face !== 'ace' && !dimmedUsed && lockedOutThisTurn;
  const nb = POKER_NEIGHBORS[face];

  const frontBg = dimmedUsed
    ? 'linear-gradient(145deg, #cbd5e1 0%, #94a3b8 100%)'
    : 'linear-gradient(145deg, #ffffff 0%, #f1f5f9 85%, #e2e8f0 100%)';
  const topBg = dimmedUsed
    ? 'linear-gradient(135deg, #e2e8f0 0%, #cbd5e1 100%)'
    : 'linear-gradient(135deg, #ffffff 0%, #f8fafc 100%)';
  const sideBg = dimmedUsed
    ? 'linear-gradient(160deg, #94a3b8 0%, #64748b 100%)'
    : 'linear-gradient(160deg, #e2e8f0 0%, #cbd5e1 100%)';

  const faceBorder = held
    ? '2px solid #f59e0b'
    : dimmedUsed
      ? '1.5px solid #64748b'
      : '1.5px solid #cbd5e1';

  const commonFaceStyle: React.CSSProperties = {
    position: 'absolute',
    width: px,
    height: px,
    borderRadius: radius,
    border: faceBorder,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backfaceVisibility: 'hidden',
    boxShadow: 'inset 0 0 5px rgba(15,23,42,0.12)',
  };

  return (
    <div
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center select-none',
        dimmedUsed && 'opacity-65',
        dimmedIncompatible && 'opacity-50',
      )}
      style={{
        width: px + 10,
        height: px + 12,
        perspective: 520,
      }}
    >
      {/* Sombra proyectada en el tapete debajo del cubo 3D */}
      <div
        className="pointer-events-none absolute bottom-0.5 rounded-xl blur-[5px] transition-all"
        style={{
          width: px * 0.88,
          height: px * 0.28,
          background: held ? 'rgba(245, 158, 11, 0.65)' : 'rgba(0, 0, 0, 0.62)',
          transform: held ? 'translateY(3px) scale(1.06)' : 'translateY(1px)',
        }}
      />

      <motion.div
        animate={
          rolling
            ? {
                rotateX: [-16, 340, 704],
                rotateY: [-20, -380, -740],
                rotateZ: [0, 145, 0],
                y: [0, -18, 2, -6, 0],
              }
            : {
                rotateX: held ? -12 : -17,
                rotateY: held ? -14 : -21,
                rotateZ: 0,
                y: held ? -6 : 0,
              }
        }
        transition={{
          duration: rolling ? 0.48 : 0.2,
          delay: rolling ? delayIdx * 0.035 : 0,
          ease: rolling ? 'easeOut' : 'easeInOut',
        }}
        style={{
          width: px,
          height: px,
          position: 'relative',
          transformStyle: 'preserve-3d',
        }}
      >
        {/* Núcleo interno sólido para tapar las esquinas redondeadas entre las aristas del cubo */}
        <div
          style={{
            position: 'absolute',
            inset: 2,
            background: held ? '#f59e0b' : dimmedUsed ? '#64748b' : '#cbd5e1',
            transform: 'translateZ(0px)',
            borderRadius: radius,
          }}
        />

        {/* Cara Frontal (resultado principal) */}
        <div style={{ ...commonFaceStyle, background: frontBg, transform: `rotateY(0deg) translateZ(${half}px)` }}>
          <PokerFaceSvg face={face} />
        </div>

        {/* Cara Superior (visible en perspectiva 3D arriba) */}
        <div style={{ ...commonFaceStyle, background: topBg, transform: `rotateX(90deg) translateZ(${half}px)` }}>
          <div className="opacity-85">
            <PokerFaceSvg face={nb.top} />
          </div>
        </div>

        {/* Cara Derecha (visible en perspectiva 3D a la derecha, más sombreada) */}
        <div style={{ ...commonFaceStyle, background: sideBg, transform: `rotateY(90deg) translateZ(${half}px)` }}>
          <div className="opacity-75">
            <PokerFaceSvg face={nb.right} />
          </div>
        </div>

        {/* Caras traseras para el giro completo 360° al rodar */}
        <div style={{ ...commonFaceStyle, background: sideBg, transform: `rotateY(-90deg) translateZ(${half}px)` }}>
          <PokerFaceSvg face={nb.left} />
        </div>
        <div style={{ ...commonFaceStyle, background: sideBg, transform: `rotateX(-90deg) translateZ(${half}px)` }}>
          <PokerFaceSvg face={nb.bottom} />
        </div>
        <div style={{ ...commonFaceStyle, background: frontBg, transform: `rotateY(180deg) translateZ(${half}px)` }}>
          <PokerFaceSvg face={nb.back} />
        </div>
      </motion.div>

      {held && (
        <span className="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-amber-400/90" />
      )}

      {dimmedUsed && (
        <span
          title="Símbolo ya usado en una ronda anterior"
          className="pointer-events-none absolute -top-1 -right-1 z-20 flex items-center gap-0.5 rounded-full border border-slate-300/60 bg-slate-900/95 px-1.5 py-0.5 text-[8px] font-black text-slate-200 shadow"
        >
          <Lock className="size-2.5 text-rose-400" /> Usado
        </span>
      )}
    </div>
  );
}

const PIP_POSITIONS: Record<number, [number, number][]> = {
  1: [[32, 32]],
  2: [
    [17, 17],
    [47, 47],
  ],
  3: [
    [17, 17],
    [32, 32],
    [47, 47],
  ],
  4: [
    [17, 17],
    [47, 17],
    [17, 47],
    [47, 47],
  ],
  5: [
    [17, 17],
    [47, 17],
    [32, 32],
    [17, 47],
    [47, 47],
  ],
  6: [
    [17, 15],
    [47, 15],
    [17, 32],
    [47, 32],
    [17, 49],
    [47, 49],
  ],
};

const PIP_NEIGHBORS: Record<number, { top: number; right: number; left: number; bottom: number; back: number }> = {
  1: { top: 5, right: 3, left: 4, bottom: 2, back: 6 },
  2: { top: 1, right: 3, left: 4, bottom: 6, back: 5 },
  3: { top: 5, right: 6, left: 1, bottom: 2, back: 4 },
  4: { top: 5, right: 1, left: 6, bottom: 2, back: 3 },
  5: { top: 6, right: 3, left: 4, bottom: 1, back: 2 },
  6: { top: 2, right: 3, left: 4, bottom: 5, back: 1 },
};

function PipFaceSvg({ val, darkBg = false }: { val: number; darkBg?: boolean }) {
  const v = Math.min(6, Math.max(1, Math.round(val || 1)));
  const pips = PIP_POSITIONS[v] ?? PIP_POSITIONS[1];
  return (
    <svg viewBox="0 0 64 64" className="h-[78%] w-[78%] select-none" aria-hidden>
      {pips.map(([cx, cy], idx) => (
        <circle
          key={idx}
          cx={cx}
          cy={cy}
          r={v === 1 ? 8 : 5.6}
          fill={v === 1 && !darkBg ? '#dc2626' : '#0f172a'}
        />
      ))}
    </svg>
  );
}

/** Dado numérico clásico (1 al 6) como cubo real de 6 caras en 3D con perspectiva volumétrica. */
export function Die3DPip({
  value,
  held = false,
  banked = false,
  rolling = false,
  accentHex = '#3B82F6',
  size = 'lg',
  delayIdx = 0,
}: {
  value: number;
  held?: boolean;
  banked?: boolean;
  rolling?: boolean;
  accentHex?: string;
  size?: 'sm' | 'md' | 'lg';
  delayIdx?: number;
}) {
  const v = Math.min(6, Math.max(1, Math.round(value || 1)));
  const nb = PIP_NEIGHBORS[v] ?? PIP_NEIGHBORS[1];
  const px = size === 'sm' ? 34 : size === 'md' ? 46 : 56;
  const half = px / 2;
  const radius = size === 'sm' ? 6 : 9;

  const frontBg = banked
    ? 'linear-gradient(145deg, #fde68a 0%, #f59e0b 100%)'
    : 'linear-gradient(145deg, #ffffff 0%, #f1f5f9 85%, #e2e8f0 100%)';
  const topBg = banked
    ? 'linear-gradient(135deg, #fef3c7 0%, #fbbf24 100%)'
    : 'linear-gradient(135deg, #ffffff 0%, #f8fafc 100%)';
  const sideBg = banked
    ? 'linear-gradient(160deg, #f59e0b 0%, #b45309 100%)'
    : 'linear-gradient(160deg, #e2e8f0 0%, #cbd5e1 100%)';

  const faceBorder = held
    ? `2px solid ${accentHex}`
    : banked
      ? '1.5px solid #b45309'
      : '1.5px solid #cbd5e1';

  const commonFaceStyle: React.CSSProperties = {
    position: 'absolute',
    width: px,
    height: px,
    borderRadius: radius,
    border: faceBorder,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backfaceVisibility: 'hidden',
    boxShadow: 'inset 0 0 5px rgba(15,23,42,0.12)',
  };

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center select-none"
      style={{
        width: px + 10,
        height: px + 12,
        perspective: 520,
      }}
    >
      <div
        className="pointer-events-none absolute bottom-0.5 rounded-xl blur-[5px] transition-all"
        style={{
          width: px * 0.88,
          height: px * 0.28,
          background: held ? alpha(accentHex, 0.65) : 'rgba(0, 0, 0, 0.62)',
          transform: held ? 'translateY(3px) scale(1.06)' : 'translateY(1px)',
        }}
      />

      <motion.div
        animate={
          rolling
            ? {
                rotateX: [-16, 360, 704],
                rotateY: [-20, 380, 700],
                rotateZ: [0, -140, 0],
                y: [0, -16, 2, 0],
              }
            : {
                rotateX: held ? -12 : -17,
                rotateY: held ? -14 : -21,
                rotateZ: 0,
                y: held ? -6 : 0,
              }
        }
        transition={{
          duration: rolling ? 0.46 : 0.2,
          delay: rolling ? delayIdx * 0.035 : 0,
          ease: rolling ? 'easeOut' : 'easeInOut',
        }}
        style={{
          width: px,
          height: px,
          position: 'relative',
          transformStyle: 'preserve-3d',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 2,
            background: held ? accentHex : banked ? '#d97706' : '#cbd5e1',
            borderRadius: radius,
          }}
        />
        <div style={{ ...commonFaceStyle, background: frontBg, transform: `rotateY(0deg) translateZ(${half}px)` }}>
          <PipFaceSvg val={v} darkBg={banked} />
        </div>
        <div style={{ ...commonFaceStyle, background: topBg, transform: `rotateX(90deg) translateZ(${half}px)` }}>
          <PipFaceSvg val={nb.top} darkBg={banked} />
        </div>
        <div style={{ ...commonFaceStyle, background: sideBg, transform: `rotateY(90deg) translateZ(${half}px)` }}>
          <PipFaceSvg val={nb.right} darkBg={banked} />
        </div>
        <div style={{ ...commonFaceStyle, background: sideBg, transform: `rotateY(-90deg) translateZ(${half}px)` }}>
          <PipFaceSvg val={nb.left} darkBg={banked} />
        </div>
        <div style={{ ...commonFaceStyle, background: sideBg, transform: `rotateX(-90deg) translateZ(${half}px)` }}>
          <PipFaceSvg val={nb.bottom} darkBg={banked} />
        </div>
        <div style={{ ...commonFaceStyle, background: frontBg, transform: `rotateY(180deg) translateZ(${half}px)` }}>
          <PipFaceSvg val={nb.back} darkBg={banked} />
        </div>
      </motion.div>

      {held && (
        <span
          className="pointer-events-none absolute inset-0 rounded-2xl ring-2"
          style={{ borderColor: accentHex, boxShadow: `0 0 0 2px ${accentHex}` }}
        />
      )}
    </div>
  );
}

/** Arte visual 3D de portada por defecto para cada juego del salón Jugar (si el usuario no ha subido foto personalizada). */
export function ArcadeGameHeroArt({
  gameId,
  customSrc,
}: {
  gameId: ArcadeGameId;
  customSrc?: string | null;
}) {
  const [failed, setFailed] = useState(false);

  if (customSrc && !failed) {
    return (
      <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border-2 border-white/25 bg-surface-2 shadow-lg">
        <ResilientGameImg
          src={customSrc}
          alt={gameId}
          onAllFailed={() => setFailed(true)}
          className="block h-full w-full object-fill"
        />
      </div>
    );
  }

  // Escenas 3D con dados y naipes reales para cada uno de los 7 juegos
  switch (gameId) {
    case 'poker_dice':
      return (
        <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-rose-400/35 bg-gradient-to-br from-rose-600/30 via-amber-500/15 to-zinc-950 shadow-lg">
          <div className="-rotate-12 translate-x-1 -translate-y-1">
            <Die3DPoker face="k" size="sm" />
          </div>
          <div className="z-10 rotate-6 -translate-x-1 translate-y-2">
            <Die3DPoker face="ace" size="sm" />
          </div>
        </div>
      );
    case 'yahtzee':
      return (
        <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-blue-400/35 bg-gradient-to-br from-blue-600/30 via-cyan-500/15 to-zinc-950 shadow-lg">
          <div className="-rotate-12 translate-x-1 -translate-y-1.5">
            <Die3DPip value={6} size="sm" />
          </div>
          <div className="z-10 rotate-12 -translate-x-1 translate-y-2">
            <Die3DPip value={5} size="sm" />
          </div>
        </div>
      );
    case 'farkle':
      return (
        <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-orange-400/35 bg-gradient-to-br from-orange-600/35 via-amber-500/15 to-zinc-950 shadow-lg">
          <div className="-rotate-12 translate-x-1 -translate-y-1.5">
            <Die3DPip value={1} banked size="sm" />
          </div>
          <div className="z-10 rotate-12 -translate-x-1 translate-y-2">
            <Die3DPip value={5} banked size="sm" />
          </div>
        </div>
      );
    case 'martinetti':
      return (
        <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/35 bg-gradient-to-br from-emerald-600/30 via-teal-500/15 to-zinc-950 shadow-lg">
          <div className="-rotate-12 translate-x-1.5 -translate-y-2">
            <Die3DPip value={1} size="sm" />
          </div>
          <div className="z-10 rotate-6 translate-y-1">
            <Die3DPip value={2} size="sm" />
          </div>
          <div className="z-20 rotate-12 -translate-x-1.5 translate-y-2.5">
            <Die3DPip value={3} size="sm" />
          </div>
        </div>
      );
    case 'flip7':
      return (
        <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-pink-400/35 bg-gradient-to-br from-pink-600/30 via-violet-600/20 to-zinc-950 shadow-lg">
          <div className="flex h-15 w-11 -rotate-12 flex-col items-center justify-center rounded-xl border-2 border-white/85 bg-gradient-to-b from-amber-400 to-orange-600 font-mono text-lg font-black text-white shadow-md">
            ×2
          </div>
          <div className="-ml-3 flex h-16 w-12 rotate-8 flex-col items-center justify-between rounded-xl border-2 border-white bg-gradient-to-b from-pink-500 to-violet-700 p-1 text-white shadow-xl">
            <span className="self-start font-mono text-[8px] font-black">7</span>
            <span className="font-mono text-2xl leading-none font-black">7</span>
            <span className="self-end font-mono text-[8px] font-black">7</span>
          </div>
        </div>
      );
    case 'skyjo':
      return (
        <div className="relative grid h-24 w-24 shrink-0 grid-cols-2 gap-1.5 rounded-2xl border border-cyan-400/35 bg-gradient-to-br from-cyan-600/30 via-blue-600/15 to-zinc-950 p-3 shadow-lg">
          {[
            ['-2', 'bg-indigo-600'],
            ['0', 'bg-sky-500'],
            ['4', 'bg-emerald-500'],
            ['12', 'bg-rose-600'],
          ].map(([num, cls]) => (
            <div
              key={num}
              className={cn(
                'flex items-center justify-center rounded-lg border border-white/85 font-mono text-xs font-black text-white shadow',
                cls,
              )}
            >
              {num}
            </div>
          ))}
        </div>
      );
    case 'siete_media':
      return (
        <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-amber-400/35 bg-gradient-to-br from-amber-500/30 via-rose-600/20 to-zinc-950 shadow-lg">
          <div className="flex h-15 w-11 -rotate-10 flex-col items-center justify-between rounded-xl border-2 border-amber-700/60 bg-[#fffbeb] p-1 text-amber-900 shadow-md">
            <span className="self-start font-mono text-[9px] font-black">7</span>
            <span className="text-base">🪙</span>
            <span className="self-end font-mono text-[9px] font-black">7</span>
          </div>
          <div className="-ml-2.5 flex h-16 w-12 rotate-10 flex-col items-center justify-between rounded-xl border-2 border-amber-600 bg-[#fef3c7] p-1 text-rose-700 shadow-xl">
            <span className="self-start font-mono text-[8px] font-black">12</span>
            <span className="text-lg">👑</span>
            <span className="self-end font-mono text-[8px] font-black">½</span>
          </div>
        </div>
      );
  }
}

export function ArcadeCoverEditorModal({
  gameId,
  currentCustomSrc,
  open,
  onClose,
}: {
  gameId: ArcadeGameId;
  currentCustomSrc?: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const meta = ARCADE_GAMES.find((g) => g.id === gameId)!;
  const [image, setImage] = useState(currentCustomSrc ?? '');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast.error('Sube o arrastra un archivo de imagen (.jpg, .png, .webp)');
    setBusy(true);
    try {
      const dataUrl = await fitCardImageToShape(file, 'square');
      setImage(dataUrl);
      toast.success('Icono ajustado al recuadro');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await saveArcadeCustomCover(gameId, image.trim() ? image.trim() : null);
      toast.success(image.trim() ? `Imagen personalizada guardada en «${meta.title}»` : 'Icono 3D original restaurado');
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Personalizar icono · ${meta.title}`}
      description="Arrastra o sube cualquier imagen o pega una URL (se ajustará completa al recuadro cuadrado sin recortar bordes), o restaura el arte 3D integrado."
      className="max-w-md"
    >
      <form onSubmit={handleSave} className="space-y-3.5 pt-2">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFile(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            'flex items-center gap-4 rounded-2xl border-2 border-dashed p-3.5 transition-colors',
            dragging ? 'border-violet-400 bg-violet-500/15' : 'border-line bg-surface-2/40',
          )}
        >
          <ArcadeGameHeroArt gameId={gameId} customSrc={image.trim() || null} />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs font-bold text-zinc-100">Vista previa del icono</p>
            <p className="text-[11px] text-zinc-400">Pincha y arrastra una foto aquí o súbela desde tu dispositivo.</p>
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
                <ImagePlus className="size-3.5" /> Subir imagen
              </Button>
              {image && (
                <Button type="button" size="sm" variant="outline" onClick={() => setImage('')}>
                  <X className="size-3.5" /> Arte 3D original
                </Button>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Upload className="size-4 shrink-0 text-zinc-500" />
          <input
            className="field h-9 flex-1 text-xs"
            placeholder="O pega URL directa de una imagen (https://...)"
            value={image.startsWith('data:') ? '' : image}
            onChange={(e) => setImage(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy}>
            Guardar icono
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
