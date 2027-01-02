import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  Dices,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Gamepad2,
  ImageIcon,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { GlobalQuickControls, useIsWideShell } from '../components/AppShell';
import { CustomGameSectionRenderer, GameFormDialog } from '../components/GameFormDialog';
import { GameIcon } from '../components/GameIcon';
import { ImagesDialog } from '../components/ImagesDialog';
import { ResilientGameImg } from '../components/ResilientGameImg';
import { RulebookPdfDialog } from '../components/RulebookPdfDialog';
import { SpecialCardsSection } from '../components/SpecialCardsSection';
import { useConfirm } from '../components/ui/Confirm';
import { Dialog } from '../components/ui/Dialog';
import { FormattedText } from '../components/ui/RichText';
import { keys, useGame, useInvalidate } from '../hooks/queries';
import { useAiAvailability, useAiRunning, useDeviceAiGeneration, type AiUpdateScope } from '../hooks/useAi';
import { api } from '../lib/api';
import { useDisplayPrefs } from '../lib/displayPrefs';
import { useViewOnlyMode } from '../lib/editLock';
import type { Game } from '../lib/types';
import { alpha, cn, ensureVibrantGameColor, gameRule, imageFileToDataUrl } from '../lib/utils';

export function GameRules({
  game,
  onAiScope,
  aiBusy,
}: {
  game: Game;
  onAiScope?: (scope: AiUpdateScope) => void;
  aiBusy?: boolean;
}) {
  const accent = ensureVibrantGameColor(game.color, game.name);
  const [showMoreSections, setShowMoreSections] = useState(false);
  useEffect(() => {
    setShowMoreSections(false);
  }, [game.id]);
  const extraSections = (game.custom_sections ?? []).filter(
    (s) => Boolean(s.title?.trim()) || (s.items?.length ?? 0) > 0,
  );

  return (
    <div className="space-y-6">
      {game.objective ? (
        <div
          className="rounded-2xl border px-4 py-3"
          style={{ borderColor: alpha(accent, 0.42), background: alpha(accent, 0.1) }}
        >
          <p className="text-[11px] font-bold tracking-[0.2em] uppercase" style={{ color: accent }}>
            Objetivo
          </p>
          <p className="mt-1 text-[15px] text-zinc-100"><FormattedText text={game.objective} /></p>
        </div>
      ) : (
        onAiScope && (
          <button
            type="button"
            disabled={aiBusy}
            onClick={() => onAiScope('overview')}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong py-3.5 text-xs font-semibold text-violet-400 hover:bg-surface disabled:opacity-50"
          >
            <Wand2 className="size-3.5" /> Rellenar objetivo y descripción con IA
          </button>
        )
      )}

      {(
        [
          ['Preparación', game.setup, 'rules'],
          ['Cómo se juega, paso a paso', game.rules, 'rules'],
        ] as const
      ).map(([title, steps, scope]) =>
        steps.length > 0 ? (
          <section key={title}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-lg font-bold text-zinc-50">{title}</h3>
              {onAiScope && (
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => onAiScope(scope)}
                  title={`Actualizar ${title} con IA`}
                  className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[11px] font-semibold text-zinc-400 hover:bg-surface-2 hover:text-violet-300 disabled:opacity-40"
                >
                  <Wand2 className="size-3 text-violet-400" /> IA
                </button>
              )}
            </div>
            <ol className="space-y-3">
              {steps.map((s, i) => (
                <li key={i} className="flex gap-3 text-sm leading-relaxed text-zinc-300">
                  <span
                    className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg font-mono text-[11px] font-bold"
                    style={{ background: alpha(accent, 0.18), color: accent }}
                  >
                    {i + 1}
                  </span>
                  <span><FormattedText text={s} /></span>
                </li>
              ))}
            </ol>
          </section>
        ) : (
          onAiScope && (
            <button
              key={title}
              type="button"
              disabled={aiBusy}
              onClick={() => onAiScope(scope)}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong py-4 text-xs font-semibold text-violet-400 hover:bg-surface disabled:opacity-50"
            >
              <Wand2 className="size-3.5" /> Generar «{title}» con IA
            </button>
          )
        ),
      )}

      {game.scoring_notes.length > 0 ? (
        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-lg font-bold text-zinc-50">Puntuación</h3>
            {onAiScope && (
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => onAiScope('scoring')}
                title="Actualizar sección Puntuación con IA"
                className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[11px] font-semibold text-zinc-400 hover:bg-surface-2 hover:text-violet-300 disabled:opacity-40"
              >
                <Wand2 className="size-3 text-violet-400" /> IA
              </button>
            )}
          </div>
          <ul className="space-y-2">
            {game.scoring_notes.map((s, i) => (
              <li key={i} className="flex gap-2 text-sm text-zinc-300">
                <Star className="mt-0.5 size-4 shrink-0" style={{ color: accent }} />
                <span><FormattedText text={s} /></span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        onAiScope && (
          <button
            type="button"
            disabled={aiBusy}
            onClick={() => onAiScope('scoring')}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong py-4 text-xs font-semibold text-violet-400 hover:bg-surface disabled:opacity-50"
          >
            <Wand2 className="size-3.5" /> Rellenar notas de Puntuación con IA
          </button>
        )
      )}

      {/* Resumen "En Fun Party" + botón desplegable "Ver más" con los apartados manuales adicionales */}
      <div className="space-y-3">
        <p className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-zinc-300">
          <span className="text-[11px] font-bold tracking-wider uppercase" style={{ color: accent }}>
            En Fun Party
          </span>{' '}
          · {gameRule(game)}
        </p>

        {extraSections.length > 0 && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setShowMoreSections((v) => !v)}
              aria-expanded={showMoreSections}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface/80 px-4 text-xs font-bold text-zinc-200 transition-colors hover:bg-surface-2"
            >
              {showMoreSections ? (
                <>
                  Ver menos <ChevronUp className="size-4" style={{ color: accent }} />
                </>
              ) : (
                <>
                  Ver más ({extraSections.length}{' '}
                  {extraSections.length === 1 ? 'apartado adicional' : 'apartados adicionales'}){' '}
                  <ChevronDown className="size-4" style={{ color: accent }} />
                </>
              )}
            </button>

            {showMoreSections && (
              <div className="space-y-5 pt-1">
                {extraSections.map((sec) => (
                  <CustomGameSectionRenderer key={sec.id} section={sec} fallbackColor={accent} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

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
  const [viewOnly] = useViewOnlyMode();
  const confirm = useConfirm();

  const [editing, setEditing] = useState(false);
  const [managing, setManaging] = useState(false);
  const [viewer, setViewer] = useState<string | null>(null);
  const [similarOpen, setSimilarOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [aiMenuOpen, setAiMenuOpen] = useState(false);
  const [droppingImages, setDroppingImages] = useState(false);

  const invalidate = useInvalidate();
  const ai = useAiAvailability();
  const deviceAi = useDeviceAiGeneration();
  const generating = useAiRunning(id);
  const navigate = useNavigate();

  if (isLoading)
    return (
      <div className="mt-20 flex justify-center text-zinc-500">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  if (error || !game) return <p className="mt-10 text-center text-zinc-400">Juego no encontrado.</p>;

  const accent = ensureVibrantGameColor(game.color, game.name);

  async function handleRemoveGame() {
    if (!game || viewOnly) return;
    const ok = await confirm({
      title: `¿Eliminar «${game.name}»?`,
      description: 'Se borrará de tu ludoteca (las partidas ya jugadas se conservan y puedes recuperarlo desde Ajustes › Deshacer cambios).',
      confirmLabel: 'Eliminar juego',
      danger: true,
    });
    if (!ok) return;
    await api.games.remove(game.id);
    await invalidate(keys.games);
    toast.success(`«${game.name}» eliminado`);
    navigate('/juegos');
  }

  async function toggleHidden() {
    if (!game) return;
    await api.games.update(game.id, { hidden: !game.hidden });
    await invalidate(keys.games, keys.game(game.id));
    toast.success(game.hidden ? `${game.name} vuelve a tus juegos` : `${game.name} oculto`);
    if (!game.hidden) navigate('/juegos');
  }

  async function handleDirectSectionDrop(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    setDroppingImages(false);
    if (!game) return;

    const files = Array.from(e.dataTransfer.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (files.length > 0) {
      const next = [...game.images];
      for (const f of files) {
        const dataUrl = await imageFileToDataUrl(f);
        if (!next.includes(dataUrl)) next.push(dataUrl);
      }
      await api.games.update(game.id, { images: next, image_url: game.image_url ?? next[0] ?? null });
      await invalidate(keys.games, keys.game(game.id));
      toast.success(files.length === 1 ? 'Imagen añadida a la ficha' : `${files.length} imágenes añadidas a la ficha`);
      return;
    }

    const htmlData = e.dataTransfer.getData('text/html') || '';
    const htmlImg = htmlData.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1];
    const uri = (htmlImg || e.dataTransfer.getData('text/uri-list')?.split(/\r?\n/)[0] || e.dataTransfer.getData('text/plain') || '').trim();
    if (/^https?:\/\//i.test(uri) || uri.startsWith('data:image/')) {
      const clean = uri.replace(/&amp;/g, '&');
      if (!game.images.includes(clean)) {
        const next = [...game.images, clean];
        await api.games.update(game.id, { images: next, image_url: game.image_url ?? clean });
        await invalidate(keys.games, keys.game(game.id));
        toast.success('Imagen añadida a la ficha');
      }
    }
  }

  function triggerAiScope(scope: AiUpdateScope) {
    if (!game) return;
    setAiMenuOpen(false);
    if (scope !== 'images' && !ai.available) {
      toast.error('Configura primero una clave gratuita (Gemini, Groq o NVIDIA) en Ajustes › IA.');
      navigate('/ajustes?tab=ia');
      return;
    }
    void deviceAi.updateWithScope(game, scope);
  }

  const missingSummary: string[] = [];
  if (!game.image_url || !game.images.length) missingSummary.push('Portada e imágenes');
  if (!game.rules_pdf_url && !game.local_pdf_name) missingSummary.push('PDF oficial');
  if (!game.description || !game.objective) missingSummary.push('Descripción/Objetivo');
  if (!game.setup.length || !game.rules.length) missingSummary.push('Preparación/Reglas');
  if (!game.scoring_notes.length) missingSummary.push('Puntuación');
  if (!(game.special_cards?.length ?? 0)) missingSummary.push('Cartas especiales');
  if (!(game.similar_games?.length ?? 0)) missingSummary.push('Juegos similares');

  return (
    <div className="-mx-4 -mt-4">
      <div
        className="px-4 pt-4 pb-5"
        style={{ background: `linear-gradient(180deg, ${alpha(accent, 0.22)}, transparent)` }}
      >
        <div className="flex items-center justify-between gap-2">
          <Link
            to="/juegos"
            aria-label="Volver"
            className="inline-flex size-10 items-center justify-center rounded-xl border border-line-strong bg-surface/80 text-zinc-200 backdrop-blur hover:bg-surface-2"
          >
            <ArrowLeft className="size-4" />
          </Link>
          {!isWideShell && <GlobalQuickControls compactLayout />}
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-4 sm:flex-nowrap">
          <button
            type="button"
            onClick={() => (game.image_url ? setViewer(game.image_url) : !viewOnly && setManaging(true))}
            aria-label={`Portada de ${game.name}`}
            title={game.image_url ? 'Ver portada en grande' : 'Toca para añadir o buscar portada'}
            className="shrink-0 transition-transform active:scale-95"
          >
            <GameIcon game={{ ...game, color: accent }} adaptive />
          </button>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: accent }}>
              {game.category || 'Juego de mesa'}
            </p>
            <h1 className="mt-0.5 text-3xl font-extrabold tracking-tight text-zinc-50">{game.name}</h1>
            {game.manufacturer && <p className="text-sm text-zinc-400">{game.manufacturer}</p>}
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface/80 px-2.5 py-1 text-xs font-medium text-zinc-200">
                <Users className="size-3.5" style={{ color: accent }} /> {game.min_players}–{game.max_players} jugadores
              </span>
              {game.duration_text && (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface/80 px-2.5 py-1 text-xs font-medium text-zinc-200">
                  <Clock className="size-3.5" style={{ color: accent }} /> ~{game.duration_text}
                </span>
              )}
              {game.components_text?.trim() && (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface/80 px-2.5 py-1 text-xs font-medium text-zinc-200">
                  {game.mode === 'dice_matrix' || /dados?/i.test(game.components_text) ? (
                    <Dices className="size-3.5" style={{ color: accent }} />
                  ) : (
                    <Layers className="size-3.5" style={{ color: accent }} />
                  )}
                  {game.components_text.trim()}
                </span>
              )}
            </div>
          </div>
        </div>

        {generating && (
          <p className="mt-4 flex items-center gap-2 text-sm text-violet-400">
            <Loader2 className="size-4 animate-spin" /> Actualizando ficha e imágenes automáticamente…
          </p>
        )}
        {!generating && game.ai_status === 'error' && (
          <p className="mt-4 text-sm text-rose-400">Aviso IA: {game.ai_error}</p>
        )}
        {!viewOnly && !generating && (game.ai_status === 'error' || game.ai_status === 'pending') && ai.available && (
          <button
            type="button"
            onClick={() => triggerAiScope('missing')}
            className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/10 px-3 py-1.5 text-xs font-semibold text-violet-300"
          >
            <RotateCcw className="size-3.5" /> Reintentar actualización con IA
          </button>
        )}
        {game.description && <p className="mt-4 text-[15px] leading-relaxed text-zinc-300"><FormattedText text={game.description} /></p>}
      </div>

      <div className="space-y-6 px-4">
        <div className="flex flex-wrap gap-2">
          {(() => {
            const arcadeMap: Record<string, string> = {
              cubilete: 'poker_dice',
              flip7: 'flip7',
              skyjo: 'skyjo',
            };
            const arcadeId = arcadeMap[game.id];
            return (
              <>
                <Link
                  to={`/nueva?juego=${encodeURIComponent(game.id)}`}
                  className="flex h-12 min-w-[135px] flex-1 items-center justify-center gap-2 rounded-2xl text-base font-bold text-white shadow-md transition-transform active:scale-[0.99]"
                  style={{ background: accent }}
                >
                  <Play className="size-4 fill-current" /> {arcadeId ? 'Marcador' : 'Jugar'}
                </Link>
                {arcadeId && (
                  <Link
                    to={`/jugar?juego=${arcadeId}`}
                    className="flex h-12 min-w-[150px] flex-1 items-center justify-center gap-2 rounded-2xl border border-amber-400/50 bg-amber-500/20 px-3 text-sm font-extrabold text-amber-200 shadow-md transition-transform hover:bg-amber-500/30 active:scale-[0.99]"
                  >
                    <Gamepad2 className="size-4 text-amber-300" /> Jugar en Salón / CPU
                  </Link>
                )}
              </>
            );
          })()}

          {!viewOnly && (
            <button
              type="button"
              disabled={generating}
              aria-label="Actualizar o completar campos con IA"
            title="Completar datos faltantes, imágenes o secciones concretas con IA"
            onClick={() => setAiMenuOpen(true)}
            className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-violet-500/45 bg-violet-500/15 px-3 text-xs font-bold text-violet-300 hover:bg-violet-500/25 disabled:opacity-50"
          >
            {generating ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />}
            <span>IA</span>
            </button>
          )}

          {(() => {
            const localCount = game.local_pdf_names?.length || (game.local_pdf_name ? 1 : 0);
            const urlCount =
              game.rules_pdfs?.length || (game.rules_pdf_url?.trim() ? 1 : 0);
            const pdfTotal = localCount + urlCount;
            return (
              <button
                type="button"
                aria-label="Reglamentos PDF"
                title="Ver, buscar o subir uno o varios reglamentos en PDF"
                onClick={() => setPdfOpen(true)}
                className="relative flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-line-strong bg-surface px-3 text-xs font-bold text-zinc-200 hover:bg-surface-2"
              >
                <FileText className="size-4 text-violet-400" />
                <span>{pdfTotal > 1 ? `PDF (${pdfTotal})` : 'PDF'}</span>
                {pdfTotal > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-emerald-400 ring-2 ring-page" />
                )}
              </button>
            );
          })()}

          {!viewOnly && (
            <button
              type="button"
              aria-label="Editar parámetros"
              onClick={() => setEditing(true)}
              className="flex size-12 items-center justify-center rounded-2xl border border-line-strong bg-surface text-zinc-200 hover:bg-surface-2"
            >
              <SlidersHorizontal className="size-4" />
            </button>
          )}

          <button
            type="button"
            aria-label="Juegos similares"
            title="Juegos similares o alternativas"
            onClick={() => setSimilarOpen(true)}
            className="flex size-12 items-center justify-center rounded-2xl border border-line-strong bg-surface text-violet-400 hover:bg-surface-2"
          >
            <Sparkles className="size-4" />
          </button>

          {!viewOnly && (
            <>
              <button
                type="button"
                aria-label={game.hidden ? 'Mostrar juego' : 'Ocultar juego'}
                title={game.hidden ? 'Mostrar juego' : 'Ocultar juego sin borrarlo'}
                onClick={toggleHidden}
                className="flex size-12 items-center justify-center rounded-2xl border border-line-strong bg-surface text-zinc-200 hover:bg-surface-2"
              >
                {game.hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
              </button>
              <button
                type="button"
                aria-label="Eliminar juego"
                title="Eliminar juego del catálogo"
                onClick={() => void handleRemoveGame()}
                className="flex size-12 items-center justify-center rounded-2xl border border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="size-4" />
              </button>
            </>
          )}
        </div>

        <section
          onDragOver={(e) => {
            if (viewOnly) return;
            e.preventDefault();
            if (!droppingImages) setDroppingImages(true);
          }}
          onDragLeave={() => setDroppingImages(false)}
          onDrop={(e) => {
            if (!viewOnly) void handleDirectSectionDrop(e);
          }}
          className={cn(
            'rounded-2xl transition-colors',
            droppingImages && 'ring-2 ring-violet-400 bg-violet-500/10 p-2 -mx-2',
          )}
        >
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-zinc-50">Imágenes</h2>
            {!viewOnly && (
            <div className="flex items-center gap-1.5">
              {(!game.image_url || game.images.length === 0) && (
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => triggerAiScope('images')}
                  className="inline-flex items-center gap-1 rounded-xl border border-violet-500/40 bg-violet-500/15 px-2.5 py-1.5 text-xs font-bold text-violet-300 hover:bg-violet-500/25 disabled:opacity-50"
                >
                  <Wand2 className="size-3.5" /> Auto-buscar portada e imágenes
                </button>
              )}
              <button
                type="button"
                onClick={() => setManaging(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-surface-2"
              >
                <ImageIcon className="size-3.5" /> Gestionar
              </button>
            </div>
            )}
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
                  <ResilientGameImg
                    src={src}
                    alt={`${game.name} ${i + 1}`}
                    style={{ borderColor: alpha(accent, 0.48) }}
                    className={cn(
                      'block w-auto rounded-2xl border-2 shadow-[0_8px_22px_-8px_rgba(0,0,0,0.45)]',
                      isWide ? 'h-48 max-w-[340px]' : 'h-40 max-w-[270px]',
                    )}
                  />
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong p-5 text-center">
              <p className="text-xs text-zinc-400">
                {viewOnly
                  ? 'Esta ficha no tiene imágenes guardadas.'
                  : 'Esta ficha aún no tiene portada ni imágenes. Arrastra una foto aquí, súbela o búscala automáticamente.'}
              </p>
              {!viewOnly && (
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => triggerAiScope('images')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  {generating ? <Loader2 className="size-3.5 animate-spin" /> : <Wand2 className="size-3.5" />}
                  Buscar portada e imágenes automáticamente
                </button>
                <button
                  type="button"
                  onClick={() => setManaging(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-semibold text-zinc-200 hover:bg-surface-2"
                >
                  <ImageIcon className="size-3.5" /> Subir o pegar URL
                </button>
              </div>
              )}
            </div>
          )}
        </section>

        <SpecialCardsSection game={{ ...game, color: accent }} editable={!viewOnly} />

        <GameRules game={{ ...game, color: accent }} onAiScope={viewOnly ? undefined : triggerAiScope} aiBusy={generating} />
      </div>

      {/* Modal para actualizar campos sueltos o rellenar lo que falte con IA */}
      <Dialog
        open={aiMenuOpen}
        onClose={() => setAiMenuOpen(false)}
        title={`Actualizar «${game.name}» con IA`}
        description="Elige si quieres rellenar solo los apartados vacíos o regenerar un bloque concreto de la ficha."
        className="max-w-md"
      >
        <div className="space-y-2 pt-2">
          <button
            type="button"
            onClick={() => triggerAiScope('missing')}
            className="flex w-full items-start gap-3 rounded-2xl border-2 border-violet-500/50 bg-violet-500/15 p-3 text-left transition-colors hover:bg-violet-500/25"
          >
            <Wand2 className="mt-0.5 size-5 shrink-0 text-violet-300" />
            <div>
              <p className="text-sm font-extrabold text-zinc-50">Completar solo campos vacíos / sin datos</p>
              <p className="mt-0.5 text-xs text-zinc-300">
                {missingSummary.length > 0
                  ? `Falta por completar: ${missingSummary.join(', ')}. Respeta todo lo demás.`
                  : 'Revisa y completa portada, PDF o cualquier dato pendiente sin borrar tus textos actuales.'}
              </p>
            </div>
          </button>

          <div className="grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-2">
            {(
              [
                ['images', '🖼️ Portada, imágenes y PDF', 'Busca fotos de caja/piezas y manual PDF'],
                ['special_cards', '🃏 Cartas especiales', 'Genera las cartas de acción y sus efectos'],
                ['overview', '📝 Descripción y datos', 'Editorial, jugadores, duración y objetivo'],
                ['rules', '📖 Preparación y Reglas', 'Pasos concisos de mesa y cómo se juega'],
                ['scoring', '🏆 Puntuación y modo', 'Notas de puntos y configuración de fin'],
                ['similar', '✨ Juegos similares', '3 alternativas parecidas recomendadas'],
              ] as const
            ).map(([scope, title, desc]) => (
              <button
                key={scope}
                type="button"
                onClick={() => triggerAiScope(scope)}
                className="flex flex-col items-start rounded-xl border border-line bg-surface p-2.5 text-left transition-colors hover:border-line-strong hover:bg-surface-2"
              >
                <p className="text-xs font-bold text-zinc-100">{title}</p>
                <p className="mt-0.5 text-[10px] leading-snug text-zinc-400">{desc}</p>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => triggerAiScope('all')}
            className="mt-1 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs font-bold text-rose-300 hover:bg-rose-500/20"
          >
            <RotateCcw className="size-3.5" /> Regenerar toda la ficha completa desde cero
          </button>
        </div>
      </Dialog>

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
                <p className="mt-1 text-xs text-zinc-400"><FormattedText text={item.reason} /></p>
              </div>
            ))
          ) : (
            <div className="space-y-3 text-center">
              <p className="text-sm text-zinc-400">Aún no hay alternativas registradas para este juego.</p>
              {!viewOnly && (
              <button
                type="button"
                disabled={generating}
                onClick={() => {
                  setSimilarOpen(false);
                  triggerAiScope('similar');
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 text-xs font-bold text-white hover:bg-violet-500"
              >
                <Wand2 className="size-3.5" /> Generar alternativas similares con IA
              </button>
              )}
            </div>
          )}
        </div>
      </Dialog>

      <GameFormDialog open={editing} onClose={() => setEditing(false)} game={{ ...game, color: accent }} />
      <ImagesDialog open={managing} onClose={() => setManaging(false)} game={game} />
      <RulebookPdfDialog open={pdfOpen} onClose={() => setPdfOpen(false)} game={game} readOnly={viewOnly} />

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
