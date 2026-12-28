import { Check, ExternalLink, FileText, Globe, Loader2, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { keys, useInvalidate } from '../hooks/queries';
import { useViewOnlyMode } from '../lib/editLock';
import { api } from '../lib/api';
import {
  combineExtractedPdfTexts,
  createPdfId,
  deleteLocalPdfById,
  listLocalGamePdfs,
  processAndCompressUploadedPdf,
  renameLocalGamePdf,
  saveLocalGamePdf,
  searchOfficialRulebookPdfs,
  type StoredGamePdf,
} from '../lib/pdfStore';
import type { Game, RulePdfLink } from '../lib/types';
import { cn } from '../lib/utils';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function normalizeUrlPdfs(game: Game): RulePdfLink[] {
  const list: RulePdfLink[] = [...(game.rules_pdfs ?? [])];
  const legacyUrl = game.rules_pdf_url?.trim();
  if (legacyUrl && !list.some((x) => x.url === legacyUrl)) {
    list.unshift({
      id: 'pdf-url-legacy',
      title: legacyUrl.split('/').pop()?.replace(/\.pdf.*$/i, '') || 'Reglamento oficial (URL)',
      url: legacyUrl,
    });
  }
  return list;
}

type ActiveSelection = { kind: 'local'; id: string } | { kind: 'url'; id: string } | null;

export function RulebookPdfDialog({
  game,
  open,
  onClose,
  readOnly = false,
}: {
  game: Game;
  open: boolean;
  onClose: () => void;
  readOnly?: boolean;
}) {
  const [globalViewOnly] = useViewOnlyMode();
  const isReadOnly = readOnly || globalViewOnly;
  const [localPdfs, setLocalPdfs] = useState<StoredGamePdf[]>([]);
  const [selected, setSelected] = useState<ActiveSelection>(null);
  const [activeBlobUrl, setActiveBlobUrl] = useState<string | null>(null);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [newUrlTitle, setNewUrlTitle] = useState('');
  const [newUrlInput, setNewUrlInput] = useState('');
  const [compressOnUpload, setCompressOnUpload] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [webCandidates, setWebCandidates] = useState<{ title: string; url: string }[]>([]);

  const fileRef = useRef<HTMLInputElement>(null);
  const invalidate = useInvalidate();

  const urlPdfs = useMemo(() => normalizeUrlPdfs(game), [game]);

  useEffect(() => {
    if (!open) return;
    setWebCandidates([]);
    setRenamingId(null);
    let cancelled = false;

    void listLocalGamePdfs(game.id).then((list) => {
      if (cancelled) return;
      setLocalPdfs(list);
      if (list.length > 0) {
        setSelected({ kind: 'local', id: list[0].id });
      } else {
        const urls = normalizeUrlPdfs(game);
        setSelected(urls[0] ? { kind: 'url', id: urls[0].id } : null);
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, game.id]);

  // Gestionar ObjectURL del PDF local seleccionado actualmente
  useEffect(() => {
    if (!open || !selected || selected.kind !== 'local') {
      setActiveBlobUrl(null);
      return;
    }
    const found = localPdfs.find((p) => p.id === selected.id);
    if (!found?.blob) {
      setActiveBlobUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(found.blob);
    setActiveBlobUrl(objUrl);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [open, selected, localPdfs]);

  async function syncLocalPdfsMetadataToGame(nextLocalList: StoredGamePdf[]) {
    const names = nextLocalList.map((p) => p.label || p.fileName);
    const combinedText = combineExtractedPdfTexts(nextLocalList);
    await api.games.update(game.id, {
      local_pdf_names: names,
      local_pdf_name: names[0] ?? null,
      ...(combinedText ? { rules_pdf_text: combinedText } : nextLocalList.length === 0 ? { rules_pdf_text: '' } : {}),
    });
    await invalidate(keys.games, keys.game(game.id));
  }

  async function handleFilesUpload(fileList: FileList | File[] | null) {
    const files = Array.from(fileList ?? []).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (!files.length) {
      if (fileList && fileList.length > 0) toast.error('Selecciona archivos en formato .PDF');
      return;
    }

    setBusyMsg(`Procesando ${files.length === 1 ? 'PDF' : `${files.length} PDFs`}…`);
    try {
      const newlyAdded: StoredGamePdf[] = [];
      let savedOrigTotal = 0;
      let savedFinalTotal = 0;

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const prefix = files.length > 1 ? `(${i + 1}/${files.length}) ` : '';
        const res = await processAndCompressUploadedPdf(file, {
          compress: compressOnUpload,
          onProgress: (m) => setBusyMsg(`${prefix}${m}`),
        });

        savedOrigTotal += res.originalBytes;
        savedFinalTotal += res.finalBytes;

        const rec: StoredGamePdf = {
          id: createPdfId(game.id),
          gameId: game.id,
          label: file.name.replace(/\.pdf$/i, '') || `Reglamento ${localPdfs.length + i + 1}`,
          fileName: file.name,
          mimeType: 'application/pdf',
          originalBytes: res.originalBytes,
          storedBytes: res.finalBytes,
          extractedText: res.extractedText,
          savedAt: new Date().toISOString(),
          blob: res.blob,
        };
        await saveLocalGamePdf(rec);
        newlyAdded.push(rec);
      }

      const updatedList = [...localPdfs, ...newlyAdded];
      setLocalPdfs(updatedList);
      if (newlyAdded[0]) {
        setSelected({ kind: 'local', id: newlyAdded[0].id });
      }
      await syncLocalPdfsMetadataToGame(updatedList);

      const savings =
        savedOrigTotal > savedFinalTotal * 1.06
          ? ` (${fmtSize(savedOrigTotal)} → ${fmtSize(savedFinalTotal)})`
          : ` (${fmtSize(savedFinalTotal)})`;
      toast.success(
        `${newlyAdded.length === 1 ? 'Reglamento PDF añadido' : `${newlyAdded.length} reglamentos PDF añadidos`}${savings}`,
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyMsg(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleRemoveLocalPdf(pdf: StoredGamePdf) {
    await deleteLocalPdfById(pdf.id);
    const remaining = localPdfs.filter((p) => p.id !== pdf.id);
    setLocalPdfs(remaining);
    await syncLocalPdfsMetadataToGame(remaining);

    if (selected?.kind === 'local' && selected.id === pdf.id) {
      if (remaining[0]) setSelected({ kind: 'local', id: remaining[0].id });
      else if (urlPdfs[0]) setSelected({ kind: 'url', id: urlPdfs[0].id });
      else setSelected(null);
    }
    toast(`PDF «${pdf.label}» eliminado`);
  }

  async function handleConfirmRename(pdfId: string) {
    const clean = renameDraft.trim();
    setRenamingId(null);
    if (!clean) return;

    if (selected?.kind === 'local') {
      const updated = await renameLocalGamePdf(pdfId, clean);
      if (updated) {
        const nextList = localPdfs.map((p) => (p.id === pdfId ? updated : p));
        setLocalPdfs(nextList);
        await syncLocalPdfsMetadataToGame(nextList);
        toast.success('Nombre del PDF actualizado');
      }
    } else if (selected?.kind === 'url') {
      const nextUrls = urlPdfs.map((u) => (u.id === pdfId ? { ...u, title: clean } : u));
      await api.games.update(game.id, {
        rules_pdfs: nextUrls,
        rules_pdf_url: nextUrls[0]?.url ?? '',
      });
      await invalidate(keys.games, keys.game(game.id));
      toast.success('Título del enlace PDF actualizado');
    }
  }

  async function handleAddUrlPdf(urlRaw = newUrlInput, titleRaw = newUrlTitle) {
    const cleanUrl = urlRaw.trim();
    if (!cleanUrl) return;
    if (!/^https?:\/\//i.test(cleanUrl)) {
      return toast.error('El enlace del PDF debe empezar por https://');
    }
    if (urlPdfs.some((x) => x.url === cleanUrl)) {
      return toast.message('Ese enlace PDF ya está añadido a este juego');
    }
    const newItem: RulePdfLink = {
      id: `pdf-url-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      title:
        titleRaw.trim() ||
        decodeURIComponent(cleanUrl.split('/').pop() || '')
          .replace(/\.pdf.*$/i, '')
          .slice(0, 80) ||
        `Reglamento URL ${urlPdfs.length + 1}`,
      url: cleanUrl,
    };
    const nextUrls = [...urlPdfs, newItem];
    await api.games.update(game.id, {
      rules_pdfs: nextUrls,
      rules_pdf_url: nextUrls[0]?.url ?? '',
    });
    await invalidate(keys.games, keys.game(game.id));
    setNewUrlInput('');
    setNewUrlTitle('');
    setSelected({ kind: 'url', id: newItem.id });
    toast.success(`Enlace PDF «${newItem.title}» añadido`);
  }

  async function handleRemoveUrlPdf(item: RulePdfLink) {
    const remaining = urlPdfs.filter((u) => u.id !== item.id);
    await api.games.update(game.id, {
      rules_pdfs: remaining,
      rules_pdf_url: remaining[0]?.url ?? '',
    });
    await invalidate(keys.games, keys.game(game.id));

    if (selected?.kind === 'url' && selected.id === item.id) {
      if (localPdfs[0]) setSelected({ kind: 'local', id: localPdfs[0].id });
      else if (remaining[0]) setSelected({ kind: 'url', id: remaining[0].id });
      else setSelected(null);
    }
    toast(`Enlace PDF «${item.title}» eliminado`);
  }

  async function handleWebSearch() {
    setBusyMsg('Buscando reglamentos PDF oficiales…');
    try {
      const hits = await searchOfficialRulebookPdfs(game.name, game.manufacturer);
      setWebCandidates(hits);
      if (hits.length === 0) {
        toast.message('No se encontraron enlaces .pdf directos; puedes subir tus archivos PDF arriba.');
      } else {
        toast.success(`${hits.length} PDFs encontrados. Toca los que quieras añadir a la lista.`);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyMsg(null);
    }
  }

  const activeLocal = selected?.kind === 'local' ? localPdfs.find((p) => p.id === selected.id) ?? null : null;
  const activeUrlDoc = selected?.kind === 'url' ? urlPdfs.find((u) => u.id === selected.id) ?? null : null;
  const totalDocs = localPdfs.length + urlPdfs.length;

  const activeViewerHref = activeLocal ? activeBlobUrl : activeUrlDoc?.url ?? null;
  const activeTitle = activeLocal ? activeLocal.label : activeUrlDoc?.title ?? '';
  const activeId = activeLocal?.id ?? activeUrlDoc?.id ?? null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Reglamentos PDF · ${game.name}`}
      description="Puedes subir y consultar varios PDFs por juego (reglamento base, expansiones, FAQ o resúmenes de turno)."
      className="max-w-2xl"
    >
      <div
        className="space-y-3.5 pt-2"
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!isReadOnly) void handleFilesUpload(e.dataTransfer.files);
        }}
      >
        {/* Selector de documentos PDF cuando hay 1 o varios */}
        {totalDocs > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-bold text-zinc-300">
              Documentos disponibles ({totalDocs}) · Toca uno para verlo:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {localPdfs.map((pdf) => {
                const isAct = selected?.kind === 'local' && selected.id === pdf.id;
                return (
                  <button
                    key={pdf.id}
                    type="button"
                    onClick={() => {
                      setSelected({ kind: 'local', id: pdf.id });
                      setRenamingId(null);
                    }}
                    className={cn(
                      'inline-flex max-w-full items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all',
                      isAct
                        ? 'border-violet-500 bg-violet-600 text-white shadow-sm'
                        : 'border-line-strong bg-surface-2/60 text-zinc-200 hover:bg-surface-2',
                    )}
                  >
                    <FileText className="size-3.5 shrink-0" />
                    <span className="max-w-[180px] truncate">{pdf.label}</span>
                    <span className={cn('font-mono text-[10px]', isAct ? 'text-violet-100' : 'text-zinc-400')}>
                      ({fmtSize(pdf.storedBytes)})
                    </span>
                  </button>
                );
              })}

              {urlPdfs.map((uDoc) => {
                const isAct = selected?.kind === 'url' && selected.id === uDoc.id;
                return (
                  <button
                    key={uDoc.id}
                    type="button"
                    onClick={() => {
                      setSelected({ kind: 'url', id: uDoc.id });
                      setRenamingId(null);
                    }}
                    className={cn(
                      'inline-flex max-w-full items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all',
                      isAct
                        ? 'border-violet-500 bg-violet-600 text-white shadow-sm'
                        : 'border-line-strong bg-surface-2/60 text-zinc-200 hover:bg-surface-2',
                    )}
                  >
                    <Globe className="size-3.5 shrink-0" />
                    <span className="max-w-[180px] truncate">{uDoc.title}</span>
                    <span className={cn('font-mono text-[10px]', isAct ? 'text-violet-100' : 'text-zinc-400')}>
                      (URL)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Visor del PDF seleccionado actualmente */}
        {activeViewerHref && activeId ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2/60 px-3 py-2 text-xs">
              {renamingId === activeId ? (
                <form
                  className="flex min-w-0 flex-1 items-center gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleConfirmRename(activeId);
                  }}
                >
                  <input
                    autoFocus
                    className="field h-8 flex-1 px-2.5 text-xs"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    placeholder="Ej. Reglamento Base, Expansión..."
                  />
                  <button
                    type="submit"
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white"
                  >
                    <Check className="size-3.5" /> OK
                  </button>
                </form>
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <FileText className="size-4 shrink-0 text-violet-400" />
                  <span className="truncate font-bold text-zinc-100">{activeTitle}</span>
                  {!isReadOnly && (
                    <button
                      type="button"
                      title="Cambiar título de este PDF"
                      onClick={() => {
                        setRenameDraft(activeTitle);
                        setRenamingId(activeId);
                      }}
                      className="rounded-md p-1 text-zinc-400 hover:bg-surface-3 hover:text-zinc-100"
                    >
                      <Pencil className="size-3.5" />
                    </button>
                  )}
                </div>
              )}

              <div className="flex shrink-0 items-center gap-1.5">
                <a
                  href={activeViewerHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-violet-600 px-2.5 text-xs font-bold text-white hover:bg-violet-500"
                >
                  <ExternalLink className="size-3.5" /> Abrir completo
                </a>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() =>
                      activeLocal ? void handleRemoveLocalPdf(activeLocal) : activeUrlDoc && void handleRemoveUrlPdf(activeUrlDoc)
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2 text-xs text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="size-3.5" /> Eliminar
                  </button>
                )}
              </div>
            </div>

            <div className="h-[48dvh] w-full overflow-hidden rounded-2xl border border-line bg-black/20">
              <iframe
                key={activeId}
                title={activeTitle}
                src={
                  activeLocal
                    ? activeViewerHref
                    : `https://docs.google.com/viewer?url=${encodeURIComponent(activeViewerHref)}&embedded=true`
                }
                className="h-full w-full border-0"
              />
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-line-strong py-6 text-center text-xs text-zinc-400">
            Este juego aún no tiene reglamentos PDF. Sube uno o varios archivos `.pdf` abajo o búscalos en la web.
          </div>
        )}

        {game.rules_pdf_text && (
          <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] text-emerald-300">
            ✓ Texto combinado de tus PDFs indexado ({Math.round(game.rules_pdf_text.length / 100) / 10}k caracteres)
            listo para responder dudas por voz («Duda: …»).
          </p>
        )}

        {!isReadOnly && (
          <>
            {/* Subir uno o varios archivos PDF locales (también con Drag & Drop) */}
        <div
          className={cn(
            'space-y-2.5 rounded-2xl border-2 border-dashed p-3 transition-colors',
            dragging ? 'border-violet-400 bg-violet-500/15' : 'border-line bg-surface-2/35',
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-200">
              <input
                type="checkbox"
                checked={compressOnUpload}
                onChange={(e) => setCompressOnUpload(e.target.checked)}
                className="size-4 accent-violet-500"
              />
              Comprimir PDFs al subirlos para ahorrar espacio en IndexedDB
            </label>
          </div>

          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,.pdf"
            multiple
            className="hidden"
            onChange={(e) => void handleFilesUpload(e.target.files)}
          />
          <Button className="h-10 w-full" onClick={() => fileRef.current?.click()} disabled={Boolean(busyMsg)}>
            {busyMsg ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            {busyMsg || 'Añadir uno o varios archivos PDF (o arrástralos aquí)'}
          </Button>
        </div>

        {/* Añadir enlaces URL de PDF + Buscador automático */}
        <div className="space-y-2.5 rounded-2xl border border-line bg-surface-2/35 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-zinc-200">Añadir PDF por enlace URL</p>
            <button
              type="button"
              disabled={Boolean(busyMsg)}
              onClick={() => void handleWebSearch()}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-400 hover:underline"
            >
              <Globe className="size-3.5" /> Buscar PDFs con IA/Web
            </button>
          </div>

          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              void handleAddUrlPdf();
            }}
          >
            <input
              className="field h-9 text-xs sm:w-40"
              placeholder="Título (ej. Expansión)"
              value={newUrlTitle}
              onChange={(e) => setNewUrlTitle(e.target.value)}
            />
            <div className="flex flex-1 gap-2">
              <input
                className="field h-9 flex-1 text-xs"
                placeholder="https://.../reglamento.pdf"
                value={newUrlInput}
                onChange={(e) => setNewUrlInput(e.target.value)}
              />
              <Button type="submit" variant="secondary" className="h-9 shrink-0 px-3 text-xs" disabled={!newUrlInput.trim()}>
                <Plus className="size-3.5" /> Añadir URL
              </Button>
            </div>
          </form>

          {webCandidates.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="text-[11px] text-zinc-400">Toca cualquier PDF encontrado para añadirlo al juego:</p>
              {webCandidates.map((cand) => {
                const already = urlPdfs.some((u) => u.url === cand.url);
                return (
                  <div
                    key={cand.url}
                    className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-2.5 py-2 text-xs"
                  >
                    <button
                      type="button"
                      disabled={already}
                      onClick={() => void handleAddUrlPdf(cand.url, cand.title)}
                      className={cn(
                        'min-w-0 flex-1 truncate text-left font-semibold',
                        already ? 'text-emerald-400' : 'text-zinc-200 hover:text-violet-300',
                      )}
                    >
                      {already ? '✓ ' : '+ 📄 '}
                      {cand.title}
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
                );
              })}
            </div>
          )}
        </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
