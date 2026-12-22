import { ArrowLeft, ArrowRight, Globe, ImagePlus, Loader2, Search, Star, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { keys, useInvalidate } from '../hooks/queries';
import { api } from '../lib/api';
import {
  extractBggId,
  isWorkerOutdatedForBgg,
  extractImagesFromAnyWebUrl,
  fetchBggGallery,
  isDirectImageUrl,
  searchOpenWebGameImages,
} from '../lib/bgg';
import type { Game } from '../lib/types';
import { cn, imageFileToDataUrl } from '../lib/utils';
import { Link } from 'react-router-dom';
import { logDiag } from '../lib/diagnostics';
import { ResilientGameImg } from './ResilientGameImg';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';

/**
 * Gestor universal de imágenes de un juego:
 * 1) Subir fotos desde el móvil/PC.
 * 2) Buscador e importador universal: acepta CUALQUIER URL (imagen directa .jpg/.png, enlace de BoardGameGeek,
 *    Zacatrus, Amazon, Devir, web del fabricante...) o un texto/nombre para buscar fotos automáticamente en BGG + Web.
 * 3) Reordenar con ◀ ▶, marcar portada principal con ★ y borrar con 🗑️.
 */
export function ImagesDialog({ game, open, onClose }: { game: Game; open: boolean; onClose: () => void }) {
  const defaultQuery = game.bgg_id
    ? `https://boardgamegeek.com/boardgame/${game.bgg_id}`
    : game.rules_url && /^https?:\/\//i.test(game.rules_url)
      ? game.rules_url
      : game.name;

  const [queryOrUrl, setQueryOrUrl] = useState(defaultQuery);
  const [resolvedBggId, setResolvedBggId] = useState<number | null>(game.bgg_id ?? null);
  const [candidates, setCandidates] = useState<string[]>([]);
  const [galleryPage, setGalleryPage] = useState(1);
  const [brokenSet, setBrokenSet] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const invalidate = useInvalidate();

  useEffect(() => {
    if (open) {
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
    }
  }, [open, game.id, game.bgg_id, game.rules_url, game.name]);

  async function save(images: string[], image_url: string | null, extra?: Partial<Game>) {
    await api.games.update(game.id, { images, image_url, ...(extra ?? {}) });
    await invalidate(keys.games, keys.game(game.id));
  }

  const add = async (src: string) => {
    if (game.images.includes(src)) return toast.message('Esa imagen ya está en la ficha');
    const nextImages = [...game.images, src];
    await save(nextImages, game.image_url ?? src);
    toast.success('Imagen añadida a la ficha');
  };

  async function moveImage(index: number, dir: -1 | 1) {
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= game.images.length) return;
    const next = [...game.images];
    [next[index], next[targetIdx]] = [next[targetIdx], next[index]];
    await save(next, game.image_url);
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      const next = [...game.images];
      for (const f of Array.from(files)) {
        const dataUrl = await imageFileToDataUrl(f);
        if (!next.includes(dataUrl)) next.push(dataUrl);
      }
      await save(next, game.image_url ?? next[0] ?? null);
      toast.success('Foto guardada en la ficha');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleUniversalSearch(nextPage = 1, explicitRaw?: string) {
    const raw = (explicitRaw ?? queryOrUrl).trim() || game.name;
    logDiag('info', 'images', 'dialog-search', `Búsqueda manual en diálogo de imágenes de «${game.name}»: ${raw}`, { gameId: game.id, query: raw, nextPage });
    setBusy(true);
    try {
      // Caso 1: Paginación adicional de BGG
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

      // Caso 2: Es una URL directa a un archivo de imagen (.jpg, .png, .webp...)
      if (isDirectImageUrl(raw)) {
        await add(raw);
        setQueryOrUrl('');
        return;
      }

      // Caso 3: Es una URL de página web (BoardGameGeek, Zacatrus, Amazon, Devir, editorial, blog...)
      if (/^https?:\/\//i.test(raw)) {
        const maybeBgg = /boardgamegeek\.com|geekdo\.com/i.test(raw) ? extractBggId(raw) : null;
        if (maybeBgg) setResolvedBggId(maybeBgg);
        else setResolvedBggId(null);

        let extracted = await extractImagesFromAnyWebUrl(raw);
        // Si la URL estaba bloqueada por anti-bot y no devolvió nada, buscamos automáticamente por el nombre del juego como respaldo!
        if (!extracted.length) {
          extracted = await searchOpenWebGameImages(game.name);
          if (extracted.length) {
            toast.message(`La URL bloqueó el acceso directo, pero encontramos ${extracted.length} imágenes buscando «${game.name}».`);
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

      // Caso 4: Es un nombre o texto libre -> Búsqueda combinada BGG + Wikipedia + Wikimedia Commons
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

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Imágenes de ${game.name}`}
      description="★ = portada principal · Usa ◀ ▶ para ordenar las fotos de la ficha."
      className="max-w-md"
    >
      <div className="space-y-3.5 pt-2">
        {game.images.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            {game.images.map((src, idx) => {
              const isCover = game.image_url === src;
              const isBroken = brokenSet.has(src);
              return (
                <div
                  key={`${idx}-${src.slice(0, 80)}`}
                  className={cn(
                    'relative aspect-square overflow-hidden rounded-2xl border-2 bg-surface-2',
                    isCover ? 'border-violet-500' : isBroken ? 'border-rose-500/60' : 'border-line',
                  )}
                >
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
                      onAllFailed={() => setBrokenSet((prev) => new Set(prev).add(src))}
                      className="h-full w-full object-cover"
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
        )}

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => void onFiles(e.target.files)}
        />
        <Button className="h-11 w-full" onClick={() => fileRef.current?.click()} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />} Subir foto desde el dispositivo
        </Button>

        {/* Buscador e importador unificado (URL de cualquier web, BGG, enlace .jpg/.png o nombre del juego) */}
        <div className="space-y-2.5 rounded-2xl border border-line bg-surface-2/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-zinc-200">
              Buscar imágenes por URL (BGG, tienda, enlace .jpg) o por nombre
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
              placeholder="Pega cualquier URL (BGG, Amazon, Zacatrus, .jpg...) o escribe el nombre"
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
