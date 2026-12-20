import { getCleanWorkerBaseUrl } from './workerUrl';

export interface BggSearchHit {
  id: number;
  name: string;
  year?: number | null;
  manufacturer?: string;
  minPlayers?: number;
  maxPlayers?: number;
  durationText?: string;
  thumbnail?: string | null;
  description?: string;
  images?: string[];
}

export interface BggGameDetails {
  id: number;
  name: string;
  year: number | null;
  description: string;
  manufacturer: string;
  minPlayers: number;
  maxPlayers: number;
  durationText: string;
  imageUrl: string | null;
  images: string[];
}

export function extractBggId(input: string): number | null {
  const m =
    input.match(/boardgame(?:expansion|accessory)?\/(\d+)/i) ??
    input.match(/thing\/(\d+)/i) ??
    input.match(/objectid=(\d+)/i) ??
    input.match(/^\s*(\d{2,8})\s*$/);
  return m ? Number(m[1]) : null;
}

/**
 * Obtiene texto/JSON de `api.geekdo.com` o `boardgamegeek.com` probando en cascada:
 * 1) Tu Cloudflare Worker dedicado (si está configurado en Ajustes › Nube).
 * 2) Respaldos públicos de solo lectura CORS (para que las portadas e imágenes de BGG funcionen siempre aunque no hayas configurado aún el Worker).
 */
async function fetchViaCorsCascade(targetUrl: string, timeoutMs = 9500): Promise<string | null> {
  const worker = getCleanWorkerBaseUrl();
  const attempts: string[] = [];
  if (worker) {
    attempts.push(`${worker}?url=${encodeURIComponent(targetUrl)}`);
  }
  attempts.push(`https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`);
  attempts.push(`https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`);

  for (const url of attempts) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/json, text/html, */*' },
      });
      if (!res.ok) continue;
      const text = await res.text();
      if (text && text.trim().length > 10) return text;
    } catch {
      // probar siguiente puente
    }
  }
  return null;
}

async function fetchJsonCascade<T>(targetUrl: string): Promise<T | null> {
  const txt = await fetchViaCorsCascade(targetUrl);
  if (!txt) return null;
  try {
    return JSON.parse(txt) as T;
  } catch {
    return null;
  }
}

function cleanBggImageUrl(u: unknown): string | null {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  if (!/^https?:\/\/cf\.geekdo-images\.com\//i.test(s) && !/^https?:\/\//i.test(s)) return null;
  if (/avatar|micro|square30|geekdo-static/i.test(s)) return null;
  return s;
}

function extractImageFromGeekdoObj(im: Record<string, unknown>): string | null {
  const nested = im.images as Record<string, { url?: string; src?: string }> | undefined;
  const candidates = [
    im.imageurl_lg,
    nested?.large?.url,
    nested?.large?.src,
    nested?.original?.url,
    nested?.medium?.url,
    nested?.medium?.src,
    im.imageurl,
    nested?.small?.url,
  ];
  for (const c of candidates) {
    const clean = cleanBggImageUrl(c);
    if (clean) return clean;
  }
  return null;
}

function formatDuration(minRaw: unknown, maxRaw: unknown): string {
  const minT = Number(minRaw) || 0;
  const maxT = Number(maxRaw) || 0;
  if (minT && maxT && minT !== maxT) return `${minT}–${maxT} min`;
  if (maxT || minT) return `${maxT || minT} min`;
  return '25 min';
}

/** Extrae todas las imágenes de una galería de BGG (tanto por API JSON `hot` y `recent` como raspando el HTML si hiciera falta). */
export async function fetchBggGallery(gameId: number, page = 1): Promise<string[]> {
  const collected: string[] = [];
  const add = (u: string | null) => {
    if (u && !collected.includes(u)) collected.push(u);
  };

  // 1) API oficial JSON del frontend de BGG (probamos sort=hot y, en pág 1, si sale vacío, sin filtro de gallery)
  const urlsToTry = [
    `https://api.geekdo.com/api/images?ajax=1&gallery=all&nosession=1&objectid=${gameId}&objecttype=thing&pageid=${page}&showcount=24&sort=hot`,
    ...(page === 1
      ? [`https://api.geekdo.com/api/images?ajax=1&nosession=1&objectid=${gameId}&objecttype=thing&pageid=1&showcount=24`]
      : []),
  ];

  for (const apiUrl of urlsToTry) {
    const data = await fetchJsonCascade<{ images?: Record<string, unknown>[] }>(apiUrl);
    if (data?.images?.length) {
      for (const im of data.images) {
        add(extractImageFromGeekdoObj(im));
      }
      if (collected.length > 0) break;
    }
  }

  // 2) Respaldo directo: raspar URLs `cf.geekdo-images.com` de la página web de BGG si la API JSON no devolvió suficientes
  if (collected.length === 0 && page === 1) {
    const html = await fetchViaCorsCascade(`https://boardgamegeek.com/boardgame/${gameId}`);
    if (html) {
      const matches = html.match(/https:\/\/cf\.geekdo-images\.com\/[^"'\s\\<>)]+?\.(?:jpg|jpeg|png|webp)/gi) ?? [];
      for (const raw of matches) {
        const unescaped = raw.replace(/\\\//g, '/');
        if (!/avatar|micro|__square|30x30|24x24/i.test(unescaped)) {
          add(unescaped);
        }
      }
    }
  }

  return collected;
}

export async function fetchBggDetails(gameId: number): Promise<BggGameDetails | null> {
  const apiUrl = `https://api.geekdo.com/api/geekitems?nosession=1&objectid=${gameId}&objecttype=thing`;
  const [itemData, gallery] = await Promise.all([
    fetchJsonCascade<{ item?: Record<string, unknown> }>(apiUrl),
    fetchBggGallery(gameId, 1),
  ]);

  const it = itemData?.item;
  if (!it && !gallery.length) return null;

  const itemCover = it ? extractImageFromGeekdoObj(it) : null;
  const allImages = Array.from(new Set([...(itemCover ? [itemCover] : []), ...gallery]));
  const repMan = (it?.rep_manufacturer as { name?: string } | undefined)?.name ?? '';
  const linksMan =
    ((it?.links as { boardgamepublisher?: { name?: string }[] } | undefined)?.boardgamepublisher ?? [])[0]?.name ?? '';

  const plainDesc = String(it?.description ?? it?.short_description ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;|&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

  return {
    id: gameId,
    name: String(it?.name ?? `Juego #${gameId}`),
    year: Number(it?.yearpublished) || null,
    description: plainDesc.slice(0, 420),
    manufacturer: repMan || linksMan || '',
    minPlayers: Number(it?.minplayers) || 2,
    maxPlayers: Number(it?.maxplayers) || 8,
    durationText: formatDuration(it?.minplaytime, it?.maxplaytime),
    imageUrl: itemCover ?? allImages[0] ?? null,
    images: allImages.slice(0, 16),
  };
}

export async function searchBggGames(query: string): Promise<BggSearchHit[]> {
  const q = query.trim();
  if (!q) return [];

  const directId = extractBggId(q);
  if (directId && (/boardgamegeek\.com|geekdo\.com/i.test(q) || /^\d+$/.test(q))) {
    const det = await fetchBggDetails(directId);
    return det
      ? [
          {
            id: det.id,
            name: det.name,
            year: det.year,
            manufacturer: det.manufacturer,
            minPlayers: det.minPlayers,
            maxPlayers: det.maxPlayers,
            durationText: det.durationText,
            thumbnail: det.imageUrl,
            description: det.description,
            images: det.images,
          },
        ]
      : [];
  }

  // 1) Buscador principal JSON de BGG (`api.geekdo.com/api/geekitems`)
  const url = `https://api.geekdo.com/api/geekitems?nosession=1&search=${encodeURIComponent(q)}&objecttype=thing&subtype=boardgame&pageid=1`;
  const data = await fetchJsonCascade<{ items?: Record<string, unknown>[] }>(url);

  const items = data?.items ?? [];
  const hits: BggSearchHit[] = [];

  for (const it of items.slice(0, 8)) {
    const id = Number(it.objectid) || 0;
    if (!id) continue;
    const thumb = extractImageFromGeekdoObj(it);
    const repMan = (it.rep_manufacturer as { name?: string } | undefined)?.name ?? '';
    hits.push({
      id,
      name: String(it.name || q),
      year: Number(it.yearpublished) || null,
      manufacturer: repMan,
      minPlayers: Number(it.minplayers) || 2,
      maxPlayers: Number(it.maxplayers) || 8,
      durationText: formatDuration(it.minplaytime, it.maxplaytime),
      thumbnail: thumb,
    });
  }

  // 2) Respaldo buscador rápido autocomplete de BGG (`/search/boardgame?q=...&nosession=1`) si `geekitems` no trajo nada
  if (!hits.length) {
    const autoData = await fetchJsonCascade<{ items?: { objectid?: number | string; name?: string; yearpublished?: number | string }[] }>(
      `https://boardgamegeek.com/search/boardgame?q=${encodeURIComponent(q)}&nosession=1&showcount=8`,
    );
    for (const it of (autoData?.items ?? []).slice(0, 6)) {
      const id = Number(it.objectid) || 0;
      if (!id) continue;
      hits.push({
        id,
        name: String(it.name || q),
        year: Number(it.yearpublished) || null,
      });
    }
  }

  return hits;
}
