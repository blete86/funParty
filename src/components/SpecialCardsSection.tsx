import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Layers,
  Pencil,
  Plus,
  RectangleVertical,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { keys, useInvalidate } from '../hooks/queries';
import { useViewOnlyMode } from '../lib/editLock';
import { api } from '../lib/api';
import type { Game, SpecialCard, SpecialCardMotif, SpecialCardShape } from '../lib/types';
import { alpha, cn, norm } from '../lib/utils';
import { ResilientGameImg } from './ResilientGameImg';
import { Button } from './ui/Button';
import { useConfirm } from './ui/Confirm';
import { Dialog } from './ui/Dialog';
import { FormattedText, RichTextField, stripRichFormatting } from './ui/RichText';

const MOTIF_OPTIONS: { value: SpecialCardMotif; label: string }[] = [
  { value: 'skip', label: '🚫 Bloqueo / Salta' },
  { value: 'reverse', label: '🔄 Cambio sentido / Inversión' },
  { value: 'draw2', label: '➕ Robar (+2 / +3)' },
  { value: 'wild', label: '🌈 Comodín / Carta doble' },
  { value: 'wild4', label: '🃏 Comodín +4' },
  { value: 'flip', label: '🔃 Flip / Girar mazo' },
  { value: 'bomb', label: '💣 Bomba / Peligro' },
  { value: 'defuse', label: '🛡️ Desactivación' },
  { value: 'nope', label: '✋ Nope / Paso de fregar' },
  { value: 'attack', label: '⚡ Ataque / Penalización' },
  { value: 'peek', label: '👁️ Espiar / Revelar mano' },
  { value: 'swap', label: '🔀 Intercambio' },
  { value: 'steal', label: '🕵️ Robar rival / Saboteador' },
  { value: 'shield', label: '🔰 Escudo / Guardián' },
  { value: 'organ', label: '❤️ Órgano / Cuerpo' },
  { value: 'virus', label: '🦠 Virus / Peligro' },
  { value: 'medicine', label: '💊 Medicina / Cura' },
  { value: 'king', label: '👑 Rey / Jefe' },
  { value: 'pirate', label: '🏴‍☠️ Pirata' },
  { value: 'mermaid', label: '🧜‍♀️ Sirena' },
  { value: 'bonus', label: '✨ Multiplicador ×2 / Bono' },
  { value: 'shuffle', label: '🎲 Barajar / Azar' },
  { value: 'star', label: '⭐ Especial / Misión' },
];

const CARD_COLORS = [
  '#EF4444',
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
  '#84CC16',
  '#F97316',
  '#6366F1',
];

/**
 * Redimensiona la imagen completa al formato exacto elegido del juego:
 * - 'rect' (4:5) -> 320 x 400 px
 * - 'square' (1:1) -> 360 x 360 px
 * Recorta únicamente márgenes transparentes vacíos exteriores si es un PNG sin fondo,
 * y adapta el 100 % de la imagen al recuadro exacto sin perder ni recortar ningún borde ni dejar huecos vacíos.
 */
export function fitCardImageToShape(file: File, shape: SpecialCardShape = 'rect'): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const srcW = Math.max(1, img.width);
      const srcH = Math.max(1, img.height);

      const scalePre = Math.min(1, 900 / Math.max(srcW, srcH));
      const w = Math.max(1, Math.round(srcW * scalePre));
      const h = Math.max(1, Math.round(srcH * scalePre));

      const tmp = document.createElement('canvas');
      tmp.width = w;
      tmp.height = h;
      const tctx = tmp.getContext('2d')!;
      tctx.drawImage(img, 0, 0, w, h);

      let x0 = 0;
      let y0 = 0;
      let x1 = w - 1;
      let y1 = h - 1;
      try {
        const data = tctx.getImageData(0, 0, w, h).data;
        let minX = w, minY = h, maxX = -1, maxY = -1;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (data[(y * w + x) * 4 + 3] > 16) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX > minX + 10 && maxY > minY + 10) {
          x0 = minX;
          y0 = minY;
          x1 = maxX;
          y1 = maxY;
        }
      } catch {
        // ignore
      }

      const cw = x1 - x0 + 1;
      const ch = y1 - y0 + 1;
      const targetW = shape === 'square' ? 360 : 272;
      const targetH = shape === 'square' ? 360 : 378;

      const out = document.createElement('canvas');
      out.width = targetW;
      out.height = targetH;
      const octx = out.getContext('2d')!;
      octx.clearRect(0, 0, targetW, targetH);
      // Ajusta el 100% del área útil de la imagen exactamente a targetW x targetH (4:5 o 1:1) sin recortar nada ni dejar bandas vacías
      octx.drawImage(tmp, x0, y0, cw, ch, 0, 0, targetW, targetH);

      const webp = out.toDataURL('image/webp', 0.88);
      resolve(webp.startsWith('data:image/webp') ? webp : out.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen de la carta'));
    };
    img.src = url;
  });
}

function glyphForMotif(motif?: SpecialCardMotif): { symbol: string; corner: string } {
  switch (motif) {
    case 'skip':
      return { symbol: '⊘', corner: '⊘' };
    case 'reverse':
      return { symbol: '⇄', corner: '⇄' };
    case 'draw2':
      return { symbol: '+2', corner: '+' };
    case 'wild':
      return { symbol: '❖', corner: '★' };
    case 'wild4':
      return { symbol: '+4', corner: '+4' };
    case 'flip':
      return { symbol: '↻', corner: 'F' };
    case 'bomb':
      return { symbol: '💣', corner: '!' };
    case 'defuse':
      return { symbol: '🛠️', corner: '✓' };
    case 'nope':
      return { symbol: '✋', corner: '✕' };
    case 'attack':
      return { symbol: '⚡', corner: '×2' };
    case 'peek':
      return { symbol: '👁️', corner: '?' };
    case 'swap':
      return { symbol: '⇄', corner: '⇄' };
    case 'steal':
      return { symbol: '🫳', corner: '!' };
    case 'shield':
      return { symbol: '🛡️', corner: '★' };
    case 'organ':
      return { symbol: '🫀', corner: '♥' };
    case 'virus':
      return { symbol: '🦠', corner: '☠' };
    case 'medicine':
      return { symbol: '💊', corner: '+' };
    case 'king':
      return { symbol: '👑', corner: 'K' };
    case 'pirate':
      return { symbol: '🏴‍☠️', corner: 'P' };
    case 'mermaid':
      return { symbol: '🧜‍♀️', corner: 'S' };
    case 'bonus':
      return { symbol: '×2', corner: '+' };
    case 'shuffle':
      return { symbol: '🔀', corner: '🎲' };
    default:
      return { symbol: '★', corner: '★' };
  }
}

/**
 * Miniatura de carta especial con tamaño 100 % uniforme para todas las cartas del juego:
 * - 'rect' (4:5): 72×90 px en lista (`md`) · 104×130 px en editor (`lg`)
 * - 'square' (1:1): 80×80 px en lista (`md`) · 116×116 px en editor (`lg`)
 * La imagen ocupa exactamente el 100 % del recuadro (`h-full w-full object-fill`) sin recortar bordes ni dejar espacios vacíos.
 */
export function SpecialCardThumbnail({
  card,
  shape = 'rect',
  size = 'md',
}: {
  card: Pick<SpecialCard, 'name' | 'color' | 'motif' | 'image'>;
  shape?: SpecialCardShape;
  size?: 'md' | 'lg';
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const c = card.color || '#8B5CF6';
  const isWild = card.motif === 'wild' || card.motif === 'wild4';
  const { symbol, corner } = glyphForMotif(card.motif);

  const dim =
    shape === 'square'
      ? size === 'lg'
        ? 'h-[116px] w-[116px] rounded-2xl'
        : 'h-[80px] w-[80px] rounded-xl'
      : size === 'lg'
        ? 'h-32 w-24 rounded-2xl'
        : 'h-[86px] w-[62px] rounded-xl';

  if (card.image && !imgFailed) {
    return (
      <div
        className={cn('relative shrink-0 overflow-hidden border-2 bg-surface-2 shadow-md select-none', dim)}
        style={{ borderColor: alpha(c, 0.72) }}
      >
        <ResilientGameImg
          src={card.image}
          alt={card.name}
          onAllFailed={() => setImgFailed(true)}
          draggable={false}
          className="block h-full w-full object-fill"
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        'relative flex shrink-0 flex-col items-center justify-between overflow-hidden border-2 border-white/85 p-1.5 text-white shadow-[0_6px_16px_-4px_rgba(0,0,0,0.55)] select-none',
        dim,
      )}
      style={{
        background: isWild
          ? 'conic-gradient(from 45deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ef4444)'
          : `linear-gradient(150deg, ${c} 0%, color-mix(in srgb, ${c} 68%, #000000) 100%)`,
      }}
    >
      <div className="pointer-events-none absolute inset-1 rounded-[9px] border border-white/30" />
      <span className="relative z-10 self-start pl-0.5 font-mono text-[9px] leading-none font-black drop-shadow">
        {corner}
      </span>
      <span
        className={cn(
          'relative z-10 flex items-center justify-center rounded-full bg-black/25 font-black backdrop-blur-[1px] drop-shadow',
          size === 'lg' ? 'size-13 text-2xl' : 'size-9 text-lg',
        )}
      >
        {symbol}
      </span>
      <span className="relative z-10 self-end pr-0.5 font-mono text-[9px] leading-none font-black rotate-180 drop-shadow">
        {corner}
      </span>
    </div>
  );
}

export function SpecialCardsSection({
  game,
  editable = true,
  compactInMatch = false,
}: {
  game: Game;
  editable?: boolean;
  compactInMatch?: boolean;
}) {
  const [viewOnly] = useViewOnlyMode();
  editable = editable && !viewOnly;
  const cards = game.special_cards ?? [];
  const shape: SpecialCardShape = game.special_cards_shape === 'square' ? 'square' : 'rect';
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [editingCard, setEditingCard] = useState<SpecialCard | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | '__END__' | null>(null);
  const touchDragIdRef = useRef<string | null>(null);
  const dropTargetRef = useRef<string | '__END__' | null>(null);
  const invalidate = useInvalidate();
  const confirm = useConfirm();

  if (!cards.length && !editable) return null;

  const filtered = cards.filter((c) => {
    if (!search.trim()) return true;
    const q = norm(search);
    return norm(stripRichFormatting(`${c.name} ${c.badge ?? ''} ${c.short_effect} ${c.detail_example ?? ''}`)).includes(q);
  });

  function toggleExpand(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function saveCardsList(nextList: SpecialCard[]) {
    await api.games.update(game.id, { special_cards: nextList });
    await invalidate(keys.games, keys.game(game.id));
  }

  async function toggleCardShape(nextShape: SpecialCardShape) {
    if (nextShape === shape) return;
    await api.games.update(game.id, { special_cards_shape: nextShape });
    await invalidate(keys.games, keys.game(game.id));
    toast.success(
      nextShape === 'square' ? 'Formato de cartas cambiado a Cuadradas (1:1)' : 'Formato de cartas cambiado a Rectangulares (4:5)',
    );
  }

  async function handleMove(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= cards.length) return;
    const copy = [...cards];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    await saveCardsList(copy);
  }

  async function handleDropReorder(sourceId: string, targetId: string | '__END__') {
    setDraggedCardId(null);
    setDropTargetId(null);
    touchDragIdRef.current = null;
    dropTargetRef.current = null;

    if (!editable || sourceId === targetId) return;
    const origSourceIdx = cards.findIndex((c) => c.id === sourceId);
    if (origSourceIdx < 0) return;
    const movingCard = cards[origSourceIdx];

    if (targetId === '__END__') {
      if (origSourceIdx === cards.length - 1) return;
      const next = [...cards.filter((c) => c.id !== sourceId), movingCard];
      await saveCardsList(next);
      return;
    }

    const origTargetIdx = cards.findIndex((c) => c.id === targetId);
    if (origTargetIdx < 0) return;

    const withoutSource = cards.filter((c) => c.id !== sourceId);
    const newTargetIdx = withoutSource.findIndex((c) => c.id === targetId);
    // Si arrastras una carta justo sobre la inmediatamente siguiente, la coloca detrás para que el gesto tenga efecto;
    // en cualquier otro caso la inserta justo POR ENCIMA (delante) de la carta destino desplazando hacia abajo el resto.
    const insertAt = origSourceIdx === origTargetIdx - 1 ? newTargetIdx + 1 : newTargetIdx;
    withoutSource.splice(insertAt, 0, movingCard);

    if (withoutSource.every((c, i) => c.id === cards[i]?.id)) return;
    await saveCardsList(withoutSource);
  }

  const touchPressTimerRef = useRef<number | null>(null);
  const touchOriginRef = useRef<{ x: number; y: number } | null>(null);

  function clearTouchPressTimer() {
    if (touchPressTimerRef.current !== null) {
      window.clearTimeout(touchPressTimerRef.current);
      touchPressTimerRef.current = null;
    }
  }

  function handleCardTouchStart(e: React.TouchEvent, cardId: string, canDrag: boolean) {
    if (!canDrag) return;
    const t = e.touches[0];
    if (!t) return;
    touchOriginRef.current = { x: t.clientX, y: t.clientY };
    clearTouchPressTimer();
    touchPressTimerRef.current = window.setTimeout(() => {
      touchDragIdRef.current = cardId;
      dropTargetRef.current = null;
      setDraggedCardId(cardId);
      setDropTargetId(null);
    }, 260);
  }

  function handleCardTouchMove(e: React.TouchEvent) {
    const touch = e.touches[0];
    if (!touch) return;
    if (!touchDragIdRef.current) {
      const orig = touchOriginRef.current;
      if (orig && (Math.abs(touch.clientX - orig.x) > 10 || Math.abs(touch.clientY - orig.y) > 10)) {
        clearTouchPressTimer();
      }
      return;
    }
    const activeId = touchDragIdRef.current;
    const el = document.elementFromPoint(touch.clientX, touch.clientY);
    const dropHost = el?.closest('[data-special-card-drop-id]') as HTMLElement | null;
    const foundId = dropHost?.dataset.specialCardDropId ?? null;
    const nextTarget = foundId && foundId !== activeId ? foundId : null;
    if (dropTargetRef.current !== nextTarget) {
      dropTargetRef.current = nextTarget;
      setDropTargetId(nextTarget);
    }
  }

  function handleCardTouchEnd() {
    clearTouchPressTimer();
    touchOriginRef.current = null;
    const activeId = touchDragIdRef.current;
    const target = dropTargetRef.current;
    if (activeId && target && activeId !== target) {
      void handleDropReorder(activeId, target);
    } else if (activeId) {
      touchDragIdRef.current = null;
      dropTargetRef.current = null;
      setDraggedCardId(null);
      setDropTargetId(null);
    }
  }

  async function handleDelete(card: SpecialCard): Promise<boolean> {
    const ok = await confirm({
      title: `¿Eliminar la carta «${card.name}»?`,
      description: `Se borrará de las cartas especiales de ${game.name} (podrás recuperarla desde Ajustes › Deshacer cambios).`,
      confirmLabel: 'Eliminar carta',
      danger: true,
    });
    if (!ok) return false;
    await saveCardsList(cards.filter((c) => c.id !== card.id));
    toast.success(`Carta «${card.name}» eliminada`);
    return true;
  }

  return (
    <section className="space-y-3">
      {!compactInMatch && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="size-4 text-violet-400" />
            <h3 className="text-lg font-bold text-zinc-50">
              Cartas y componentes especiales{' '}
              {cards.length > 0 && <span className="font-mono text-xs text-zinc-400">({cards.length})</span>}
            </h3>
          </div>
          {editable && (
            <div className="flex items-center gap-1.5">
              <div
                className="inline-flex rounded-xl border border-line bg-surface p-0.5 text-[11px]"
                title="Elegir proporción fija de las cartas especiales (también editable en Ajustes del juego)"
              >
                <button
                  type="button"
                  onClick={() => void toggleCardShape('rect')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition-colors',
                    shape === 'rect' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-zinc-200',
                  )}
                >
                  <RectangleVertical className="size-3" /> Naipe
                </button>
                <button
                  type="button"
                  onClick={() => void toggleCardShape('square')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition-colors',
                    shape === 'square' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-zinc-200',
                  )}
                >
                  <Square className="size-3" /> 1:1
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingCard(null);
                  setIsCreating(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 py-1.5 text-xs font-bold text-zinc-200 hover:bg-surface-2"
              >
                <Plus className="size-3.5 text-violet-400" /> Añadir carta
              </button>
            </div>
          )}
        </div>
      )}

      {cards.length >= 4 && (
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            className="field h-9 pl-9 text-xs"
            placeholder="Filtrar carta o misión por nombre o efecto..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      )}

      {cards.length === 0 ? (
        <button
          type="button"
          onClick={() => {
            setEditingCard(null);
            setIsCreating(true);
          }}
          className="w-full rounded-2xl border border-dashed border-line-strong py-5 text-xs text-zinc-400 hover:bg-surface"
        >
          + Añadir cartas especiales o de acción (con miniatura y efecto rápido para ver en partida)
        </button>
      ) : filtered.length === 0 ? (
        <p className="py-4 text-center text-xs text-zinc-500">Ninguna carta coincide con «{search}».</p>
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-1 gap-2.5 min-[500px]:grid-cols-2">
          {filtered.map((card) => {
            const realIdx = cards.findIndex((x) => x.id === card.id);
            const isOpen = expandedIds.has(card.id);
            const canDrag = editable && cards.length > 1 && !search.trim();
            const isBeingDragged = draggedCardId === card.id;
            const isDropTarget = Boolean(draggedCardId && draggedCardId !== card.id && dropTargetId === card.id);

            return (
              <div
                key={card.id}
                data-special-card-drop-id={card.id}
                draggable={canDrag}
                onDragStart={(e) => {
                  if (!canDrag) return;
                  setDraggedCardId(card.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', card.id);
                }}
                onDragOver={(e) => {
                  if (!canDrag || !draggedCardId || draggedCardId === card.id) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dropTargetId !== card.id) setDropTargetId(card.id);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dropTargetId === card.id) {
                    setDropTargetId(null);
                  }
                }}
                onDrop={(e) => {
                  if (!canDrag || !draggedCardId) return;
                  e.preventDefault();
                  e.stopPropagation();
                  void handleDropReorder(draggedCardId, card.id);
                }}
                onDragEnd={() => {
                  setDraggedCardId(null);
                  setDropTargetId(null);
                }}
                onTouchStart={(e) => handleCardTouchStart(e, card.id, canDrag)}
                onTouchMove={handleCardTouchMove}
                onTouchEnd={handleCardTouchEnd}
                onTouchCancel={handleCardTouchEnd}
                className={cn(
                  'card relative flex flex-col justify-between p-3 transition-all',
                  canDrag && 'cursor-grab active:cursor-grabbing',
                  isBeingDragged && 'scale-[0.97] border-dashed border-violet-400/60 opacity-45',
                  isDropTarget &&
                    'border-2 border-violet-400 bg-violet-500/15 shadow-[0_0_24px_-4px_var(--color-violet-500)] -translate-y-0.5',
                )}
              >
                {isDropTarget && (
                  <div className="mb-2 flex items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-2 py-1 text-[10px] font-extrabold tracking-wide text-white shadow">
                    ↑ Se colocará aquí encima
                  </div>
                )}
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      editable
                        ? (setEditingCard(card), setIsCreating(false))
                        : card.detail_example && toggleExpand(card.id)
                    }
                    title={editable ? 'Toca para cambiar la miniatura o editar esta carta' : card.name}
                    className="group relative shrink-0"
                  >
                    <SpecialCardThumbnail card={card} shape={shape} />
                    {editable && (
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 rounded-b-xl bg-black/70 py-0.5 text-center text-[9px] font-bold text-white opacity-0 transition-opacity group-hover:opacity-100">
                        Editar
                      </span>
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm leading-snug font-extrabold text-zinc-100">{card.name}</p>
                      {card.badge && (
                        <span
                          className="rounded-md px-1.5 py-0.5 text-[10px] font-bold text-white"
                          style={{ background: alpha(card.color || '#8B5CF6', 0.82) }}
                        >
                          {card.badge}
                        </span>
                      )}
                    </div>

                    <p className="mt-1 text-xs leading-relaxed text-zinc-300"><FormattedText text={card.short_effect} /></p>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                      {card.detail_example ? (
                        <button
                          type="button"
                          onClick={() => toggleExpand(card.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-400 hover:underline"
                        >
                          {isOpen ? (
                            <>
                              Ver menos <ChevronUp className="size-3.5" />
                            </>
                          ) : (
                            <>
                              Ver más / ejemplo <ChevronDown className="size-3.5" />
                            </>
                          )}
                        </button>
                      ) : (
                        <span />
                      )}

                      {editable && (
                        <div className="flex items-center gap-0.5">
                          {cards.length > 1 && !search.trim() && (
                            <>
                              <button
                                type="button"
                                disabled={realIdx <= 0}
                                aria-label="Subir carta"
                                onClick={() => void handleMove(realIdx, -1)}
                                className="rounded-lg p-1 text-zinc-400 hover:bg-surface-2 disabled:opacity-25"
                              >
                                <ArrowUp className="size-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={realIdx === cards.length - 1}
                                aria-label="Bajar carta"
                                onClick={() => void handleMove(realIdx, 1)}
                                className="rounded-lg p-1 text-zinc-400 hover:bg-surface-2 disabled:opacity-25"
                              >
                                <ArrowDown className="size-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            aria-label={`Editar ${card.name}`}
                            onClick={() => {
                              setEditingCard(card);
                              setIsCreating(false);
                            }}
                            className="rounded-lg p-1 text-zinc-400 hover:bg-surface-2 hover:text-zinc-100"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Eliminar ${card.name}`}
                            onClick={() => void handleDelete(card)}
                            className="rounded-lg p-1 text-rose-400/80 hover:bg-surface-2 hover:text-rose-300"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {isOpen && card.detail_example && (
                  <div className="mt-2.5 rounded-xl border border-line bg-surface-2/65 px-3 py-2 text-xs leading-relaxed text-zinc-300">
                    <span className="mr-1.5 inline-flex items-center gap-1 font-bold text-violet-400">
                      <Sparkles className="size-3" /> Detalle:
                    </span>
                    <FormattedText text={card.detail_example} />
                  </div>
                )}
              </div>
            );
          })}
          </div>

          {draggedCardId && editable && !search.trim() && (
            <div
              data-special-card-drop-id="__END__"
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dropTargetId !== '__END__') setDropTargetId('__END__');
              }}
              onDragLeave={() => {
                if (dropTargetId === '__END__') setDropTargetId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (draggedCardId) void handleDropReorder(draggedCardId, '__END__');
              }}
              className={cn(
                'flex h-10 items-center justify-center rounded-2xl border-2 border-dashed text-xs font-bold transition-colors',
                dropTargetId === '__END__'
                  ? 'border-violet-400 bg-violet-500/20 text-violet-100'
                  : 'border-line-strong bg-surface-2/40 text-zinc-400',
              )}
            >
              ↓ Soltar aquí para enviar al último lugar
            </div>
          )}
        </div>
      )}

      {editable && (isCreating || editingCard) && (
        <SpecialCardEditorDialog
          open
          initial={editingCard}
          shape={shape}
          defaultColor={game.color}
          onClose={() => {
            setIsCreating(false);
            setEditingCard(null);
          }}
          onDelete={
            editingCard
              ? async () => {
                  const deleted = await handleDelete(editingCard);
                  if (deleted) {
                    setIsCreating(false);
                    setEditingCard(null);
                  }
                }
              : undefined
          }
          onSave={async (saved) => {
            const exists = cards.some((c) => c.id === saved.id);
            const next = exists ? cards.map((c) => (c.id === saved.id ? saved : c)) : [...cards, saved];
            await saveCardsList(next);
            toast.success(exists ? 'Carta actualizada' : 'Carta especial añadida');
            setIsCreating(false);
            setEditingCard(null);
          }}
        />
      )}
    </section>
  );
}

function SpecialCardEditorDialog({
  open,
  initial,
  shape,
  defaultColor,
  onClose,
  onDelete,
  onSave,
}: {
  open: boolean;
  initial: SpecialCard | null;
  shape: SpecialCardShape;
  defaultColor: string;
  onClose: () => void;
  onDelete?: () => Promise<void>;
  onSave: (card: SpecialCard) => Promise<void>;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [badge, setBadge] = useState(initial?.badge ?? 'Acción');
  const [color, setColor] = useState(initial?.color ?? defaultColor ?? '#EF4444');
  const [motif, setMotif] = useState<SpecialCardMotif>(initial?.motif ?? 'star');
  const [image, setImage] = useState<string>(initial?.image ?? '');
  const [shortEffect, setShortEffect] = useState(initial?.short_effect ?? '');
  const [detailExample, setDetailExample] = useState(initial?.detail_example ?? '');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function processFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast.error('Arrastra o sube un archivo de imagen (.jpg, .png, .webp)');
    setBusy(true);
    try {
      const dataUrl = await fitCardImageToShape(file, shape);
      setImage(dataUrl);
      toast.success(
        shape === 'square'
          ? 'Imagen ajustada exactamente al recuadro cuadrado (1:1) sin recortes'
          : 'Imagen ajustada exactamente al recuadro rectangular (4:5) sin recortes',
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !shortEffect.trim()) return toast.error('Indica al menos el nombre y su efecto corto.');
    setBusy(true);
    try {
      await onSave({
        id: initial?.id || `card-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim(),
        badge: badge.trim() || undefined,
        color,
        motif,
        image: image.trim() ? image.trim() : null,
        short_effect: shortEffect.trim(),
        detail_example: detailExample.trim() || undefined,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? `Editar «${initial.name}»` : 'Nueva carta o pieza especial'}
      description={`Formato fijo actual del juego: ${shape === 'square' ? 'Cuadrada (1:1)' : 'Rectangular (4:5)'}. La imagen que subas se adaptará entera al recuadro sin recortar bordes.`}
      className="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-3 pt-2">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void processFile(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            'flex items-center gap-3.5 rounded-2xl border-2 border-dashed p-3 transition-colors',
            dragging ? 'border-violet-400 bg-violet-500/15' : 'border-line bg-surface-2/40',
          )}
        >
          <SpecialCardThumbnail
            card={{ name: name || 'Carta', color, motif, image: image.trim() || null }}
            shape={shape}
            size="lg"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs font-bold text-zinc-200">
              Miniatura {shape === 'square' ? 'Cuadrada (1:1)' : 'Rectangular (4:5)'}
            </p>
            <p className="text-[11px] leading-snug text-zinc-400">
              Arrastra tu imagen aquí o súbela: se redimensionará completa a {shape === 'square' ? '1:1' : '4:5'} sin
              perder ni recortar parte de la imagen.
            </p>
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" size="sm" variant="secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
                <ImagePlus className="size-3.5" /> Subir foto
              </Button>
              {image && (
                <Button type="button" size="sm" variant="outline" onClick={() => setImage('')}>
                  <X className="size-3.5" /> Usar naipe ilustrado
                </Button>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void processFile(e.target.files?.[0])}
            />
          </div>
        </div>

        <input
          className="field h-9 text-xs"
          placeholder="O pega URL directa de la imagen de la carta (https://...)"
          value={image.startsWith('data:') ? '' : image}
          onChange={(e) => setImage(e.target.value)}
        />

        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <label className="label text-xs">Nombre de la carta</label>
            <input
              className="field h-10 text-sm"
              placeholder="Ej. ¡Paso de fregar!, Inversión…"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="label text-xs">Etiqueta</label>
            <input
              className="field h-10 text-sm"
              placeholder="Especial"
              value={badge}
              onChange={(e) => setBadge(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label text-xs">Símbolo si no hay foto</label>
            <select
              className="field h-10 px-2.5 text-xs"
              value={motif}
              onChange={(e) => setMotif(e.target.value as SpecialCardMotif)}
            >
              {MOTIF_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label text-xs">Color de la carta</label>
            <div className="flex h-10 items-center gap-1 overflow-x-auto rounded-xl border border-line bg-surface-2 px-2">
              {CARD_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setColor(hex)}
                  className={cn(
                    'size-5 shrink-0 rounded-full border',
                    color === hex ? 'scale-110 border-white ring-2 ring-violet-400' : 'border-black/30',
                  )}
                  style={{ background: hex }}
                />
              ))}
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="ml-1 size-6 shrink-0 cursor-pointer border-0 bg-transparent p-0"
              />
            </div>
          </div>
        </div>

        <RichTextField
          label="Uso rápido (1 frase corta para ver de un vistazo)"
          labelClassName="text-xs"
          fieldClassName="h-10 text-sm"
          multiline={false}
          maxLength={220}
          placeholder="Ej. Invierte el orden de valores en esta baza."
          value={shortEffect}
          onChange={setShortEffect}
          required
        />

        <RichTextField
          label="Ampliación o ejemplo al pulsar «Ver más» (opcional)"
          labelClassName="text-xs"
          fieldClassName="text-xs"
          rows={3}
          maxLength={900}
          placeholder="Ej. Si se juegan dos cartas de Inversión en la misma baza, sus efectos se anulan."
          value={detailExample}
          onChange={setDetailExample}
        />

        <div className="grid grid-cols-2 gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy || !name.trim() || !shortEffect.trim()}>
            Guardar carta
          </Button>
        </div>

        {initial && onDelete && (
          <Button
            type="button"
            variant="danger"
            className="w-full"
            disabled={busy}
            onClick={() => void onDelete()}
          >
            <Trash2 className="size-4" /> Eliminar carta
          </Button>
        )}
      </form>
    </Dialog>
  );
}
