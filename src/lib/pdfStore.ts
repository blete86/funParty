import { logDiag } from './diagnostics';

const PDF_DB_NAME = 'fun-party-pdfs';
const PDF_DB_VERSION = 2;
const LEGACY_STORE = 'pdfs';
const PDF_STORE = 'pdfs_v2';

export interface StoredGamePdf {
  id: string;
  gameId: string;
  label: string;
  fileName: string;
  mimeType: string;
  originalBytes: number;
  storedBytes: number;
  extractedText?: string;
  savedAt: string;
  blob: Blob;
}

export interface StoredPdfMeta {
  id: string;
  gameId: string;
  label: string;
  fileName: string;
  originalBytes: number;
  storedBytes: number;
  extractedText?: string;
  savedAt: string;
}


const DELETED_PDF_IDS_KEY = 'funparty.deleted_pdf_ids.v1';

export function getDeletedLocalPdfIds(): Record<string, number> {
  try {
    const raw = globalThis.localStorage?.getItem(DELETED_PDF_IDS_KEY);
    if (!raw) return {};
    const p = JSON.parse(raw);
    return p && typeof p === 'object' ? (p as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function setDeletedLocalPdfIds(map: Record<string, number>) {
  try {
    globalThis.localStorage?.setItem(DELETED_PDF_IDS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function markLocalPdfDeleted(pdfId: string) {
  const cur = getDeletedLocalPdfIds();
  cur[pdfId] = Date.now();
  setDeletedLocalPdfIds(cur);
}

let legacyMigrated = false;

function openPdfDbRaw(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PDF_DB_NAME, PDF_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PDF_STORE)) {
        const os = db.createObjectStore(PDF_STORE, { keyPath: 'id' });
        os.createIndex('by_game', 'gameId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function openPdfDb(): Promise<IDBDatabase> {
  const db = await openPdfDbRaw();
  if (!legacyMigrated && db.objectStoreNames.contains(LEGACY_STORE)) {
    legacyMigrated = true;
    try {
      const legacyItems = await new Promise<Array<Record<string, unknown>>>((res) => {
        const list: Array<Record<string, unknown>> = [];
        const tx = db.transaction(LEGACY_STORE, 'readonly');
        const curReq = tx.objectStore(LEGACY_STORE).openCursor();
        curReq.onsuccess = () => {
          const cur = curReq.result;
          if (!cur) return res(list);
          list.push(cur.value as Record<string, unknown>);
          cur.continue();
        };
        curReq.onerror = () => res(list);
      });

      if (legacyItems.length > 0) {
        await new Promise<void>((res) => {
          const tx = db.transaction([PDF_STORE, LEGACY_STORE], 'readwrite');
          const v2 = tx.objectStore(PDF_STORE);
          const v1 = tx.objectStore(LEGACY_STORE);
          for (const old of legacyItems) {
            const gid = String(old.gameId ?? '');
            const fname = String(old.fileName ?? 'reglamento.pdf');
            if (!gid || !(old.blob instanceof Blob)) continue;
            const migratedId = `legacy-${gid}`;
            v2.put({
              id: migratedId,
              gameId: gid,
              label: fname.replace(/\.pdf$/i, '') || 'Reglamento principal',
              fileName: fname,
              mimeType: String(old.mimeType ?? 'application/pdf'),
              originalBytes: Number(old.originalBytes) || old.blob.size,
              storedBytes: Number(old.storedBytes) || old.blob.size,
              savedAt: String(old.savedAt ?? new Date().toISOString()),
              blob: old.blob,
            } satisfies StoredGamePdf);
            v1.delete(gid);
          }
          tx.oncomplete = tx.onerror = () => res();
        });
      }
    } catch {
      // ignore legacy migration error
    }
  } else {
    legacyMigrated = true;
  }
  return db;
}

export function createPdfId(gameId: string): string {
  return `pdf-${gameId.slice(0, 12)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function saveLocalGamePdf(record: StoredGamePdf): Promise<void> {
  const db = await openPdfDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PDF_STORE, 'readwrite');
    tx.objectStore(PDF_STORE).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function renameLocalGamePdf(pdfId: string, newLabel: string): Promise<StoredGamePdf | null> {
  const existing = await getLocalPdfById(pdfId);
  if (!existing) return null;
  const updated: StoredGamePdf = {
    ...existing,
    label: newLabel.trim() || existing.fileName.replace(/\.pdf$/i, '') || 'Reglamento',
  };
  await saveLocalGamePdf(updated);
  return updated;
}

export async function getLocalPdfById(pdfId: string): Promise<StoredGamePdf | null> {
  try {
    const db = await openPdfDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(PDF_STORE, 'readonly');
      const req = tx.objectStore(PDF_STORE).get(pdfId);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as StoredGamePdf | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

/** Devuelve todos los reglamentos PDF subidos localmente para un juego concreto (ordenados por fecha). */
export async function listLocalGamePdfs(gameId: string): Promise<StoredGamePdf[]> {
  try {
    const db = await openPdfDb();
    return await new Promise((resolve, reject) => {
      const list: StoredGamePdf[] = [];
      const tx = db.transaction(PDF_STORE, 'readonly');
      const idx = tx.objectStore(PDF_STORE).index('by_game');
      const req = idx.openCursor(IDBKeyRange.only(gameId));
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) {
          db.close();
          list.sort((a, b) => (a.savedAt || '').localeCompare(b.savedAt || ''));
          resolve(list);
          return;
        }
        list.push(cur.value as StoredGamePdf);
        cur.continue();
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return [];
  }
}

/** Compatibilidad: devuelve el primer PDF local de un juego si existe. */
export async function getLocalGamePdf(gameId: string): Promise<StoredGamePdf | null> {
  const all = await listLocalGamePdfs(gameId);
  return all[0] ?? null;
}

export async function deleteLocalPdfById(pdfId: string, opts?: { recordTombstone?: boolean }): Promise<void> {
  if (opts?.recordTombstone !== false) markLocalPdfDeleted(pdfId);
  try {
    const db = await openPdfDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PDF_STORE, 'readwrite');
      tx.objectStore(PDF_STORE).delete(pdfId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // ignore
  }
}

/** Elimina todos los PDFs locales asociados a un juego concreto. */
export async function deleteAllLocalPdfsForGame(gameId: string): Promise<void> {
  const list = await listLocalGamePdfs(gameId);
  await Promise.all(list.map((p) => deleteLocalPdfById(p.id)));
}

export async function listAllLocalPdfsMeta(): Promise<StoredPdfMeta[]> {
  try {
    const db = await openPdfDb();
    return await new Promise((resolve, reject) => {
      const list: StoredPdfMeta[] = [];
      const tx = db.transaction(PDF_STORE, 'readonly');
      const req = tx.objectStore(PDF_STORE).openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) {
          db.close();
          list.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
          resolve(list);
          return;
        }
        const v = cur.value as StoredGamePdf;
        list.push({
          id: v.id,
          gameId: v.gameId,
          label: v.label || v.fileName,
          fileName: v.fileName,
          originalBytes: v.originalBytes,
          storedBytes: v.storedBytes ?? v.blob?.size ?? 0,
          extractedText: v.extractedText,
          savedAt: v.savedAt,
        });
        cur.continue();
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return [];
  }
}

export async function clearAllLocalPdfs(): Promise<void> {
  try {
    const db = await openPdfDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PDF_STORE, 'readwrite');
      tx.objectStore(PDF_STORE).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // ignore
  }
}

/** Combina el texto extraído de todos los PDFs subidos a un juego para que la IA responda dudas sobre reglamento base + expansiones. */
export function combineExtractedPdfTexts(pdfs: Pick<StoredGamePdf, 'label' | 'fileName' | 'extractedText'>[], maxTotalChars = 65000): string {
  const parts = pdfs
    .filter((p) => Boolean(p.extractedText?.trim()))
    .map((p) => `[PDF: ${p.label || p.fileName}]\n${p.extractedText!.trim()}`);
  return parts.join('\n\n').slice(0, maxTotalChars);
}

function decodePdfLiteral(s: string): string {
  return s
    .replace(/\\n/g, ' ')
    .replace(/\\r/g, ' ')
    .replace(/\\t/g, ' ')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}

async function tryInflateBytes(raw: Uint8Array): Promise<string | null> {
  for (const fmt of ['deflate', 'deflate-raw'] as const) {
    try {
      const ds = new DecompressionStream(fmt);
      const copy = new Uint8Array(raw.byteLength);
      copy.set(raw);
      const blob = new Blob([copy]);
      const stream = blob.stream().pipeThrough(ds);
      const ab = await new Response(stream).arrayBuffer();
      return new TextDecoder('latin1').decode(ab);
    } catch {
      // try next
    }
  }
  return null;
}

export async function extractPlainTextFromPdfBuffer(buf: ArrayBuffer, maxChars = 34000): Promise<string> {
  try {
    const bytes = new Uint8Array(buf);
    const latin = new TextDecoder('latin1').decode(bytes);
    const chunks: string[] = [];

    const collectFromContentStream = (content: string) => {
      for (const m of content.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")/g)) {
        const txt = decodePdfLiteral(m[1]);
        if (txt.trim().length > 1) chunks.push(txt);
      }
      for (const arrM of content.matchAll(/\[([^\]]{2,1500})\]\s*TJ/g)) {
        let line = '';
        for (const sub of arrM[1].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g)) {
          line += decodePdfLiteral(sub[1]);
        }
        if (line.trim().length > 1) chunks.push(line);
      }
    };

    if (latin.includes('BT') && latin.includes('ET')) {
      collectFromContentStream(latin);
    }

    if (typeof DecompressionStream !== 'undefined') {
      const streamRegex = /stream\r?\n/g;
      let match: RegExpExecArray | null;
      let count = 0;
      while ((match = streamRegex.exec(latin)) !== null && count < 85) {
        const startOffset = match.index + match[0].length;
        const endIdx = latin.indexOf('endstream', startOffset);
        if (endIdx < 0) break;
        const headerSlice = latin.slice(Math.max(0, match.index - 220), match.index);
        if (!/FlateDecode/i.test(headerSlice) || /Image|Subtype\s*\/Image/i.test(headerSlice)) {
          continue;
        }
        count++;
        let endOffset = endIdx;
        while (endOffset > startOffset && (bytes[endOffset - 1] === 10 || bytes[endOffset - 1] === 13)) {
          endOffset--;
        }
        const slice = bytes.subarray(startOffset, endOffset);
        if (slice.byteLength < 8 || slice.byteLength > 2_000_000) continue;

        const inflated = await tryInflateBytes(slice);
        if (inflated && inflated.includes('BT')) {
          collectFromContentStream(inflated);
        }
        if (chunks.join(' ').length >= maxChars) break;
      }
    }

    return chunks
      .join(' ')
      .replace(/\s+/g, ' ')
      .replace(/[^\x20-\x7E\xA1-\xFFÁÉÍÓÚÜÑáéíóúüñ¿¡€]/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .slice(0, maxChars);
  } catch {
    return '';
  }
}

function buildCompressedJpegPdf(
  pages: { jpegBytes: Uint8Array; widthPt: number; heightPt: number; pixelW: number; pixelH: number }[],
): Blob {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const offsets: number[] = [0];
  let cursor = 0;

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    parts.push(b);
    cursor += b.byteLength;
  };
  const pushBytes = (b: Uint8Array) => {
    const copy = new Uint8Array(b.byteLength);
    copy.set(b);
    parts.push(copy);
    cursor += copy.byteLength;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const totalObjs = 2 + pages.length * 3;
  const pageObjIds = pages.map((_, i) => 3 + i * 3);

  offsets[1] = cursor;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets[2] = cursor;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`);

  pages.forEach((p, i) => {
    const pageId = 3 + i * 3;
    const contentId = 4 + i * 3;
    const imgId = 5 + i * 3;
    const w = Math.round(p.widthPt);
    const h = Math.round(p.heightPt);

    offsets[pageId] = cursor;
    pushStr(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );

    const streamCmd = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q\n`;
    offsets[contentId] = cursor;
    pushStr(`${contentId} 0 obj\n<< /Length ${streamCmd.length} >>\nstream\n${streamCmd}endstream\nendobj\n`);

    offsets[imgId] = cursor;
    pushStr(
      `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.pixelW} /Height ${p.pixelH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.byteLength} >>\nstream\n`,
    );
    pushBytes(p.jpegBytes);
    pushStr('\nendstream\nendobj\n');
  });

  const xrefPos = cursor;
  pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= totalObjs; id++) {
    pushStr(`${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  return new Blob(parts, { type: 'application/pdf' });
}

export async function processAndCompressUploadedPdf(
  file: File,
  opts: { compress?: boolean; onProgress?: (msg: string) => void } = {},
): Promise<{ blob: Blob; extractedText: string; originalBytes: number; finalBytes: number; wasCompressed: boolean }> {
  const ab = await file.arrayBuffer();
  const originalBytes = ab.byteLength;

  opts.onProgress?.(`Extrayendo texto de «${file.name}»…`);
  let extractedText = await extractPlainTextFromPdfBuffer(ab);

  if (!opts.compress || originalBytes < 700 * 1024) {
    return {
      blob: new Blob([ab], { type: 'application/pdf' }),
      extractedText,
      originalBytes,
      finalBytes: originalBytes,
      wasCompressed: false,
    };
  }

  try {
    opts.onProgress?.(`Comprimiendo páginas de «${file.name}»…`);
    const pdfjsUrl = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.min.mjs';
    const workerUrl = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.worker.min.mjs';
    const pdfjs = (await import(/* @vite-ignore */ pdfjsUrl)) as {
      GlobalWorkerOptions: { workerSrc: string };
      getDocument: (src: { data: ArrayBuffer }) => {
        promise: Promise<{
          numPages: number;
          getPage: (n: number) => Promise<{
            getTextContent: () => Promise<{ items?: { str?: string }[] }>;
            getViewport: (o: { scale: number }) => { width: number; height: number };
            render: (o: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => {
              promise: Promise<void>;
            };
          }>;
        }>;
      };
    };
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

    const pdfDoc = await pdfjs.getDocument({ data: ab.slice(0) }).promise;
    const numPages = Math.min(pdfDoc.numPages, 48);
    const renderedPages: { jpegBytes: Uint8Array; widthPt: number; heightPt: number; pixelW: number; pixelH: number }[] = [];
    const richTextParts: string[] = [];

    for (let p = 1; p <= numPages; p++) {
      opts.onProgress?.(`Comprimiendo «${file.name}» (pág. ${p}/${numPages})…`);
      const page = await pdfDoc.getPage(p);

      if (richTextParts.join(' ').length < 34000) {
        try {
          const tc = await page.getTextContent();
          const pageTxt = (tc.items ?? []).map((it) => it.str ?? '').join(' ');
          if (pageTxt.trim()) richTextParts.push(pageTxt.trim());
        } catch {
          // ignore
        }
      }

      const baseVp = page.getViewport({ scale: 1 });
      const scale = Math.min(1.45, 1240 / Math.max(baseVp.width, baseVp.height, 1));
      const vp = page.getViewport({ scale: Math.max(0.9, scale) });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D no disponible');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const jpegBlob: Blob | null = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.68));
      if (!jpegBlob) throw new Error('No se pudo codificar página JPEG');
      const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());

      renderedPages.push({
        jpegBytes,
        widthPt: baseVp.width,
        heightPt: baseVp.height,
        pixelW: canvas.width,
        pixelH: canvas.height,
      });
    }

    if (richTextParts.length > 0) {
      const fullRich = richTextParts.join('\n').replace(/\s+/g, ' ').trim().slice(0, 34000);
      if (fullRich.length > extractedText.length) extractedText = fullRich;
    }

    const compressedBlob = buildCompressedJpegPdf(renderedPages);
    if (compressedBlob.size < originalBytes * 0.92) {
      logDiag(
        'info',
        'system',
        'pdf-compress:ok',
        `PDF comprimido de ${Math.round(originalBytes / 1024)} KB a ${Math.round(compressedBlob.size / 1024)} KB`,
      );
      return {
        blob: compressedBlob,
        extractedText,
        originalBytes,
        finalBytes: compressedBlob.size,
        wasCompressed: true,
      };
    }
  } catch (err) {
    logDiag(
      'warn',
      'system',
      'pdf-compress:fallback',
      `Compresión avanzada omitida, se guarda PDF original (${(err as Error).message})`,
    );
  }

  return {
    blob: new Blob([ab], { type: 'application/pdf' }),
    extractedText,
    originalBytes,
    finalBytes: originalBytes,
    wasCompressed: false,
  };
}

export async function searchOfficialRulebookPdfs(
  gameName: string,
  manufacturer?: string,
): Promise<{ title: string; url: string }[]> {
  const q = `${gameName} ${manufacturer || ''} reglamento OR instrucciones OR reglas filetype:pdf`.trim();
  const q2 = `${gameName} rulebook OR rules pdf 1jour-1jeu OR asmodee OR devir OR mattel`.trim();
  const found: { title: string; url: string }[] = [];
  const seen = new Set<string>();

  const addCandidate = (urlRaw: string, titleRaw?: string) => {
    const clean = urlRaw.trim().replace(/[).,;"']+$/, '');
    if (!/^https?:\/\//i.test(clean)) return;
    if (!/\.pdf(?:$|\?|#)|\/pdf\/|download.*pdf/i.test(clean)) return;
    if (seen.has(clean)) return;
    seen.add(clean);
    found.push({
      url: clean,
      title: (titleRaw || clean.split('/').pop() || 'Reglamento PDF').slice(0, 95),
    });
  };

  for (const prompt of [q, q2]) {
    try {
      const res = await fetch(`https://s.jina.ai/${encodeURIComponent(prompt)}`, {
        signal: AbortSignal.timeout(8500),
        headers: { Accept: 'application/json', 'X-Respond-With': 'no-content' },
      });
      if (!res.ok) continue;
      const text = await res.text();
      try {
        const parsed = JSON.parse(text) as { data?: { title?: string; url?: string; description?: string }[] };
        for (const item of parsed.data ?? []) {
          if (item.url) addCandidate(item.url, item.title);
          for (const m of String(item.description ?? '').matchAll(/https?:\/\/[^\s"'<>()]+\.pdf(?:\?[^\s"'<>()]*)?/gi)) {
            addCandidate(m[0], item.title);
          }
        }
      } catch {
        for (const m of text.matchAll(/https?:\/\/[^\s"'<>()]+\.pdf(?:\?[^\s"'<>()]*)?/gi)) {
          addCandidate(m[0]);
        }
      }
      if (found.length >= 5) break;
    } catch {
      // ignore
    }
  }

  logDiag('info', 'bgg', 'pdf-search:done', `Búsqueda de PDF para «${gameName}»: ${found.length} enlaces encontrados`, {
    gameName,
    results: found.slice(0, 5),
  });
  return found.slice(0, 8);
}

export interface SyncedGamePdfItem {
  id?: string;
  gameId: string;
  label?: string;
  fileName: string;
  mimeType: string;
  originalBytes: number;
  storedBytes: number;
  extractedText?: string;
  savedAt: string;
  base64: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBlob(b64: string, mime = 'application/pdf'): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export async function exportSyncablePdfsBundle(maxTotalBytes = 14 * 1024 * 1024): Promise<SyncedGamePdfItem[]> {
  try {
    const metas = await listAllLocalPdfsMeta();
    metas.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
    const out: SyncedGamePdfItem[] = [];
    let used = 0;

    for (const m of metas) {
      if (m.storedBytes <= 0 || m.storedBytes > 9 * 1024 * 1024) continue;
      if (used + m.storedBytes > maxTotalBytes) continue;
      const full = await getLocalPdfById(m.id);
      if (!full?.blob) continue;
      const ab = await full.blob.arrayBuffer();
      used += ab.byteLength;
      out.push({
        id: full.id,
        gameId: full.gameId,
        label: full.label,
        fileName: full.fileName,
        mimeType: full.mimeType || 'application/pdf',
        originalBytes: full.originalBytes,
        storedBytes: ab.byteLength,
        extractedText: full.extractedText,
        savedAt: full.savedAt,
        base64: uint8ToBase64(new Uint8Array(ab)),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function importSyncablePdfsBundle(items: SyncedGamePdfItem[] | undefined, forceOverwrite = false): Promise<number> {
  if (!Array.isArray(items) || !items.length) return 0;
  let imported = 0;
  for (const item of items) {
    if (!item?.gameId || !item?.base64) continue;
    const pdfId = item.id || `legacy-${item.gameId}`;
    try {
      const existing = await getLocalPdfById(pdfId);
      const locTs = existing?.savedAt ? Date.parse(existing.savedAt) || 0 : 0;
      const remTs = item.savedAt ? Date.parse(item.savedAt) || 0 : 0;
      if (existing && !forceOverwrite && locTs >= remTs) continue;

      const blob = base64ToBlob(item.base64, item.mimeType || 'application/pdf');
      const fname = item.fileName || 'reglamento.pdf';
      await saveLocalGamePdf({
        id: pdfId,
        gameId: item.gameId,
        label: item.label || fname.replace(/\.pdf$/i, '') || 'Reglamento',
        fileName: fname,
        mimeType: item.mimeType || 'application/pdf',
        originalBytes: item.originalBytes || blob.size,
        storedBytes: blob.size,
        extractedText: item.extractedText,
        savedAt: item.savedAt || new Date().toISOString(),
        blob,
      });
      imported++;
    } catch {
      // ignore single pdf error
    }
  }
  return imported;
}
