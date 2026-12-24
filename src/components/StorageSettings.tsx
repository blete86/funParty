import { useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Database,
  Download,
  FileText,
  HardDrive,
  ImageIcon,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { keys, useGames, useInvalidate, useMatches } from '../hooks/queries';
import { api } from '../lib/api';
import { clearDiagnosticLogs, getDiagnosticLogs } from '../lib/diagnostics';
import { getBackup } from '../lib/local/backup';
import { clearAllLocalPdfs, combineExtractedPdfTexts, deleteLocalPdfById, listAllLocalPdfsMeta, listLocalGamePdfs, type StoredPdfMeta } from '../lib/pdfStore';
import { Button } from './ui/Button';
import { useConfirm } from './ui/Confirm';

function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function StorageSettings() {
  const { data: games = [] } = useGames();
  const { data: matches = [] } = useMatches();
  const invalidate = useInvalidate();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);

  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [requestingPersist, setRequestingPersist] = useState(false);
  const [quotaInfo, setQuotaInfo] = useState<{ usage: number; quota: number } | null>(null);
  const [pdfsMeta, setPdfsMeta] = useState<StoredPdfMeta[]>([]);
  const [swCacheBytes, setSwCacheBytes] = useState<number>(0);

  const refreshMetrics = useCallback(async () => {
    try {
      if (navigator.storage?.persisted) {
        setPersisted(await navigator.storage.persisted());
      }
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        setQuotaInfo({ usage: est.usage ?? 0, quota: est.quota ?? 0 });
      }
    } catch {
      // ignore
    }

    setPdfsMeta(await listAllLocalPdfsMeta());

    try {
      if ('caches' in window) {
        const names = await caches.keys();
        let total = 0;
        for (const n of names) {
          const c = await caches.open(n);
          const reqs = await c.keys();
          total += reqs.length * 42 * 1024;
        }
        setSwCacheBytes(total);
      }
    } catch {
      setSwCacheBytes(0);
    }
  }, []);

  useEffect(() => {
    void refreshMetrics();
  }, [refreshMetrics, games.length, matches.length]);

  async function handleActivatePersistence() {
    if (!navigator.storage?.persist) {
      return toast.error('Este navegador no soporta la API de almacenamiento persistente.');
    }
    setRequestingPersist(true);
    try {
      const granted = await navigator.storage.persist();
      setPersisted(granted);
      if (granted) {
        toast.success('Persistencia de IndexedDB activada y protegida por el navegador');
      } else {
        toast.message(
          'El navegador aún no concedió persistencia permanente (en Chrome/Android se concede automáticamente al instalar la PWA en pantalla de inicio).',
        );
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRequestingPersist(false);
    }
  }

  const pdfTotalBytes = pdfsMeta.reduce((acc, p) => acc + (p.storedBytes || 0), 0);
  const embeddedImagesBytes = games.reduce((acc, g) => {
    let b = g.image_url?.startsWith('data:') ? g.image_url.length : 0;
    for (const im of g.images ?? []) if (im.startsWith('data:')) b += im.length;
    for (const sc of g.special_cards ?? []) if (sc.image?.startsWith('data:')) b += sc.image.length;
    return acc + b;
  }, 0);
  const gamesJsonBytes = new Blob([JSON.stringify(games)]).size - embeddedImagesBytes;
  const matchesBytes = new Blob([JSON.stringify(matches)]).size;
  const logsBytes = new Blob([JSON.stringify(getDiagnosticLogs())]).size;
  const finishedMatches = matches.filter((m) => m.status === 'finished');

  const computedAppBytes = Math.max(
    quotaInfo?.usage ?? 0,
    pdfTotalBytes + embeddedImagesBytes + Math.max(0, gamesJsonBytes) + matchesBytes + logsBytes,
  );
  const usagePct =
    quotaInfo && quotaInfo.quota > 0 ? Math.min(100, (computedAppBytes / quotaInfo.quota) * 100) : 0;

  async function handleDeleteSinglePdf(meta: StoredPdfMeta) {
    await deleteLocalPdfById(meta.id);
    const remaining = await listLocalGamePdfs(meta.gameId);
    const names = remaining.map((p) => p.label || p.fileName);
    const combinedText = combineExtractedPdfTexts(remaining);
    await api.games.update(meta.gameId, {
      local_pdf_names: names,
      local_pdf_name: names[0] ?? null,
      rules_pdf_text: combinedText,
    });
    await invalidate(keys.games, keys.game(meta.gameId));
    await refreshMetrics();
    toast(`PDF «${meta.label || meta.fileName}» eliminado`);
  }

  async function handleClearAllPdfs() {
    const ok = await confirm({
      title: '¿Eliminar todos los reglamentos PDF locales?',
      description: 'Los enlaces URL y el texto indexado para la IA se conservarán; solo se borrarán los archivos PDF pesados de este dispositivo.',
      confirmLabel: 'Borrar PDFs locales',
      danger: true,
    });
    if (!ok) return;
    await clearAllLocalPdfs();
    const affectedGames = Array.from(new Set(pdfsMeta.map((m) => m.gameId)));
    for (const gid of affectedGames) {
      await api.games.update(gid, { local_pdf_name: null, local_pdf_names: [], rules_pdf_text: '' }).catch(() => {});
    }
    await invalidate(keys.games);
    await refreshMetrics();
    toast.success('Espacio de PDFs locales liberado');
  }

  async function handleCleanEmbeddedImages() {
    const ok = await confirm({
      title: '¿Limpiar fotos subidas en local (Base64)?',
      description: 'Se conservarán todas las imágenes por enlace URL (BoardGameGeek / tiendas), eliminando solo las fotos pesadas incrustadas manualmente.',
      confirmLabel: 'Liberar fotos locales',
      danger: true,
    });
    if (!ok) return;
    for (const g of games) {
      const cleanImgs = (g.images ?? []).filter((u) => !u.startsWith('data:'));
      const cleanCover = g.image_url?.startsWith('data:') ? cleanImgs[0] ?? null : g.image_url;
      const cleanCards = (g.special_cards ?? []).map((c) =>
        c.image?.startsWith('data:') ? { ...c, image: null } : c,
      );
      if (
        cleanImgs.length !== g.images.length ||
        cleanCover !== g.image_url ||
        JSON.stringify(cleanCards) !== JSON.stringify(g.special_cards ?? [])
      ) {
        await api.games.update(g.id, { images: cleanImgs, image_url: cleanCover, special_cards: cleanCards });
      }
    }
    await invalidate(keys.games);
    await refreshMetrics();
    toast.success('Fotos locales incrustadas limpiadas');
  }

  async function handlePurgeFinishedMatches() {
    if (!finishedMatches.length) return;
    const ok = await confirm({
      title: `¿Limpiar ${finishedMatches.length} partidas terminadas?`,
      description: 'Las partidas en curso no se tocarán. Ten en cuenta que el Dashboard calcula las estadísticas sobre el historial guardado.',
      confirmLabel: 'Eliminar terminadas',
      danger: true,
    });
    if (!ok) return;
    for (const m of finishedMatches) {
      await api.matches.remove(m.id);
    }
    await invalidate(keys.matches, keys.stats);
    await refreshMetrics();
    toast.success('Historial de partidas terminadas limpiado');
  }

  async function handleClearCachesAndLogs() {
    clearDiagnosticLogs();
    try {
      if ('caches' in window) {
        const names = await caches.keys();
        await Promise.all(names.map((n) => caches.delete(n)));
      }
    } catch {
      // ignore
    }
    await refreshMetrics();
    toast.success('Caché temporal y logs limpiados');
  }

  const backup = getBackup();
  function downloadFullBackup() {
    if (!backup) return;
    const blob = new Blob([JSON.stringify(backup.export(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fun-party-backup-completo-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function uploadFullBackup(file: File | undefined) {
    if (!file || !backup) return;
    const ok = await confirm({
      title: '¿Restaurar copia de seguridad completa?',
      description: 'Sustituirá todos los jugadores, juegos y partidas actuales de este dispositivo.',
      confirmLabel: 'Restaurar todo',
      danger: true,
    });
    if (fileRef.current) fileRef.current.value = '';
    if (!ok) return;
    try {
      await backup.import(JSON.parse(await file.text()));
      await qc.invalidateQueries();
      await refreshMetrics();
      toast.success('Copia completa restaurada');
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="space-y-4">
      <div className="card space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-emerald-400" />
            <div>
              <p className="font-bold text-zinc-100">Persistencia de IndexedDB</p>
              <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">
                Evita que el navegador o el móvil borren automáticamente tu base de datos local cuando el dispositivo
                tenga poco espacio libre.
              </p>
            </div>
          </div>

          {persisted ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300">
              <CheckCircle2 className="size-3.5" /> Activa
            </span>
          ) : (
            <Button size="sm" onClick={() => void handleActivatePersistence()} disabled={requestingPersist}>
              Activar persistencia
            </Button>
          )}
        </div>
      </div>

      <div className="card space-y-3.5 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="size-4 text-violet-400" />
            <p className="font-bold text-zinc-100">Espacio en IndexedDB y almacenamiento local</p>
          </div>
          <button
            type="button"
            onClick={() => void refreshMetrics()}
            className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs text-zinc-300 hover:bg-surface-2"
          >
            <RefreshCw className="size-3" /> Actualizar
          </button>
        </div>

        <div className="rounded-2xl border border-line bg-surface-2/50 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-extrabold text-zinc-50">{fmtBytes(computedAppBytes)}</span>
            {quotaInfo && quotaInfo.quota > 0 && (
              <span className="text-xs text-zinc-400">
                de {fmtBytes(quotaInfo.quota)} disponibles ({usagePct < 0.1 ? '<0.1' : usagePct.toFixed(1)}%)
              </span>
            )}
          </div>
          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-surface-3">
            <div
              className="h-full rounded-full bg-violet-500 transition-all"
              style={{ width: `${Math.max(2, usagePct)}%` }}
            />
          </div>
        </div>

        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/35 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <FileText className="size-4 shrink-0 text-violet-400" />
              <div className="min-w-0">
                <p className="font-bold text-zinc-200">Reglamentos PDF locales ({pdfsMeta.length})</p>
                <p className="truncate text-[11px] text-zinc-400">{fmtBytes(pdfTotalBytes)}</p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={pdfsMeta.length === 0}
              onClick={() => void handleClearAllPdfs()}
            >
              <Trash2 className="size-3.5" /> Limpiar PDFs
            </Button>
          </div>

          {pdfsMeta.length > 0 && (
            <div className="space-y-1 pl-4">
              {pdfsMeta.map((m) => {
                const gName = games.find((g) => g.id === m.gameId)?.name ?? 'Juego';
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-lg border border-line/60 bg-surface px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="truncate text-zinc-300">
                      <b>{gName}:</b> {m.label || m.fileName} ({fmtBytes(m.storedBytes)})
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSinglePdf(m)}
                      className="ml-2 shrink-0 text-rose-400 hover:underline"
                    >
                      Quitar
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/35 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <ImageIcon className="size-4 shrink-0 text-cyan-400" />
              <div>
                <p className="font-bold text-zinc-200">Fotos subidas en local (Base64)</p>
                <p className="text-[11px] text-zinc-400">
                  {fmtBytes(embeddedImagesBytes)} · Fichas texto: {fmtBytes(Math.max(0, gamesJsonBytes))}
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={embeddedImagesBytes === 0}
              onClick={() => void handleCleanEmbeddedImages()}
            >
              <Trash2 className="size-3.5" /> Limpiar fotos
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/35 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Trophy className="size-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-bold text-zinc-200">
                  Partidas guardadas ({matches.length} total · {finishedMatches.length} terminadas)
                </p>
                <p className="text-[11px] text-zinc-400">{fmtBytes(matchesBytes)}</p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={finishedMatches.length === 0}
              onClick={() => void handlePurgeFinishedMatches()}
            >
              <Trash2 className="size-3.5" /> Borrar terminadas
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/35 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Database className="size-4 shrink-0 text-emerald-400" />
              <div>
                <p className="font-bold text-zinc-200">Caché PWA y Logs de diagnóstico</p>
                <p className="text-[11px] text-zinc-400">
                  Logs: {fmtBytes(logsBytes)} {swCacheBytes > 0 ? `· Caché aprox: ${fmtBytes(swCacheBytes)}` : ''}
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => void handleClearCachesAndLogs()}>
              <Trash2 className="size-3.5" /> Vaciar caché/logs
            </Button>
          </div>
        </div>
      </div>

      {backup && (
        <div className="card space-y-2.5 p-4">
          <p className="text-sm font-bold text-zinc-100">Copia de seguridad completa del dispositivo (JSON)</p>
          <p className="text-xs text-zinc-400">
            Exporta o restaura de golpe todos tus jugadores, catálogo de juegos y partidas históricas.
          </p>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button variant="secondary" onClick={downloadFullBackup}>
              <Download className="size-4" /> Exportar todo
            </Button>
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              <Upload className="size-4" /> Restaurar todo
            </Button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => void uploadFullBackup(e.target.files?.[0])}
          />
        </div>
      )}
    </div>
  );
}
