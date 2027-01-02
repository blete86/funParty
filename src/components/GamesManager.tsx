import { ArrowLeft, ArrowUpDown, Check, Clock, Dices, Eye, EyeOff, Layers, Loader2, Pencil, Plus, Search, SlidersHorizontal, Sparkles, Users, X } from 'lucide-react';
import { useAppearance } from '../lib/themes';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { keys, useGames, useInvalidate, useMatches } from '../hooks/queries';
import { useAiAvailability, useDeviceAiGeneration } from '../hooks/useAi';
import { AI_PROVIDERS } from '../lib/ai';
import { api } from '../lib/api';
import { fetchBggDetails, isWorkerOutdatedForBgg, searchBggGames, searchOpenWebGameImages, type BggGameDetails, type BggSearchHit } from '../lib/bgg';
import { ResilientGameImg } from './ResilientGameImg';
import { useDisplayPrefs } from '../lib/displayPrefs';
import { useViewOnlyMode } from '../lib/editLock';
import type { Game } from '../lib/types';
import { alpha, cn, ensureVibrantGameColor, gameRule, norm } from '../lib/utils';
import { GameFormDialog } from './GameFormDialog';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';

function parseMinutes(dur?: string): number {
  const m = (dur || '').match(/(\d+)/);
  return m ? Number(m[1]) : 25;
}

/**
 * Portada de juego SIN recortar (`object-contain`) sobre un fondo ambiental desenfocado
 * teñido con el color de la ficha, para que cajas cuadradas, verticales y apaisadas se vean completas y elegantes.
 */
function GameCover({ game }: { game: Game }) {
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  return (
    <div className="flex w-full items-center justify-center px-3 pt-3.5 pb-1">
      {(!game.image_url || state !== 'ok') && (
        <div
          className={cn(
            'flex h-36 w-full items-center justify-center rounded-2xl border-2 text-5xl',
            state === 'ok' && 'hidden',
          )}
          style={{ background: alpha(ensureVibrantGameColor(game.color, game.name), 0.16), borderColor: alpha(ensureVibrantGameColor(game.color, game.name), 0.45) }}
          aria-hidden
        >
          {game.emoji}
        </div>
      )}
      {game.image_url && state !== 'error' && (
        <ResilientGameImg
          src={game.image_url}
          alt={game.name}
          onLoadSuccess={() => setState('ok')}
          onAllFailed={() => setState('error')}
          style={{ borderColor: alpha(ensureVibrantGameColor(game.color, game.name), 0.55) }}
          className={cn(
            'block h-auto max-h-44 w-auto max-w-full rounded-2xl border-2 shadow-[0_8px_22px_-8px_rgba(0,0,0,0.5)] transition-opacity duration-200',
            state === 'ok' ? 'opacity-100' : 'h-0 opacity-0',
          )}
        />
      )}
    </div>
  );
}

function AddGameDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [manual, setManual] = useState(false);
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<BggSearchHit[] | null>(null);
  const [preview, setPreview] = useState<BggGameDetails | null>(null);

  const ai = useAiAvailability();
  const deviceAi = useDeviceAiGeneration();
  const invalidate = useInvalidate();
  const navigate = useNavigate();

  function resetAll() {
    setCandidates(null);
    setPreview(null);
    setBusy(false);
  }

  async function inspectCandidate(hit: BggSearchHit) {
    setBusy(true);
    try {
      const det = await fetchBggDetails(hit.id, hit.name);
      const baseImgs = Array.from(
        new Set([
          ...(hit.thumbnail ? [hit.thumbnail] : []),
          ...(hit.images ?? []),
          ...(det?.images ?? []),
        ]),
      );
      const finalImgs = baseImgs.length > 0 ? baseImgs : await searchOpenWebGameImages(hit.name);
      setPreview({
        id: det?.id ?? hit.id,
        name: det?.name && !det.name.startsWith('Juego #') ? det.name : hit.name,
        year: det?.year ?? hit.year ?? null,
        description: det?.description || hit.description || '',
        manufacturer: det?.manufacturer || hit.manufacturer || '',
        minPlayers: det?.minPlayers ?? hit.minPlayers ?? 2,
        maxPlayers: det?.maxPlayers ?? hit.maxPlayers ?? 8,
        durationText: det?.durationText || hit.durationText || '25 min',
        imageUrl: det?.imageUrl ?? hit.thumbnail ?? finalImgs[0] ?? null,
        images: finalImgs,
      });
    } finally {
      setBusy(false);
    }
  }

  async function startSearch() {
    const q = name.trim();
    if (!q) return;
    setBusy(true);
    setPreview(null);
    try {
      const hits = await searchBggGames(q);
      if (hits.length === 1) {
        // Aunque salga 1 solo resultado, cargamos SIEMPRE su vista previa completa para que decidas si es ese antes de añadirlo
        setCandidates(hits);
        await inspectCandidate(hits[0]);
      } else if (hits.length > 1) {
        setCandidates(hits);
      } else {
        // Incluso si no aparece ficha previa, buscamos imágenes reales por nombre antes de mostrar la vista previa
        const fallbackImgs = await searchOpenWebGameImages(q);
        setCandidates([]);
        setPreview({
          id: 0,
          name: q,
          year: null,
          description: 'Al confirmar, la IA generará sus normas, preparación y puntuación en español.',
          manufacturer: '',
          minPlayers: 2,
          maxPlayers: 8,
          durationText: '25 min',
          imageUrl: fallbackImgs[0] ?? null,
          images: fallbackImgs,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function confirmAndAddGame(det: BggGameDetails) {
    setBusy(true);
    try {
      const realImages = det.images.length ? det.images : det.imageUrl ? [det.imageUrl] : [];
      const g = await api.games.create({
        name: det.name,
        bgg_id: det.id > 0 && det.id < 10_000_000 ? det.id : null,
        manufacturer: det.manufacturer,
        description: det.description,
        duration_text: det.durationText || '25 min',
        min_players: det.minPlayers || 2,
        max_players: det.maxPlayers || 8,
        image_url: det.imageUrl ?? realImages[0] ?? null,
        images: realImages,
        rules_url: det.id > 0 && det.id < 10_000_000 ? `https://boardgamegeek.com/boardgame/${det.id}` : '',
      });
      await invalidate(keys.games);
      if (ai.available) {
        void deviceAi.fill(g);
        toast.success(`Añadido «${det.name}» con sus imágenes · Completando normas con IA…`);
      } else {
        toast.success(`Añadido «${det.name}» a tus juegos`);
      }
      resetAll();
      setName('');
      onClose();
      navigate(`/juegos/${g.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Dialog
        open={open && !manual}
        onClose={() => {
          resetAll();
          onClose();
        }}
        title={preview ? 'Confirmar juego antes de añadir' : candidates ? 'Resultados encontrados' : 'Añadir juego'}
        description={
          preview
            ? 'Revisa la portada, imágenes y datos del juego para confirmar que es el que buscas:'
            : candidates
              ? 'Toca un resultado para ver su ficha completa e imágenes antes de añadirlo:'
              : 'Busca por nombre o pega su enlace de BoardGameGeek para previsualizarlo antes de añadirlo.'
        }
        className="max-w-md"
      >
        {preview ? (
          <div className="space-y-3 pt-2">
            <div className="rounded-2xl border border-line bg-surface p-3.5">
              <div className="flex gap-3.5">
                {preview.imageUrl ? (
                  <ResilientGameImg
                    src={preview.imageUrl}
                    alt={preview.name}
                    loading="eager"
                    className="h-28 w-24 shrink-0 rounded-xl border border-line object-contain"
                  />
                ) : (
                  <div className="flex h-28 w-24 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-4xl">
                    🎲
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-lg leading-tight font-extrabold text-zinc-50">{preview.name}</p>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    {preview.manufacturer || 'Editorial por completar'}
                    {preview.year ? ` · ${preview.year}` : ''}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-zinc-300">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-surface-2 px-2 py-0.5">
                      <Users className="size-3" /> {preview.minPlayers}–{preview.maxPlayers} jug.
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-surface-2 px-2 py-0.5">
                      <Clock className="size-3" /> ~{preview.durationText}
                    </span>
                  </div>
                </div>
              </div>

              {preview.description && (
                <p className="mt-3 line-clamp-4 text-xs leading-relaxed text-zinc-400">{preview.description}</p>
              )}

              {preview.images.length > 1 && (
                <div className="mt-3">
                  <p className="mb-1.5 text-[11px] font-semibold text-zinc-400">
                    Toca cualquier miniatura para elegirla como portada ({preview.images.length} imágenes):
                  </p>
                  <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
                    {preview.images.slice(0, 12).map((img) => {
                      const activeCover = preview.imageUrl === img;
                      return (
                        <button
                          key={img}
                          type="button"
                          onClick={() => setPreview({ ...preview, imageUrl: img })}
                          className={cn(
                            'shrink-0 overflow-hidden rounded-lg border-2 transition-transform active:scale-95',
                            activeCover ? 'border-violet-500 ring-1 ring-violet-400' : 'border-line opacity-80 hover:opacity-100',
                          )}
                          title="Usar esta imagen como portada"
                        >
                          <ResilientGameImg src={img} className="size-14 object-cover" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {isWorkerOutdatedForBgg() && (
                <p className="mt-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-snug text-amber-300">
                  Aviso: tu Worker en Cloudflare tiene el código antiguo v1.1 (bloquea llamadas directas a BGG).
                  Actualízalo en{' '}
                  <Link to="/ajustes?tab=nube" onClick={onClose} className="font-bold underline">
                    Ajustes › Nube › Copiar código
                  </Link>{' '}
                  para cargar toda la galería oficial de BGG al instante.
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setPreview(null);
                  if (!candidates || candidates.length <= 1) setCandidates(null);
                }}
              >
                <ArrowLeft className="size-4" /> {candidates && candidates.length > 1 ? 'Otros resultados' : 'Cambiar búsqueda'}
              </Button>
              <Button disabled={busy} onClick={() => void confirmAndAddGame(preview)}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Sí, añadir juego
              </Button>
            </div>
          </div>
        ) : candidates ? (
          <div className="space-y-2 pt-2">
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {candidates.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void inspectCandidate(hit)}
                  className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-2.5 text-left transition-colors hover:bg-surface-2"
                >
                  {hit.thumbnail ? (
                    <ResilientGameImg
                      src={hit.thumbnail}
                      className="size-14 shrink-0 rounded-xl border border-line object-cover"
                    />
                  ) : (
                    <div className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-2xl">
                      🎲
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-zinc-100">{hit.name}</p>
                    <p className="truncate text-xs text-zinc-400">
                      {hit.year ? `${hit.year} · ` : ''}
                      {hit.manufacturer || 'BoardGameGeek'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-500">
                      {hit.minPlayers ?? 2}–{hit.maxPlayers ?? 8} jug. · ~{hit.durationText ?? '25 min'}
                    </p>
                  </div>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button variant="outline" onClick={() => setCandidates(null)}>
                <ArrowLeft className="size-4" /> Volver a buscar
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  setPreview({
                    id: 0,
                    name: name.trim(),
                    year: null,
                    description: 'Se creará con este nombre exacto y la IA completará sus reglas en español.',
                    manufacturer: '',
                    minPlayers: 2,
                    maxPlayers: 8,
                    durationText: '25 min',
                    imageUrl: null,
                    images: [],
                  })
                }
              >
                Usar «{name.trim()}»
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-2.5 pt-2"
            onSubmit={(e) => {
              e.preventDefault();
              void startSearch();
            }}
          >
            <input
              className="field"
              placeholder="Ej. Strike, Exploding Minions o URL de BGG…"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
            <Button type="submit" size="md" className="h-11 w-full" disabled={!name.trim() || busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Buscar y previsualizar juego
            </Button>
            {ai.device ? (
              <p className="text-xs text-zinc-500">
                Tras confirmar el juego, {AI_PROVIDERS[ai.device.provider].label} redactará sus normas y puntuación en español.
              </p>
            ) : (
              <p className="text-xs text-zinc-500">
                Consejo: configura tu clave gratuita en{' '}
                <Link to="/ajustes?tab=ia" onClick={onClose} className="font-semibold text-violet-300 underline">
                  Ajustes › IA
                </Link>{' '}
                para que también redacte automáticamente el reglamento en español.
              </p>
            )}
            <Button variant="outline" className="w-full" onClick={() => setManual(true)}>
              <Pencil className="size-4" /> Rellenar todo manualmente
            </Button>
          </form>
        )}
      </Dialog>
      <GameFormDialog
        open={open && manual}
        initialName={name}
        onClose={() => {
          setManual(false);
          onClose();
        }}
      />
    </>
  );
}

export function GamesManager() {
  const { data: games = [], isLoading } = useGames();
  const { data: matches = [] } = useMatches();
  const { layoutMode } = useDisplayPrefs();
  const [viewOnly] = useViewOnlyMode();
  const { designSystem } = useAppearance();
  const isPrisma = designSystem === 'prisma';
  const isWide = layoutMode !== 'mobile';
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [q, setQ] = useState('');
  const [durationFilter, setDurationFilter] = useState<'all' | 'short' | 'medium' | 'long'>('all');
  const [playersFilter, setPlayersFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'name' | 'played' | 'duration'>('name');
  const [showHidden, setShowHidden] = useState(false);
  const [adding, setAdding] = useState(false);
  const invalidate = useInvalidate();
  const navigate = useNavigate();

  const hiddenCount = games.filter((g) => g.hidden).length;

  const playedCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of matches) map.set(m.game_id, (map.get(m.game_id) ?? 0) + 1);
    return map;
  }, [matches]);

  const list = useMemo(() => {
    const t = norm(q);
    const filtered = games
      .filter((g) => g.hidden === showHidden)
      .filter((g) => !t || norm(`${g.name} ${g.manufacturer} ${g.category} ${g.duration_text ?? ''}`).includes(t))
      .filter((g) => {
        const mins = parseMinutes(g.duration_text);
        if (durationFilter === 'short') return mins <= 20;
        if (durationFilter === 'medium') return mins > 20 && mins <= 45;
        if (durationFilter === 'long') return mins > 45;
        return true;
      })
      .filter((g) => {
        if (playersFilter === 'all') return true;
        const n = Number(playersFilter);
        return n >= g.min_players && n <= g.max_players;
      });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'played')
        return (playedCountMap.get(b.id) ?? 0) - (playedCountMap.get(a.id) ?? 0) || a.name.localeCompare(b.name, 'es');
      if (sortBy === 'duration')
        return parseMinutes(a.duration_text) - parseMinutes(b.duration_text) || a.name.localeCompare(b.name, 'es');
      return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    });
  }, [games, playedCountMap, q, durationFilter, playersFilter, sortBy, showHidden]);

  async function unhide(g: Game) {
    await api.games.update(g.id, { hidden: false });
    await invalidate(keys.games, keys.game(g.id));
    toast.success(`${g.name} vuelve a tus juegos`);
  }

  return (
    <div>
      <div className="flex gap-2">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-500" />
          <input
            className={cn('field pr-9 pl-10', isPrisma && 'rounded-full')}
            placeholder="Buscar juego, editorial o duración..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button
              type="button"
              aria-label="Limpiar búsqueda"
              onClick={() => setQ('')}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-zinc-400 hover:text-zinc-100"
            >
              <X className="size-4" />
            </button>
          )}
        </label>
        {isPrisma && (
          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-label="Desplegar filtros"
            onClick={() => setFiltersOpen((v) => !v)}
            className={cn(
              'flex size-12 shrink-0 items-center justify-center rounded-full border transition-colors',
              filtersOpen || durationFilter !== 'all' || playersFilter !== 'all' || sortBy !== 'name'
                ? 'border-violet-500 bg-violet-500/15 text-violet-300'
                : 'border-line bg-surface text-zinc-300 hover:bg-surface-2',
            )}
          >
            <SlidersHorizontal className="size-4" />
          </button>
        )}
        {!viewOnly && (
          <Button className={cn('h-12', isPrisma ? 'rounded-full px-5' : 'rounded-2xl')} onClick={() => setAdding(true)}>
            <Plus className="size-4" /> Añadir
          </Button>
        )}
      </div>

      {(!isPrisma || filtersOpen || durationFilter !== 'all' || playersFilter !== 'all' || sortBy !== 'name') && (
      <div className="mt-2.5 grid grid-cols-3 gap-1.5">
        <select
          aria-label="Filtrar por duración"
          className="field h-9 px-2.5 text-xs"
          value={durationFilter}
          onChange={(e) => setDurationFilter(e.target.value as typeof durationFilter)}
        >
          <option value="all">Duración: todas</option>
          <option value="short">≤ 20 min</option>
          <option value="medium">25–45 min</option>
          <option value="long">+45 min</option>
        </select>
        <select
          aria-label="Filtrar por jugadores"
          className="field h-9 px-2.5 text-xs"
          value={playersFilter}
          onChange={(e) => setPlayersFilter(e.target.value)}
        >
          <option value="all">Jugadores: todos</option>
          {[2, 3, 4, 5, 6, 7, 8].map((n) => (
            <option key={n} value={String(n)}>
              {n} jugadores
            </option>
          ))}
        </select>
        <div className="relative">
          <select
            aria-label="Ordenar juegos"
            className="field h-9 px-2.5 pr-7 text-xs"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          >
            <option value="name">Orden: A–Z</option>
            <option value="played">Más jugados</option>
            <option value="duration">Duración</option>
          </select>
          <ArrowUpDown className="pointer-events-none absolute top-1/2 right-2 size-3 -translate-y-1/2 text-zinc-500" />
        </div>
      </div>
      )}

      {!viewOnly && (hiddenCount > 0 || showHidden) && (
        <button
          onClick={() => setShowHidden((v) => !v)}
          className={cn(
            'mt-3 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium',
            showHidden ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-line-strong text-zinc-300',
          )}
        >
          {showHidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
          {showHidden ? 'Volver a mis juegos' : `Juegos ocultos (${hiddenCount})`}
        </button>
      )}

      {isLoading ? (
        <div className={cn('mt-4 grid gap-3', isWide ? 'grid-cols-3 lg:grid-cols-4' : 'grid-cols-2')}>
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="skeleton-reveal h-64 rounded-[26px]" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <p className="mt-8 text-center text-sm text-zinc-500">
          {showHidden ? 'No hay juegos ocultos.' : 'No hay juegos que coincidan.'}
        </p>
      ) : (
        <div className={cn('mt-4 grid gap-3', isWide ? 'grid-cols-3 lg:grid-cols-4' : 'grid-cols-2')}>
          {list.map((g) => {
            const plays = playedCountMap.get(g.id) ?? 0;
            return (
              <div key={g.id} className="group relative flex">
                <button
                  type="button"
                  onClick={() => navigate(`/juegos/${g.id}`)}
                  className="card flex w-full flex-col overflow-hidden text-left transition-all hover:border-line-strong hover:bg-surface-2/50 active:scale-[0.99]"
                >
                  {/* Portada adaptada a su proporción natural con bordes redondeados y borde acorde al tema */}
                  <div className="relative w-full shrink-0">
                    <GameCover game={g} />
                    {g.category && (
                      <span
                        className="absolute top-2 left-2 max-w-[82%] truncate rounded-lg px-2 py-0.5 text-[10px] font-bold tracking-wide text-white shadow-sm backdrop-blur-md"
                        style={{ background: alpha(ensureVibrantGameColor(g.color, g.name), 0.82) }}
                      >
                        {g.category}
                      </span>
                    )}
                    {plays > 0 && (
                      <span className="absolute right-2 bottom-2 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-200 backdrop-blur">
                        {plays} {plays === 1 ? 'partida' : 'partidas'}
                      </span>
                    )}
                  </div>

                  {/* Ficha inferior limpia y equilibrada */}
                  <div className="flex flex-1 flex-col justify-between p-3">
                    <div>
                      <p className="line-clamp-1 text-[15px] font-extrabold text-zinc-50">{g.name}</p>
                      {g.manufacturer && <p className="mt-0.5 truncate text-[11px] text-zinc-400">{g.manufacturer}</p>}
                    </div>

                    <div className="mt-2.5 space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-300">
                        <span className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5">
                          <Users className="size-3 text-zinc-400" /> {g.min_players}–{g.max_players}
                        </span>
                        {g.duration_text && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5">
                            <Clock className="size-3 text-zinc-400" /> {g.duration_text}
                          </span>
                        )}
                        {g.components_text?.trim() && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5">
                            {g.mode === 'dice_matrix' || /\bdados?\b/i.test(g.components_text) ? (
                              <Dices className="size-3 text-zinc-400" />
                            ) : (
                              <Layers className="size-3 text-zinc-400" />
                            )}{' '}
                            {g.components_text.trim()}
                          </span>
                        )}
                      </div>

                      <p className="line-clamp-2 text-[11px] leading-snug text-zinc-400">
                        {g.ai_status === 'pending' ? (
                          <span className="inline-flex items-center gap-1 text-violet-300">
                            <Sparkles className="size-3 animate-pulse" /> Preparando normas con IA…
                          </span>
                        ) : g.ai_status === 'error' ? (
                          <span className="text-rose-300">Toca para reintentar ficha IA</span>
                        ) : (
                          gameRule(g)
                        )}
                      </p>
                    </div>
                  </div>
                </button>

                {!viewOnly && g.hidden && (
                  <button
                    type="button"
                    onClick={() => void unhide(g)}
                    className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-lg bg-black/75 px-2 py-1 text-xs text-white backdrop-blur"
                  >
                    <Eye className="size-3.5" /> Mostrar
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      <AddGameDialog open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
