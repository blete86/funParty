import { ImagePlus, Link2, Loader2, Search, Star, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { keys, useInvalidate } from '../hooks/queries';
import { api } from '../lib/api';
import { extractBggId, fetchBggDetails, fetchBggGallery } from '../lib/bgg';
import type { Game } from '../lib/types';
import { cn, imageFileToDataUrl } from '../lib/utils';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';

export function ImagesDialog({ game, open, onClose }: { game: Game; open: boolean; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [bgg, setBgg] = useState(game.rules_url?.includes('boardgamegeek.com') ? game.rules_url : '');
  const [bggCandidates, setBggCandidates] = useState<string[]>([]);
  const [galleryPage, setGalleryPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const invalidate = useInvalidate();

  async function save(images: string[], image_url: string | null) {
    await api.games.update(game.id, { images, image_url });
    await invalidate(keys.games, keys.game(game.id));
  }

  const add = async (src: string) => {
    if (game.images.includes(src)) return;
    await save([...game.images, src], game.image_url ?? src);
  };

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) await add(await imageFileToDataUrl(f));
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
    await add(u);
    setUrl('');
  }

  async function importBgg(nextPage = 1) {
    const id = extractBggId(bgg.trim()) ?? game.bgg_id;
    if (!id) return toast.error('Pega un enlace válido de BoardGameGeek (ej. https://boardgamegeek.com/boardgame/341164/...)');
    setBusy(true);
    try {
      if (nextPage === 1) {
        const det = await fetchBggDetails(id);
        const imgs = det?.images ?? [];
        setBggCandidates(imgs);
        setGalleryPage(1);
        if (imgs.length) {
          const merged = Array.from(new Set([...game.images, ...imgs.slice(0, 4)]));
          await save(merged, game.image_url ?? merged[0] ?? null);
          toast.success(`Importadas ${Math.min(4, imgs.length)} imágenes de BGG`);
        } else {
          toast.message('No se encontraron imágenes directas (comprueba tu Worker en Ajustes › Nube)');
        }
      } else {
        const more = await fetchBggGallery(id, nextPage);
        setGalleryPage(nextPage);
        setBggCandidates((prev) => Array.from(new Set([...prev, ...more])));
        toast.success(more.length ? `Cargadas ${more.length} imágenes más` : 'No hay más imágenes en esta galería');
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(src: string) {
    const images = game.images.filter((i) => i !== src);
    await save(images, game.image_url === src ? images[0] ?? null : game.image_url);
  }

  return (
    <Dialog open={open} onClose={onClose} title={`Imágenes de ${game.name}`} description="La marcada con ★ es el icono del juego en toda la app.">
      <div className="space-y-3 pt-2">
        {game.images.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            {game.images.map((src) => (
              <div
                key={src.slice(0, 120) + src.length}
                className={cn('relative aspect-square overflow-hidden rounded-xl border-2', game.image_url === src ? 'border-violet-500' : 'border-transparent')}
              >
                <img src={src} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                <button
                  aria-label="Usar como icono"
                  onClick={() => save(game.images, src)}
                  className="absolute bottom-1 left-1 rounded-lg bg-black/70 p-1.5 text-white"
                >
                  <Star className={cn('size-3.5', game.image_url === src && 'fill-amber-400 text-amber-400')} />
                </button>
                <button
                  aria-label="Quitar imagen"
                  onClick={() => remove(src)}
                  className="absolute right-1 bottom-1 rounded-lg bg-black/70 p-1.5 text-rose-300"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} />
        <Button className="h-11 w-full" onClick={() => fileRef.current?.click()} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />} Subir foto
        </Button>
        <div className="flex gap-2">
          <input className="field h-11 flex-1" placeholder="Pegar enlace de imagen (https://...)" value={url} onChange={(e) => setUrl(e.target.value)} />
          <Button variant="outline" size="icon" aria-label="Añadir enlace" onClick={addUrl}>
            <Link2 className="size-4" />
          </Button>
        </div>

        <div className="space-y-2 rounded-2xl border border-line p-3">
          <p className="text-xs text-zinc-400">Importar y buscar más imágenes en BoardGameGeek</p>
          <div className="flex gap-2">
            <input
              className="field h-10 flex-1 text-sm"
              placeholder="https://boardgamegeek.com/boardgame/341164/..."
              value={bgg}
              onChange={(e) => setBgg(e.target.value)}
            />
            <Button variant="outline" className="h-10" onClick={() => void importBgg(1)} disabled={busy}>
              <Search className="size-3.5" /> Buscar
            </Button>
          </div>
          {bggCandidates.length > 0 && (
            <>
              <div className="grid grid-cols-4 gap-1.5 pt-1">
                {bggCandidates.map((cand) => {
                  const added = game.images.includes(cand);
                  return (
                    <button
                      key={cand}
                      type="button"
                      onClick={() => void add(cand)}
                      className={cn('relative aspect-square overflow-hidden rounded-lg border', added ? 'border-emerald-400 opacity-60' : 'border-line hover:border-violet-400')}
                      title={added ? 'Ya añadida' : 'Toca para añadir'}
                    >
                      <img src={cand} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                    </button>
                  );
                })}
              </div>
              <Button variant="secondary" size="sm" className="w-full" onClick={() => void importBgg(galleryPage + 1)} disabled={busy}>
                Buscar más imágenes (pág. {galleryPage + 1})
              </Button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
