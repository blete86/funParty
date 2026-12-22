import {
  ArrowLeft,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  ImageIcon,
  Loader2,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Star,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { CloudSyncButton, GlobalQuickControls, useIsWideShell } from '../components/AppShell';
import { GameFormDialog } from '../components/GameFormDialog';
import { GameIcon } from '../components/GameIcon';
import { ResilientGameImg } from '../components/ResilientGameImg';
import { ImagesDialog } from '../components/ImagesDialog';
import { RulebookPdfDialog } from '../components/RulebookPdfDialog';
import { SpecialCardsSection } from '../components/SpecialCardsSection';
import { Dialog } from '../components/ui/Dialog';
import { keys, useGame, useInvalidate } from '../hooks/queries';
import { useAiAvailability, useAiRunning, useDeviceAiGeneration } from '../hooks/useAi';
import { api } from '../lib/api';
import { useDisplayPrefs } from '../lib/displayPrefs';
import type { Game } from '../lib/types';
import { alpha, cn, gameRule } from '../lib/utils';

export function GameRules({ game }: { game: Game }) {
  return (
    <div className="space-y-6">
      {game.objective && (
        <div
          className="rounded-2xl border px-4 py-3"
          style={{ borderColor: alpha(game.color, 0.38), background: alpha(game.color, 0.09) }}
        >
          <p className="text-[11px] font-bold tracking-[0.2em] uppercase" style={{ color: game.color }}>
            Objetivo
          </p>
          <p className="mt-1 text-[15px] text-zinc-100">{game.objective}</p>
        </div>
      )}
      {(
        [
          ['Preparación', game.setup],
          ['Cómo se juega, paso a paso', game.rules],
        ] as const
      ).map(
        ([title, steps]) =>
          steps.length > 0 && (
            <section key={title}>
              <h3 className="mb-3 text-lg font-bold text-zinc-50">{title}</h3>
              <ol className="space-y-3">
                {steps.map((s, i) => (
                  <li key={i} className="flex gap-3 text-sm leading-relaxed text-zinc-300">
                    <span
                      className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg font-mono text-[11px] font-bold"
                      style={{ background: alpha(game.color, 0.16), color: game.color }}
                    >
                      {i + 1}
                    </span>
                    <span>{s}</span>
                  </li>
                ))}
              </ol>
            </section>
          ),
      )}
      {game.scoring_notes.length > 0 && (
        <section>
          <h3 className="mb-3 text-lg font-bold text-zinc-50">Puntuación</h3>
          <ul className="space-y-2">
            {game.scoring_notes.map((s, i) => (
              <li key={i} className="flex gap-2 text-sm text-zinc-300">
                <Star className="mt-0.5 size-4 shrink-0" style={{ color: game.color }} />
                <span>{s}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-zinc-300">
            <span className="text-[11px] font-bold tracking-wider text-violet-400 uppercase">En Fun Party</span> ·{' '}
            {gameRule(game)}
          </p>
        </section>
      )}
      {game.rules_url && (
        <a
          href={game.rules_url}
          target="_blank"
          rel="noreferrer"
          className="flex h-11 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface text-sm font-medium text-zinc-200 hover:bg-surface-2"
        >
          <ExternalLink className="size-4" /> Reglamento / ficha externa
        </a>
      )}
    </div>
  );
}

export default function GameDetail() {
  const { id = '' } = useParams();
  const { data: game, isLoading, error } = useGame(id);
  const { layoutMode } = useDisplayPrefs();
  const isWide = layoutMode !== 'mobile';
  const isWideShell = useIsWideShell();

  const [editing, setEditing] = useState(false);
  const [managing, setManaging] = useState(false);
  const [viewer, setViewer] = useState<string | null>(null);
  const [similarOpen, setSimilarOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const invalidate = useInvalidate();
  const ai = useAiAvailability();
  const deviceAi = useDeviceAiGeneration();
  const [retrying, setRetrying] = useState(false);
  const generating = useAiRunning(id);
  const navigate = useNavigate();

  if (isLoading)
    return (
      <div className="mt-20 flex justify-center text-zinc-500">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  if (error || !game) return <p className="mt-10 text-center text-zinc-400">Juego no encontrado.</p>;

  async function toggleHidden() {
    if (!game) return;
    await api.games.update(game.id, { hidden: !game.hidden });
    await invalidate(keys.games, keys.game(game.id));
    toast.success(game.hidden ? `${game.name} vuelve a tus juegos` : `${game.name} oculto`);
    if (!game.hidden) navigate('/juegos');
  }

  return (
    <div className="-mx-4 -mt-4">
      <div
        className="px-4 pt-4 pb-5"
        style={{ background: `linear-gradient(180deg, ${alpha(game.color, 0.2)}, transparent)` }}
      >
        <div className="flex items-center justify-between gap-2">
          <Link
            to="/juegos"
            aria-label="Volver"
            className="inline-flex size-10 items-center justify-center rounded-xl border border-line-strong bg-surface/80 text-zinc-200 backdrop-blur hover:bg-surface-2"
          >
            <ArrowLeft className="size-4" />
          </Link>
          {!isWideShell ? <GlobalQuickControls compactLayout /> : <CloudSyncButton compact />}
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-4 sm:flex-nowrap">
          {/* Portada directa sin mini marco, adaptada a su proporción real y con límites máximos */}
          <button
            type="button"
            onClick={() => game.image_url && setViewer(game.image_url)}
            aria-label={`Ver portada de ${game.name}`}
            className="shrink-0 transition-transform active:scale-95"
          >
            <GameIcon game={game} adaptive />
          </button>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: game.color }}>
              {game.category}
            </p>
            <h1 className="mt-0.5 text-3xl font-extrabold tracking-tight text-zinc-50">{game.name}</h1>
            {game.manufacturer && <p className="text-sm text-zinc-400">{game.manufacturer}</p>}
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface/80 px-2.5 py-1 text-xs font-medium text-zinc-200">
                <Users className="size-3.5 text-violet-400" /> {game.min_players}–{game.max_players} jugadores
              </span>
              {game.duration_text && (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface/80 px-2.5 py-1 text-xs font-medium text-zinc-200">
                  <Clock className="size-3.5 text-violet-400" /> ~{game.duration_text}
                </span>
              )}
            </div>
          </div>
        </div>

        {game.ai_status === 'pending' && (
          <p className="mt-4 flex items-center gap-2 text-sm text-violet-400">
            <Loader2 className="size-4 animate-spin" /> La IA está preparando las normas y la puntuación…
          </p>
        )}
        {game.ai_status === 'error' && (
          <p className="mt-4 text-sm text-rose-400">La IA no pudo preparar la ficha: {game.ai_error}</p>
        )}
        {(game.ai_status === 'error' || game.ai_status === 'pending') && !ai.server && ai.device && !generating && (
          <button
            type="button"
            disabled={retrying}
            onClick={async () => {
              setRetrying(true);
              try {
                await deviceAi.fill(game);
              } finally {
                setRetrying(false);
              }
            }}
            className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/10 px-3 py-1.5 text-xs font-semibold text-violet-300 disabled:opacity-50"
          >
            <RotateCcw className="size-3.5" />{' '}
            {game.ai_status === 'pending' ? '¿Se ha quedado parado? Reintentar' : 'Reintentar con IA'}
          </button>
        )}
        {game.description && <p className="mt-4 text-[15px] leading-relaxed text-zinc-300">{game.description}</p>}
      </div>

      <div className="space-y-6 px-4">
        <div className="flex flex-wrap gap-2">
          <Link
            to={`/nueva?juego=${encodeURIComponent(game.id)}`}
            className="flex h-12 min-w-[160px] flex-1 items-center justify-center gap-2 rounded-2xl text-base font-bold text-white shadow-md transition-transform active:scale-[0.99]"
            style={{ background: game.color }}
          >
            <Play className="size-4 fill-current" /> Jugar
          </Link>
          <button
            type="button"
            aria-label="Reglamento oficial PDF"
            title="Ver, buscar o subir el reglamento oficial en PDF"
            onClick={() => setPdfOpen(true)}
            className="relative flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-line-strong bg-surface px-3.5 text-xs font-bold text-zinc-200 hover:bg-surface-2"
          >
            <FileText className="size-4 text-violet-400" />
            <span>PDF</span>
            {(Boolean(game.rules_pdf_url?.trim()) || Boolean(game.local_pdf_name)) && (
              <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-emerald-400 ring-2 ring-page" />
            )}
          </button>
          <button
            type="button"
            aria-label="Editar parámetros"
            onClick={() => setEditing(true)}
            className="flex size-12 items-center justify-center rounded-2xl border border-line-strong bg-surface text-zinc-200 hover:bg-surface-2"
          >
            <SlidersHorizontal className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Juegos similares"
            title="Juegos similares o alternativas"
            onClick={() => setSimilarOpen(true)}
            className="flex size-12 items-center justify-center rounded-2xl border border-line-strong bg-surface text-violet-400 hover:bg-surface-2"
          >
            <Sparkles className="size-4" />
          </button>
          <button
            type="button"
            aria-label={game.hidden ? 'Mostrar juego' : 'Ocultar juego'}
            onClick={toggleHidden}
            className="flex size-12 items-center justify-center rounded-2xl border border-line-strong bg-surface text-zinc-200 hover:bg-surface-2"
          >
            {game.hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
          </button>
        </div>

        <section>
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-base font-bold text-zinc-50">Imágenes</h2>
            <button
              type="button"
              onClick={() => setManaging(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-surface-2"
            >
              <ImageIcon className="size-3.5" /> Gestionar
            </button>
          </div>
          {game.images.length ? (
            <div className="no-scrollbar -mx-4 flex snap-x items-center gap-3 overflow-x-auto px-4 pb-1">
              {game.images.map((src, i) => (
                <button
                  key={`${i}-${src.slice(0, 60)}`}
                  type="button"
                  aria-label={`${game.name} imagen ${i + 1}`}
                  onClick={() => setViewer(src)}
                  className="shrink-0 snap-start transition-transform active:scale-95"
                >
                  {/* Imagen directa sin mini marco, redondeada y con borde acorde al estilo de la app */}
                  <ResilientGameImg
                    src={src}
                    alt={`${game.name} ${i + 1}`}
                    style={{ borderColor: alpha(game.color, 0.45) }}
                    className={cn(
                      'block w-auto rounded-2xl border-2 shadow-[0_8px_22px_-8px_rgba(0,0,0,0.45)]',
                      isWide ? 'h-48 max-w-[340px]' : 'h-40 max-w-[270px]',
                    )}
                  />
                </button>
              ))}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setManaging(true)}
              className="w-full rounded-2xl border border-dashed border-line-strong py-6 text-sm text-zinc-500 hover:bg-surface"
            >
              Sin imágenes todavía. Toca aquí para subir fotos o buscarlas en BoardGameGeek.
            </button>
          )}
        </section>

        <SpecialCardsSection game={game} editable />

        <GameRules game={game} />
      </div>

      <Dialog
        open={similarOpen}
        onClose={() => setSimilarOpen(false)}
        title={`Alternativas similares a ${game.name}`}
        description="Juegos o mecánicas parecidas para variar en la mesa."
      >
        <div className="space-y-2.5 pt-2">
          {(game.similar_games ?? []).length > 0 ? (
            game.similar_games.map((item) => (
              <div key={item.name} className="rounded-2xl border border-line bg-surface p-3">
                <p className="font-bold text-zinc-100">{item.name}</p>
                <p className="mt-1 text-xs text-zinc-400">{item.reason}</p>
              </div>
            ))
          ) : (
            <p className="text-sm text-zinc-400">
              Prueba con juegos de la misma categoría ({game.category || 'cartas/mesa'}) o pulsa «Completar con IA» al
              editar.
            </p>
          )}
        </div>
      </Dialog>

      <GameFormDialog open={editing} onClose={() => setEditing(false)} game={game} />
      <ImagesDialog open={managing} onClose={() => setManaging(false)} game={game} />
      <RulebookPdfDialog open={pdfOpen} onClose={() => setPdfOpen(false)} game={game} />

      {createPortal(
        <AnimatePresence>
          {viewer && (
            <motion.div
              className="fixed inset-0 z-[80] flex items-center justify-center bg-black/90 p-4"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setViewer(null)}
            >
              <button aria-label="Cerrar" className="absolute top-4 right-4 rounded-full bg-white/15 p-2.5 text-white">
                <X className="size-5" />
              </button>
              <ResilientGameImg
                src={viewer}
                loading="eager"
                className="max-h-[90dvh] max-w-[92vw] rounded-2xl border-2 border-white/20 object-contain shadow-2xl"
              />
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
