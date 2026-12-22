import { ExternalLink, FileText, Globe, Loader2, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { keys, useInvalidate } from '../hooks/queries';
import { api } from '../lib/api';
import {
  deleteLocalGamePdf,
  getLocalGamePdf,
  processAndCompressUploadedPdf,
  saveLocalGamePdf,
  searchOfficialRulebookPdfs,
  type StoredGamePdf,
} from '../lib/pdfStore';
import type { Game } from '../lib/types';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function RulebookPdfDialog({
  game,
  open,
  onClose,
}: {
  game: Game;
  open: boolean;
  onClose: () => void;
}) {
  const [localPdf, setLocalPdf] = useState<StoredGamePdf | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [pdfUrlInput, setPdfUrlInput] = useState(game.rules_pdf_url ?? '');
  const [compressOnUpload, setCompressOnUpload] = useState(true);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [webCandidates, setWebCandidates] = useState<{ title: string; url: string }[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const invalidate = useInvalidate();

  useEffect(() => {
    if (!open) return;
    setPdfUrlInput(game.rules_pdf_url ?? '');
    setWebCandidates([]);
    let activeUrl: string | null = null;

    void getLocalGamePdf(game.id).then((rec) => {
      setLocalPdf(rec);
      if (rec?.blob) {
        activeUrl = URL.createObjectURL(rec.blob);
        setBlobUrl(activeUrl);
      } else {
        setBlobUrl(null);
      }
    });

    return () => {
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [open, game.id, game.rules_pdf_url]);

  async function handleFileUpload(file: File | undefined) {
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      return toast.error('Selecciona un archivo en formato .PDF');
    }

    setBusyMsg('Procesando PDF…');
    try {
      const res = await processAndCompressUploadedPdf(file, {
        compress: compressOnUpload,
        onProgress: setBusyMsg,
      });

      const rec: StoredGamePdf = {
        gameId: game.id,
        fileName: file.name,
        mimeType: 'application/pdf',
        originalBytes: res.originalBytes,
        storedBytes: res.finalBytes,
        savedAt: new Date().toISOString(),
        blob: res.blob,
      };
      await saveLocalGamePdf(rec);
      await api.games.update(game.id, {
        local_pdf_name: file.name,
        ...(res.extractedText ? { rules_pdf_text: res.extractedText } : {}),
      });
      await invalidate(keys.games, keys.game(game.id));

      if (blobUrl) URL.revokeObjectURL(blobUrl);
      setLocalPdf(rec);
      setBlobUrl(URL.createObjectURL(res.blob));

      const savings =
        res.wasCompressed && res.originalBytes > res.finalBytes
          ? ` (comprimido de ${fmtSize(res.originalBytes)} a ${fmtSize(res.finalBytes)})`
          : ` (${fmtSize(res.finalBytes)})`;
      toast.success(`Reglamento PDF guardado${savings}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyMsg(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleSaveUrl(urlToSave = pdfUrlInput) {
    const clean = urlToSave.trim();
    if (clean && !/^https?:\/\//i.test(clean)) {
      return toast.error('El enlace del PDF debe empezar por https://');
    }
    await api.games.update(game.id, { rules_pdf_url: clean });
    await invalidate(keys.games, keys.game(game.id));
    setPdfUrlInput(clean);
    toast.success(clean ? 'Enlace al reglamento PDF guardado' : 'Enlace PDF eliminado');
  }

  async function handleWebSearch() {
    setBusyMsg('Buscando reglamento PDF oficial…');
    try {
      const hits = await searchOfficialRulebookPdfs(game.name, game.manufacturer);
      setWebCandidates(hits);
      if (hits.length === 0) {
        toast.message('No se encontró un enlace .pdf directo; puedes subir tu propio PDF o pegar su URL.');
      } else {
        toast.success(`${hits.length} enlaces PDF encontrados. Toca uno para asignarlo.`);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyMsg(null);
    }
  }

  async function handleRemoveLocalPdf() {
    await deleteLocalGamePdf(game.id);
    await api.games.update(game.id, { local_pdf_name: null });
    await invalidate(keys.games, keys.game(game.id));
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    setLocalPdf(null);
    setBlobUrl(null);
    toast('PDF local eliminado de este dispositivo');
  }

  const activeViewerUrl = blobUrl || (game.rules_pdf_url?.trim() ? game.rules_pdf_url.trim() : null);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Reglamento PDF · ${game.name}`}
      description="Consulta el manual oficial, súbelo comprimido o enlaza su URL (en la nube viaja solo la URL y el texto para la IA)."
      className="max-w-2xl"
    >
      <div className="space-y-3.5 pt-2">
        {activeViewerUrl ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/60 px-3 py-2 text-xs">
              <span className="flex items-center gap-1.5 truncate font-semibold text-zinc-200">
                <FileText className="size-4 shrink-0 text-violet-400" />
                {localPdf
                  ? `${localPdf.fileName} (${fmtSize(localPdf.storedBytes)})`
                  : 'Reglamento oficial enlazado por URL'}
              </span>
              <div className="flex items-center gap-1.5">
                <a
                  href={activeViewerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-violet-600 px-2.5 text-xs font-bold text-white hover:bg-violet-500"
                >
                  <ExternalLink className="size-3.5" /> Abrir completo
                </a>
                {localPdf && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveLocalPdf()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2 text-xs text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="size-3.5" /> Quitar local
                  </button>
                )}
              </div>
            </div>

            <div className="h-[52dvh] w-full overflow-hidden rounded-2xl border border-line bg-black/20">
              <iframe
                title={`Reglamento de ${game.name}`}
                src={
                  blobUrl
                    ? blobUrl
                    : `https://docs.google.com/viewer?url=${encodeURIComponent(activeViewerUrl)}&embedded=true`
                }
                className="h-full w-full border-0"
              />
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-line-strong py-6 text-center text-xs text-zinc-400">
            Este juego aún no tiene reglamento PDF asignado. Súbelo desde tu dispositivo o búscalo abajo en 1 clic.
          </div>
        )}

        {game.rules_pdf_text && (
          <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-300">
            ✓ Texto del reglamento indexado ({Math.round(game.rules_pdf_text.length / 100) / 10}k caracteres) disponible
            para responder tus dudas por voz («Duda: …»).
          </p>
        )}

        <div className="space-y-2.5 rounded-2xl border border-line bg-surface-2/35 p-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-200">
            <input
              type="checkbox"
              checked={compressOnUpload}
              onChange={(e) => setCompressOnUpload(e.target.checked)}
              className="size-4 accent-violet-500"
            />
            Comprimir PDF al subirlo para ahorrar espacio en IndexedDB
          </label>

          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => void handleFileUpload(e.target.files?.[0])}
          />
          <Button className="h-10 w-full" onClick={() => fileRef.current?.click()} disabled={Boolean(busyMsg)}>
            {busyMsg ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            {busyMsg || 'Subir archivo PDF desde el dispositivo'}
          </Button>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-line bg-surface-2/35 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-zinc-200">URL del reglamento oficial PDF (se sincroniza en la nube)</p>
            <button
              type="button"
              disabled={Boolean(busyMsg)}
              onClick={() => void handleWebSearch()}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-400 hover:underline"
            >
              <Globe className="size-3.5" /> Buscar PDF con IA/Web
            </button>
          </div>

          <div className="flex gap-2">
            <input
              className="field h-10 flex-1 text-xs"
              placeholder="https://.../reglamento-oficial.pdf"
              value={pdfUrlInput}
              onChange={(e) => setPdfUrlInput(e.target.value)}
            />
            <Button variant="secondary" className="h-10 shrink-0" onClick={() => void handleSaveUrl()}>
              Guardar URL
            </Button>
          </div>

          {webCandidates.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="text-[11px] text-zinc-400">Toca un PDF encontrado para enlazarlo a la ficha:</p>
              {webCandidates.map((cand) => (
                <div
                  key={cand.url}
                  className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-2.5 py-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => void handleSaveUrl(cand.url)}
                    className="min-w-0 flex-1 truncate text-left font-semibold text-zinc-200 hover:text-violet-300"
                  >
                    📄 {cand.title}
                  </button>
                  <a
                    href={cand.url}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 text-[11px] text-violet-400 underline"
                  >
                    Ver
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
