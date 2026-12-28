import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Check,
  Dices,
  Equal,
  FileText,
  Flag,
  Layers,
  ListOrdered,
  Loader2,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Trash2,
  Trophy,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { CloudSyncButton, LayoutModeButton, QuickSchemeButton, useIsWideShell } from '../components/AppShell';
import { DiceMatrixBoard } from '../components/DiceMatrixBoard';
import { TrickBidBoard } from '../components/TrickBidBoard';
import { GameIcon } from '../components/GameIcon';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { RoundDialog } from '../components/RoundDialog';
import { ScoreChart } from '../components/ScoreChart';
import { ScoreKeypad } from '../components/ScoreKeypad';
import { RulebookPdfDialog } from '../components/RulebookPdfDialog';
import { SpecialCardsSection } from '../components/SpecialCardsSection';
import { StarterDrawModal } from '../components/StarterDrawModal';
import { WakeScreenToggle } from '../components/WakeScreenGuard';
import { WinnerOverlay } from '../components/WinnerOverlay';
import { useConfirm } from '../components/ui/Confirm';
import { Dialog, Sheet } from '../components/ui/Dialog';
import { Tabs } from '../components/ui/Segmented';
import { DICE_FACE_BY_KEY, type DiceFaceKey } from '../engine/dice';
import type { TrickBidRoundPayload } from '../engine/scoring';
import { keys, useGames, useInvalidate, useMatch, useMatchMutation } from '../hooks/queries';
import { api } from '../lib/api';
import { useDisplayPrefs } from '../lib/displayPrefs';
import { useViewOnlyMode } from '../lib/editLock';
import { VOICE_EVENT } from '../lib/speech';
import type { Match, Round } from '../lib/types';
import { alpha, cn, fmt, joinNames, matchRule } from '../lib/utils';
import { GameRules } from './GameDetail';

function summaryLine(m: Match, total: number): string {
  const s = m.settings;
  if (s.mode === 'dice_matrix') return `${fmt(total)} ${s.entry_label}`;
  if (s.end_type === 'target' && s.target_score != null) {
    return total >= s.target_score ? 'Límite alcanzado' : `Faltan ${fmt(s.target_score - total)} ${s.entry_label}`;
  }
  if (s.end_type === 'zero') return total <= 0 ? 'Sin saldo' : `Le quedan ${fmt(total)} ${s.entry_label}`;
  if (s.end_type === 'rounds') return `${m.rounds.length} de ${s.rounds_count} rondas`;
  return '';
}

export default function MatchPage() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const invalidate = useInvalidate();
  const { data: match, isLoading, error } = useMatch(id);
  const { data: games = [] } = useGames();
  const { layoutMode } = useDisplayPrefs();
  const [viewOnly] = useViewOnlyMode();
  const isWideShell = useIsWideShell();
  const [isLandscapeWin, setIsLandscapeWin] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 680 && window.innerWidth > window.innerHeight : false,
  );
  useEffect(() => {
    const onResize = () => {
      if (typeof window === 'undefined') return;
      setIsLandscapeWin(window.innerWidth >= 680 && window.innerWidth > window.innerHeight);
    };
    onResize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  const isWide = layoutMode !== 'mobile' || isWideShell || isLandscapeWin;

  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<'table' | 'chart'>('table');
  const [panel, setPanel] = useState<'summary' | 'cards' | 'rules' | 'options' | null>(null);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [roundEdit, setRoundEdit] = useState<{ round: Round | null; number: number; edit: boolean } | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const [manualStarterOpen, setManualStarterOpen] = useState(false);
  const [tiebreakOpen, setTiebreakOpen] = useState(false);
  const [tiebreakDraft, setTiebreakDraft] = useState<Record<string, string>>({});
  const prevStatus = useRef<string | null>(null);

  const after = (m: Match) => {
    setSelected(null);
    if (m.status === 'finished' && prevStatus.current === 'active') setCelebrate(true);
  };

  const score = useMatchMutation((v: { pid: string; value: number }) => api.matches.score(id, v.pid, v.value), {
    onSuccess: (m, v) => {
      const p = m.players.find((x) => x.id === v.pid);
      if (p)
        toast.success(
          m.settings.mode === 'countdown'
            ? `${p.name} paga ${fmt(v.value)} ${m.settings.entry_label}`
            : `${p.name}: ${v.value > 0 ? '+' : ''}${fmt(v.value)} ${m.settings.entry_label}`,
          { description: `Total: ${fmt(m.totals[p.id])}` },
        );
      after(m);
    },
  });

  const diceCellMut = useMatchMutation(
    (v: { pid: string; face: DiceFaceKey; count: number | null }) =>
      api.matches.setDiceCell(id, v.pid, v.face, v.count),
    {
      onSuccess: (m, v) => {
        const p = m.players.find((x) => x.id === v.pid);
        const spec = DICE_FACE_BY_KEY[v.face];
        if (p && spec) {
          if (v.count === null) {
            toast(`${p.name}: casilla ${spec.shortName} vaciada`);
          } else {
            toast.success(`${p.name}: ${v.count} en ${spec.shortName}`, {
              description: `Total acumulado: ${fmt(m.totals[p.id])} pts`,
            });
          }
        }
        after(m);
      },
    },
  );

  const trickBidMut = useMatchMutation(
    (v: { payload: TrickBidRoundPayload; editRid?: string | null }) =>
      api.matches.submitTrickBid(id, v.payload, v.editRid),
    {
      onSuccess: (m, v) => {
        toast.success(v.editRid ? 'Ronda corregida' : `Ronda cerrada · ${m.settings.entry_label} actualizados`);
        after(m);
      },
    },
  );

  const tiebreakMut = useMatchMutation(
    (notes: Record<string, number | null>) => api.matches.setTiebreak(id, notes),
    {
      onSuccess: (m) => {
        setTiebreakOpen(false);
        toast.success('Desempate aplicado a la clasificación');
        after(m);
      },
    },
  );

  const starterMut = useMatchMutation((starterId: string | null) => api.matches.setStarter(id, starterId), {
    onSuccess: (m, starterId) => {
      setManualStarterOpen(false);
      if (starterId) {
        const p = m.players.find((x) => x.id === starterId);
        if (p) toast.success(`¡Empieza ${p.name}!`);
      }
    },
  });

  const skip = useMatchMutation((targetPid?: string) => api.matches.skip(id, targetPid), { onSuccess: after });
  const undo = useMatchMutation(() => api.matches.undo(id), { onSuccess: (m) => (toast('Deshecho'), after(m)) });
  const saveRound = useMatchMutation(
    (v: { rid: string | null; entries: { player_id: string; value: number | null }[] }) =>
      v.rid ? api.matches.editRound(id, v.rid, v.entries) : api.matches.addRound(id, v.entries),
    { onSuccess: (m, v) => (toast.success(v.rid ? 'Ronda corregida' : 'Ronda anotada'), setRoundEdit(null), after(m)) },
  );
  const removeRound = useMatchMutation((rid: string) => api.matches.deleteRound(id, rid), {
    onSuccess: (m) => (toast('Ronda eliminada'), setRoundEdit(null), after(m)),
  });
  const finish = useMatchMutation(() => api.matches.finish(id), { onSuccess: () => (setPanel(null), setCelebrate(true)) });
  const reopen = useMatchMutation(() => api.matches.reopen(id), {
    onSuccess: () => (setPanel(null), toast.success('Partida reabierta')),
  });

  useEffect(() => {
    if (!match) return;
    if (prevStatus.current === null && match.status === 'finished') setCelebrate(true);
    prevStatus.current = match.status;
  }, [match]);

  useEffect(() => {
    const v = params.get('ver');
    if (v === 'resumen') setPanel('summary');
    if (v === 'normas') setPanel('rules');
    if (v) setParams({}, { replace: true });
  }, [params, setParams]);

  useEffect(() => {
    const fn = (e: Event) => setPanel((e as CustomEvent<'summary' | 'rules'>).detail);
    window.addEventListener(VOICE_EVENT, fn);
    return () => window.removeEventListener(VOICE_EVENT, fn);
  }, []);

  if (isLoading)
    return (
      <div className="mt-20 flex justify-center text-zinc-500">
        <Loader2 className="size-5 animate-spin" />
      </div>
    );
  if (error || !match) return <p className="mt-10 text-center text-zinc-400">Partida no encontrada.</p>;

  const m = match;
  const isDice = m.settings.mode === 'dice_matrix';
  const isTrickBid = m.settings.mode === 'trick_bid';
  const game = games.find((g) => g.id === m.game_id);
  const active = m.status === 'active';
  const turn = m.players.find((p) => p.id === m.current_player_id) ?? m.players[0];
  const target = m.players.find((p) => p.id === selected) ?? turn;
  const hasAnyScores = m.rounds.some((r) => r.entries.length > 0);
  const leaders = new Set(hasAnyScores ? m.ranking.filter((r) => r.position === 1).map((r) => r.player_id) : []);
  const winners = m.players.filter((p) => m.winner_ids.includes(p.id));
  const busy = score.isPending || skip.isPending || undo.isPending || diceCellMut.isPending || trickBidMut.isPending;
  const openRound = !isDice && !isTrickBid && m.settings.entry_mode === 'round' && !m.round_complete ? m.rounds[m.rounds.length - 1] : null;
  const scoredInOpenRound = new Set((openRound?.entries ?? []).map((e) => e.player_id));

  const showStarterPrompt =
    manualStarterOpen || (active && m.starter_decided === false && !hasAnyScores && m.players.length >= 2);

  async function rematch() {
    try {
      const r = await api.matches.rematch(m.id);
      await invalidate(keys.matches, keys.stats);
      setCelebrate(false);
      navigate(`/partida/${r.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function remove() {
    const ok = await confirm({
      title: '¿Eliminar la partida?',
      description: 'Se borrarán todas sus puntuaciones. No se puede deshacer.',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    await api.matches.remove(m.id);
    await invalidate(keys.matches, keys.stats);
    toast('Partida eliminada');
    navigate('/');
  }

  const finishedBanner = !active && (
    <div className="rounded-[18px] border border-violet-500/30 bg-violet-500/10 p-4 text-center">
      <Trophy className="mx-auto size-7 text-amber-400" />
      <p className="mt-1 text-lg font-bold">
        {winners.length > 1
          ? `Empate: ${joinNames(winners.map((w) => w.name))}`
          : `Ganador: ${winners[0]?.name ?? '—'}`}
      </p>
      {winners.length > 1 && (
        <button
          type="button"
          onClick={() => {
            const init: Record<string, string> = {};
            for (const p of m.players) init[p.id] = m.tiebreak_notes?.[p.id] != null ? String(m.tiebreak_notes[p.id]) : '';
            setTiebreakDraft(init);
            setTiebreakOpen(true);
          }}
          className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-amber-400/45 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
        >
          ⚖️ Desempatar (ej. suma de cacharros en última pila)
        </button>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          onClick={() => setCelebrate(true)}
          className="h-11 rounded-xl border border-line-strong bg-surface-2 text-sm"
        >
          Ver celebración
        </button>
        <button
          onClick={rematch}
          className="flex h-11 items-center justify-center gap-2 rounded-xl bg-violet-600 text-sm font-semibold text-white"
        >
          <RotateCcw className="size-4" /> Revancha
        </button>
      </div>
    </div>
  );

  const classicTableSection = (
    <div className="space-y-3">
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: 'table', label: 'Marcador' },
          { value: 'chart', label: 'Evolución' },
        ]}
      />
      {tab === 'chart' ? (
        <ScoreChart match={m} />
      ) : (
        <div>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-[11px]">
                  <th className="px-3 py-2 text-left font-semibold text-zinc-500">R</th>
                  {m.players.map((p) => (
                    <th
                      key={p.id}
                      onClick={() => active && setSelected(p.id)}
                      className={cn(
                        'px-1 py-2 text-center font-semibold whitespace-nowrap',
                        active && 'cursor-pointer hover:underline',
                      )}
                      style={{ color: p.color }}
                    >
                      {p.avatar} {p.name}
                    </th>
                  ))}
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {m.rounds.length === 0 ? (
                  <tr>
                    <td colSpan={m.players.length + 2} className="py-5 text-center text-zinc-500">
                      Aún no hay puntuaciones
                    </td>
                  </tr>
                ) : (
                  m.rounds.map((r, i) => (
                    <tr
                      key={r.id}
                      onClick={() => setRoundEdit({ round: r, number: i + 1, edit: true })}
                      className="cursor-pointer border-b border-line/60 hover:bg-surface-2"
                    >
                      <td className="px-3 py-2 font-mono text-xs text-zinc-500">{i + 1}</td>
                      {m.players.map((p) => {
                        const e = r.entries.find((x) => x.player_id === p.id);
                        return (
                          <td key={p.id} className={cn('py-2 text-center font-mono', !e && 'text-zinc-600')}>
                            {e ? fmt(e.value) : '—'}
                          </td>
                        );
                      })}
                      <td className="pr-3 text-right">
                        <Pencil className="ml-auto size-3.5 text-zinc-500" />
                      </td>
                    </tr>
                  ))
                )}
                <tr>
                  <td className="px-3 py-2.5 text-xs font-semibold text-zinc-400">Total</td>
                  {m.players.map((p) => (
                    <td
                      key={p.id}
                      className="py-2.5 text-center font-mono text-base font-bold"
                      style={{ color: p.color }}
                    >
                      {fmt(m.totals[p.id])}
                    </td>
                  ))}
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-zinc-500">
            Toca una ronda para corregir sus puntuaciones, o cualquier jugador para anotarle directamente.
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div className="-mx-4 -mt-4">
      <header
        className={cn('px-4', isWide ? 'pt-2 pb-2.5' : 'pt-3.5 pb-4')}
        style={{ background: `linear-gradient(180deg, ${alpha(m.game_color, 0.18)}, transparent)` }}
      >
        {isWide ? (
          /* Cabecera compacta de 1 sola fila para Horizontal / Tablet / TV: ahorra >100px verticales para ver Jugadores + Teclado sin scroll */
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <button
                type="button"
                aria-label="Volver"
                onClick={() => navigate(-1)}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface/80 text-zinc-200 hover:bg-surface-2"
              >
                <ArrowLeft className="size-4" />
              </button>
              <GameIcon game={game} emoji={m.game_emoji} color={m.game_color} className="size-9 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <h1 className="truncate text-xl leading-tight font-extrabold text-zinc-50">{m.game_name}</h1>
                  <span
                    className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold tracking-[0.14em] uppercase"
                    style={{
                      color: active ? m.game_color : '#f59e0b',
                      background: alpha(active ? m.game_color : '#f59e0b', 0.15),
                    }}
                  >
                    {active ? `Ronda ${m.current_round}${isDice ? ' de 6' : ''}` : 'Partida terminada'}
                  </span>
                  <span className="hidden truncate text-xs text-zinc-400 lg:inline">· {matchRule(m)}</span>
                </div>
                <p className="truncate text-[11px] text-zinc-400 lg:hidden">{matchRule(m)}</p>
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-1.5">
              <WakeScreenToggle matchActive={active} suspendDim={panel !== null || pdfOpen || Boolean(roundEdit)} />
              {!isWideShell && <CloudSyncButton compact />}
              {!isWideShell && <QuickSchemeButton compact />}
              {!isWideShell && <LayoutModeButton compact />}
              {(game?.special_cards?.length ?? 0) > 0 && (
                <button
                  type="button"
                  aria-label="Cartas especiales"
                  title="Consultar cartas y componentes especiales"
                  onClick={() => setPanel('cards')}
                  className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface/80 hover:bg-surface-2"
                >
                  <Layers className="size-4" />
                </button>
              )}
              {(
                [
                  ['summary', 'Resumen', ListOrdered],
                  ['rules', 'Normas', BookOpen],
                  ['options', 'Más opciones', MoreHorizontal],
                ] as const
              ).map(([k, label, Icon]) => (
                <button
                  key={k}
                  type="button"
                  aria-label={label}
                  onClick={() => setPanel(k)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface/80 hover:bg-surface-2"
                >
                  <Icon className="size-4" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          /* Cabecera móvil vertical en 2 niveles para evitar solapamientos en pantallas estrechas */
          <>
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                aria-label="Volver"
                onClick={() => navigate(-1)}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface/80 text-zinc-200 hover:bg-surface-2"
              >
                <ArrowLeft className="size-4" />
              </button>

              <div className="no-scrollbar flex items-center justify-end gap-1 overflow-x-auto sm:gap-1.5">
                <WakeScreenToggle matchActive={active} suspendDim={panel !== null || pdfOpen || Boolean(roundEdit)} />
                {!isWideShell && <CloudSyncButton compact />}
                {!isWideShell && <QuickSchemeButton compact />}
                {!isWideShell && <LayoutModeButton compact />}
                {(game?.special_cards?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    aria-label="Cartas especiales"
                    title="Consultar cartas y componentes especiales"
                    onClick={() => setPanel('cards')}
                    className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface/80 hover:bg-surface-2"
                  >
                    <Layers className="size-4" />
                  </button>
                )}
                {(
                  [
                    ['summary', 'Resumen', ListOrdered],
                    ['rules', 'Normas', BookOpen],
                    ['options', 'Más opciones', MoreHorizontal],
                  ] as const
                ).map(([k, label, Icon]) => (
                  <button
                    key={k}
                    type="button"
                    aria-label={label}
                    onClick={() => setPanel(k)}
                    className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-line-strong bg-surface/80 hover:bg-surface-2"
                  >
                    <Icon className="size-4" />
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 flex items-center gap-3">
              <GameIcon game={game} emoji={m.game_emoji} color={m.game_color} className="size-11 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1">
                <p
                  className="text-[11px] font-extrabold tracking-[0.18em] uppercase"
                  style={{ color: active ? m.game_color : '#f59e0b' }}
                >
                  {active ? `Ronda ${m.current_round}${isDice ? ' de 6' : ''}` : 'Partida terminada'}
                </p>
                <h1 className="truncate text-2xl leading-tight font-extrabold text-zinc-50">{m.game_name}</h1>
              </div>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{matchRule(m)}</p>
          </>
        )}
      </header>

      <div className="space-y-4 px-4">
        {m.alerts.map((a) => (
          <div
            key={a}
            className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200"
          >
            <AlertTriangle className="size-4 shrink-0" /> {a}
          </div>
        ))}

        {isDice ? (
          <div className={cn('space-y-4', isWide && 'grid grid-cols-12 items-start gap-5 space-y-0')}>
            <div className={cn(isWide && 'col-span-8')}>
              {finishedBanner}
              <Tabs
                className="mb-3"
                value={tab}
                onChange={setTab}
                options={[
                  { value: 'table', label: 'Tabla de Dados' },
                  { value: 'chart', label: 'Evolución' },
                ]}
              />
              {tab === 'chart' ? (
                <ScoreChart match={m} />
              ) : (
                <DiceMatrixBoard
                  match={m}
                  busy={busy}
                  onSetCell={(pid, face, count) => diceCellMut.mutate({ pid, face, count })}
                  onUndo={() => undo.mutate(undefined)}
                />
              )}
            </div>

            {isWide && (
              <div className="card col-span-4 space-y-2.5 p-4">
                <p className="text-xs font-extrabold tracking-wider text-violet-300 uppercase">
                  Clasificación en tiempo real
                </p>
                <ol className="space-y-2">
                  {m.ranking.map((r) => {
                    const p = m.players.find((x) => x.id === r.player_id)!;
                    return (
                      <li key={r.player_id} className="flex items-center gap-2.5 rounded-xl bg-surface-2/60 px-3 py-2">
                        <span
                          className={cn(
                            'w-6 font-mono text-sm font-bold',
                            r.position === 1 ? 'text-amber-400' : 'text-zinc-500',
                          )}
                        >
                          {r.position}º
                        </span>
                        <PlayerAvatar avatar={p.avatar} color={p.color} size="sm" />
                        <span className="flex-1 truncate text-sm font-semibold">{p.name}</span>
                        <span className="font-mono text-lg font-extrabold" style={{ color: p.color }}>
                          {fmt(r.total)}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </div>
        ) : isTrickBid ? (
          <div className="space-y-4">
            {finishedBanner}
            <Tabs
              value={tab}
              onChange={setTab}
              options={[
                { value: 'table', label: `Apuestas y ${m.settings.entry_label}` },
                { value: 'chart', label: 'Evolución' },
              ]}
            />
            {tab === 'chart' ? (
              <ScoreChart match={m} />
            ) : (
              <TrickBidBoard
                match={m}
                busy={busy}
                isWide={isWide}
                onSubmitRound={(payload, editRid) => trickBidMut.mutate({ payload, editRid })}
                onDeleteRound={(rid) => removeRound.mutate(rid)}
                onUndo={() => undo.mutate(undefined)}
              />
            )}
          </div>
        ) : isWide ? (
          /* VISTA HORIZONTAL / TABLET / TV:
             - Izquierda: Todos los jugadores de un vistazo en rejilla adaptable (sin scroll horizontal)
             - Derecha: Teclado compacto para puntuar sin desplazarse
             - Abajo del todo (ancho completo): Marcador por rondas y Evolución */
          <div className="space-y-5">
            <div className="grid grid-cols-12 items-stretch gap-4 lg:gap-5">
              {/* IZQUIERDA: Panel de Jugadores */}
              <div className="card col-span-6 flex flex-col justify-between p-3 sm:p-3.5">
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-[11px] font-extrabold tracking-[0.14em] text-zinc-400 uppercase">
                      Jugadores ({m.players.length})
                    </p>
                    {active && (
                      <span className="truncate text-[11px] text-zinc-500">
                        Toca un jugador para puntuarle
                      </span>
                    )}
                  </div>

                  <div
                    className={cn(
                      'grid gap-2',
                      m.players.length <= 2
                        ? 'grid-cols-1 sm:grid-cols-2'
                        : m.players.length <= 6
                          ? 'grid-cols-2'
                          : m.players.length <= 9
                            ? 'grid-cols-3'
                            : 'grid-cols-4',
                    )}
                  >
                    {m.players.map((p) => {
                      const isTarget = active && p.id === target.id;
                      const isTurn = active && p.id === turn.id;
                      const alreadyScored = active && scoredInOpenRound.has(p.id);
                      const rankRow = m.ranking.find((r) => r.player_id === p.id);
                      const pos = rankRow?.position ?? null;
                      const dense = m.players.length >= 7;
                      const subInfo = summaryLine(m, m.totals[p.id]);

                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={!active}
                          onClick={() => setSelected(p.id)}
                          aria-pressed={isTarget}
                          aria-label={`Elegir a ${p.name} (${fmt(m.totals[p.id])})`}
                          className={cn(
                            'relative flex items-center gap-2.5 rounded-2xl border bg-surface-2/45 text-left transition-all active:scale-[0.98]',
                            dense ? 'px-2.5 py-2' : 'px-3 py-2.5',
                            isTarget
                              ? 'border-2 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.6)]'
                              : 'border-line hover:border-line-strong hover:bg-surface-2/80',
                          )}
                          style={
                            isTarget
                              ? { borderColor: p.color, background: alpha(p.color, 0.16) }
                              : undefined
                          }
                        >
                          <div className="relative shrink-0">
                            <PlayerAvatar avatar={p.avatar} color={p.color} size={dense ? 'sm' : 'md'} />
                            {alreadyScored && (
                              <span
                                title="Ya puntuó en esta ronda (puedes sumarle más)"
                                className="absolute -top-1 -left-1 flex size-4 items-center justify-center rounded-full bg-emerald-500 text-zinc-950 shadow"
                              >
                                <Check className="size-2.5 stroke-[3]" />
                              </span>
                            )}
                            {leaders.has(p.id) && (
                              <span
                                title="Líder actual"
                                className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-amber-400 text-zinc-950 shadow"
                              >
                                <Trophy className="size-2.5 stroke-[2.5]" />
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              {hasAnyScores && pos !== null && (
                                <span
                                  className={cn(
                                    'shrink-0 font-mono text-[10px] font-extrabold',
                                    pos === 1 ? 'text-amber-400' : 'text-zinc-500',
                                  )}
                                >
                                  {pos}º
                                </span>
                              )}
                              <span className={cn('truncate font-bold text-zinc-100', dense ? 'text-xs' : 'text-sm')}>
                                {p.name}
                              </span>
                            </div>
                            {!dense && subInfo && (
                              <p className="truncate text-[11px] text-zinc-400">{subInfo}</p>
                            )}
                            {isTurn && (
                              <span
                                className="mt-1 inline-block rounded-full px-1.5 py-0.5 text-[9px] leading-none font-extrabold uppercase"
                                style={{ background: alpha(p.color, 0.22), color: p.color }}
                              >
                                Turno
                              </span>
                            )}
                          </div>

                          <span
                            className={cn(
                              'shrink-0 font-mono leading-none font-extrabold',
                              dense ? 'text-lg' : 'text-2xl',
                            )}
                            style={{ color: p.color }}
                          >
                            {fmt(m.totals[p.id])}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {openRound && active && (
                  <p className="mt-2.5 text-[11px] text-zinc-500">
                    Ronda {m.current_round}: {scoredInOpenRound.size} de {m.players.length} jugadores anotados.
                  </p>
                )}
              </div>

              {/* DERECHA: Recuadro compacto para Puntuar */}
              <div className="col-span-6">
                {active ? (
                  <ScoreKeypad
                    compact
                    match={m}
                    target={target}
                    isTurn={target.id === turn.id}
                    turnName={turn.name}
                    alreadyScoredInRound={scoredInOpenRound.has(target.id)}
                    busy={busy}
                    canUndo={m.rounds.length > 0}
                    onSelectPlayer={(pid) => setSelected(pid)}
                    onSubmit={(value) => score.mutate({ pid: target.id, value })}
                    onUndo={() => undo.mutate(undefined)}
                    onSkip={() => skip.mutate(target.id)}
                    onThird={() =>
                      m.settings.entry_mode === 'round'
                        ? setRoundEdit({ round: openRound, number: m.current_round, edit: false })
                        : setPanel('summary')
                    }
                  />
                ) : (
                  finishedBanner
                )}
              </div>
            </div>

            {/* ABAJO DEL TODO (ancho completo): Marcador por rondas y Evolución */}
            <div>{classicTableSection}</div>
          </div>
        ) : (
          /* VISTA VERTICAL MÓVIL */
          <div className="space-y-4">
            <div>
              {active && (
                <p className="mb-1.5 text-[11px] font-medium text-zinc-400">
                  Toca cualquier jugador para puntuarle en cualquier momento:
                </p>
              )}
              <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
                {m.players.map((p) => {
                  const isTarget = active && p.id === target.id;
                  const isTurn = active && p.id === turn.id;
                  const alreadyScored = active && scoredInOpenRound.has(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={!active}
                      onClick={() => setSelected(p.id)}
                      aria-pressed={isTarget}
                      aria-label={`Elegir a ${p.name} (${fmt(m.totals[p.id])})`}
                      className={cn(
                        'relative flex w-[72px] shrink-0 flex-col items-center rounded-2xl border bg-surface px-1.5 pt-2 pb-2 transition-transform active:scale-95',
                        isTarget ? 'border-2 shadow-lg' : 'border-line hover:border-line-strong',
                      )}
                      style={isTarget ? { borderColor: p.color, background: alpha(p.color, 0.14) } : undefined}
                    >
                      {leaders.has(p.id) && <Trophy className="absolute top-1 right-1 size-3 text-amber-400" />}
                      {alreadyScored && (
                        <span
                          title="Ya puntuó en esta ronda (puedes sumarle más)"
                          className="absolute top-1 left-1 flex size-3.5 items-center justify-center rounded-full bg-emerald-500/25 text-emerald-300"
                        >
                          <Check className="size-2.5" />
                        </span>
                      )}
                      <PlayerAvatar avatar={p.avatar} color={p.color} size="sm" />
                      <span className="mt-1 w-full truncate text-center text-[11px] font-semibold">{p.name}</span>
                      <span className="font-mono text-sm font-bold" style={{ color: p.color }}>
                        {fmt(m.totals[p.id])}
                      </span>
                      {isTurn && (
                        <span
                          title="Turno sugerido"
                          className="absolute -bottom-px h-1 w-6 rounded-full"
                          style={{ background: p.color }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {active ? (
              <ScoreKeypad
                match={m}
                target={target}
                isTurn={target.id === turn.id}
                turnName={turn.name}
                alreadyScoredInRound={scoredInOpenRound.has(target.id)}
                busy={busy}
                canUndo={m.rounds.length > 0}
                onSelectPlayer={(pid) => setSelected(pid)}
                onSubmit={(value) => score.mutate({ pid: target.id, value })}
                onUndo={() => undo.mutate(undefined)}
                onSkip={() => skip.mutate(target.id)}
                onThird={() =>
                  m.settings.entry_mode === 'round'
                    ? setRoundEdit({ round: openRound, number: m.current_round, edit: false })
                    : setPanel('summary')
                }
              />
            ) : (
              finishedBanner
            )}

            <div>{classicTableSection}</div>
          </div>
        )}
      </div>

      <Sheet
        open={panel === 'summary'}
        onClose={() => setPanel(null)}
        title={`Resumen · ${m.game_name}`}
        description={matchRule(m)}
      >
        <ol className="space-y-2">
          {m.ranking.map((r) => {
            const p = m.players.find((x) => x.id === r.player_id)!;
            const delta = r.delta;
            return (
              <li key={r.player_id} className="flex items-center gap-2.5 rounded-xl bg-surface px-3 py-2.5">
                <div className="flex w-13 shrink-0 items-center gap-1">
                  <span
                    className={cn(
                      'w-5 font-mono text-sm font-bold',
                      r.position === 1 ? 'text-amber-400' : 'text-zinc-500',
                    )}
                  >
                    {r.position}º
                  </span>
                  {delta !== null && delta > 0 && (
                    <span
                      title={`Ha subido ${delta} ${delta === 1 ? 'posición' : 'posiciones'} respecto a la última ronda`}
                      aria-label={`Sube ${delta}`}
                      className="inline-flex items-center gap-0.5 rounded-md bg-emerald-500/15 px-1 py-0.5 font-mono text-[10px] font-bold text-emerald-400"
                    >
                      <ArrowUp className="size-2.5 stroke-[3]" />
                      {delta}
                    </span>
                  )}
                  {delta !== null && delta < 0 && (
                    <span
                      title={`Ha bajado ${Math.abs(delta)} ${Math.abs(delta) === 1 ? 'posición' : 'posiciones'} respecto a la última ronda`}
                      aria-label={`Baja ${Math.abs(delta)}`}
                      className="inline-flex items-center gap-0.5 rounded-md bg-rose-500/15 px-1 py-0.5 font-mono text-[10px] font-bold text-rose-400"
                    >
                      <ArrowDown className="size-2.5 stroke-[3]" />
                      {Math.abs(delta)}
                    </span>
                  )}
                  {delta === 0 && (
                    <span
                      title="Se mantiene en la misma posición que en la última ronda"
                      aria-label="Igual"
                      className="inline-flex items-center justify-center rounded-md bg-sky-500/15 px-1 py-0.5 font-mono text-[10px] font-bold text-sky-400"
                    >
                      <Equal className="size-2.5 stroke-[3]" />
                    </span>
                  )}
                </div>
                <PlayerAvatar avatar={p.avatar} color={p.color} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{p.name}</p>
                  <p className="text-xs text-zinc-500">{summaryLine(m, r.total)}</p>
                </div>
                <span className="font-mono text-xl font-bold" style={{ color: p.color }}>
                  {fmt(r.total)}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="mt-3 text-center text-xs text-zinc-500">
          {isDice
            ? '6 categorías de dados · Cambio de puesto respecto al turno previo'
            : `${m.rounds.length} ${m.rounds.length === 1 ? 'ronda jugada' : 'rondas jugadas'}${m.rounds.length >= 2 ? ' · Cambio de puesto respecto a la última ronda' : ''}`}
        </p>
      </Sheet>

      <Sheet
        open={panel === 'cards'}
        onClose={() => setPanel(null)}
        title={`Cartas especiales · ${m.game_name}`}
        description="Consulta rápida de efectos y ejemplos durante la partida."
      >
        {game ? (
          <SpecialCardsSection game={game} editable={false} compactInMatch />
        ) : (
          <p className="text-sm text-zinc-400">No hay cartas especiales registradas.</p>
        )}
      </Sheet>

      <Sheet open={panel === 'rules'} onClose={() => setPanel(null)} title={`Normas · ${m.game_name}`}>
        {game ? (
          <div className="space-y-5">
            <button
              type="button"
              onClick={() => {
                setPanel(null);
                setPdfOpen(true);
              }}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-violet-500/40 bg-violet-500/10 text-xs font-bold text-violet-300 hover:bg-violet-500/20"
            >
              <FileText className="size-4" /> Abrir / Gestionar Reglamento Oficial en PDF
            </button>
            {(game.special_cards?.length ?? 0) > 0 && (
              <SpecialCardsSection game={game} editable={false} />
            )}
            <GameRules game={game} />
          </div>
        ) : (
          <p className="text-sm text-zinc-400">No hay normas guardadas para este juego.</p>
        )}
      </Sheet>
      {game && <RulebookPdfDialog open={pdfOpen} onClose={() => setPdfOpen(false)} game={game} />}

      <Sheet open={panel === 'options'} onClose={() => setPanel(null)} title="Opciones de la partida">
        <div className="space-y-2">
          {active && m.players.length >= 2 && (
            <button
              onClick={() => {
                setPanel(null);
                setManualStarterOpen(true);
              }}
              className="flex h-11 w-full items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm"
            >
              <Dices className="size-4 text-violet-300" /> Sortear quién empieza (sin mover asientos)
            </button>
          )}
          {active ? (
            <button
              onClick={() => (setPanel(null), finish.mutate(undefined))}
              className="flex h-11 w-full items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm"
            >
              <Flag className="size-4" /> Terminar partida ahora
            </button>
          ) : (
            <button
              onClick={() => (setPanel(null), reopen.mutate(undefined))}
              className="flex h-11 w-full items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm"
            >
              <RotateCcw className="size-4" /> Reabrir partida
            </button>
          )}
          <button
            onClick={() => navigate(`/nueva?desde=${m.id}`)}
            className="flex h-11 w-full items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm"
          >
            <RotateCcw className="size-4" /> Nueva partida con los mismos jugadores
          </button>
          {!viewOnly && (
            <button
              onClick={remove}
              className="flex h-11 w-full items-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm text-rose-300"
            >
              <Trash2 className="size-4" /> Eliminar partida
            </button>
          )}
        </div>
      </Sheet>

      <Dialog
        open={tiebreakOpen}
        onClose={() => setTiebreakOpen(false)}
        title="Resolver desempate"
        description={
          m.settings.win_condition === 'low'
            ? 'Introduce el valor de desempate (p. ej. suma de los números en la última pila de cacharros en Friegas Tú: gana el menor valor).'
            : 'Introduce el valor de desempate (gana el mayor valor).'
        }
      >
        <form
          className="space-y-2.5 pt-2"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed: Record<string, number | null> = {};
            for (const p of m.players) {
              const raw = (tiebreakDraft[p.id] ?? '').trim();
              parsed[p.id] = raw === '' ? null : Number(raw);
            }
            tiebreakMut.mutate(parsed);
          }}
        >
          {m.players.map((p) => (
            <label key={p.id} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/50 px-3 py-2 text-sm">
              <div className="flex items-center gap-2">
                <PlayerAvatar avatar={p.avatar} color={p.color} size="sm" />
                <span className="font-bold">{p.name}</span>
                <span className="font-mono text-xs text-zinc-400">({fmt(m.totals[p.id])} {m.settings.entry_label})</span>
              </div>
              <input
                type="number"
                inputMode="numeric"
                placeholder="—"
                value={tiebreakDraft[p.id] ?? ''}
                onChange={(e) => setTiebreakDraft((d) => ({ ...d, [p.id]: e.target.value }))}
                className="field h-9 w-24 text-right font-mono text-sm"
              />
            </label>
          ))}
          <div className="grid grid-cols-2 gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTiebreakOpen(false)}
              className="h-10 rounded-xl border border-line text-xs font-bold text-zinc-300 hover:bg-surface-2"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={tiebreakMut.isPending}
              className="h-10 rounded-xl bg-violet-600 text-xs font-bold text-white hover:bg-violet-500"
            >
              Aplicar desempate
            </button>
          </div>
        </form>
      </Dialog>

      {roundEdit && !isDice && !isTrickBid && (
        <RoundDialog
          open
          onClose={() => setRoundEdit(null)}
          match={m}
          round={roundEdit.round}
          roundNumber={roundEdit.number}
          onSave={(entries) => saveRound.mutate({ rid: roundEdit.edit ? roundEdit.round!.id : null, entries })}
          onDelete={roundEdit.edit ? () => removeRound.mutate(roundEdit.round!.id) : undefined}
        />
      )}

      <StarterDrawModal
        open={showStarterPrompt}
        players={m.players}
        onConfirmStarter={(starterId) => starterMut.mutate(starterId)}
        onSkip={() => starterMut.mutate(null)}
      />

      <WinnerOverlay
        match={m}
        open={celebrate && m.status === 'finished'}
        onClose={() => setCelebrate(false)}
        onRematch={rematch}
      />
    </div>
  );
}
