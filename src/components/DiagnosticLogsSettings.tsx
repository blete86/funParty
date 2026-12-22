import { Activity, Copy, Download, FileJson, FileText, Loader2, Play, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { extractImagesFromAnyWebUrl, searchBggGames, searchOpenWebGameImages } from '../lib/bgg';
import {
  buildDiagnosticReportObject,
  buildDiagnosticReportText,
  clearDiagnosticLogs,
  logDiag,
  useDiagnosticLogs,
  type LogCategory,
} from '../lib/diagnostics';
import { cn } from '../lib/utils';
import { ResilientGameImg } from './ResilientGameImg';
import { Button } from './ui/Button';

export function DiagnosticLogsSettings() {
  const logs = useDiagnosticLogs();
  const [filterCat, setFilterCat] = useState<'all' | LogCategory>('all');
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [probeQuery, setProbeQuery] = useState('Exploding Minions');
  const [probing, setProbing] = useState(false);
  const [probeImages, setProbeImages] = useState<string[]>([]);

  const filtered = useMemo(() => {
    return [...logs]
      .reverse()
      .filter((e) => (filterCat === 'all' ? true : e.category === filterCat))
      .filter((e) => (onlyIssues ? e.level === 'error' || e.level === 'warn' : true));
  }, [logs, filterCat, onlyIssues]);

  function downloadFile(content: string, filename: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Archivo ${filename} exportado`);
  }

  function exportTxt() {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    downloadFile(buildDiagnosticReportText(), `fun-party-logs-${stamp}.txt`, 'text/plain;charset=utf-8');
  }

  function exportJson() {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    downloadFile(
      JSON.stringify(buildDiagnosticReportObject(), null, 2),
      `fun-party-logs-${stamp}.json`,
      'application/json;charset=utf-8',
    );
  }

  async function copyLogs() {
    try {
      await navigator.clipboard.writeText(buildDiagnosticReportText());
      toast.success('Informe de logs copiado al portapapeles');
    } catch {
      toast.error('No se pudo copiar al portapapeles; usa Exportar .TXT');
    }
  }

  async function runLiveProbe(e: React.FormEvent) {
    e.preventDefault();
    const q = probeQuery.trim();
    if (!q || probing) return;
    setProbing(true);
    setProbeImages([]);
    logDiag('info', 'system', 'diagnostic-probe:start', `=== INICIO DE PRUEBA DE DIAGNÓSTICO PARA: «${q}» ===`, {
      input: q,
    });
    try {
      if (/^https?:\/\//i.test(q)) {
        const imgs = await extractImagesFromAnyWebUrl(q);
        setProbeImages(imgs.slice(0, 8));
        toast.success(
          imgs.length
            ? `Prueba completada: ${imgs.length} imágenes extraídas`
            : '0 imágenes extraídas: exporta el fichero de log para analizar el motivo',
        );
      } else {
        const [hits, imgs] = await Promise.all([searchBggGames(q), searchOpenWebGameImages(q)]);
        const combined = Array.from(
          new Set([...hits.map((h) => h.thumbnail).filter((x): x is string => Boolean(x)), ...imgs]),
        );
        setProbeImages(combined.slice(0, 8));
        toast.success(
          combined.length
            ? `Prueba completada: ${hits.length} fichas y ${combined.length} imágenes encontradas`
            : '0 imágenes encontradas: exporta el fichero de log para revisarlo',
        );
      }
    } catch (err) {
      logDiag('error', 'system', 'diagnostic-probe:crash', (err as Error).message, { input: q });
      toast.error((err as Error).message);
    } finally {
      logDiag('info', 'system', 'diagnostic-probe:end', `=== FIN DE PRUEBA DE DIAGNÓSTICO PARA: «${q}» ===`);
      setProbing(false);
    }
  }

  const errCount = logs.filter((l) => l.level === 'error').length;
  const warnCount = logs.filter((l) => l.level === 'warn').length;

  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-[20px] border border-violet-500/35 bg-violet-500/10 p-4 text-sm text-zinc-100">
        <Activity className="mt-0.5 size-4 shrink-0 text-violet-400" />
        <p>
          Aquí quedan registrados todos los detalles técnicos de las búsquedas de juegos, extracción de imágenes,
          proxies CORS, Worker de Cloudflare e IA (ocultando siempre tus claves secretas). Puedes lanzar una prueba en
          vivo abajo y pulsar <b>Exportar .TXT</b> o <b>Exportar .JSON</b> para compartir el fichero de diagnóstico.
        </p>
      </div>

      {/* Banco de prueba rápida en 1 clic */}
      <div className="card space-y-3 p-4">
        <p className="text-sm font-bold text-zinc-100">1. Probar búsqueda de juegos e imágenes en vivo</p>
        <form onSubmit={runLiveProbe} className="flex flex-wrap gap-2">
          <input
            className="field h-10 min-w-[200px] flex-1 text-sm"
            placeholder="Nombre (ej. Exploding Minions) o URL de BGG / tienda..."
            value={probeQuery}
            onChange={(e) => setProbeQuery(e.target.value)}
          />
          <Button type="submit" className="h-10" disabled={probing || !probeQuery.trim()}>
            {probing ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />} Probar y registrar log
          </Button>
        </form>

        {probeImages.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs text-emerald-400">
              Vista previa de imágenes obtenidas y renderizadas ({probeImages.length}):
            </p>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
              {probeImages.map((src) => (
                <div key={src} className="aspect-square overflow-hidden rounded-xl border border-line bg-surface-2">
                  <ResilientGameImg src={src} className="h-full w-full object-cover" />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Acciones de exportación a fichero */}
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-zinc-100">2. Exportar fichero de Logs</p>
            <p className="text-xs text-zinc-400">
              {logs.length} eventos registrados · {errCount} errores · {warnCount} avisos
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              clearDiagnosticLogs();
              setProbeImages([]);
              toast('Historial de logs vaciado');
            }}
            disabled={!logs.length}
          >
            <Trash2 className="size-3.5" /> Limpiar
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Button onClick={exportTxt}>
            <FileText className="size-4" /> Exportar .TXT
          </Button>
          <Button variant="secondary" onClick={exportJson}>
            <FileJson className="size-4" /> Exportar .JSON
          </Button>
          <Button variant="outline" onClick={() => void copyLogs()}>
            <Copy className="size-4" /> Copiar texto
          </Button>
        </div>
      </div>

      {/* Visor filtrable de entradas de log */}
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <select
            aria-label="Filtrar categoría de log"
            className="field h-9 w-auto px-3 text-xs"
            value={filterCat}
            onChange={(e) => setFilterCat(e.target.value as typeof filterCat)}
          >
            <option value="all">Categoría: Todas ({logs.length})</option>
            <option value="images">Imágenes</option>
            <option value="bgg">Búsqueda BGG / Wikidata</option>
            <option value="proxy">Proxies CORS / Worker</option>
            <option value="img-render">Renderizado &lt;img&gt;</option>
            <option value="ai">IA</option>
            <option value="system">Sistema</option>
          </select>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={onlyIssues}
              onChange={(e) => setOnlyIssues(e.target.checked)}
              className="size-4 accent-violet-500"
            />
            Solo avisos y errores ({errCount + warnCount})
          </label>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line py-8 text-center text-xs text-zinc-500">
            Aún no hay eventos que mostrar. Pulsa arriba <b>«Probar y registrar log»</b> o intenta buscar un juego/imagen
            y aparecerá aquí todo el detalle paso a paso.
          </div>
        ) : (
          <div className="max-h-96 space-y-2 overflow-y-auto pr-1 font-mono text-xs">
            {filtered.map((entry) => (
              <div
                key={entry.id}
                className={cn(
                  'rounded-xl border p-2.5',
                  entry.level === 'error'
                    ? 'border-rose-500/45 bg-rose-500/10'
                    : entry.level === 'warn'
                      ? 'border-amber-500/40 bg-amber-500/10'
                      : 'border-line bg-surface-2/60',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                  <span
                    className={cn(
                      'font-bold uppercase',
                      entry.level === 'error'
                        ? 'text-rose-400'
                        : entry.level === 'warn'
                          ? 'text-amber-400'
                          : 'text-violet-400',
                    )}
                  >
                    [{entry.level}] [{entry.category}] {entry.action}
                    {entry.durationMs !== undefined ? ` · ${entry.durationMs}ms` : ''}
                  </span>
                  <span className="text-zinc-500">{entry.ts.slice(11, 23)}</span>
                </div>
                <p className="mt-1 break-words text-zinc-100">{entry.message}</p>
                {entry.details && (
                  <pre className="mt-1.5 overflow-x-auto rounded-lg bg-black/25 p-2 text-[10px] leading-relaxed whitespace-pre-wrap text-zinc-300">
                    {JSON.stringify(entry.details, null, 2)}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}

        {logs.length > 0 && (
          <button
            type="button"
            onClick={exportTxt}
            className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-line-strong bg-surface-2 text-xs font-bold text-zinc-200 hover:bg-surface-3"
          >
            <Download className="size-3.5" /> Descargar informe completo (.txt)
          </button>
        )}
      </div>
    </div>
  );
}
