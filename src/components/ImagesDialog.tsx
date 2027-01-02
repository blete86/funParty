import { ArrowLeft, ArrowRight, Globe, ImagePlus, Link2, Loader2, Search, Star, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { keys, useInvalidate } from '../hooks/queries';
import { api } from '../lib/api';
import {
  extractBggId,
  extractImagesFromAnyWebUrl,
  fetchBggGallery,
  isDirectImageUrl,
  isWorkerOutdatedForBgg,
  searchOpenWebGameImages,
} from '../lib/bgg';
import { logDiag } from '../lib/diagnostics';
import type { Game } from '../lib/types';
import { cn, imageFileToDataUrl } from '../lib/utils';
import { ResilientGameImg } from './ResilientGameImg';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';

/**
 * Gestor universal de imágenes de un juego:
 * 1) Pinchar y arrastrar (Drag & Drop) una o varias imágenes (archivos locales o imágenes arrastradas desde otra pestaña web) + soporte de pegar desde portapapeles.
 * 2) Subir fotos desde el dispositivo (móvil/tablet/PC).
 * 3) Pegar URL directa de imagen (https://...) o buscar automáticamente en BoardGameGeek / tiendas / web.
 * 4) Reordenar con ◀ ▶, marcar portada principal con ★ y borrar con 🗑️.
 */
export function ImagesDialog({ game, open, onClose }: { game: Game; open: boolean; onClose: () => void }) {
  const defaultQuery = game.bgg_id
    ? `https://boardgamegeek.com/boardgame/${game.bgg_id}`
    : game.rules_url && /^https?:\/\//i.test(game.rules_url)
      ? game.rules_url
      : game.name;

  const [directUrl, setDirectUrl] = useState('');
  const [queryOrUrl, setQueryOrUrl] = useState(defaultQuery);
  const [resolvedBggId, setResolvedBggId] = useState<number | null>(game.bgg_id ?? null);
  const [candidates, setCandidates] = useState<string[]>([]);
  const [galleryPage, setGalleryPage] = useState(1);
  const [brokenSet, setBrokenSet] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draggedImgIdx, setDraggedImgIdx] = useState<number | null>(null);
  const [dropTargetImgIdx, setDropTargetImgIdx] = useState<number | '__END__' | null>(null);
  const touchDragIdxRef = useRef<number | null>(null);
  const touchDropTargetRef = useRef<number | '__END__' | null>(null);
  const dragDepthRef = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const invalidate = useInvalidate();

  useEffect(() => {
    if (open) {
      setDirectUrl('');
      setQueryOrUrl(
        game.bgg_id
          ? `https://boardgamegeek.com/boardgame/${game.bgg_id}`
          : game.rules_url && /^https?:\/\//i.test(game.rules_url)
            ? game.rules_url
            : game.name,
      );
      setResolvedBggId(game.bgg_id ?? null);
      setCandidates([]);
      setGalleryPage(1);
      setBrokenSet(new Set());
      setDragging(false);
      dragDepthRef.current = 0;
    }
  }, [open, game.id, game.bgg_id, game.rules_url, game.name]);

  async function save(images: string[], image_url: string | null, extra?: Partial<Game>) {
    await api.games.update(game.id, { images, image_url, ...(extra ?? {}) });
    await invalidate(keys.games, keys.game(game.id));
  }

  const add = async (src: string) => {
    const clean = src.trim();
    if (!clean) return;
    if (game.images.includes(clean)) return toast.message('Esa imagen ya está en la ficha');
    const nextImages = [...game.images, clean];
    await save(nextImages, game.image_url ?? clean);
    toast.success('Imagen añadida a la ficha');
  };

  async function moveImage(index: number, dir: -1 | 1) {
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= game.images.length) return;
    const next = [...game.images];
    [next[index], next[targetIdx]] = [next[targetIdx], next[index]];
    await save(next, game.image_url);
  }

  async function reorderImageByDrag(sourceIdx: number, targetIdx: number | '__END__') {
    setDraggedImgIdx(null);
    setDropTargetImgIdx(null);
    touchDragIdxRef.current = null;
    touchDropTargetRef.current = null;

    if (sourceIdx < 0 || sourceIdx >= game.images.length || sourceIdx === targetIdx) return;
    const movingSrc = game.images[sourceIdx];

    if (targetIdx === '__END__') {
      if (sourceIdx === game.images.length - 1) return;
      const next = [...game.images.filter((_, i) => i !== sourceIdx), movingSrc];
      await save(next, game.image_url);
      return;
    }

    if (targetIdx < 0 || targetIdx >= game.images.length) return;
    const without = game.images.filter((_, i) => i !== sourceIdx);
    const insertAt = sourceIdx === targetIdx - 1 ? targetIdx : sourceIdx < targetIdx ? targetIdx - 1 : targetIdx;
    without.splice(insertAt, 0, movingSrc);

    if (without.every((u, i) => u === game.images[i])) return;
    await save(without, game.image_url);
  }

  const imgTouchTimerRef = useRef<number | null>(null);
  const imgTouchOrigRef = useRef<{ x: number; y: number } | null>(null);

  function clearImgTouchTimer() {
    if (imgTouchTimerRef.current !== null) {
      window.clearTimeout(imgTouchTimerRef.current);
      imgTouchTimerRef.current = null;
    }
  }

  function handleTouchImgStart(e: React.TouchEvent, idx: number, canDrag: boolean) {
    if (!canDrag) return;
    const t = e.touches[0];
    if (!t) return;
    imgTouchOrigRef.current = { x: t.clientX, y: t.clientY };
    clearImgTouchTimer();
    imgTouchTimerRef.current = window.setTimeout(() => {
      touchDragIdxRef.current = idx;
      touchDropTargetRef.current = null;
      setDraggedImgIdx(idx);
      setDropTargetImgIdx(null);
    }, 260);
  }

  function handleTouchImgMove(e: React.TouchEvent) {
    const touch = e.touches[0];
    if (!touch) return;
    if (touchDragIdxRef.current === null) {
      const orig = imgTouchOrigRef.current;
      if (orig && (Math.abs(touch.clientX - orig.x) > 10 || Math.abs(touch.clientY - orig.y) > 10)) {
        clearImgTouchTimer();
      }
      return;
    }
    const activeIdx = touchDragIdxRef.current;
    const el = document.elementFromPoint(touch.clientX, touch.clientY);
    const host = el?.closest('[data-game-img-drop-idx]') as HTMLElement | null;
    const rawAttr = host?.dataset.gameImgDropIdx ?? null;
    const parsed: number | '__END__' | null =
      rawAttr === '__END__' ? '__END__' : rawAttr !== null ? Number(rawAttr) : null;
    const nextTarget = parsed !== null && parsed !== activeIdx ? parsed : null;
    if (touchDropTargetRef.current !== nextTarget) {
      touchDropTargetRef.current = nextTarget;
      setDropTargetImgIdx(nextTarget);
    }
  }

  function handleTouchImgEnd() {
    clearImgTouchTimer();
    imgTouchOrigRef.current = null;
    const activeIdx = touchDragIdxRef.current;
    const target = touchDropTargetRef.current;
    if (activeIdx !== null && target !== null && activeIdx !== target) {
      void reorderImageByDrag(activeIdx, target);
    } else if (activeIdx !== null) {
      touchDragIdxRef.current = null;
      touchDropTargetRef.current = null;
      setDraggedImgIdx(null);
      setDropTargetImgIdx(null);
    }
  }

  async function onFiles(files: FileList | File[] | null) {
    const list = files ? Array.from(files).filter((f) => f.type.startsWith('image/')) : [];
    if (!list.length) return;
    setBusy(true);
    try {
      const next = [...game.images];
      let addedCount = 0;
      for (const f of list) {
        const dataUrl = await imageFileToDataUrl(f);
        if (!next.includes(dataUrl)) {
          next.push(dataUrl);
          addedCount++;
        }
      }
      if (addedCount > 0) {
        await save(next, game.image_url ?? next[0] ?? null);
        toast.success(addedCount === 1 ? 'Foto guardada en la ficha' : `${addedCount} fotos guardadas en la ficha`);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragging(false);

    // 1) Archivos de imagen arrastrados desde el ordenador / explorador
    const droppedFiles = Array.from(e.dataTransfer.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (droppedFiles.length > 0) {
      await onFiles(droppedFiles);
      return;
    }

    // 2) Imagen arrastrada directamente desde otra pestaña del navegador (HTML <img src="..."> o URL)
    const htmlData = e.dataTransfer.getData('text/html') || '';
    const htmlImgMatch = htmlData.match(/<img[^>]+src=["']([^"']+)["']/i);
    const uriData =
      htmlImgMatch?.[1] ||
      e.dataTransfer.getData('text/uri-list')?.split(/\r?\n/)[0]?.trim() ||
      e.dataTransfer.getData('text/plain')?.trim() ||
      '';

    if (/^https?:\/\//i.test(uriData) || uriData.startsWith('data:image/')) {
      const decodedUrl = uriData.replace(/&amp;/g, '&');
      if (decodedUrl.startsWith('data:image/') || isDirectImageUrl(decodedUrl)) {
        await add(decodedUrl);
      } else {
        setQueryOrUrl(decodedUrl);
        await handleUniversalSearch(1, decodedUrl);
      }
      return;
    }

    toast.error('Arrastra uno o varios archivos de imagen (.jpg, .png, .webp) o una foto desde el navegador.');
  }

  async function handleAddDirectUrl(e: React.FormEvent) {
    e.preventDefault();
    const u = directUrl.trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u) && !u.startsWith('data:image/')) {
      return toast.error('El enlace debe empezar por https://');
    }
    // Si pegó una URL de ficha de BGG o tienda que no es imagen directa, extraemos sus imágenes automáticamente
    if (!u.startsWith('data:image/') && !isDirectImageUrl(u) && /boardgamegeek\.com|zacatrus\.es|amazon\./i.test(u)) {
      setDirectUrl('');
      setQueryOrUrl(u);
      await handleUniversalSearch(1, u);
      return;
    }
    await add(u);
    setDirectUrl('');
  }

  async function handleUniversalSearch(nextPage = 1, explicitRaw?: string) {
    const raw = (explicitRaw ?? queryOrUrl).trim() || game.name;
    logDiag('info', 'images', 'dialog-search', `Búsqueda manual en diálogo de imágenes de «${game.name}»: ${raw}`, {
      gameId: game.id,
      query: raw,
      nextPage,
    });
    setBusy(true);
    try {
      if (nextPage > 1 && resolvedBggId) {
        const more = await fetchBggGallery(resolvedBggId, nextPage);
        setGalleryPage(nextPage);
        if (more.length) {
          setCandidates((prev) => Array.from(new Set([...prev, ...more])));
          toast.success(`Cargadas ${more.length} imágenes más`);
        } else {
          toast.message('No hay más páginas en esta galería');
        }
        return;
      }

      if (isDirectImageUrl(raw)) {
        await add(raw);
        setQueryOrUrl('');
        return;
      }

      if (/^https?:\/\//i.test(raw)) {
        const maybeBgg = /boardgamegeek\.com|geekdo\.com/i.test(raw) ? extractBggId(raw) : null;
        if (maybeBgg) setResolvedBggId(maybeBgg);
        else setResolvedBggId(null);

        let extracted = await extractImagesFromAnyWebUrl(raw);
        if (!extracted.length) {
          extracted = await searchOpenWebGameImages(game.name);
          if (extracted.length) {
            toast.message(
              `La URL bloqueó el acceso directo, pero encontramos ${extracted.length} imágenes buscando «${game.name}».`,
            );
          }
        }

        if (!extracted.length) {
          toast.error('No se encontraron imágenes en esa dirección. Prueba escribiendo solo el nombre del juego.');
          return;
        }

        setCandidates(extracted);
        setGalleryPage(1);
        if (game.images.length === 0) {
          const initial = extracted.slice(0, 3);
          await save(initial, initial[0] ?? null, maybeBgg ? { bgg_id: maybeBgg } : undefined);
          toast.success(`Portada e imágenes importadas (${extracted.length} encontradas)`);
        } else {
          toast.success(`${extracted.length} imágenes encontradas. Toca las que quieras añadir.`);
        }
        return;
      }

      setResolvedBggId(null);
      const webImgs = await searchOpenWebGameImages(raw);
      if (!webImgs.length) {
        toast.error(`No se encontraron imágenes para «${raw}». Prueba pegando el enlace directo de una imagen.`);
        return;
      }
      setCandidates(webImgs);
      setGalleryPage(1);
      toast.success(`${webImgs.length} imágenes encontradas para «${raw}». Toca para añadir.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(src: string) {
    const images = game.images.filter((i) => i !== src);
    const nextCover = game.image_url === src ? images[0] ?? null : game.image_url;
    await save(images, nextCover);
    toast('Imagen eliminada');
  }

  const isInternalReorderDrag = (e: React.DragEvent) =>
    draggedImgIdx !== null || Array.from(e.dataTransfer?.types ?? []).includes('application/x-funparty-img-idx');

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Imágenes de ${game.name}`}
      description="★ = portada principal · Pincha y arrastra cualquier foto (o usa ◀ ▶) para cambiar su orden."
      className="max-w-md sm:max-w-xl"
    >
      <div
        className="space-y-3.5 pt-2"
        onDragEnter={(e) => {
          if (isInternalReorderDrag(e)) return;
          e.preventDefault();
          dragDepthRef.current += 1;
          setDragging(true);
        }}
        onDragOver={(e) => {
          if (isInternalReorderDrag(e)) return;
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={(e) => {
          if (isInternalReorderDrag(e)) return;
          e.preventDefault();
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setDragging(false);
        }}
        onDrop={(e) => {
          if (isInternalReorderDrag(e)) return;
          void handleDrop(e);
        }}
        onPaste={(e) => {
          const items = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
          if (items.length > 0) {
            e.preventDefault();
            void onFiles(items);
          }
        }}
      >
        {game.images.length > 0 && (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2.5">
              {game.images.map((src, idx) => {
                const isCover = game.image_url === src;
                const isBroken = brokenSet.has(src);
                const canDragImg = game.images.length > 1;
                const isBeingDragged = draggedImgIdx === idx;
                const isDropTarget = draggedImgIdx !== null && draggedImgIdx !== idx && dropTargetImgIdx === idx;

                return (
                  <div
                    key={`${idx}-${src.slice(0, 80)}`}
                    data-game-img-drop-idx={String(idx)}
                    draggable={canDragImg}
                    onDragStart={(e) => {
                      if (!canDragImg) return;
                      e.stopPropagation();
                      setDraggedImgIdx(idx);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('application/x-funparty-img-idx', String(idx));
                      e.dataTransfer.setData('text/plain', String(idx));
                    }}
                    onDragOver={(e) => {
                      if (!canDragImg || draggedImgIdx === null || draggedImgIdx === idx) return;
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = 'move';
                      if (dropTargetImgIdx !== idx) setDropTargetImgIdx(idx);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dropTargetImgIdx === idx) {
                        setDropTargetImgIdx(null);
                      }
                    }}
                    onDrop={(e) => {
                      if (!canDragImg || draggedImgIdx === null) return;
                      e.preventDefault();
                      e.stopPropagation();
                      void reorderImageByDrag(draggedImgIdx, idx);
                    }}
                    onDragEnd={() => {
                      setDraggedImgIdx(null);
                      setDropTargetImgIdx(null);
                    }}
                    onTouchStart={(e) => handleTouchImgStart(e, idx, canDragImg)}
                    onTouchMove={handleTouchImgMove}
                    onTouchEnd={handleTouchImgEnd}
                    onTouchCancel={handleTouchImgEnd}
                    className={cn(
                      'relative aspect-square overflow-hidden rounded-2xl border-2 bg-surface-2 transition-all select-none',
                      canDragImg && 'cursor-grab active:cursor-grabbing',
                      isBeingDragged && 'scale-95 border-dashed border-violet-400/60 opacity-45',
                      isDropTarget
                        ? 'scale-[1.03] border-violet-400 ring-2 ring-violet-400 shadow-[0_0_20px_-4px_var(--color-violet-500)]'
                        : isCover
                          ? 'border-violet-500'
                          : isBroken
                            ? 'border-rose-500/60'
                            : 'border-line',
                    )}
                  >
                    {isDropTarget && (
                      <div className="pointer-events-none absolute inset-x-1 top-8 z-20 rounded-md bg-violet-600/95 py-0.5 text-center text-[9px] font-extrabold text-white shadow">
                        Colocar aquí
                      </div>
                    )}

                    <span className="absolute top-1 left-1 z-10 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      #{idx + 1}
                    </span>

                    {isBroken ? (
                      <div className="flex h-full w-full flex-col items-center justify-center p-2 text-center text-[10px] text-rose-400">
                        Enlace roto
                      </div>
                    ) : (
                      <ResilientGameImg
                        src={src}
                        draggable={false}
                        onLoadSuccess={() => {
                          if (brokenSet.has(src)) {
                            setBrokenSet((prev) => {
                              const next = new Set(prev);
                              next.delete(src);
                              return next;
                            });
                          }
                        }}
                        onAllFailed={() => setBrokenSet((prev) => new Set(prev).add(src))}
                        className="h-full w-full object-contain p-1"
                      />
                    )}

                  <div className="absolute top-1 right-1 z-10 flex gap-1">
                    <button
                      type="button"
                      title="Usar como portada principal"
                      aria-label="Usar como portada"
                      onClick={() => void save(game.images, src)}
                      className="rounded-md bg-black/75 p-1 text-white hover:bg-black"
                    >
                      <Star className={cn('size-3.5', isCover && 'fill-amber-400 text-amber-400')} />
                    </button>
                    <button
                      type="button"
                      title="Eliminar imagen"
                      aria-label="Eliminar imagen"
                      onClick={() => void remove(src)}
                      className="rounded-md bg-black/75 p-1 text-rose-300 hover:bg-black"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>

                  {game.images.length > 1 && (
                    <div className="absolute inset-x-1 bottom-1 z-10 flex justify-between">
                      <button
                        type="button"
                        disabled={idx === 0}
                        title="Mover antes"
                        aria-label="Mover a la izquierda"
                        onClick={() => void moveImage(idx, -1)}
                        className="rounded-md bg-black/75 p-1 text-white hover:bg-black disabled:opacity-25"
                      >
                        <ArrowLeft className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === game.images.length - 1}
                        title="Mover después"
                        aria-label="Mover a la derecha"
                        onClick={() => void moveImage(idx, 1)}
                        className="rounded-md bg-black/75 p-1 text-white hover:bg-black disabled:opacity-25"
                      >
                        <ArrowRight className="size-3.5" />
                      </button>
                    </div>
                  )}
                  </div>
                );
              })}
            </div>

            {draggedImgIdx !== null && game.images.length > 1 && (
              <div
                data-game-img-drop-idx="__END__"
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'move';
                  if (dropTargetImgIdx !== '__END__') setDropTargetImgIdx('__END__');
                }}
                onDragLeave={() => {
                  if (dropTargetImgIdx === '__END__') setDropTargetImgIdx(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (draggedImgIdx !== null) void reorderImageByDrag(draggedImgIdx, '__END__');
                }}
                className={cn(
                  'flex h-9 items-center justify-center rounded-xl border-2 border-dashed text-xs font-bold transition-colors',
                  dropTargetImgIdx === '__END__'
                    ? 'border-violet-400 bg-violet-500/20 text-violet-100'
                    : 'border-line-strong bg-surface-2/40 text-zinc-400',
                )}
              >
                → Soltar aquí para enviar al final de la galería
              </div>
            )}
          </div>
        )}

        {/* 1. Zona de Pinchar y Arrastrar (Drag & Drop) + Subir desde dispositivo */}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => void onFiles(e.target.files)}
        />
        <div
          role="button"
          tabIndex={0}
          onClick={() => !busy && fileRef.current?.click()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), fileRef.current?.click())}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-4 text-center transition-all select-none',
            dragging
              ? 'scale-[1.01] border-violet-400 bg-violet-500/20 shadow-lg'
              : 'border-line-strong bg-surface-2/35 hover:border-violet-400/70 hover:bg-surface-2/60',
          )}
        >
          <div className="flex size-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-400">
            {busy ? <Loader2 className="size-5 animate-spin" /> : <Upload className="size-5" />}
          </div>
          <div>
            <p className="text-xs font-extrabold text-zinc-100">
              {dragging
                ? '¡Suelta la imagen aquí para añadirla!'
                : 'Pincha y arrastra una o varias imágenes aquí'}
            </p>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              También puedes tocar para subir desde tu dispositivo o pegar (Ctrl+V)
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            className="mt-0.5 pointer-events-none"
            disabled={busy}
          >
            <ImagePlus className="size-3.5" /> Subir desde dispositivo
          </Button>
        </div>

        {/* 2. Pegar enlace directo de imagen (URL) */}
        <form onSubmit={(e) => void handleAddDirectUrl(e)} className="flex gap-2">
          <input
            className="field h-10 flex-1 text-xs"
            placeholder="Pegar URL directa de imagen (https://...jpg / .png / .webp)"
            value={directUrl}
            onChange={(e) => setDirectUrl(e.target.value)}
          />
          <Button
            type="submit"
            variant="outline"
            className="h-10 shrink-0 px-3 text-xs"
            disabled={busy || !directUrl.trim()}
            title="Añadir imagen desde enlace URL"
          >
            <Link2 className="size-3.5" /> Añadir URL
          </Button>
        </form>

        {/* 3. Buscador e importador automático (BGG, tiendas o nombre del juego) */}
        <div className="space-y-2.5 rounded-2xl border border-line bg-surface-2/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-zinc-200">
              Buscar galería en BoardGameGeek, web de tienda o por nombre
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setQueryOrUrl(game.name);
                void handleUniversalSearch(1, game.name);
              }}
              className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-violet-400 hover:underline"
            >
              <Globe className="size-3" /> Buscar «{game.name}»
            </button>
          </div>

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void handleUniversalSearch(1);
            }}
          >
            <input
              className="field h-10 flex-1 text-xs"
              placeholder="Pega enlace de ficha (BGG, Zacatrus, Amazon...) o escribe el nombre"
              value={queryOrUrl}
              onChange={(e) => setQueryOrUrl(e.target.value)}
            />
            <Button type="submit" variant="secondary" className="h-10 shrink-0" disabled={busy}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />} Buscar
            </Button>
          </form>

          {isWorkerOutdatedForBgg() && (
            <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
              Tu Worker de Cloudflare aún tiene el código v1.1 y rechaza BGG. Pulsa{' '}
              <Link to="/ajustes?tab=nube" onClick={onClose} className="font-bold underline">
                Ajustes › Nube › Copiar código
              </Link>{' '}
              y pégalo en Cloudflare.
            </p>
          )}
          <p className="text-[11px] text-zinc-500">
            Si alguna fuente falla en tu red, revisa o exporta el diagnóstico en{' '}
            <Link to="/ajustes?tab=logs" onClick={onClose} className="font-semibold text-violet-400 underline">
              Ajustes › Logs
            </Link>
            .
          </p>

          {candidates.length > 0 && (
            <>
              <p className="text-[11px] text-zinc-400">
                Toca cualquier imagen encontrada para añadirla ({candidates.length} disponibles):
              </p>
              <div className="grid max-h-60 grid-cols-3 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-4">
                {candidates.map((cand) => {
                  const added = game.images.includes(cand);
                  return (
                    <button
                      key={cand}
                      type="button"
                      onClick={() => void add(cand)}
                      onError={(e) => {
                        (e.currentTarget as HTMLButtonElement).style.display = 'none';
                      }}
                      className={cn(
                        'relative aspect-square overflow-hidden rounded-xl border-2 bg-surface transition-transform active:scale-95',
                        added ? 'border-emerald-500 opacity-55' : 'border-line hover:border-violet-400',
                      )}
                      title={added ? 'Ya añadida' : 'Toca para añadir'}
                    >
                      <ResilientGameImg
                        src={cand}
                        onAllFailed={() => {
                          setCandidates((prev) => prev.filter((u) => u !== cand));
                        }}
                        className="h-full w-full object-cover"
                      />
                      {added && (
                        <span className="absolute right-1 bottom-1 rounded bg-emerald-600 px-1 text-[9px] font-bold text-white">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {resolvedBggId && (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => void handleUniversalSearch(galleryPage + 1)}
                  disabled={busy}
                >
                  Cargar más imágenes de BGG (pág. {galleryPage + 1})
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
