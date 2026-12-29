import { useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  History,
  Lock,
  Pencil,
  Plus,
  Star,
  Trash2,
  Undo2,
  Unlock,
  Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AiSettings } from '../components/AiSettings';
import { PageHeader } from '../components/AppShell';
import { CloudSyncSettings } from '../components/CloudSyncSettings';
import { DiagnosticLogsSettings } from '../components/DiagnosticLogsSettings';
import { DisplaySettings } from '../components/DisplaySettings';
import { GamesImportExportSettings } from '../components/GamesImportExportSettings';
import { GamesManager } from '../components/GamesManager';
import { PlayerAvatar } from '../components/PlayerAvatar';
import { PlayerFormDialog } from '../components/PlayerFormDialog';
import { StorageSettings } from '../components/StorageSettings';
import { ThemeLogoSettings } from '../components/ThemeLogoSettings';
import { VoiceSettings } from '../components/VoiceSettings';
import { Button } from '../components/ui/Button';
import { useConfirm } from '../components/ui/Confirm';
import { Tabs } from '../components/ui/Segmented';
import { keys, useInvalidate, useMatches, usePlayers } from '../hooks/queries';
import { api } from '../lib/api';
import { useAutoViewOnlyMinutes, useEditRemainingMinutes, useViewOnlyMode } from '../lib/editLock';
import { getBackup } from '../lib/local/backup';
import { undoRecentAppChange } from '../lib/local/localApi';
import type { Player } from '../lib/types';
import { clearAllUndoHistory, useUndoSummaries } from '../lib/undoHistory';
import { cn, joinNames, shortDate } from '../lib/utils';
import { APP_VERSION } from '../lib/version';

type Tab =
  | 'jugadores'
  | 'juegos'
  | 'importar'
  | 'temas'
  | 'pantalla'
  | 'ia'
  | 'nube'
  | 'voz'
  | 'partidas'
  | 'espacio'
  | 'logs';

const VALID_TABS: Tab[] = [
  'jugadores',
  'juegos',
  'importar',
  'temas',
  'pantalla',
  'ia',
  'nube',
  'voz',
  'partidas',
  'espacio',
  'logs',
];

function ViewModeAndUndoDeck() {
  const [viewOnly, setViewOnly] = useViewOnlyMode();
  const [autoLockMins, setAutoLockMins] = useAutoViewOnlyMinutes();
  const remainingMin = useEditRemainingMinutes();
  const undoItems = useUndoSummaries();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [undoBusy, setUndoBusy] = useState(false);
  const qc = useQueryClient();
  const confirm = useConfirm();

  const latest = undoItems[0] ?? null;

  async function handleUndo(seq?: number) {
    if (viewOnly) {
      toast.message('Activa primero el Modo Edición para deshacer cambios.');
      return;
    }
    setUndoBusy(true);
    try {
      const msg = await undoRecentAppChange(seq);
      await qc.resetQueries();
      toast.success(`↩️ ${msg}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUndoBusy(false);
    }
  }

  return (
    <div className="mb-5 grid grid-cols-1 gap-3 lg:grid-cols-2">
      {/* 1. MODO VISUALIZACIÓN vs MODO EDICIÓN */}
      <div
        className={cn(
          'card flex flex-col justify-between gap-3 p-4 transition-colors',
          viewOnly ? 'border-2 border-amber-400/60 bg-amber-500/10' : 'border-line',
        )}
      >
        <div className="flex items-start gap-3">
          <div
            className={cn(
              'flex size-10 shrink-0 items-center justify-center rounded-2xl',
              viewOnly ? 'bg-amber-500/25 text-amber-300' : 'bg-violet-500/15 text-violet-300',
            )}
          >
            {viewOnly ? <Eye className="size-5" /> : <Pencil className="size-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-extrabold text-zinc-50">
                {viewOnly ? 'Modo Visualización activo' : 'Modo Edición activo'}
              </p>
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase',
                  viewOnly ? 'bg-amber-400 text-zinc-950' : 'bg-emerald-500/20 text-emerald-300',
                )}
              >
                {viewOnly ? 'Bloqueado' : 'Editable'}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-zinc-300">
              {viewOnly
                ? 'La edición está desactivada en toda la app: puedes consultar fichas, crear y jugar partidas o entrar al Salón sin riesgo de borrar ni modificar nada.'
                : autoLockMins > 0 && remainingMin !== null
                  ? `Puedes editar fichas, cartas, jugadores y ajustes. Pasará solo a Modo Visualización tras ${autoLockMins} min sin cambios (quedan ~${remainingMin} min).`
                  : 'Puedes editar fichas, cartas, jugadores y ajustes (cambio automático desactivado: solo manual).'}
            </p>
          </div>
        </div>

        {!viewOnly && (
          <div className="rounded-2xl border border-line bg-surface-2/45 p-2.5 text-xs">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="font-bold text-zinc-200">Auto-activar Modo Visualización tras inactividad:</span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={1440}
                  aria-label="Minutos personalizados"
                  value={autoLockMins}
                  onChange={(e) => setAutoLockMins(Math.max(0, Number(e.target.value) || 0))}
                  className="field h-7 w-16 px-2 text-right font-mono text-xs"
                />
                <span className="text-[11px] text-zinc-400">min</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  [5, '5 min'],
                  [15, '15 min'],
                  [30, '30 min'],
                  [60, '1 h'],
                  [0, 'Nunca'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setAutoLockMins(val);
                    toast.success(
                      val === 0
                        ? 'Bloqueo automático desactivado (solo manual)'
                        : `Modo Visualización automático fijado en ${label}`,
                    );
                  }}
                  className={cn(
                    'rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors',
                    autoLockMins === val
                      ? 'border-violet-400 bg-violet-600 text-white'
                      : 'border-line bg-surface text-zinc-300 hover:bg-surface-3',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        <Button
          type="button"
          variant={viewOnly ? 'primary' : 'secondary'}
          className={cn(
            'h-11 w-full text-xs font-extrabold sm:text-sm',
            viewOnly && 'bg-amber-500 text-zinc-950 hover:bg-amber-400',
          )}
          onClick={() => {
            const next = !viewOnly;
            setViewOnly(next);
            toast.success(
              next
                ? '🔒 Modo Visualización activado: solo lectura y juego'
                : '✏️ Modo Edición activado: ya puedes volver a editar',
            );
          }}
        >
          {viewOnly ? (
            <>
              <Unlock className="size-4" /> Volver a Modo Edición
            </>
          ) : (
            <>
              <Lock className="size-4" /> Poner app en Modo Visualización
            </>
          )}
        </Button>
      </div>

      {/* 2. DESHACER CAMBIOS RECIENTES */}
      <div className="card flex flex-col justify-between gap-3 p-4">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-cyan-500/15 text-cyan-300">
              <Undo2 className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="text-sm font-extrabold text-zinc-50">Deshacer cambios</p>
                {undoItems.length > 0 && (
                  <span className="rounded-full border border-cyan-400/40 bg-cyan-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-200">
                    {undoItems.length} {undoItems.length === 1 ? 'cambio' : 'cambios'}
                  </span>
                )}
              </div>
              {latest ? (
                <p className="mt-1 truncate text-xs text-zinc-300" title={latest.label}>
                  Último: <b className="text-cyan-200">{latest.label}</b> ({shortDate(latest.createdAt)})
                </p>
              ) : (
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  Si borras una carta por error, editas un juego o eliminas un jugador, pulsa aquí para revertirlo al
                  instante.
                </p>
              )}
            </div>
          </div>

          {undoItems.length > 1 && (
            <button
              type="button"
              onClick={() => setHistoryOpen((o) => !o)}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-line bg-surface-2 px-2.5 py-1.5 text-[11px] font-bold text-zinc-200 hover:bg-surface-3"
            >
              <History className="size-3.5 text-cyan-400" />
              {historyOpen ? 'Ocultar' : 'Historial'}
            </button>
          )}
        </div>

        <Button
          type="button"
          variant="secondary"
          disabled={!latest || undoBusy || viewOnly}
          className="h-11 w-full border-cyan-500/40 bg-cyan-500/15 text-xs font-extrabold text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-40 sm:text-sm"
          onClick={() => void handleUndo()}
        >
          <Undo2 className="size-4" />
          {viewOnly
            ? 'Activa Modo Edición para deshacer'
            : latest
              ? `Deshacer último cambio (${latest.label.slice(0, 34)}${latest.label.length > 34 ? '…' : ''})`
              : 'Sin cambios pendientes de deshacer'}
        </Button>

        {historyOpen && undoItems.length > 0 && (
          <div className="space-y-1.5 border-t border-line pt-2.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Últimas modificaciones registradas (puedes revertir cualquiera):</span>
              <button
                type="button"
                disabled={viewOnly}
                onClick={async () => {
                  const ok = await confirm({
                    title: '¿Vaciar el historial de deshacer?',
                    description: 'Tus datos actuales se mantendrán tal cual, pero se limpiará la lista de pasos anteriores.',
                    confirmLabel: 'Vaciar historial',
                  });
                  if (ok) {
                    await clearAllUndoHistory();
                    setHistoryOpen(false);
                  }
                }}
                className="text-rose-400 hover:underline disabled:opacity-40"
              >
                Limpiar lista
              </button>
            </div>
            <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
              {undoItems.map((item) => (
                <li
                  key={item.seq}
                  className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/50 px-2.5 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-zinc-100">{item.label}</p>
                    <p className="text-[10px] text-zinc-400">{shortDate(item.createdAt)}</p>
                  </div>
                  <button
                    type="button"
                    disabled={undoBusy || viewOnly}
                    onClick={() => void handleUndo(item.seq)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-cyan-600/25 px-2.5 py-1 text-[11px] font-bold text-cyan-200 hover:bg-cyan-600/40 disabled:opacity-40"
                  >
                    <Undo2 className="size-3" /> Revertir
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

function PlayersTab({ viewOnly }: { viewOnly: boolean }) {
  const { data: players = [] } = usePlayers();
  const [editing, setEditing] = useState<Player | null | undefined>(undefined);
  const invalidate = useInvalidate();
  const confirm = useConfirm();
  const favs = players.filter((p) => p.favorite);

  async function move(p: Player, d: -1 | 1) {
    if (viewOnly) return;
    const ids = favs.map((f) => f.id);
    const i = ids.indexOf(p.id);
    [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
    await api.players.order(ids);
    await invalidate(keys.players);
  }

  async function remove(p: Player) {
    if (viewOnly) return;
    const ok = await confirm({
      title: `¿Eliminar a ${p.name}?`,
      description: 'Sus partidas jugadas se conservan, pero dejará de aparecer en las estadísticas.',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    await api.players.remove(p.id);
    await invalidate(keys.players, keys.stats);
    toast(`${p.name} eliminado`);
  }

  return (
    <div>
      {!viewOnly && (
        <Button className="h-11 w-full" onClick={() => setEditing(null)}>
          <Plus className="size-4" /> Nuevo jugador
        </Button>
      )}
      <p className="mt-3 mb-3 text-xs text-zinc-500">
        ⭐ Los jugadores habituales se usan con «crea una partida… con los jugadores habituales», en este orden.
      </p>
      {players.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">Todavía no hay jugadores.</p>
      ) : (
        <ul className="space-y-2">
          {players.map((p) => {
            const fi = favs.findIndex((f) => f.id === p.id);
            return (
              <li key={p.id} className="card flex items-center gap-3 px-3 py-2.5">
                <PlayerAvatar avatar={p.avatar} color={p.color} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate font-bold">
                    {p.name} {p.favorite && <Star className="size-3.5 fill-amber-400 text-amber-400" />}
                  </p>
                  {p.favorite && <p className="text-xs text-zinc-500">Habitual nº {fi + 1}</p>}
                </div>
                {!viewOnly && p.favorite && (
                  <div className="flex flex-col">
                    <button
                      aria-label={`Subir a ${p.name}`}
                      disabled={fi === 0}
                      onClick={() => void move(p, -1)}
                      className="text-zinc-400 disabled:opacity-25"
                    >
                      <ChevronUp className="size-4" />
                    </button>
                    <button
                      aria-label={`Bajar a ${p.name}`}
                      disabled={fi === favs.length - 1}
                      onClick={() => void move(p, 1)}
                      className="text-zinc-400 disabled:opacity-25"
                    >
                      <ChevronDown className="size-4" />
                    </button>
                  </div>
                )}
                {!viewOnly && (
                  <>
                    <button
                      aria-label={`Editar ${p.name}`}
                      onClick={() => setEditing(p)}
                      className="rounded-lg p-2 text-zinc-400 hover:bg-surface-2"
                    >
                      <Pencil className="size-4" />
                    </button>
                    <button
                      aria-label={`Eliminar ${p.name}`}
                      onClick={() => void remove(p)}
                      className="rounded-lg p-2 text-zinc-400 hover:bg-surface-2"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!viewOnly && (
        <PlayerFormDialog open={editing !== undefined} player={editing} onClose={() => setEditing(undefined)} />
      )}
    </div>
  );
}

function BackupCard({ viewOnly }: { viewOnly: boolean }) {
  const backup = getBackup();
  const fileRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const confirm = useConfirm();
  if (!backup) return null;

  function download() {
    const blob = new Blob([JSON.stringify(backup!.export(), null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fun-party-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function upload(file: File | undefined) {
    if (!file || viewOnly) return;
    const ok = await confirm({
      title: '¿Importar la copia JSON?',
      description: 'Se sustituirán todos los jugadores, juegos y partidas de este dispositivo.',
      confirmLabel: 'Importar',
      danger: true,
    });
    if (fileRef.current) fileRef.current.value = '';
    if (!ok) return;
    try {
      await backup!.import(JSON.parse(await file.text()));
      await qc.invalidateQueries();
      toast.success('Copia importada');
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo leer el archivo');
    }
  }

  return (
    <div className="card mt-6 p-4">
      <p className="font-bold">Copia de seguridad local (JSON)</p>
      <p className="mt-1 text-sm text-zinc-400">
        Todos los datos viven en el IndexedDB de este navegador. Puedes exportar un archivo JSON manual o usar la
        pestaña <b>Nube</b> para sincronizar PC ↔ Móvil cifrado.
      </p>
      <div className={cn('mt-3 grid gap-2', viewOnly ? 'grid-cols-1' : 'grid-cols-2')}>
        <Button variant="secondary" onClick={download}>
          <Download className="size-4" /> Exportar copia JSON
        </Button>
        {!viewOnly && (
          <Button variant="secondary" onClick={() => fileRef.current?.click()}>
            <Upload className="size-4" /> Importar
          </Button>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => void upload(e.target.files?.[0])}
      />
    </div>
  );
}

function MatchesTab({ viewOnly }: { viewOnly: boolean }) {
  const { data: matches = [] } = useMatches();
  const invalidate = useInvalidate();
  const confirm = useConfirm();

  async function remove(id: string, name: string) {
    if (viewOnly) return;
    const ok = await confirm({
      title: `¿Eliminar la partida de ${name}?`,
      description: 'Podrás revertirlo desde el botón Deshacer cambios de Ajustes.',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    await api.matches.remove(id);
    await invalidate(keys.matches, keys.stats);
    toast(`Partida de ${name} eliminada`);
  }

  return (
    <>
      {!matches.length && <p className="py-6 text-center text-sm text-zinc-500">Todavía no hay partidas.</p>}
      <ul className="space-y-2">
        {matches.map((m) => {
          const winners = m.players.filter((p) => m.winner_ids.includes(p.id)).map((p) => p.name);
          return (
            <li key={m.id} className="card flex items-center gap-3 px-3 py-2.5">
              <Link to={`/partida/${m.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                <span className="text-2xl">{m.game_emoji}</span>
                <div className="min-w-0">
                  <p className="truncate font-semibold">
                    {m.game_name}
                    {m.match_origin === 'arcade' && (
                      <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        Salón
                      </span>
                    )}
                  </p>
                  <p className="truncate text-xs text-zinc-500">
                    {shortDate(m.created_at)} · {m.status === 'finished' ? `🏆 ${joinNames(winners)}` : 'En curso'}
                  </p>
                </div>
              </Link>
              {!viewOnly && (
                <button
                  aria-label="Eliminar partida"
                  onClick={() => void remove(m.id, m.game_name)}
                  className="rounded-lg p-2 text-zinc-400 hover:bg-surface-2"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <BackupCard viewOnly={viewOnly} />
    </>
  );
}

function ViewOnlyLockedNotice({ sectionName }: { sectionName: string }) {
  const [, setViewOnly] = useViewOnlyMode();
  return (
    <div className="card flex flex-col items-center gap-3 border-amber-400/40 bg-amber-500/10 p-6 text-center">
      <Lock className="size-8 text-amber-300" />
      <div>
        <p className="text-base font-extrabold text-zinc-50">«{sectionName}» bloqueado en Modo Visualización</p>
        <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-300">
          Para modificar esta configuración o importar/borrar datos, vuelve a activar el Modo Edición arriba.
        </p>
      </div>
      <Button
        size="sm"
        className="bg-amber-500 text-zinc-950 hover:bg-amber-400"
        onClick={() => {
          setViewOnly(false);
          toast.success('✏️ Modo Edición activado');
        }}
      >
        <Unlock className="size-4" /> Volver a Modo Edición
      </Button>
    </div>
  );
}

export default function Settings() {
  const [params, setParams] = useSearchParams();
  const [viewOnly] = useViewOnlyMode();
  const rawTab = params.get('tab') ?? '';
  const tab: Tab = VALID_TABS.includes(rawTab as Tab) ? (rawTab as Tab) : 'jugadores';

  return (
    <div>
      <PageHeader eyebrow={`Configuración general · v${APP_VERSION}`} title="Ajustes" />

      {/* Panel permanente arriba en Ajustes: Modo Visualización / Edición + Deshacer Cambios */}
      <ViewModeAndUndoDeck />

      <Tabs
        className="mb-4 overflow-x-auto"
        value={tab}
        onChange={(t) => setParams({ tab: t }, { replace: true })}
        options={[
          { value: 'jugadores', label: 'Jugadores' },
          { value: 'juegos', label: 'Juegos' },
          { value: 'importar', label: 'Importar JSON' },
          { value: 'temas', label: 'Temas y Logo' },
          { value: 'pantalla', label: 'Pantalla' },
          { value: 'ia', label: 'IA' },
          { value: 'nube', label: 'Nube' },
          { value: 'voz', label: 'Voz' },
          { value: 'partidas', label: 'Partidas' },
          { value: 'espacio', label: 'Espacio DB' },
          { value: 'logs', label: 'Logs' },
        ]}
      />
      {tab === 'jugadores' && <PlayersTab viewOnly={viewOnly} />}
      {tab === 'juegos' && <GamesManager />}
      {tab === 'importar' && (viewOnly ? <ViewOnlyLockedNotice sectionName="Importar / Exportar JSON" /> : <GamesImportExportSettings />)}
      {tab === 'temas' && (viewOnly ? <ViewOnlyLockedNotice sectionName="Temas y Logo" /> : <ThemeLogoSettings />)}
      {tab === 'pantalla' && <DisplaySettings />}
      {tab === 'ia' && (viewOnly ? <ViewOnlyLockedNotice sectionName="Claves y Proveedores IA" /> : <AiSettings />)}
      {tab === 'nube' && (viewOnly ? <ViewOnlyLockedNotice sectionName="Configuración de Nube" /> : <CloudSyncSettings />)}
      {tab === 'voz' && (viewOnly ? <ViewOnlyLockedNotice sectionName="Comandos de Voz" /> : <VoiceSettings />)}
      {tab === 'partidas' && <MatchesTab viewOnly={viewOnly} />}
      {tab === 'espacio' && (viewOnly ? <ViewOnlyLockedNotice sectionName="Gestión de Espacio y Limpieza DB" /> : <StorageSettings />)}
      {tab === 'logs' && <DiagnosticLogsSettings />}
    </div>
  );
}
