import { ArrowLeft, ArrowRight, ImagePlus, Link2, Loader2, Search, Star, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { keys, useInvalidate } from '../hooks/queries';
import { api } from '../lib/api';
import { extractBggId, fetchBggDetails, fetchBggGallery, searchBggGames } from '../lib/bgg';
import type { Game } from '../lib/types';
import { cn, imageFileToDataUrl } from '../lib/utils';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';

export function ImagesDialog({ game, open, onClose }: { game: Game; open: boolean; onClose: () => void }) {
  const defaultBggInput = game.bgg_id
    ? `https://boardgamegeek.com/boardgame/${game.bgg_id}`
    : game.rules_url?.includes('boardgamegeek.com')
      ? game.rules_url
      : '';

  const [url, setUrl] = useState('');
  const [bgg, setBgg] = useState(defaultBggInput);
  const [resolvedBggId, setResolvedBggId] = useState<number | null>(game.bgg_id ?? null);
  const [bggCandidates, setBggCandidates] = useState<string[]>([]);
  const [galleryPage, setGalleryPage] = useState(1);
  const [brokenSet, setBrokenSet] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const invalidate = useInvalidate();

  useEffect(() => {
    if (open) {
      setBgg(
        game.bgg_id
          ? `https://boardgamegeek.com/boardgame/${game.bgg_id}`
          : game.rules_url?.includes('boardgamegeek.com')
            ? game.rules_url
            : '',
      );
      setResolvedBggId(game.bgg_id ?? null);
      setBggCandidates([]);
      setGalleryPage(1);
      setBrokenSet(new Set());
    }
  }, [open, game.id, game.bgg_id, game.rules_url]);

  async function save(images: string[], image_url: string | null, extra?: Partial<Game>) {
    await api.games.update(game.id, { images, image_url, ...(extra ?? {}) });
    await invalidate(keys.games, keys.game(game.id));
  }

  const add = async (src: string) => {
    if (game.images.includes(src)) return toast.message('Esa imagen ya está en la galería');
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
      toast.success('Foto añadida');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function addUrl() {
    const u = url.trim();
    if (!/^https?:\/\//i.test(u)) return toast.error('Pega un enlace que empiece por https://');
    // Si el usuario pegó una URL de página de BGG arriba por error, redirigirla al buscador de BGG
    if (/boardgamegeek\.com\/boardgame\//i.test(u)) {
      setBgg(u);
      setUrl('');
      await searchOnBgg(1, u);
      return;
    }
    await add(u);
    setUrl('');
  }

  async function searchOnBgg(nextPage = 1, explicitInput?: string) {
    const raw = (explicitInput ?? bgg).trim();
    setBusy(true);
    try {
      let id = extractBggId(raw) ?? (nextPage > 1 ? resolvedBggId : null) ?? (!raw ? game.bgg_id : null);

      // Si escribió el nombre del juego o dejó vacío el campo, buscamos por nombre en BGG
      if (!id) {
        const query = raw || game.name;
        const hits = await searchBggGames(query);
        if (!hits.length) {
          toast.error(`No se encontró «${query}» en BoardGameGeek.`);
          return;
        }
        id = hits[0].id;
        setBgg(`https://boardgamegeek.com/boardgame/${id}`);
      }

      setResolvedBggId(id);

      if (nextPage === 1) {
        const det = await fetchBggDetails(id);
        const imgs = det?.images ?? (await fetchBggGallery(id, 1));
        if (!imgs.length) {
          toast.error('No se pudieron extraer imágenes de ese enlace de BoardGameGeek.');
          return;
        }
        setBggCandidates(imgs);
        setGalleryPage(1);

        // Si el juego aún no tenía ninguna imagen válida, le ponemos la portada oficial automáticamente
        if (game.images.length === 0) {
          const initial = imgs.slice(0, 4);
          await save(initial, initial[0] ?? null, { bgg_id: id });
          toast.success(`Portada y ${initial.length} imágenes importadas de BoardGameGeek`);
        } else {
          if (game.bgg_id !== id) await api.games.update(game.id, { bgg_id: id });
          toast.success(`${imgs.length} imágenes encontradas en BGG. Toca las que quieras añadir.`);
        }
      } else {
        const more = await fetchBggGallery(id, nextPage);
        setGalleryPage(nextPage);
        if (more.length) {
          setBggCandidates((prev) => Array.from(new Set([...prev, ...more])));
          toast.success(`Cargadas ${more.length} imágenes adicionales`);
        } else {
          toast.message('No hay más páginas de imágenes para este juego');
        }
      }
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
      description="★ = portada principal · Usa ◀ ▶ para cambiar el orden en que aparecen en la ficha."
      className="max-w-md"
    >
      <div className="space-y-3 pt-2">
        {game.images.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            {game.images.map((src, idx) => {
              const isCover = game.image_url === src;
              const isBroken = brokenSet.has(src);
              return (
                <div
                  key={`${idx}-${src.slice(0, 80)}`}
                  className={cn(
                    'relative aspect-square overflow-hidden rounded-xl border-2 bg-surface-2',
                    isCover ? 'border-violet-500' : isBroken ? 'border-rose-500/60' : 'border-line',
                  )}
                >
                  <span className="absolute top-1 left-1 z-10 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-zinc-200">
                    #{idx + 1}
                  </span>

                  {isBroken ? (
                    <div className="flex h-full w-full flex-col items-center justify-center p-2 text-center text-[10px] text-rose-300">
                      Enlace roto
                    </div>
                  ) : (
                    <img
                      src={src}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={() => setBrokenSet((prev) => new Set(prev).add(src))}
                      className="h-full w-full object-contain p-1"
                    />
                  )}

                  {/* Controles superiores derecha: portada ★ y borrar 🗑️ */}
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

                  {/* Controles inferiores: mover orden ◀ ▶ */}
                  {game.images.length > 1 && (
                    <div className="absolute inset-x-1 bottom-1 z-10 flex justify-between">
                      <button
                        type="button"
                        disabled={idx === 0}
                        title="Mover antes"
                        aria-label="Mover a la izquierda"
                        onClick={() => void moveImage(idx, -1)}
                        className="rounded-md bg-black/75 p-1 text-zinc-100 hover:bg-black disabled:opacity-25"
                      >
                        <ArrowLeft className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === game.images.length - 1}
                        title="Mover después"
                        aria-label="Mover a la derecha"
                        onClick={() => void moveImage(idx, 1)}
                        className="rounded-md bg-black/75 p-1 text-zinc-100 hover:bg-black disabled:opacity-25"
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

        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void onFiles(e.target.files)} />
        <Button className="h-11 w-full" onClick={() => fileRef.current?.click()} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />} Subir foto desde dispositivo
        </Button>

        <div className="flex gap-2">
          <input
            className="field h-11 flex-1 text-sm"
            placeholder="Pegar enlace directo de imagen (https://...jpg)"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Button variant="outline" size="icon" aria-label="Añadir enlace" onClick={() => void addUrl()}>
            <Link2 className="size-4" />
          </Button>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-line bg-surface-2/30 p-3">
          <p className="text-xs font-semibold text-zinc-300">
            Buscar galería oficial en BoardGameGeek (pega la URL del juego o déjalo vacío para buscar «{game.name}»)
          </p>
          <div className="flex gap-2">
            <input
              className="field h-10 flex-1 text-xs"
              placeholder="https://boardgamegeek.com/boardgame/341164/exploding-minions"
              value={bgg}
              onChange={(e) => setBgg(e.target.value)}
            />
            <Button variant="secondary" className="h-10 shrink-0" onClick={() => void searchOnBgg(1)} disabled={busy}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />} Buscar
            </Button>
          </div>

          {bggCandidates.length > 0 && (
            <>
              <p className="text-[11px] text-zinc-400">
                Toca cualquier imagen de abajo para añadirla a la ficha ({bggCandidates.length} disponibles):
              </p>
              <div className="grid max-h-60 grid-cols-3 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-4">
                {bggCandidates.map((cand) => {
                  const added = game.images.includes(cand);
                  return (
                    <button
                      key={cand}
                      type="button"
                      onClick={() => void add(cand)}
                      className={cn(
                        'relative aspect-square overflow-hidden rounded-xl border-2 bg-black/40 transition-transform active:scale-95',
                        added ? 'border-emerald-500 opacity-55' : 'border-line hover:border-violet-400',
                      )}
                      title={added ? 'Ya añadida a la ficha' : 'Toca para añadir esta imagen'}
                    >
                      <img src={cand} alt="" referrerPolicy="no-referrer" className="h-full w-full object-contain p-0.5" />
                      {added && (
                        <span className="absolute right-1 bottom-1 rounded bg-emerald-600 px-1 text-[9px] font-bold text-white">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => void searchOnBgg(galleryPage + 1)}
                disabled={busy}
              >
                Cargar más imágenes de BGG (pág. {galleryPage + 1})
              </Button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
