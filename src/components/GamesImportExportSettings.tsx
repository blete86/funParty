import { Check, Copy, Download, FileJson, FolderUp, Sparkles, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { keys, useGames, useInvalidate } from '../hooks/queries';
import { api } from '../lib/api';
import { extractBggId, extractImagesFromAnyWebUrl, fetchBggDetails, searchOpenWebGameImages } from '../lib/bgg';
import {
  buildMasterGameTemplateObject,
  exportGamesToJsonObject,
  parseImportedGamesJson,
} from '../lib/gameTemplate';
import { cn, ensureVibrantGameColor, norm } from '../lib/utils';
import { GameIcon } from './GameIcon';
import { Button } from './ui/Button';

export function GamesImportExportSettings() {
  const { data: games = [] } = useGames();
  const invalidate = useInvalidate();
  const fileRef = useRef<HTMLInputElement>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [overwriteExisting, setOverwriteExisting] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lastImportReport, setLastImportReport] = useState<string | null>(null);

  function downloadJson(obj: unknown, filename: string) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleDownloadTemplate() {
    downloadJson(buildMasterGameTemplateObject(), 'plantilla-juego-ia-fun-party.json');
    toast.success('Plantilla JSON Maestra descargada');
  }

  async function handleCopyAiInstructionsAndTemplate() {
    try {
      const tpl = JSON.stringify(buildMasterGameTemplateObject(), null, 2);
      const text = `Rellena la siguiente plantilla JSON oficial de Fun Party para el juego "[ESCRIBE AQUÍ EL NOMBRE DEL JUEGO]" siguiendo todas las especificaciones internas de "_instrucciones_para_la_IA" y devuélveme el archivo .JSON listo para descargar:\n\n${tpl}`;
      await navigator.clipboard.writeText(text);
      toast.success('Prompt + Plantilla JSON copiados al portapapeles');
    } catch {
      toast.error('No se pudo copiar; descarga el archivo de plantilla con el botón izquierdo.');
    }
  }

  async function importFromFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setLastImportReport(null);
    try {
      const rawText = await file.text();
      const items = parseImportedGamesJson(rawText);

      let created = 0;
      let updated = 0;

      for (const rawGame of items) {
        const name = String(rawGame.name ?? '').trim();
        if (!name) continue;
        const existing = games.find((g) => norm(g.name) === norm(name));

        let imgs = Array.isArray(rawGame.images)
          ? (rawGame.images as unknown[]).filter((u): u is string => typeof u === 'string' && Boolean(u.trim()))
          : [];
        let cover =
          typeof rawGame.image_url === 'string' && rawGame.image_url.trim()
            ? rawGame.image_url.trim()
            : imgs[0] ?? null;

        // Si el JSON de la IA viene sin portada o sin galería de imágenes, las buscamos automáticamente ahora mismo!
        const rulesUrlStr = typeof rawGame.rules_url === 'string' ? rawGame.rules_url.trim() : '';
        const bggIdNum =
          (typeof rawGame.bgg_id === 'number' && rawGame.bgg_id > 0 ? rawGame.bgg_id : null) ??
          (rulesUrlStr ? extractBggId(rulesUrlStr) : null);

        if (!cover || imgs.length === 0) {
          toast.message(`Buscando portada e imágenes reales para «${name}»…`);
          if (bggIdNum) {
            const det = await fetchBggDetails(bggIdNum, name);
            if (det?.images?.length) {
              imgs = Array.from(new Set([...imgs, ...det.images]));
              if (!cover) cover = det.imageUrl ?? det.images[0] ?? null;
            }
          }
          if ((!cover || imgs.length < 2) && rulesUrlStr && /^https?:\/\//i.test(rulesUrlStr)) {
            const fromUrl = await extractImagesFromAnyWebUrl(rulesUrlStr);
            if (fromUrl.length) {
              imgs = Array.from(new Set([...imgs, ...fromUrl]));
              if (!cover) cover = fromUrl[0] ?? null;
            }
          }
          if (!cover || imgs.length === 0) {
            const openImgs = await searchOpenWebGameImages(name);
            if (openImgs.length) {
              imgs = Array.from(new Set([...imgs, ...openImgs]));
              if (!cover) cover = openImgs[0] ?? null;
            }
          }
        }

        // Si estamos actualizando un juego que ya tenía imágenes locales válidas y el JSON traía images:[], conservamos las que hubiera si la búsqueda no encontró nuevas
        if (!cover && existing?.image_url) cover = existing.image_url;
        if (imgs.length === 0 && existing?.images?.length) imgs = existing.images;

        const vibrantColor = ensureVibrantGameColor(
          typeof rawGame.color === 'string' ? rawGame.color : existing?.color,
          name,
        );

        const payload: Record<string, unknown> = {
          ...rawGame,
          name,
          color: vibrantColor,
          ...(bggIdNum ? { bgg_id: bggIdNum } : {}),
          image_url: cover,
          images: cover && !imgs.includes(cover) ? [cover, ...imgs] : imgs,
          ai_status: 'ready',
          ai_error: null,
        };

        if (existing && overwriteExisting) {
          await api.games.update(existing.id, payload);
          updated++;
        } else if (existing && !overwriteExisting) {
          await api.games.create({ ...payload, name: `${name} (Importado)` });
          created++;
        } else {
          await api.games.create(payload);
          created++;
        }
      }

      await invalidate(keys.games);
      const msg = `Importación completada: ${created} ${created === 1 ? 'juego nuevo' : 'juegos nuevos'} y ${updated} ${updated === 1 ? 'actualizado' : 'actualizados'}.`;
      setLastImportReport(msg);
      toast.success(msg);
    } catch (e) {
      toast.error((e as Error).message || 'El archivo JSON no tiene un formato válido');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleExportSelected(onlySelected: boolean) {
    const targetGames = onlySelected ? games.filter((g) => selectedIds.has(g.id)) : games;
    if (!targetGames.length) return toast.message('Selecciona al menos un juego para exportar.');
    const stamp = new Date().toISOString().slice(0, 10);
    const fname =
      targetGames.length === 1
        ? `${norm(targetGames[0].name).replace(/\s+/g, '-')}-funparty.json`
        : `juegos-funparty-${stamp}.json`;
    downloadJson(exportGamesToJsonObject(targetGames), fname);
    toast.success(`Exportados ${targetGames.length} ${targetGames.length === 1 ? 'juego' : 'juegos'} a JSON`);
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-[20px] border border-violet-500/35 bg-violet-500/10 p-4 text-sm text-zinc-100">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-violet-400" />
        <p>
          Descarga la <b>Plantilla JSON Maestra</b> y pásasela a cualquier IA (ChatGPT, Claude, Gemini…) pidiéndole el
          juego o lista de juegos que quieras. La plantilla lleva dentro todas las instrucciones paso a paso para que te
          devuelva el archivo `.json` relleno con portada, componentes, normas concisas, reglamento PDF y cartas
          especiales listo para subir aquí.
        </p>
      </div>

      <div className="card space-y-3 p-4">
        <p className="text-sm font-bold text-zinc-100">1. Plantilla JSON oficial con especificaciones para IA</p>
        <p className="text-xs text-zinc-400">
          Incluye límites exactos de longitud para que la preparación y las reglas nunca queden eternas, más el esquema
          completo de puntuación, imágenes y miniaturas de cartas especiales.
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button onClick={handleDownloadTemplate}>
            <FileJson className="size-4" /> Descargar Plantilla JSON
          </Button>
          <Button variant="secondary" onClick={() => void handleCopyAiInstructionsAndTemplate()}>
            <Copy className="size-4" /> Copiar Prompt + Plantilla
          </Button>
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void importFromFile(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          'card space-y-3 border-2 border-dashed p-4 transition-colors',
          dragging ? 'border-violet-400 bg-violet-500/15' : 'border-line',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-bold text-zinc-100">2. Importar juegos desde archivo JSON</p>
          <FolderUp className="size-4 text-violet-400" />
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
          <input
            type="checkbox"
            checked={overwriteExisting}
            onChange={(e) => setOverwriteExisting(e.target.checked)}
            className="size-4 accent-violet-500"
          />
          Si ya existe un juego con el mismo nombre, actualizar su ficha con los datos del JSON
        </label>

        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => void importFromFile(e.target.files?.[0])}
        />
        <Button className="h-11 w-full" onClick={() => fileRef.current?.click()} disabled={busy}>
          <Upload className="size-4" /> {busy ? 'Importando fichas…' : 'Seleccionar o arrastrar archivo .JSON'}
        </Button>

        {lastImportReport && (
          <p className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300">
            ✓ {lastImportReport}
          </p>
        )}
      </div>

      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-zinc-100">3. Exportar fichas de juegos a JSON</p>
            <p className="text-xs text-zinc-400">
              Exporta todo tu catálogo o marca solo los juegos concretos que quieras compartir o guardar.
            </p>
          </div>
          <div className="flex gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => handleExportSelected(false)}>
              <Download className="size-3.5" /> Exportar todos ({games.length})
            </Button>
            {selectedIds.size > 0 && (
              <Button size="sm" onClick={() => handleExportSelected(true)}>
                <Download className="size-3.5" /> Exportar selección ({selectedIds.size})
              </Button>
            )}
          </div>
        </div>

        <div className="grid max-h-64 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
          {games.map((g) => {
            const checked = selectedIds.has(g.id);
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => toggleSelect(g.id)}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left text-xs transition-colors',
                  checked
                    ? 'border-violet-500 bg-violet-500/15 text-zinc-50'
                    : 'border-line bg-surface-2/40 text-zinc-300 hover:bg-surface-2',
                )}
              >
                <GameIcon game={g} className="size-8 shrink-0 text-base" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{g.name}</p>
                  <p className="truncate text-[10px] text-zinc-400">
                    {(g.special_cards?.length ?? 0) > 0 ? `${g.special_cards!.length} cartas esp. · ` : ''}
                    {g.images.length} fotos
                  </p>
                </div>
                <span
                  className={cn(
                    'flex size-4 shrink-0 items-center justify-center rounded border',
                    checked ? 'border-violet-500 bg-violet-600 text-white' : 'border-line-strong',
                  )}
                >
                  {checked && <Check className="size-3 stroke-[3]" />}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
