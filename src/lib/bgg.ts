/**
 * Motor Universal de Búsqueda de Imágenes y Fichas de Juegos:
 *  1) Extrae imágenes desde CUALQUIER URL que pegue el usuario:
 *     - Enlace directo de imagen (.jpg, .png, .webp, .avif...)
 *     - Enlace de BoardGameGeek (`boardgamegeek.com/boardgame/341164/...`) -> API JSON `api.geekdo.com` + `r.jina.ai` + Microlink + Proxies CORS
 *     - Cualquier otra tienda o web de juegos (Zacatrus, Amazon, Devir, Asmodee, blogs, Wikipedia...) -> Microlink Meta API + raspado HTML de `<meta property="og:image">`, `twitter:image`, JSON-LD y `<img>` de alta resolución.
 *  2) Buscador abierto de imágenes por nombre (Wikimedia Commons API con CORS nativo + Wikipedia ES/EN + BoardGameGeek),
 *     para que SIEMPRE encuentre fotos aunque una URL falle o ni siquiera tengas un enlace a mano.
 */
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
    input.match(/geekitem\/(\d+)/i) ??
    input.match(/objectid=(\d+)/i) ??
    input.match(/^\s*(\d{2,8})\s*$/);
  return m ? Number(m[1]) : null;
}

export function isDirectImageUrl(u: string): boolean {
  return /^https?:\/\/.+\.(?:jpg|jpeg|png|webp|gif|avif|svg)(?:[?#].*)?$/i.test(u.trim());
}

/** Proxies en paralelo/cascada rápida (inspirado en guias-downloader http.js) para nunca quedarse colgado. */
async function fetchViaCorsCascade(targetUrl: string, timeoutMs = 8000): Promise<string | null> {
  const worker = getCleanWorkerBaseUrl();
  const enc = encodeURIComponent(targetUrl);

  const buildTargets = (): { url: string; mode: 'raw' | 'allorigins-json'; headers?: Record<string, string> }[] => {
    const list: { url: string; mode: 'raw' | 'allorigins-json'; headers?: Record<string, string> }[] = [];
    if (worker) {
      list.push({ url: `${worker}?url=${enc}`, mode: 'raw' });
    }
    list.push(
      { url: `https://api.allorigins.win/get?url=${enc}`, mode: 'allorigins-json' },
      { url: `https://api.cors.lol/?url=${enc}`, mode: 'raw' },
      { url: `https://proxy.corsfix.com/?${targetUrl}`, mode: 'raw' },
      { url: `https://api.codetabs.com/v1/proxy?quest=${enc}`, mode: 'raw' },
      { url: `https://r.jina.ai/${targetUrl}`, mode: 'raw', headers: { 'X-Return-Format': 'html' } },
    );
    return list;
  };

  const targets = buildTargets();

  // Probamos primero el Worker si existe (rápido); si falla o no soporta ese host (ej. Worker v1.1 antiguo), lanzamos carrera entre los respaldos CORS
  const tryOne = async (t: (typeof targets)[number]): Promise<string> => {
    const res = await fetch(t.url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json, text/html, */*', ...(t.headers ?? {}) },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (t.mode === 'allorigins-json') {
      const j = (await res.json()) as { contents?: string };
      if (!j?.contents || j.contents.length < 15) throw new Error('Empty contents');
      return j.contents;
    }
    const text = await res.text();
    if (!text || text.trim().length < 15) throw new Error('Empty body');
    // Si el Worker antiguo v1.1 devolvió JSON de error "Host no autorizado", lanzamos excepción para pasar al respaldo
    if (text.includes('"Host no autorizado') || text.includes('"error":"Host')) {
      throw new Error('Worker host restricted');
    }
    return text;
  };

  if (worker) {
    try {
      return await tryOne(targets[0]);
    } catch {
      // continuar con los respaldos públicos en paralelo
    }
  }

  const fallbacks = worker ? targets.slice(1) : targets;
  // Carrera por lotes de 3 en paralelo con Promise.any para respuesta casi instantánea
  for (let i = 0; i < fallbacks.length; i += 3) {
    const chunk = fallbacks.slice(i, i + 3);
    try {
      return await Promise.any(chunk.map((c) => tryOne(c)));
    } catch {
      // siguiente lote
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
    // A veces r.jina.ai envuelve JSON; extraemos el primer bloque { ... }
    const start = txt.indexOf('{');
    const end = txt.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(txt.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function isCleanGameImageUrl(u: unknown): string | null {
  if (typeof u !== 'string') return null;
  const s = u.trim().replace(/&amp;/g, '&');
  if (!/^https?:\/\//i.test(s)) return null;
  if (
    /avatar|micro|square30|geekdo-static|favicon|logo[-_]|sprite|pixel|1x1|badge|icon[-_]|\bads?\b|doubleclick|gravatar|emoji/i.test(
      s,
    )
  ) {
    return null;
  }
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
    const clean = isCleanGameImageUrl(c);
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

/** Extrae imágenes de cualquier página web usando Microlink API (CORS nativo) + raspado de meta tags y etiquetas img. */
export async function extractImagesFromAnyWebUrl(rawUrl: string): Promise<string[]> {
  const cleanUrl = rawUrl.trim();
  if (!/^https?:\/\//i.test(cleanUrl)) return [];
  if (isDirectImageUrl(cleanUrl)) return [cleanUrl];

  const found: string[] = [];
  const add = (u: unknown) => {
    if (typeof u !== 'string') return;
    let abs = u.trim().replace(/\\\//g, '/').replace(/&amp;/g, '&');
    if (abs.startsWith('//')) abs = 'https:' + abs;
    else if (abs.startsWith('/')) {
      try {
        abs = new URL(abs, cleanUrl).href;
      } catch {
        return;
      }
    }
    const valid = isCleanGameImageUrl(abs);
    if (valid && !found.includes(valid)) found.push(valid);
  };

  // Si es una URL de BoardGameGeek, primero consultamos su galería dedicada por ID
  const bggId = /boardgamegeek\.com|geekdo\.com/i.test(cleanUrl) ? extractBggId(cleanUrl) : null;
  if (bggId) {
    const bggImgs = await fetchBggGallery(bggId, 1);
    bggImgs.forEach(add);
  }

  // En paralelo: 1) API pública Microlink (CORS nativo 100% navegador, devuelve og:image / logo / screenshot reales incluso en SPAs)
  //              2) Raspado HTML completo mediante cascada CORS / Jina Reader
  const microlinkTask = (async () => {
    try {
      const mlRes = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(cleanUrl)}`, {
        signal: AbortSignal.timeout(7500),
      });
      if (mlRes.ok) {
        const mlJson = (await mlRes.json()) as {
          data?: { image?: { url?: string }; logo?: { url?: string } };
        };
        add(mlJson?.data?.image?.url);
      }
    } catch {
      // ignore
    }
  })();

  const htmlScrapeTask = (async () => {
    const html = await fetchViaCorsCascade(cleanUrl);
    if (!html) return;

    // 1. OpenGraph & Twitter Card images (suelen ser la portada principal en alta calidad)
    for (const m of html.matchAll(
      /<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["'][^>]+content=["']([^"']+)["']/gi,
    )) {
      add(m[1]);
    }
    for (const m of html.matchAll(
      /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["']/gi,
    )) {
      add(m[1]);
    }

    // 2. Imágenes de CDN de BGG si están incrustadas en scripts o JSON
    for (const m of html.matchAll(/https?:\/\/cf\.geekdo-images\.com\/[^"'\s\\<>)]+?\.(?:jpg|jpeg|png|webp)/gi)) {
      add(m[0]);
    }

    // 3. Imágenes estándar en etiquetas <img>, data-src o srcset de tiendas (Amazon, Zacatrus, Devir, Asmodee, etc.)
    for (const m of html.matchAll(/(?:src|data-src|data-old-hires|data-zoom-image)=["'](https?:\/\/[^"'\s<>]+?\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>]*)?)["']/gi)) {
      add(m[1]);
    }

    // 4. Enlaces directos markdown devueltos por Jina Reader `![alt](https://...)`
    for (const m of html.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/gi)) {
      add(m[1]);
    }
  })();

  await Promise.allSettled([microlinkTask, htmlScrapeTask]);
  return found.slice(0, 30);
}

/**
 * Buscador abierto de imágenes por nombre de juego sin necesidad de URL:
 * combina BoardGameGeek + Wikimedia Commons (CORS nativo) + Wikipedia ES/EN (CORS nativo).
 */
export async function searchOpenWebGameImages(gameQuery: string): Promise<string[]> {
  const q = gameQuery.trim();
  if (!q) return [];
  const results: string[] = [];
  const add = (u: string | null | undefined) => {
    const clean = isCleanGameImageUrl(u);
    if (clean && !results.includes(clean)) results.push(clean);
  };

  // 1) BGG Search + Gallery del primer resultado coincidente
  const bggTask = (async () => {
    const hits = await searchBggGames(q);
    for (const h of hits.slice(0, 4)) add(h.thumbnail);
    if (hits[0]?.id) {
      const gal = await fetchBggGallery(hits[0].id, 1);
      gal.forEach(add);
    }
  })();

  // 2) Wikipedia ES + EN PageImages API (100% CORS nativo con origin=*)
  const wikiTask = (async () => {
    for (const lang of ['es', 'en']) {
      try {
        const u = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
          `${q} juego cartas OR board game`,
        )}&gsrlimit=6&prop=pageimages&piprop=original|thumbnail&pithumbsize=700&format=json&origin=*`;
        const r = await fetch(u, { signal: AbortSignal.timeout(6500) });
        if (!r.ok) continue;
        const j = (await r.json()) as {
          query?: { pages?: Record<string, { original?: { source?: string }; thumbnail?: { source?: string } }> };
        };
        for (const p of Object.values(j.query?.pages ?? {})) {
          add(p.original?.source || p.thumbnail?.source);
        }
      } catch {
        // ignore
      }
    }
  })();

  // 3) Wikimedia Commons Direct Image Search (100% CORS nativo con origin=*)
  const commonsTask = (async () => {
    try {
      const u = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
        q,
      )}&gsrlimit=12&prop=imageinfo&iiprop=url&iiurlwidth=700&format=json&origin=*`;
      const r = await fetch(u, { signal: AbortSignal.timeout(6500) });
      if (!r.ok) return;
      const j = (await r.json()) as {
        query?: { pages?: Record<string, { imageinfo?: { thumburl?: string; url?: string }[] }> };
      };
      for (const p of Object.values(j.query?.pages ?? {})) {
        const info = p.imageinfo?.[0];
        const candidate = info?.thumburl || info?.url;
        if (candidate && /\.(?:jpg|jpeg|png|webp)$/i.test(candidate)) {
          add(candidate);
        }
      }
    } catch {
      // ignore
    }
  })();

  await Promise.allSettled([bggTask, wikiTask, commonsTask]);
  return results.slice(0, 28);
}

export async function fetchBggGallery(gameId: number, page = 1): Promise<string[]> {
  const collected: string[] = [];
  const add = (u: string | null) => {
    if (u && !collected.includes(u)) collected.push(u);
  };

  const urlsToTry = [
    `https://api.geekdo.com/api/images?ajax=1&gallery=all&nosession=1&objectid=${gameId}&objecttype=thing&pageid=${page}&showcount=24&sort=hot`,
    ...(page === 1
      ? [
          `https://api.geekdo.com/api/images?ajax=1&nosession=1&objectid=${gameId}&objecttype=thing&pageid=1&showcount=24`,
        ]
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

  // Respaldo: Microlink + HTML scraping sobre la URL pública del juego en BGG
  if (collected.length === 0 && page === 1) {
    const bggPageUrl = `https://boardgamegeek.com/boardgame/${gameId}`;
    try {
      const mlRes = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(bggPageUrl)}`, {
        signal: AbortSignal.timeout(7000),
      });
      if (mlRes.ok) {
        const mlJson = (await mlRes.json()) as { data?: { image?: { url?: string } } };
        add(isCleanGameImageUrl(mlJson?.data?.image?.url));
      }
    } catch {
      // ignore
    }

    const html = await fetchViaCorsCascade(bggPageUrl);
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
    images: allImages.slice(0, 20),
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

  if (!hits.length) {
    const autoData = await fetchJsonCascade<{
      items?: { objectid?: number | string; name?: string; yearpublished?: number | string }[];
    }>(`https://boardgamegeek.com/search/boardgame?q=${encodeURIComponent(q)}&nosession=1&showcount=8`);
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
