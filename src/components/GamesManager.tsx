import { ArrowUpDown, Eye, EyeOff, Loader2, Pencil, Plus, Search, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { keys, useGames, useInvalidate, useMatches } from '../hooks/queries';
import { useAiAvailability, useDeviceAiGeneration } from '../hooks/useAi';
import { AI_PROVIDERS } from '../lib/ai';
import { api } from '../lib/api';
import { searchBggGames, type BggSearchHit } from '../lib/bgg';
import type { Game } from '../lib/types';
import { cn, gameRule, norm } from '../lib/utils';
import { GameFormDialog } from './GameFormDialog';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';

function parseMinutes(dur?: string): number {
  const m = (dur || '').match(/(\d+)/);
  return m ? Number(m[1]) : 25;
}

function GameCover({ game }: { game: Game }) {
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  return (
    <div className="relative flex h-full w-full items-center justify-center text-6xl" style={{ background: `${game.color}33` }}>
      <span aria-hidden className={state === 'ok' ? 'opacity-0' : ''}>
        {game.emoji}
      </span>
      {game.image_url && state !== 'error' && (
        <img
          src={game.image_url}
          alt={game.name}
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={() => setState('ok')}
          onError={() => setState('error')}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${state === 'ok' ? 'opacity-100' : 'opacity-0'}`}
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
  const ai = useAiAvailability();
  const deviceAi = useDeviceAiGeneration();
  const invalidate = useInvalidate();
  const navigate = useNavigate();

  async function finalizeCreate(chosenTitle: string, hit?: BggSearchHit) {
    setBusy(true);
    try {
      const g = await api.games.create({
        name: chosenTitle,
        bgg_id: hit?.id ?? null,
        manufacturer: hit?.manufacturer ?? '',
        duration_text: hit?.durationText ?? '25 min',
        min_players: hit?.minPlayers ?? 2,
        max_players: hit?.maxPlayers ?? 8,
        image_url: hit?.thumbnail ?? null,
        images: hit?.thumbnail ? [hit.thumbnail] : [],
      });
      await invalidate(keys.games);
      void deviceAi.fill(g);
      toast.success(`Preparando ficha de ${chosenTitle} con IA…`);
      setCandidates(null);
      setName('');
      onClose();
      navigate(`/juegos/${g.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function startSearchAndAi() {
    const q = name.trim();
    if (!q || !ai.available) return;
    setBusy(true);
    try {
      const hits = await searchBggGames(q);
      if (hits.length > 1) {
        setCandidates(hits);
      } else {
        await finalizeCreate(hits[0]?.name || q, hits[0]);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Dialog
        open={open && !manual}
        onClose={() => {
          setCandidates(null);
          onClose();
        }}
        title={candidates ? 'Elige el juego exacto' : 'Añadir juego'}
        description={
          candidates
            ? 'Hemos encontrado varias coincidencias en BoardGameGeek. Elige cuál quieres completar:'
            : 'Escribe el nombre: buscaremos coincidencias y la IA completará normas, duración, similares e imágenes.'
        }
      >
        {candidates ? (
          <div className="space-y-2 pt-2">
            {candidates.map((hit) => (
              <button
                key={hit.id}
                type="button"
                disabled={busy}
                onClick={() => void finalizeCreate(hit.name, hit)}
                className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-2.5 text-left hover:bg-surface-2"
              >
                {hit.thumbnail ? (
                  <img src={hit.thumbnail} alt="" referrerPolicy="no-referrer" className="size-12 rounded-xl object-cover" />
                ) : (
                  <div className="flex size-12 items-center justify-center rounded-xl bg-surface-2 text-xl">🎲</div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{hit.name}</p>
                  <p className="truncate text-xs text-zinc-400">
                    {hit.year ? `${hit.year} · ` : ''}
                    {hit.manufacturer || 'BGG'} · {hit.minPlayers}–{hit.maxPlayers}j · {hit.durationText}
                  </p>
                </div>
              </button>
            ))}
            <Button variant="outline" className="w-full" onClick={() => void finalizeCreate(name.trim())}>
              Usar «{name.trim()}» tal cual
            </Button>
          </div>
        ) : (
          <form
            className="space-y-2.5 pt-2"
            onSubmit={(e) => {
              e.preventDefault();
              void startSearchAndAi();
            }}
          >
            <input
              className="field"
              placeholder="Ej. Strike, Exploding Minions, Coup…"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
            <Button type="submit" size="md" className="h-11 w-full" disabled={!name.trim() || busy || !ai.available}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} Buscar y crear con IA
            </Button>
            {!ai.available && (
              <p className="text-xs text-zinc-500">
                Añade tu clave de Gemini, Groq, NVIDIA, Claude o ChatGPT en{' '}
                <Link to="/ajustes?tab=ia" onClick={onClose} className="font-semibold text-violet-300 underline">
                  Ajustes › IA
                </Link>
                .
              </p>
            )}
            {ai.device && (
              <p className="text-xs text-zinc-500">
                Se usará {AI_PROVIDERS[ai.device.provider].label}
                {ai.activeConfigs.length > 1 ? ` (+${ai.activeConfigs.length - 1} en rotación)` : ''}.
              </p>
            )}
            <Button variant="outline" className="w-full" onClick={() => setManual(true)}>
              <Pencil className="size-4" /> Prefiero rellenarlo yo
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
  const [q, setQ] = useState('');
  const [durationFilter, setDurationFilter] = useState<'all' | 'short' | 'medium' | 'long'>('all');
  const [playersFilter, setPlayersFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'name' | 'played' | 'duration'>('name');
  const [showHidden, setShowHidden] = useState(false);
  const [adding, setAdding] = useState(false);
  const invalidate = useInvalidate();
  const navigate = useNavigate();

  const hiddenCount = games.filter((g) => g.hidden).length;

  const list = useMemo(() => {
    const t = norm(q);
    const playedCount = new Map<string, number>();
    for (const m of matches) playedCount.set(m.game_id, (playedCount.get(m.game_id) ?? 0) + 1);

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
      if (sortBy === 'played') return (playedCount.get(b.id) ?? 0) - (playedCount.get(a.id) ?? 0) || a.name.localeCompare(b.name, 'es');
      if (sortBy === 'duration') return parseMinutes(a.duration_text) - parseMinutes(b.duration_text) || a.name.localeCompare(b.name, 'es');
      return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    });
  }, [games, matches, q, durationFilter, playersFilter, sortBy, showHidden]);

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
          <input className="field pl-10" placeholder="Buscar juego, editorial o duración..." value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Button className="h-12 rounded-2xl" onClick={() => setAdding(true)}>
          <Plus className="size-4" /> Añadir
        </Button>
      </div>

      {/* Filtros y ordenación */}
      <div className="mt-2.5 grid grid-cols-3 gap-1.5">
        <select aria-label="Filtrar por duración" className="field h-9 text-xs" value={durationFilter} onChange={(e) => setDurationFilter(e.target.value as typeof durationFilter)}>
          <option value="all">Duración: todas</option>
          <option value="short">≤ 20 min</option>
          <option value="medium">25–45 min</option>
          <option value="long">+45 min</option>
        </select>
        <select aria-label="Filtrar por jugadores" className="field h-9 text-xs" value={playersFilter} onChange={(e) => setPlayersFilter(e.target.value)}>
          <option value="all">Jugadores: todos</option>
          {[2, 3, 4, 5, 6, 7, 8].map((n) => (
            <option key={n} value={String(n)}>
              {n} jugadores
            </option>
          ))}
        </select>
        <div className="relative">
          <select aria-label="Ordenar juegos" className="field h-9 text-xs" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
            <option value="name">Orden: A–Z</option>
            <option value="played">Más jugados</option>
            <option value="duration">Duración</option>
          </select>
          <ArrowUpDown className="pointer-events-none absolute top-1/2 right-2.5 size-3 -translate-y-1/2 text-zinc-500" />
        </div>
      </div>

      {(hiddenCount > 0 || showHidden) && (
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
        <div className="mt-10 flex justify-center text-zinc-500">
          <Loader2 className="size-5 animate-spin" />
        </div>
      ) : list.length === 0 ? (
        <p className="mt-8 text-center text-sm text-zinc-500">{showHidden ? 'No hay juegos ocultos.' : 'No hay juegos que coincidan.'}</p>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          {list.map((g) => (
            <div key={g.id} className="relative">
              <button
                onClick={() => navigate(`/juegos/${g.id}`)}
                className="card block w-full overflow-hidden text-left transition-transform active:scale-[0.99]"
              >
                <div className="aspect-[4/3] w-full overflow-hidden border-b-[3px]" style={{ borderBottomColor: g.color }}>
                  <GameCover game={g} />
                </div>
                <div className="p-2.5 pb-3">
                  <p className="truncate font-bold">{g.name}</p>
                  <p className="truncate text-xs text-zinc-500">
                    {g.duration_text ? `${g.duration_text} · ` : ''}
                    {g.min_players}–{g.max_players}j
                  </p>
                  <p className="mt-1.5 text-[11px] leading-snug text-zinc-400">
                    {g.ai_status === 'pending' ? 'Preparando la ficha con IA…' : g.ai_status === 'error' ? 'La IA no pudo preparar la ficha' : gameRule(g)}
                  </p>
                </div>
              </button>
              {g.hidden && (
                <button
                  onClick={() => unhide(g)}
                  className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-lg bg-black/70 px-2 py-1 text-xs text-white backdrop-blur"
                >
                  <Eye className="size-3.5" /> Mostrar
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <AddGameDialog open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
