import { BookOpen, Gamepad2, Pencil, Play, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { PageHeader } from '../components/AppShell';
import { ArcadeCoverEditorModal, ArcadeGameHeroArt } from '../components/ArcadeVisuals3D';
import { Flip7ArcadeGame, SieteMediaArcadeGame, SkyjoArcadeGame } from '../components/arcade/ArcadeCardGames';
import { ArcadeGameSettingsDialog, ArcadeRulesSheet } from '../components/arcade/ArcadeRulesAndSettingsModal';
import { FarkleGame, MartinettiGame, YahtzeeGame } from '../components/arcade/ClassicDiceGames';
import { PokerDiceGame } from '../components/arcade/PokerDiceGame';
import {
  ARCADE_GAMES,
  ARCADE_STORE_EVENT,
  clearArcadeSession,
  hydrateArcadeCoversFromDb,
  listAllActiveArcadeSessions,
  loadArcadeCustomCovers,
  type ArcadeGameId,
  type SavedArcadeSessionSummary,
} from '../lib/arcadeStore';
import { useViewOnlyMode } from '../lib/editLock';
import { alpha } from '../lib/utils';

export default function PlayDicePage() {
  const [params, setParams] = useSearchParams();
  const urlGame = params.get('juego') as ArcadeGameId | null;
  const urlSessionId = params.get('sesion') || null;
  const activeGameId: ArcadeGameId | null =
    urlGame && ARCADE_GAMES.some((g) => g.id === urlGame) ? urlGame : null;

  const [customCovers, setCustomCovers] = useState<Partial<Record<ArcadeGameId, string>>>(() =>
    loadArcadeCustomCovers(),
  );
  const [savedSessions, setSavedSessions] = useState<SavedArcadeSessionSummary[]>(() =>
    listAllActiveArcadeSessions(),
  );
  const [viewOnly] = useViewOnlyMode();
  const [editingCoverFor, setEditingCoverFor] = useState<ArcadeGameId | null>(null);
  const [viewingRulesFor, setViewingRulesFor] = useState<ArcadeGameId | null>(null);
  const [settingsFor, setSettingsFor] = useState<{ id: ArcadeGameId; tab: 'options' | 'rules' | 'cards' } | null>(null);

  useEffect(() => {
    void hydrateArcadeCoversFromDb();
    const refresh = () => {
      setCustomCovers(loadArcadeCustomCovers());
      setSavedSessions(listAllActiveArcadeSessions());
    };
    refresh();
    window.addEventListener(ARCADE_STORE_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(ARCADE_STORE_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [activeGameId]);

  function openGame(id: ArcadeGameId, sessionId?: string) {
    if (sessionId) setParams({ juego: id, sesion: sessionId });
    else setParams({ juego: id });
  }

  function backToLobby() {
    setParams({});
    setSavedSessions(listAllActiveArcadeSessions());
  }

  if (activeGameId === 'poker_dice') {
    return <PokerDiceGame initialSessionId={urlSessionId} customCover={customCovers.poker_dice} onBackToLobby={backToLobby} />;
  }
  if (activeGameId === 'yahtzee') {
    return <YahtzeeGame initialSessionId={urlSessionId} customCover={customCovers.yahtzee} onBackToLobby={backToLobby} />;
  }
  if (activeGameId === 'farkle') {
    return <FarkleGame initialSessionId={urlSessionId} customCover={customCovers.farkle} onBackToLobby={backToLobby} />;
  }
  if (activeGameId === 'martinetti') {
    return <MartinettiGame initialSessionId={urlSessionId} customCover={customCovers.martinetti} onBackToLobby={backToLobby} />;
  }
  if (activeGameId === 'flip7') {
    return <Flip7ArcadeGame initialSessionId={urlSessionId} customCover={customCovers.flip7} onBackToLobby={backToLobby} />;
  }
  if (activeGameId === 'skyjo') {
    return <SkyjoArcadeGame initialSessionId={urlSessionId} customCover={customCovers.skyjo} onBackToLobby={backToLobby} />;
  }
  if (activeGameId === 'siete_media') {
    return <SieteMediaArcadeGame initialSessionId={urlSessionId} customCover={customCovers.siete_media} onBackToLobby={backToLobby} />;
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Salón Interactivo · Dados 3D y Cartas"
        title="Salón"
        subtitle="Juega directamente en la app con amigos o contra la CPU (100 % local, sin gastar IA). Consulta sus reglas, personaliza ajustes e imágenes de cartas."
      />

      {savedSessions.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-emerald-400" />
            <h2 className="text-sm font-extrabold tracking-wide text-zinc-100 uppercase">
              Continuar partida empezada ({savedSessions.length})
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {savedSessions.map((sess) => {
              const meta = ARCADE_GAMES.find((g) => g.id === sess.gameId);
              if (!meta) return null;
              return (
                <div
                  key={sess.sessionId}
                  className="flex items-center justify-between gap-3 rounded-2xl border-2 border-emerald-500/45 bg-emerald-500/10 p-3 shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => openGame(sess.gameId, sess.sessionId)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-xl">
                      {meta.emoji}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-zinc-50">{meta.title}</p>
                      <p className="truncate text-xs font-semibold text-emerald-300">{sess.label}</p>
                      <p className="truncate text-[11px] text-zinc-400">{sess.playersText}</p>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      title="Continuar partida"
                      onClick={() => openGame(sess.gameId, sess.sessionId)}
                      className="inline-flex h-9 items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-extrabold text-white shadow hover:bg-emerald-500"
                    >
                      <Play className="size-3.5 fill-current" /> Seguir
                    </button>
                    <button
                      type="button"
                      title="Descartar partida guardada"
                      onClick={() => {
                        clearArcadeSession(sess.gameId, sess.sessionId);
                        setSavedSessions(listAllActiveArcadeSessions());
                        toast(`Partida en curso de ${meta.title} descartada`);
                      }}
                      className="flex size-9 items-center justify-center rounded-xl border border-line bg-surface/80 text-zinc-400 hover:text-rose-300"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gamepad2 className="size-4 text-violet-400" />
            <h2 className="text-base font-extrabold text-zinc-50">Juegos del Salón</h2>
          </div>
          <span className="text-[11px] text-zinc-400">
            {viewOnly ? '🔒 Modo Visualización activo (solo lectura y juego)' : '📖 Reglas · ⚙️ Ajustes e imágenes de cartas · ✏️ Cambiar icono'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
          {ARCADE_GAMES.map((g) => {
            const gameSavedList = savedSessions.filter((s) => s.gameId === g.id);
            const activeSaved = gameSavedList[0];
            const customImg = customCovers[g.id] ?? null;

            return (
              <div
                key={g.id}
                className="group card relative flex flex-col justify-between overflow-hidden p-4 transition-all hover:border-line-strong"
                style={{
                  background: `linear-gradient(145deg, ${alpha(g.color, 0.14)} 0%, var(--color-surface) 58%, ${alpha(g.secondaryColor, 0.08)} 100%)`,
                }}
              >
                <div className="flex items-start gap-3.5">
                  <div className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => openGame(g.id)}
                      className="block transition-transform active:scale-95"
                      aria-label={`Abrir ${g.title}`}
                    >
                      <ArcadeGameHeroArt gameId={g.id} customSrc={customImg} />
                    </button>
                    {!viewOnly && (
                      <button
                        type="button"
                        title={`Cambiar imagen o icono de ${g.title}`}
                        aria-label={`Editar icono de ${g.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingCoverFor(g.id);
                        }}
                        className="absolute -right-1.5 -bottom-1.5 z-20 flex size-7 items-center justify-center rounded-full border border-white/25 bg-zinc-900/90 text-zinc-200 shadow-md transition-transform hover:scale-110 hover:bg-violet-600 hover:text-white"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="rounded-md px-2 py-0.5 text-[10px] font-extrabold text-white"
                        style={{ background: alpha(g.color, 0.85) }}
                      >
                        {g.badge}
                      </span>
                      <span className="text-[10px] font-semibold text-zinc-400">{g.playersLabel}</span>
                    </div>

                    <h3 className="mt-1.5 text-lg leading-tight font-black text-zinc-50">{g.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-300">{g.subtitle}</p>
                  </div>
                </div>

                <div className="mt-4 space-y-2">
                  <div className={viewOnly ? 'grid grid-cols-1' : 'grid grid-cols-2 gap-1.5'}>
                    <button
                      type="button"
                      onClick={() => setViewingRulesFor(g.id)}
                      className="inline-flex h-8 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2/75 text-xs font-bold text-zinc-200 hover:bg-surface-3"
                    >
                      <BookOpen className="size-3.5 text-violet-400" /> Reglas
                    </button>
                    {!viewOnly && (
                      <button
                        type="button"
                        onClick={() => setSettingsFor({ id: g.id, tab: 'options' })}
                        className="inline-flex h-8 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-2/75 text-xs font-bold text-zinc-200 hover:bg-surface-3"
                      >
                        <SlidersHorizontal className="size-3.5 text-amber-400" /> {g.isCardGame ? 'Ajustes / Cartas' : 'Ajustes'}
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => openGame(g.id)}
                    style={{
                      background: activeSaved
                        ? '#059669'
                        : `linear-gradient(135deg, ${g.color}, color-mix(in srgb, ${g.color} 68%, ${g.secondaryColor}))`,
                    }}
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-xl text-xs font-extrabold text-white shadow-md transition-transform active:scale-[0.99]"
                  >
                    <Play className="size-4 fill-current" />
                    {gameSavedList.length > 1 ? `Abrir (${gameSavedList.length} partidas en curso)` : activeSaved ? `Continuar / Nueva (${activeSaved.label.split('·')[0].trim()})` : 'Jugar ahora'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {editingCoverFor && (
        <ArcadeCoverEditorModal
          open
          gameId={editingCoverFor}
          currentCustomSrc={customCovers[editingCoverFor] ?? null}
          onClose={() => setEditingCoverFor(null)}
        />
      )}

      <ArcadeRulesSheet
        gameId={viewingRulesFor}
        open={viewingRulesFor !== null}
        onClose={() => setViewingRulesFor(null)}
        onOpenSettings={viewOnly ? undefined : (id) => setSettingsFor({ id, tab: 'options' })}
      />

      <ArcadeGameSettingsDialog
        gameId={settingsFor?.id ?? null}
        open={settingsFor !== null}
        initialTab={settingsFor?.tab ?? 'options'}
        onClose={() => setSettingsFor(null)}
      />
    </div>
  );
}
