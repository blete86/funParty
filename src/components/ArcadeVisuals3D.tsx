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

/** Dado de Póker en 3D biselado con volumen realista, brillo especular y marca visual cuando la figura ya se usó en otra ronda. */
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
  /** True si este símbolo (distinto del comodín Punto Rojo) ya fue puntuado por el jugador en una ronda previa. */
  alreadyUsedInPrevRound?: boolean;
  /** True si en la ronda actual ya fijó otro símbolo distinto (y este dado tampoco es comodín). */
  lockedOutThisTurn?: boolean;
  size?: 'sm' | 'md' | 'lg';
  delayIdx?: number;
}) {
  const dim =
    size === 'sm'
      ? 'size-10 rounded-[11px]'
      : size === 'md'
        ? 'size-13 rounded-[14px]'
        : 'size-16 rounded-[18px] sm:size-[72px]';

  // El comodín (Punto Rojo / As) SIEMPRE puede cogerse incluso aunque la fila propia de As ya esté usada
  const dimmedUsed = face !== 'ace' && alreadyUsedInPrevRound;
  const dimmedIncompatible = face !== 'ace' && !dimmedUsed && lockedOutThisTurn;

  return (
    <motion.div
      animate={
        rolling
          ? {
              rotateX: [0, 180, 360],
              rotateY: [0, -180, -360],
              rotateZ: [0, -22, 24, -12, 0],
              y: [0, -18, 4, -8, 0],
              scale: [1, 1.1, 0.94, 1.04, 1],
            }
          : {
              rotateX: held ? 8 : 0,
              rotateY: held ? -6 : 0,
              rotateZ: 0,
              y: held ? -6 : 0,
              scale: held ? 1.05 : 1,
            }
      }
      transition={{ duration: rolling ? 0.38 : 0.18, delay: rolling ? delayIdx * 0.03 : 0 }}
      style={{
        transformStyle: 'preserve-3d',
        background: dimmedUsed
          ? 'linear-gradient(145deg, #cbd5e1 0%, #94a3b8 55%, #64748b 100%)'
          : 'linear-gradient(145deg, #ffffff 0%, #f1f5f9 58%, #cbd5e1 100%)',
        boxShadow: held
          ? '0 12px 24px -4px rgba(251, 191, 36, 0.6), 0 5px 0 #b45309, inset 0 2px 3px rgba(255,255,255,0.95)'
          : dimmedUsed
            ? '0 4px 10px rgba(0,0,0,0.45), 0 4px 0 #475569, inset 0 1px 2px rgba(255,255,255,0.5)'
            : '0 10px 20px -4px rgba(0,0,0,0.55), 0 5px 0 #94a3b8, inset 0 2px 4px rgba(255,255,255,0.95)',
      }}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center border select-none',
        held ? 'border-amber-400 ring-2 ring-amber-300' : dimmedUsed ? 'border-slate-500/80 opacity-60' : 'border-white/90',
        dimmedIncompatible && 'opacity-50',
        dim,
      )}
    >
      {/* Bisel interior cóncavo 3D */}
      <div
        className="pointer-events-none absolute inset-[9%] rounded-[24%]"
        style={{
          background: dimmedUsed
            ? 'radial-gradient(circle at 35% 30%, #e2e8f0, #94a3b8)'
            : 'radial-gradient(circle at 32% 28%, #ffffff 0%, #f8fafc 65%, #e2e8f0 100%)',
          boxShadow: 'inset 0 2px 4px rgba(15,23,42,0.14), 0 1px 1px rgba(255,255,255,0.9)',
        }}
      />

      <svg viewBox="0 0 64 64" className="relative z-10 h-[76%] w-[76%] drop-shadow-[0_1px_1px_rgba(0,0,0,0.18)]" aria-hidden>
        {face === 'black7' && (
          <g fill="#1e293b">
            <circle cx="17" cy="15" r="5.2" />
            <circle cx="17" cy="32" r="5.2" />
            <circle cx="17" cy="49" r="5.2" />
            <circle cx="32" cy="32" r="5.2" />
            <circle cx="47" cy="15" r="5.2" />
            <circle cx="47" cy="32" r="5.2" />
            <circle cx="47" cy="49" r="5.2" />
          </g>
        )}
        {face === 'red8' && (
          <g fill="#e11d48">
            <circle cx="16" cy="15" r="4.8" />
            <circle cx="16" cy="32" r="4.8" />
            <circle cx="16" cy="49" r="4.8" />
            <circle cx="32" cy="23" r="4.8" />
            <circle cx="32" cy="41" r="4.8" />
            <circle cx="48" cy="15" r="4.8" />
            <circle cx="48" cy="32" r="4.8" />
            <circle cx="48" cy="49" r="4.8" />
          </g>
        )}
        {face === 'j' && (
          <text x="32" y="47" textAnchor="middle" fill="#0f172a" fontWeight="900" fontSize="42">
            J
          </text>
        )}
        {face === 'q' && (
          <text x="32" y="46" textAnchor="middle" fill="#0f172a" fontWeight="900" fontSize="40">
            Q
          </text>
        )}
        {face === 'k' && (
          <text x="32" y="47" textAnchor="middle" fill="#e11d48" fontWeight="900" fontSize="42">
            K
          </text>
        )}
        {face === 'ace' && (
          <>
            <circle cx="32" cy="32" r="14.5" fill="#e11d48" />
            <circle cx="27.5" cy="27" r="4" fill="#fda4af" opacity="0.55" />
          </>
        )}
      </svg>

      {/* Etiqueta visual de figura ya jugada en rondas previas (nunca en el comodín Punto Rojo) */}
      {dimmedUsed && (
        <span
          title="Símbolo ya usado en una ronda anterior"
          className="pointer-events-none absolute -top-1.5 -right-1.5 z-20 flex items-center gap-0.5 rounded-full border border-slate-300/60 bg-slate-900/90 px-1.5 py-0.5 text-[8px] font-black text-slate-200 shadow"
        >
          <Lock className="size-2.5 text-rose-400" /> Usado
        </span>
      )}
    </motion.div>
  );
}

const PIP_POSITIONS: Record<number, [number, number][]> = {
  1: [[32, 32]],
  2: [
    [18, 18],
    [46, 46],
  ],
  3: [
    [18, 18],
    [32, 32],
    [46, 46],
  ],
  4: [
    [18, 18],
    [46, 18],
    [18, 46],
    [46, 46],
  ],
  5: [
    [18, 18],
    [46, 18],
    [32, 32],
    [18, 46],
    [46, 46],
  ],
  6: [
    [18, 16],
    [46, 16],
    [18, 32],
    [46, 32],
    [18, 48],
    [46, 48],
  ],
};

/** Dado numérico clásico (1 al 6) en 3D con puntos grabados y animación de giro espacial. */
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
  const pips = PIP_POSITIONS[v] ?? PIP_POSITIONS[1];
  const dim =
    size === 'sm'
      ? 'size-9 rounded-[10px]'
      : size === 'md'
        ? 'size-12 rounded-[14px]'
        : 'size-15 rounded-[17px] sm:size-16';

  return (
    <motion.div
      animate={
        rolling
          ? {
              rotateX: [0, 210, 360],
              rotateY: [0, 180, 360],
              rotateZ: [0, 26, -20, 12, 0],
              y: [0, -16, 4, 0],
              scale: [1, 1.08, 0.95, 1],
            }
          : {
              rotateX: held ? 8 : 0,
              rotateY: held ? -6 : 0,
              rotateZ: 0,
              y: held ? -5 : 0,
              scale: held ? 1.05 : 1,
            }
      }
      transition={{ duration: rolling ? 0.36 : 0.18, delay: rolling ? delayIdx * 0.028 : 0 }}
      style={{
        background: banked
          ? 'linear-gradient(145deg, #fde68a 0%, #f59e0b 75%, #b45309 100%)'
          : 'linear-gradient(145deg, #ffffff 0%, #f1f5f9 60%, #cbd5e1 100%)',
        boxShadow: held
          ? `0 12px 22px -4px ${alpha(accentHex, 0.6)}, 0 5px 0 ${accentHex}, inset 0 2px 3px rgba(255,255,255,0.95)`
          : banked
            ? '0 6px 14px rgba(245,158,11,0.35), 0 4px 0 #92400e, inset 0 2px 3px rgba(255,255,255,0.8)'
            : '0 10px 18px -4px rgba(0,0,0,0.55), 0 5px 0 #94a3b8, inset 0 2px 4px rgba(255,255,255,0.95)',
      }}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center border select-none',
        held ? 'border-amber-300 ring-2 ring-amber-300' : 'border-white/90',
        dim,
      )}
    >
      <div
        className="pointer-events-none absolute inset-[9%] rounded-[24%]"
        style={{
          background: banked
            ? 'radial-gradient(circle at 32% 28%, #fef3c7, #f59e0b)'
            : 'radial-gradient(circle at 32% 28%, #ffffff 0%, #f8fafc 65%, #e2e8f0 100%)',
          boxShadow: 'inset 0 2px 4px rgba(15,23,42,0.14)',
        }}
      />
      <svg viewBox="0 0 64 64" className="relative z-10 h-[76%] w-[76%]" aria-hidden>
        {pips.map(([cx, cy], idx) => (
          <g key={idx}>
            <circle cx={cx} cy={cy + 1} r={v === 1 ? 8 : 5.6} fill="rgba(255,255,255,0.7)" />
            <circle cx={cx} cy={cy} r={v === 1 ? 8 : 5.6} fill={v === 1 && !banked ? '#e11d48' : '#0f172a'} />
          </g>
        ))}
      </svg>
    </motion.div>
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
