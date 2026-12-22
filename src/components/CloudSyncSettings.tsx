import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  History,
  LifeBuoy,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  Stethoscope,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  diagnoseCloudVault,
  FUNPARTY_WORKER_SNIPPET,
  getCloudSyncStatus,
  getLatestLocalPreSyncMeta,
  undoLastLocalSync,
  type LocalSafetyMeta,
  loadCloudCredentials,
  onCloudSyncStateChange,
  runEncryptedCloudSync,
  saveCloudCredentials,
  type SyncMode,
} from '../lib/cloudSync';
import { cn } from '../lib/utils';
import { VOICE_CONFIG_EVENT } from '../lib/voiceConfig';
import { Button } from './ui/Button';
import { useConfirm } from './ui/Confirm';

export function CloudSyncSettings() {
  const qc = useQueryClient();
  const confirm = useConfirm();

  const initial = loadCloudCredentials();
  const [workerUrl, setWorkerUrl] = useState(initial.workerBaseUrl);
  const [syncToken, setSyncToken] = useState(initial.syncToken);
  const [masterPass, setMasterPass] = useState(initial.masterPass);
  const [rememberMaster, setRememberMaster] = useState(initial.rememberMaster);
  const [includeApis, setIncludeApis] = useState(initial.includeApis);
  const [autoSync, setAutoSync] = useState(initial.autoSync);

  const [showToken, setShowToken] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busyMode, setBusyMode] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncStatus, setSyncStatus] = useState(() => getCloudSyncStatus());
  const [safetyMeta, setSafetyMeta] = useState<LocalSafetyMeta | null>(null);

  useEffect(() => {
    void getLatestLocalPreSyncMeta().then(setSafetyMeta);
    return onCloudSyncStateChange((st) => {
      setSyncStatus(st);
      void getLatestLocalPreSyncMeta().then(setSafetyMeta);
    });
  }, []);

  function persistCurrent() {
    const creds = {
      workerBaseUrl: workerUrl.trim(),
      syncToken: syncToken.trim(),
      masterPass: masterPass.trim(),
      rememberMaster,
      includeApis,
      autoSync,
    };
    saveCloudCredentials(creds);
    return creds;
  }

  function handleSave() {
    persistCurrent();
    toast.success('Configuración de Nube y Worker guardada en este dispositivo');
  }

  async function handleDiagnose() {
    const creds = persistCurrent();
    setBusyMode('diag');
    setStatusMsg(null);
    try {
      const msg = await diagnoseCloudVault(creds);
      setStatusMsg({ ok: true, text: msg });
      toast.success('Diagnóstico completado');
    } catch (e) {
      const msg = (e as Error).message;
      setStatusMsg({ ok: false, text: msg });
      toast.error(msg);
    } finally {
      setBusyMode(null);
    }
  }

  async function handleLocalUndo() {
    if (!safetyMeta) return;
    const ok = await confirm({
      title: '¿Deshacer la última sincronización en este dispositivo?',
      description: `Restaurará tus datos locales exactamente a como estaban el ${new Date(safetyMeta.savedAt).toLocaleString('es-ES')} antes de sincronizar (${safetyMeta.gamesCount} juegos, ${safetyMeta.playersCount} jugadores, ${safetyMeta.matchesCount} partidas).`,
      confirmLabel: 'Restaurar estado local',
    });
    if (!ok) return;
    setBusyMode('local-undo');
    setStatusMsg(null);
    try {
      const msg = await undoLastLocalSync(async () => {
        window.dispatchEvent(new Event(VOICE_CONFIG_EVENT));
        await qc.resetQueries();
      });
      setStatusMsg({ ok: true, text: msg });
      toast.success(msg);
    } catch (e) {
      const msg = (e as Error).message;
      setStatusMsg({ ok: false, text: msg });
      toast.error(msg);
    } finally {
      setBusyMode(null);
    }
  }

  async function handleSync(mode: SyncMode) {
    if (mode === 'push') {
      const ok = await confirm({
        title: '¿Forzar subida a la nube?',
        description:
          'Sustituirá la bóveda de Cloudflare KV por los datos actuales de este dispositivo (se guardará una copia previa _prev por seguridad).',
        confirmLabel: 'Subir ahora',
      });
      if (!ok) return;
    } else if (mode === 'pull' || mode === 'restore-prev') {
      const ok = await confirm({
        title: mode === 'restore-prev' ? '¿Restaurar copia previa (_prev)?' : '¿Forzar descarga desde la nube?',
        description: 'Sustituirá los jugadores, juegos y partidas locales por los almacenados en Cloudflare KV.',
        confirmLabel: 'Restaurar',
        danger: true,
      });
      if (!ok) return;
    }

    const creds = persistCurrent();
    setBusyMode(mode);
    setStatusMsg(null);
    try {
      const msg = await runEncryptedCloudSync(mode, creds, async () => {
        window.dispatchEvent(new Event(VOICE_CONFIG_EVENT));
        await qc.resetQueries();
      });
      setStatusMsg({ ok: true, text: msg });
      toast.success(msg);
    } catch (e) {
      const msg = (e as Error).message;
      setStatusMsg({ ok: false, text: msg });
      toast.error(msg);
    } finally {
      setBusyMode(null);
    }
  }

  async function copyWorkerCode() {
    try {
      await navigator.clipboard.writeText(FUNPARTY_WORKER_SNIPPET);
      setCopied(true);
      toast.success('Código del Worker copiado al portapapeles');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error('No se pudo copiar automáticamente. Revisa scripts/cloudflare-worker-funparty.js');
    }
  }

  const busy = Boolean(busyMode) || syncStatus.syncing;

  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-[18px] border border-cyan-500/30 bg-cyan-500/10 p-4 text-sm text-cyan-100">
        <Lock className="mt-0.5 size-4 shrink-0 text-cyan-300" />
        <div className="space-y-1">
          <p className="font-bold text-cyan-50">Sincronización Cifrada PC ↔ Móvil (Zero-Knowledge)</p>
          <p className="text-xs leading-relaxed text-cyan-100/90">
            Tus jugadores, partidas, estadísticas, fichas personalizadas y (si quieres) tus claves API se cifran en tu
            dispositivo con <b>PBKDF2-SHA256 + AES-256-GCM</b> antes de salir a internet. Tu Contraseña Maestra jamás
            viaja por la red y Cloudflare KV (<code>FUNPARTY_KV</code>) solo ve texto cifrado indescifrable. Además,
            este mismo Worker actúa como puente CORS para <b>NVIDIA NIM</b>.
          </p>
        </div>
      </div>

      {/* Estado actual + Botón principal de Fusión Bidireccional */}
      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm">
            <Cloud className={cn('size-4', syncStatus.ready ? 'text-emerald-400' : 'text-zinc-500')} />
            <span className="font-semibold">{syncStatus.badgeText}</span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleDiagnose}
            disabled={busy || !workerUrl.trim()}
          >
            {busyMode === 'diag' ? <Loader2 className="size-3.5 animate-spin" /> : <Stethoscope className="size-3.5" />}
            Diagnosticar
          </Button>
        </div>

        <Button
          className="h-12 w-full text-base"
          onClick={() => handleSync('merge')}
          disabled={busy}
        >
          {busyMode === 'merge' || (syncStatus.syncing && !busyMode) ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}
          Sincronizar ahora (Fusión inteligente PC ↔ Móvil)
        </Button>

        <div className="grid grid-cols-3 gap-2">
          <Button variant="outline" size="sm" onClick={() => handleSync('push')} disabled={busy}>
            <ArrowUpFromLine className="size-3.5" /> Subir
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleSync('pull')} disabled={busy}>
            <ArrowDownToLine className="size-3.5" /> Descargar
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleSync('restore-prev')} disabled={busy}>
            <History className="size-3.5" /> Nube previa
          </Button>
        </div>

        {safetyMeta && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleLocalUndo()}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-left text-xs text-amber-200 transition-colors hover:bg-amber-500/20 disabled:opacity-50"
          >
            <span className="flex items-center gap-2 font-semibold">
              <LifeBuoy className="size-4 shrink-0 text-amber-400" />
              Deshacer última sincronización local ({new Date(safetyMeta.savedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })})
            </span>
            <span className="shrink-0 font-bold underline">Restaurar</span>
          </button>
        )}

        {statusMsg && (
          <p
            role="status"
            className={cn(
              'rounded-xl border px-3 py-2 text-xs leading-relaxed',
              statusMsg.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-200',
            )}
          >
            {statusMsg.text}
          </p>
        )}
      </div>

      {/* Formulario de credenciales: Worker URL + Cerradura 1 + Cerradura 2 */}
      <div className="card space-y-4 p-4">
        <div>
          <label className="label" htmlFor="cf-worker-url">
            1. URL de tu Cloudflare Worker (dedicado a Fun Party)
          </label>
          <input
            id="cf-worker-url"
            type="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://fun-party-sync.tu-subdominio.workers.dev"
            className="field font-mono text-xs"
            value={workerUrl}
            onChange={(e) => setWorkerUrl(e.target.value)}
          />
        </div>

        <div>
          <label className="label" htmlFor="cf-sync-token">
            2. Cerradura 1 · Token del Worker (<code>SYNC_SECRET</code>)
          </label>
          <div className="relative">
            <input
              id="cf-sync-token"
              type={showToken ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              placeholder="El mismo secreto SYNC_SECRET puesto en Cloudflare"
              className="field pr-11 font-mono text-sm"
              value={syncToken}
              onChange={(e) => setSyncToken(e.target.value)}
            />
            <button
              type="button"
              aria-label={showToken ? 'Ocultar token' : 'Mostrar token'}
              onClick={() => setShowToken((v) => !v)}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-zinc-400 hover:text-zinc-100"
            >
              {showToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="cf-master-pass">
            3. Cerradura 2 · Contraseña Maestra de Cifrado (mín. 8 caracteres)
          </label>
          <div className="relative">
            <input
              id="cf-master-pass"
              type={showPass ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              placeholder="Solo tú la conoces · Nunca sale de tu navegador"
              className="field pr-11 font-mono text-sm"
              value={masterPass}
              onChange={(e) => setMasterPass(e.target.value)}
            />
            <button
              type="button"
              aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              onClick={() => setShowPass((v) => !v)}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-zinc-400 hover:text-zinc-100"
            >
              {showPass ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>

        <div className="space-y-2 pt-1 text-xs">
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3 py-2.5">
            <span>Sincronización automática en segundo plano (recomendado manual al editar portadas)</span>
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => setAutoSync(e.target.checked)}
              className="size-4 accent-violet-500"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3 py-2.5">
            <span>Incluir mis claves de IA cifradas en la bóveda (PC ↔ Móvil)</span>
            <input
              type="checkbox"
              checked={includeApis}
              onChange={(e) => setIncludeApis(e.target.checked)}
              className="size-4 accent-violet-500"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3 py-2.5">
            <span>Recordar Contraseña Maestra en este dispositivo</span>
            <input
              type="checkbox"
              checked={rememberMaster}
              onChange={(e) => setRememberMaster(e.target.checked)}
              className="size-4 accent-violet-500"
            />
          </label>
        </div>

        <Button className="w-full" onClick={handleSave}>
          <Save className="size-4" /> Guardar credenciales
        </Button>
      </div>

      {/* Código del Worker listo para copiar a dash.cloudflare.com */}
      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-bold">Código del Cloudflare Worker</p>
            <p className="text-xs text-zinc-400">
              KV Binding requerido: <code className="text-violet-300">FUNPARTY_KV</code> · Secreto requerido:{' '}
              <code className="text-violet-300">SYNC_SECRET</code>
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={copyWorkerCode}>
            {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
            {copied ? 'Copiado' : 'Copiar código'}
          </Button>
        </div>
        <p className="text-xs leading-relaxed text-zinc-500">
          También tienes este archivo dentro del proyecto en{' '}
          <code className="text-zinc-300">scripts/cloudflare-worker-funparty.js</code>.
        </p>
      </div>
    </div>
  );
}
