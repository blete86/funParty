import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Layers,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { keys, useInvalidate } from '../hooks/queries';
import { api } from '../lib/api';
import type { Game, SpecialCard, SpecialCardMotif } from '../lib/types';
import { alpha, cn, norm } from '../lib/utils';
import { ResilientGameImg } from './ResilientGameImg';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';

const MOTIF_OPTIONS: { value: SpecialCardMotif; label: string }[] = [
  { value: 'skip', label: '🚫 Bloqueo / Salta' },
  { value: 'reverse', label: '🔄 Cambio sentido' },
  { value: 'draw2', label: '➕ Robar (+2 / +3)' },
  { value: 'wild', label: '🌈 Comodín color' },
  { value: 'wild4', label: '🃏 Comodín +4' },
  { value: 'flip', label: '🔃 Flip / Girar mazo' },
  { value: 'bomb', label: '💣 Bomba / Explosión' },
  { value: 'defuse', label: '🛡️ Desactivación' },
  { value: 'nope', label: '✋ Nope / Cancelar' },
  { value: 'attack', label: '⚡ Ataque / Turnos' },
  { value: 'peek', label: '👁️ Espiar / Futuro' },
  { value: 'swap', label: '🔀 Intercambio / Clon' },
  { value: 'steal', label: '🕵️ Robar rival' },
  { value: 'shield', label: '🔰 Escudo / Escape' },
  { value: 'organ', label: '❤️ Órgano / Cuerpo' },
  { value: 'virus', label: '🦠 Virus / Peligro' },
  { value: 'medicine', label: '💊 Medicina / Cura' },
  { value: 'king', label: '👑 Rey / Skull King' },
  { value: 'pirate', label: '🏴‍☠️ Pirata' },
  { value: 'mermaid', label: '🧜‍♀️ Sirena' },
  { value: 'bonus', label: '✨ Multiplicador / Bono' },
  { value: 'shuffle', label: '🎲 Barajar / Azar' },
  { value: 'star', label: '⭐ Especial' },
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
 * Procesa la imagen subida de una carta recortando únicamente posibles márgenes transparentes sobrantes
 * y manteniendo al 100 % su proporción real para que el recuadro se ajuste a la imagen sin recortes ni huecos vacíos.
 */
function processCardImageExactFit(file: File, maxDim = 460): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));

      const tmp = document.createElement('canvas');
      tmp.width = w;
      tmp.height = h;
      const tctx = tmp.getContext('2d')!;
      tctx.drawImage(img, 0, 0, w, h);

      // Detectar caja contenedora si es un PNG con bordes transparentes vacíos alrededor de la carta
      let x0 = 0;
      let y0 = 0;
      let x1 = w - 1;
      let y1 = h - 1;
      try {
        const data = tctx.getImageData(0, 0, w, h).data;
        let minX = w, minY = h, maxX = -1, maxY = -1;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const a = data[(y * w + x) * 4 + 3];
            if (a > 16) {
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
      const out = document.createElement('canvas');
      out.width = cw;
      out.height = ch;
      const octx = out.getContext('2d')!;
      octx.drawImage(tmp, x0, y0, cw, ch, 0, 0, cw, ch);

      // Usar WebP (o PNG) para conservar esquinas o JPEG ligero si es opaca
      const outUrl = out.toDataURL('image/webp', 0.88);
      resolve(outUrl.startsWith('data:image/webp') ? outUrl : out.toDataURL('image/png'));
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
 * Miniatura de carta especial:
 * - Si tiene imagen subida o URL (`card.image`), el recuadro envuelve EXACTAMENTE la imagen completa
 *   con su proporción real (`w-auto h-auto` dentro de límites equilibrados), SIN recortar bordes (`object-cover` eliminado)
 *   y SIN dejar espacios vacíos dentro del marco!
 * - Si no tiene foto, muestra el naipe ilustrado vectorial.
 */
export function SpecialCardThumbnail({
  card,
  size = 'md',
}: {
  card: Pick<SpecialCard, 'name' | 'color' | 'motif' | 'image'>;
  size?: 'md' | 'lg';
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const c = card.color || '#8B5CF6';
  const isWild = card.motif === 'wild' || card.motif === 'wild4';
  const { symbol, corner } = glyphForMotif(card.motif);

  if (card.image && !imgFailed) {
    return (
      <div className="inline-flex shrink-0 items-center justify-center select-none">
        <ResilientGameImg
          src={card.image}
          alt={card.name}
          onAllFailed={() => setImgFailed(true)}
          style={{ borderColor: alpha(c, 0.72) }}
          className={cn(
            'block border-2 shadow-md',
            size === 'lg'
              ? 'max-h-34 w-auto max-w-[125px] rounded-2xl'
              : 'max-h-[88px] w-auto max-w-[92px] rounded-xl',
          )}
        />
      </div>
    );
  }

  const dim = size === 'lg' ? 'h-32 w-24 rounded-2xl' : 'h-[86px] w-[62px] rounded-xl';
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
  const cards = game.special_cards ?? [];
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [editingCard, setEditingCard] = useState<SpecialCard | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const invalidate = useInvalidate();

  if (!cards.length && !editable) return null;

  const filtered = cards.filter((c) => {
    if (!search.trim()) return true;
    const q = norm(search);
    return norm(`${c.name} ${c.badge ?? ''} ${c.short_effect} ${c.detail_example ?? ''}`).includes(q);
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

  async function handleMove(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= cards.length) return;
    const copy = [...cards];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    await saveCardsList(copy);
  }

  async function handleDelete(card: SpecialCard) {
    await saveCardsList(cards.filter((c) => c.id !== card.id));
    toast(`Carta «${card.name}» eliminada`);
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
          )}
        </div>
      )}

      {cards.length >= 4 && (
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            className="field h-9 pl-9 text-xs"
            placeholder="Filtrar carta especial por nombre o efecto..."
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
        /* Rejilla en 2 columnas para aprovechar el espacio y consultar de un vistazo */
        <div className="grid grid-cols-1 gap-2.5 min-[500px]:grid-cols-2">
          {filtered.map((card) => {
            const realIdx = cards.findIndex((x) => x.id === card.id);
            const isOpen = expandedIds.has(card.id);
            return (
              <div key={card.id} className="card flex flex-col justify-between p-3 transition-colors">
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
                    <SpecialCardThumbnail card={card} />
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

                    <p className="mt-1 text-xs leading-relaxed text-zinc-300">{card.short_effect}</p>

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

                      {editable && !search.trim() && (
                        <div className="flex items-center gap-0.5">
                          {cards.length > 1 && (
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
                    {card.detail_example}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editable && (isCreating || editingCard) && (
        <SpecialCardEditorDialog
          open
          initial={editingCard}
          defaultColor={game.color}
          onClose={() => {
            setIsCreating(false);
            setEditingCard(null);
          }}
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
  defaultColor,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: SpecialCard | null;
  defaultColor: string;
  onClose: () => void;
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
      const dataUrl = await processCardImageExactFit(file, 460);
      setImage(dataUrl);
      toast.success('Imagen de carta ajustada sin recortes ni márgenes vacíos');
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
      description="Arrastra una imagen sobre la carta, súbela desde tu galería, pega una URL o usa el diseño ilustrado."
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
          <SpecialCardThumbnail card={{ name: name || 'Carta', color, motif, image: image.trim() || null }} size="lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs font-bold text-zinc-200">Miniatura de la carta</p>
            <p className="text-[11px] leading-snug text-zinc-400">
              Pincha y arrastra tu imagen aquí o súbela: el recuadro se ajustará exactamente a tu foto sin recortarla ni
              dejar huecos.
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
              placeholder="Ej. Cambio de sentido, Bomba…"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="label text-xs">Etiqueta</label>
            <input
              className="field h-10 text-sm"
              placeholder="Acción"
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

        <div>
          <label className="label text-xs">Uso rápido (1 frase corta para ver de un vistazo)</label>
          <input
            className="field h-10 text-sm"
            maxLength={180}
            placeholder="Ej. Invierte el orden de turnos en la mesa."
            value={shortEffect}
            onChange={(e) => setShortEffect(e.target.value)}
            required
          />
        </div>

        <div>
          <label className="label text-xs">Ampliación o ejemplo al pulsar «Ver más» (opcional)</label>
          <textarea
            rows={3}
            className="textarea text-xs"
            maxLength={800}
            placeholder="Ej. A 2 jugadores equivale a un Bloqueo: vuelve a ser tu turno. Suma 20 puntos al final..."
            value={detailExample}
            onChange={(e) => setDetailExample(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy || !name.trim() || !shortEffect.trim()}>
            Guardar carta
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
