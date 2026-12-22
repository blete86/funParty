/**
 * Motor Multi-Fuente de Búsqueda de Juegos e Imágenes con Telemetría Completa (`diagnostics.ts`):
 *  1) Wikidata API + SPARQL (`origin=*`, 100 % CORS nativo sin proxies): resuelve nombres en español e inglés,
 *     obtiene el ID oficial de BoardGameGeek (propiedad P2339), imagen P18, editorial y año sin pasar por anti-bots.
 *  2) BoardGameGeek (`api.geekdo.com/api/geekitems`, `api.geekdo.com/api/images` y `geeksearch.php` HTML):
 *     con detección automática de bloqueos Cloudflare Challenge para descartar proxies bloqueados.
 *  3) Tiendas de juegos de mesa en España (Zacatrus / Dungeon Marvels) + Microlink API + Wikipedia ES/EN + Wikimedia Commons:
 *     garantiza portadas reales de cajas de juegos en español incluso cuando BGG bloquea IPs de proxies o Workers.
 */
import { logDiag } from './diagnostics';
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
  source?: string;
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

/** Detecta si una respuesta HTML/texto es una página de bloqueo anti-bot de Cloudflare o error de proxy. */
function isBlockedOrChallengeBody(text: string): string | null {
  const head = text.slice(0, 2500);
  if (/Just a moment\.\.\.|Enable JavaScript and cookies to continue|cf-browser-verification|challenge-platform/i.test(head)) {
    return 'Cloudflare Anti-Bot Challenge (403/JS Challenge)';
  }
  if (/<title>\s*(?:Access Denied|Attention Required!|403 Forbidden|Error 10\d\d)/i.test(head)) {
    return 'WAF Access Denied';
  }
  if (text.includes('"Host no autorizado') || text.includes('"error":"Host')) {
    return 'Worker antiguo (v1.1-v1.3) restringió el host: actualiza el código del Worker a v1.4 en Cloudflare';
  }
  if (/rate limit exceeded|too many requests/i.test(head) && text.length < 400) {
    return 'Proxy Rate Limit';
  }
  return null;
}

interface ProxyTarget {
  id: string;
  url: string;
  mode: 'raw' | 'allorigins-json';
  headers?: Record<string, string>;
}

/**
 * Obtiene contenido remoto a través de cascada inteligente de proxies con registro detallado en `Ajustes › Logs`.
 * Descarta automáticamente respuestas con desafío Cloudflare para que otro espejo (como Jina Reader o Codetabs) tome el relevo.
 */
async function fetchViaCorsCascade(targetUrl: string, timeoutMs = 8500, purpose = 'fetch'): Promise<string | null> {
  const worker = getCleanWorkerBaseUrl();
  const enc = encodeURIComponent(targetUrl);

  const targets: ProxyTarget[] = [];
  if (worker) {
    targets.push({ id: 'cloudflare-worker', url: `${worker}?url=${enc}`, mode: 'raw' });
  }
  targets.push(
    { id: 'codetabs', url: `https://api.codetabs.com/v1/proxy?quest=${enc}`, mode: 'raw' },
    { id: 'allorigins-json', url: `https://api.allorigins.win/get?url=${enc}`, mode: 'allorigins-json' },
    { id: 'corsfix', url: `https://proxy.corsfix.com/?${targetUrl}`, mode: 'raw' },
    { id: 'cors-lol', url: `https://api.cors.lol/?url=${enc}`, mode: 'raw' },
    { id: 'allorigins-raw', url: `https://api.allorigins.win/raw?url=${enc}`, mode: 'raw' },
    {
      id: 'jina-reader',
      url: `https://r.jina.ai/${targetUrl}`,
      mode: 'raw',
      headers: { 'X-Return-Format': 'html', Accept: 'text/html,application/xhtml+xml,*/*' },
    },
  );

  const failures: string[] = [];

  const tryOne = async (t: ProxyTarget): Promise<string> => {
    const t0 = performance.now();
    try {
      const res = await fetch(t.url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/json, text/html, */*', ...(t.headers ?? {}) },
      });
      const elapsed = Math.round(performance.now() - t0);
      if (!res.ok) {
        const snippet = (await res.text().catch(() => '')).slice(0, 140);
        const reason = `${t.id}: HTTP ${res.status} (${elapsed}ms) ${snippet}`;
        failures.push(reason);
        throw new Error(reason);
      }

      let body = '';
      if (t.mode === 'allorigins-json') {
        const j = (await res.json()) as { contents?: string; status?: { http_code?: number } };
        if (j?.status?.http_code && j.status.http_code >= 400) {
          const reason = `${t.id}: upstream HTTP ${j.status.http_code} (${elapsed}ms)`;
          failures.push(reason);
          throw new Error(reason);
        }
        body = j?.contents ?? '';
      } else {
        body = await res.text();
      }

      if (!body || body.trim().length < 12) {
        const reason = `${t.id}: cuerpo vacío (${elapsed}ms)`;
        failures.push(reason);
        throw new Error(reason);
      }

      const blockReason = isBlockedOrChallengeBody(body);
      if (blockReason) {
        const reason = `${t.id}: ${blockReason} (${elapsed}ms)`;
        failures.push(reason);
        throw new Error(reason);
      }

      logDiag('info', 'proxy', `${purpose}:ok`, `Respuesta válida vía ${t.id}`, {
        targetUrl,
        proxy: t.id,
        bytes: body.length,
        preview: body.slice(0, 160).replace(/\s+/g, ' '),
      }, elapsed);
      return body;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!failures.some((f) => f.startsWith(`${t.id}:`))) {
        failures.push(`${t.id}: ${msg}`);
      }
      throw err;
    }
  };

  // 1) Probar Worker primero si está configurado (suele tardar <400ms)
  if (worker) {
    try {
      return await tryOne(targets[0]);
    } catch {
      // Si el Worker fue bloqueado por Cloudflare WAF de BGG o es versión antigua, pasamos a los espejos
    }
  }

  // 2) Carrera por lotes de 3 espejos en paralelo
  const rest = worker ? targets.slice(1) : targets;
  for (let i = 0; i < rest.length; i += 3) {
    const batch = rest.slice(i, i + 3);
    try {
      return await Promise.any(batch.map((b) => tryOne(b)));
    } catch {
      // continuar con el siguiente lote
    }
  }

  logDiag('warn', 'proxy', `${purpose}:all-failed`, `Todos los puentes fallaron para ${targetUrl}`, {
    targetUrl,
    workerConfigured: Boolean(worker),
    failures,
  });
  return null;
}

async function fetchJsonCascade<T>(targetUrl: string, purpose = 'json'): Promise<T | null> {
  const txt = await fetchViaCorsCascade(targetUrl, 8500, purpose);
  if (!txt) return null;
  try {
    return JSON.parse(txt) as T;
  } catch {
    const start = txt.indexOf('{');
    const end = txt.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(txt.slice(start, end + 1)) as T;
      } catch {
        // ignore
      }
    }
    logDiag('warn', 'proxy', `${purpose}:invalid-json`, 'La respuesta recibida no era JSON válido', {
      targetUrl,
      preview: txt.slice(0, 220).replace(/\s+/g, ' '),
    });
    return null;
  }
}

export function isCleanGameImageUrl(u: unknown): string | null {
  if (typeof u !== 'string') return null;
  let s = u.trim().replace(/&amp;/g, '&').replace(/\\\//g, '/');
  if (s.startsWith('//')) s = 'https:' + s;
  if (!/^https?:\/\//i.test(s)) return null;
  if (
    /avatar|micro|square30|geekdo-static|favicon|logo[-_./]|brand[-_./]|sprite|pixel|1x1|badge|icon[-_./]|\bads?\b|doubleclick|gravatar|emoji|placeholder|blank\.gif|loader|spinner|payment|visa|mastercard|paypal|flag/i.test(
      s,
    )
  ) {
    return null;
  }
  return s;
}

/** Convierte miniaturas pequeñas de BGG (`__micro`, `__thumb`, `200x150`, `__small`) o tiendas en su versión grande cuando es posible. */
function upgradeImageResolution(url: string): string {
  // En cf.geekdo-images.com, si tenemos una URL firmada, NO debemos romper la firma criptográfica `/img/XYZ=/`,
  // así que devolvemos la URL intacta tal como viene firmada por Geekdo.
  return url;
}

function extractImageFromGeekdoObj(im: Record<string, unknown>): string | null {
  const nested = im.images as Record<string, { url?: string; src?: string }> | undefined;
  const candidates = [
    im.imageurl_lg,
    nested?.large?.url,
    nested?.large?.src,
    nested?.original?.url,
    nested?.itemrep?.url,
    nested?.medium?.url,
    nested?.medium?.src,
    im.imageurl,
    im.image,
    nested?.small?.url,
    nested?.thumb?.url,
  ];
  for (const c of candidates) {
    const clean = isCleanGameImageUrl(c);
    if (clean) return upgradeImageResolution(clean);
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

/**
 * FUENTE 1 (100 % CORS NATIVO, CERO PROXIES, INMUNE A BLOQUEOS):
 * Busca el juego en Wikidata (en español e inglés) y extrae su ID oficial de BoardGameGeek (P2339),
 * imagen en Wikimedia Commons (P18), editorial (P123), año (P577), jugadores (P1872/P1873) y duración (P2047).
 */
async function searchWikidataBoardGames(query: string): Promise<BggSearchHit[]> {
  const q = query.trim();
  if (!q || /^https?:\/\//i.test(q)) return [];
  const t0 = performance.now();

  try {
    // Buscamos candidatos en español y en inglés en paralelo usando la API oficial con origin=*
    const [esRes, enRes] = await Promise.allSettled([
      fetch(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(q)}&language=es&uselang=es&type=item&limit=7&format=json&origin=*`,
        { signal: AbortSignal.timeout(6000) },
      ).then((r) => (r.ok ? r.json() : null)),
      fetch(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(q)}&language=en&uselang=es&type=item&limit=7&format=json&origin=*`,
        { signal: AbortSignal.timeout(6000) },
      ).then((r) => (r.ok ? r.json() : null)),
    ]);

    const qids: string[] = [];
    for (const r of [esRes, enRes]) {
      if (r.status === 'fulfilled' && Array.isArray(r.value?.search)) {
        for (const item of r.value.search) {
          if (item?.id && !qids.includes(item.id)) qids.push(item.id);
        }
      }
    }
    if (!qids.length) return [];

    // Consultamos las entidades completas para filtrar juegos de mesa/cartas/dados o con propiedad P2339 (BGG ID)
    const entRes = await fetch(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qids.slice(0, 10).join('|')}&props=labels|descriptions|claims&languages=es|en&format=json&origin=*`,
      { signal: AbortSignal.timeout(6500) },
    );
    if (!entRes.ok) return [];
    const entJson = (await entRes.json()) as {
      entities?: Record<
        string,
        {
          id?: string;
          labels?: Record<string, { value?: string }>;
          descriptions?: Record<string, { value?: string }>;
          claims?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: unknown } } }>>;
        }
      >;
    };

    // IDs de clase Wikidata típicos de juegos de mesa / cartas / dados / fiesta
    const GAME_QIDS = new Set([
      'Q131436',   // board game
      'Q142714',   // card game
      'Q11410',    // game
      'Q3244175',  // tabletop game
      'Q1229025',  // dice game
      'Q2299829',  // party game
      'Q788553',   // dedicated deck card game
      'Q1751730',  // tile-based game
      'Q588150',   // cooperative board game
    ]);

    const hits: BggSearchHit[] = [];
    for (const qid of qids.slice(0, 10)) {
      const ent = entJson.entities?.[qid];
      if (!ent) continue;
      const claims = ent.claims ?? {};
      const bggIdStr = String(claims.P2339?.[0]?.mainsnak?.datavalue?.value ?? '').trim();
      const bggId = Number(bggIdStr) || 0;

      const instanceIds = (claims.P31 ?? []).map((c) => {
        const val = c.mainsnak?.datavalue?.value as { id?: string } | undefined;
        return val?.id ?? '';
      });
      const desc = ent.descriptions?.es?.value ?? ent.descriptions?.en?.value ?? '';
      const looksLikeGame =
        bggId > 0 ||
        instanceIds.some((id) => GAME_QIDS.has(id)) ||
        /juego de mesa|juego de cartas|juego de dados|board game|card game|tabletop game|dice game|party game/i.test(desc);

      if (!looksLikeGame) continue;

      const label = ent.labels?.es?.value ?? ent.labels?.en?.value ?? q;
      const imgFile = claims.P18?.[0]?.mainsnak?.datavalue?.value;
      const commonsThumb =
        typeof imgFile === 'string' && imgFile.trim()
          ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(imgFile.trim())}?width=700`
          : null;

      // Año de publicación (P577 o P571)
      const timeVal = (claims.P577?.[0]?.mainsnak?.datavalue?.value ?? claims.P571?.[0]?.mainsnak?.datavalue?.value) as
        | { time?: string }
        | undefined;
      const yearMatch = timeVal?.time?.match(/([12]\d{3})/);
      const year = yearMatch ? Number(yearMatch[1]) : null;

      // Jugadores mín (P1872) / máx (P1873)
      const minP = Number((claims.P1872?.[0]?.mainsnak?.datavalue?.value as { amount?: string } | undefined)?.amount) || 2;
      const maxP = Number((claims.P1873?.[0]?.mainsnak?.datavalue?.value as { amount?: string } | undefined)?.amount) || 8;

      hits.push({
        id: bggId || Math.abs(hashCode(qid)),
        name: label,
        year,
        description: desc,
        minPlayers: minP,
        maxPlayers: Math.max(minP, maxP),
        thumbnail: commonsThumb,
        images: commonsThumb ? [commonsThumb] : [],
        source: bggId ? `wikidata+bgg:${bggId}` : `wikidata:${qid}`,
      });
    }

    logDiag(
      'info',
      'bgg',
      'wikidata-search',
      `Wikidata encontró ${hits.length} juegos (${hits.filter((h) => h.source?.includes('bgg:')).length} con ID de BGG)`,
      { query: q, hits: hits.map((h) => ({ name: h.name, id: h.id, hasThumb: Boolean(h.thumbnail), source: h.source })) },
      performance.now() - t0,
    );
    return hits;
  } catch (err) {
    logDiag('warn', 'bgg', 'wikidata-search:error', (err as Error).message, { query: q });
    return [];
  }
}

function hashCode(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return (Math.abs(h) % 9000000) + 10000000; // >10M indica ID sintético no-BGG
}

/**
 * FUENTE 2: Buscador de portadas reales en tiendas españolas de juegos de mesa (Zacatrus y Dungeon Marvels).
 * Ideal para juegos editados en España ("La Cuenta", "Virus!", "Pelusas", "Exploding Minions", "Trio", etc.).
 */
async function searchSpanishBoardgameStoreImages(query: string): Promise<string[]> {
  const q = query.trim();
  if (!q) return [];
  const imgs: string[] = [];
  const add = (u: string | null) => {
    if (u && !imgs.includes(u)) imgs.push(u);
  };

  const storeUrls = [
    `https://zacatrus.es/catalogsearch/result/?q=${encodeURIComponent(q)}`,
    `https://dungeonmarvels.com/buscar?controller=search&s=${encodeURIComponent(q)}`,
  ];

  await Promise.allSettled(
    storeUrls.map(async (u) => {
      const html = await fetchViaCorsCascade(u, 7500, 'spanish-store');
      if (!html) return;
      // Extraer imágenes de producto de Magento (Zacatrus media/catalog/product) y PrestaShop (DungeonMarvels)
      for (const m of html.matchAll(
        /(?:src|data-src|data-original)=["'](https?:\/\/[^"'\s<>]+?(?:catalog\/product|-\d+_(?:default|home|medium|large))[^"'\s<>]*?\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>]*)?)["']/gi,
      )) {
        add(isCleanGameImageUrl(m[1]));
      }
      // Respaldo genérico de etiquetas img de producto en esas páginas
      if (imgs.length < 4) {
        for (const m of html.matchAll(/(?:src|data-src)=["'](https?:\/\/[^"'\s<>]+?\.(?:jpg|jpeg|png|webp))["']/gi)) {
          const clean = isCleanGameImageUrl(m[1]);
          if (clean && !/banner|slider|footer|header|theme|skin/i.test(clean)) add(clean);
        }
      }
    }),
  );

  logDiag('info', 'images', 'spanish-stores', `Tiendas ES devolvieron ${imgs.length} imágenes de producto para «${q}»`, {
    query: q,
    sample: imgs.slice(0, 4),
  });
  return imgs.slice(0, 14);
}

/**
 * FUENTE 3: Raspado del buscador clásico HTML de BGG (`boardgamegeek.com/geeksearch.php?action=search&objecttype=boardgame&q=...`),
 * que incluye en una sola tabla el ID del juego, el nombre, el año y la miniatura `cf.geekdo-images.com`!
 */
async function searchBggClassicHtml(query: string): Promise<BggSearchHit[]> {
  const url = `https://boardgamegeek.com/geeksearch.php?action=search&objecttype=boardgame&q=${encodeURIComponent(query.trim())}`;
  const html = await fetchViaCorsCascade(url, 8500, 'bgg-geeksearch-html');
  if (!html) return [];

  const hits: BggSearchHit[] = [];
  const seen = new Set<number>();

  // En geeksearch.php cada fila `collection_row` contiene la miniatura cf.geekdo-images.com y el enlace `/boardgame/<id>/<slug>`
  const rowBlocks = html.split(/<tr[^>]*id=["']row_/i).slice(1, 12);
  for (const block of rowBlocks) {
    const linkMatch = block.match(/href=["']\/boardgame(?:expansion)?\/(\d+)\/[^"']*["'][^>]*>([^<]+)<\/a>/i);
    if (!linkMatch) continue;
    const id = Number(linkMatch[1]);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const name = linkMatch[2].replace(/&amp;/g, '&').replace(/&#039;/g, "'").trim();
    const yearMatch = block.match(/class=["']smallerfont[^"']*["'][^>]*>\s*\((\d{4})\)\s*<\/span>/i);
    const imgMatch = block.match(/src=["'](https?:\/\/cf\.geekdo-images\.com\/[^"']+)["']/i);
    const thumb = imgMatch ? isCleanGameImageUrl(imgMatch[1]) : null;
    hits.push({
      id,
      name: name || query,
      year: yearMatch ? Number(yearMatch[1]) : null,
      thumbnail: thumb,
      images: thumb ? [thumb] : [],
      source: 'bgg-html',
    });
  }

  // También funciona si r.jina.ai devolvió formato Markdown `[Title](https://boardgamegeek.com/boardgame/341164/...)`
  if (!hits.length) {
    for (const m of html.matchAll(/\[([^\]]+)\]\(https?:\/\/(?:www\.)?boardgamegeek\.com\/boardgame\/(\d+)[^)]*\)/gi)) {
      const id = Number(m[2]);
      const title = m[1].trim();
      if (!id || seen.has(id) || !title || /^image/i.test(title)) continue;
      seen.add(id);
      hits.push({ id, name: title, source: 'bgg-jina-md' });
      if (hits.length >= 8) break;
    }
  }

  logDiag('info', 'bgg', 'bgg-html-parse', `geeksearch.php extrajo ${hits.length} resultados`, {
    query,
    count: hits.length,
    firstHit: hits[0] ?? null,
  });
  return hits;
}

/** Extrae imágenes de cualquier página web usando Microlink API (con y sin captura) + raspado de meta tags, JSON-LD y etiquetas img. */
export async function extractImagesFromAnyWebUrl(rawUrl: string): Promise<string[]> {
  const cleanUrl = rawUrl.trim();
  const t0 = performance.now();
  logDiag('info', 'images', 'extract-url:start', `Extrayendo imágenes desde URL: ${cleanUrl}`, { url: cleanUrl });

  if (!/^https?:\/\//i.test(cleanUrl)) return [];
  if (isDirectImageUrl(cleanUrl)) {
    logDiag('info', 'images', 'extract-url:direct', 'La URL es un archivo de imagen directo', { url: cleanUrl });
    return [cleanUrl];
  }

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

  const bggId = /boardgamegeek\.com|geekdo\.com/i.test(cleanUrl) ? extractBggId(cleanUrl) : null;
  if (bggId) {
    const det = await fetchBggDetails(bggId);
    if (det?.imageUrl) add(det.imageUrl);
    (det?.images ?? []).forEach(add);
  }

  // 1) Microlink API (100 % CORS nativo desde navegador: extrae OpenGraph image, JSON-LD image y enlaces reales renderizados)
  const microlinkTask = (async () => {
    try {
      const mlUrl = `https://api.microlink.io/?url=${encodeURIComponent(cleanUrl)}&meta=true`;
      const mlRes = await fetch(mlUrl, { signal: AbortSignal.timeout(8000) });
      const mlJson = (await mlRes.json().catch(() => null)) as {
        status?: string;
        data?: { image?: { url?: string }; logo?: { url?: string }; title?: string };
      } | null;
      logDiag('info', 'images', 'microlink-meta', `Microlink respondió HTTP ${mlRes.status}`, {
        url: cleanUrl,
        hasImage: Boolean(mlJson?.data?.image?.url),
        imageUrl: mlJson?.data?.image?.url ?? null,
        pageTitle: mlJson?.data?.title ?? null,
      });
      if (mlRes.ok && mlJson?.data?.image?.url) {
        add(mlJson.data.image.url);
      }
    } catch (err) {
      logDiag('warn', 'images', 'microlink-meta:error', (err as Error).message, { url: cleanUrl });
    }
  })();

  // 2) Raspado HTML completo mediante cascada CORS / Jina Reader
  const htmlScrapeTask = (async () => {
    const html = await fetchViaCorsCascade(cleanUrl, 8500, 'url-scrape');
    if (!html) return;

    // OpenGraph & Twitter Card images
    for (const m of html.matchAll(
      /<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url|:url)?|twitter:image(?::src)?)["'][^>]+content=["']([^"']+)["']/gi,
    )) {
      add(m[1]);
    }
    for (const m of html.matchAll(
      /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image(?::secure_url|:url)?|twitter:image(?::src)?)["']/gi,
    )) {
      add(m[1]);
    }

    // JSON-LD `"image": "https://..."` o `"image": ["https://..."]`
    for (const m of html.matchAll(/"image"\s*:\s*(?:\[\s*)?"(https?:\/\/[^"\\]+(?:\\.[^"\\]+)*)"/gi)) {
      add(m[1]);
    }

    // CDN de BGG
    for (const m of html.matchAll(/https?:\/\/cf\.geekdo-images\.com\/[^"'\s\\<>)]+?\.(?:jpg|jpeg|png|webp)/gi)) {
      add(m[0]);
    }

    // Etiquetas <img>, data-src, data-lazy-src, data-zoom-image y srcset
    for (const m of html.matchAll(
      /(?:src|data-src|data-lazy-src|data-original|data-old-hires|data-zoom-image)=["'](https?:\/\/[^"'\s<>]+?\.(?:jpg|jpeg|png|webp|avif)(?:\?[^"'\s<>]*)?)["']/gi,
    )) {
      add(m[1]);
    }

    // Enlaces Markdown de Jina Reader `![alt](https://...)`
    for (const m of html.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/gi)) {
      add(m[1]);
    }
  })();

  await Promise.allSettled([microlinkTask, htmlScrapeTask]);

  // Si era una URL de BGG con slug (ej. /boardgame/341164/exploding-minions) y BGG bloqueó todos los proxies,
  // extraemos el nombre del slug ("exploding minions") y buscamos imágenes en las fuentes abiertas automáticamente!
  if (found.length === 0) {
    const slugMatch = cleanUrl.match(/boardgame(?:expansion)?\/\d+\/([a-z0-9\-]+)/i) ?? cleanUrl.match(/\/([a-z0-9\-]{4,})(?:\.html|\/)?$/i);
    if (slugMatch) {
      const slugTitle = slugMatch[1].replace(/\-+/g, ' ').trim();
      logDiag('info', 'images', 'extract-url:slug-fallback', `URL sin imágenes directas; buscando por título del enlace: «${slugTitle}»`);
      const backup = await searchOpenWebGameImages(slugTitle);
      backup.forEach(add);
    }
  }

  logDiag(
    found.length > 0 ? 'info' : 'warn',
    'images',
    'extract-url:done',
    `Extracción de URL finalizada: ${found.length} imágenes obtenidas`,
    { url: cleanUrl, count: found.length, sample: found.slice(0, 5) },
    performance.now() - t0,
  );
  return found.slice(0, 32);
}

/**
 * Buscador abierto multi-motor de imágenes por nombre de juego (sin necesidad de URL):
 * Combina en paralelo:
 *  1) Wikidata (CORS nativo) + Galería BGG si tiene P2339
 *  2) Tiendas españolas de juegos de mesa (Zacatrus + Dungeon Marvels)
 *  3) BGG Search + Gallery
 *  4) Wikipedia ES/EN PageImages (CORS nativo) + Wikimedia Commons (CORS nativo)
 */
export async function searchOpenWebGameImages(gameQuery: string): Promise<string[]> {
  const q = gameQuery.trim();
  if (!q) return [];
  const t0 = performance.now();
  logDiag('info', 'images', 'open-search:start', `Iniciando búsqueda automática de imágenes para «${q}»`, { query: q });

  const results: string[] = [];
  const add = (u: string | null | undefined) => {
    const clean = isCleanGameImageUrl(u);
    if (clean && !results.includes(clean)) results.push(clean);
  };

  // 1) Wikidata + BGG ID oficial
  const wikidataTask = (async () => {
    const wdHits = await searchWikidataBoardGames(q);
    for (const h of wdHits) {
      add(h.thumbnail);
      if (h.id > 0 && h.id < 10_000_000) {
        const gal = await fetchBggGallery(h.id, 1);
        gal.forEach(add);
      }
    }
  })();

  // 2) Tiendas españolas (portadas oficiales de cajas en español)
  const storesTask = (async () => {
    const storeImgs = await searchSpanishBoardgameStoreImages(q);
    storeImgs.forEach(add);
  })();

  // 3) BGG Search directo
  const bggTask = (async () => {
    const hits = await searchBggGames(q, { skipOpenImageFallback: true });
    for (const h of hits.slice(0, 5)) {
      add(h.thumbnail);
      (h.images ?? []).forEach(add);
    }
    if (hits[0]?.id && hits[0].id < 10_000_000) {
      const gal = await fetchBggGallery(hits[0].id, 1);
      gal.forEach(add);
    }
  })();

  // 4) Wikipedia ES + EN PageImages (100 % CORS nativo)
  const wikiTask = (async () => {
    for (const lang of ['es', 'en']) {
      try {
        const u = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
          `${q} juego OR game`,
        )}&gsrlimit=6&prop=pageimages&piprop=original|thumbnail&pithumbsize=700&format=json&origin=*`;
        const r = await fetch(u, { signal: AbortSignal.timeout(6000) });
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

  // 5) Wikimedia Commons (100 % CORS nativo)
  const commonsTask = (async () => {
    for (const term of [`${q} game`, q]) {
      try {
        const u = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
          term,
        )}&gsrlimit=10&prop=imageinfo&iiprop=url&iiurlwidth=700&format=json&origin=*`;
        const r = await fetch(u, { signal: AbortSignal.timeout(6000) });
        if (!r.ok) continue;
        const j = (await r.json()) as {
          query?: { pages?: Record<string, { imageinfo?: { thumburl?: string; url?: string }[] }> };
        };
        for (const p of Object.values(j.query?.pages ?? {})) {
          const info = p.imageinfo?.[0];
          const cand = info?.thumburl || info?.url;
          if (cand && /\.(?:jpg|jpeg|png|webp)$/i.test(cand)) add(cand);
        }
        if (results.length >= 8) break;
      } catch {
        // ignore
      }
    }
  })();

  await Promise.allSettled([wikidataTask, storesTask, bggTask, wikiTask, commonsTask]);

  logDiag(
    results.length > 0 ? 'info' : 'error',
    'images',
    'open-search:done',
    `Búsqueda abierta para «${q}» completada: ${results.length} imágenes encontradas`,
    { query: q, totalFound: results.length, sample: results.slice(0, 6) },
    performance.now() - t0,
  );
  return results.slice(0, 30);
}

export async function fetchBggGallery(gameId: number, page = 1): Promise<string[]> {
  if (!gameId || gameId >= 10_000_000) return [];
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
    const data = await fetchJsonCascade<{ images?: Record<string, unknown>[] }>(apiUrl, `bgg-gallery-p${page}`);
    if (data?.images?.length) {
      for (const im of data.images) {
        add(extractImageFromGeekdoObj(im));
      }
      if (collected.length > 0) break;
    }
  }

  // Respaldo sobre la página pública de BGG (Microlink CORS nativo + HTML scraping)
  if (collected.length === 0 && page === 1) {
    const bggPageUrl = `https://boardgamegeek.com/boardgame/${gameId}`;
    try {
      const mlRes = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(bggPageUrl)}`, {
        signal: AbortSignal.timeout(7500),
      });
      if (mlRes.ok) {
        const mlJson = (await mlRes.json()) as { data?: { image?: { url?: string } } };
        add(isCleanGameImageUrl(mlJson?.data?.image?.url));
      }
    } catch {
      // ignore
    }

    const html = await fetchViaCorsCascade(bggPageUrl, 8000, 'bgg-page-html');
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

  logDiag('info', 'bgg', 'bgg-gallery:result', `Galería BGG #${gameId} (pág ${page}): ${collected.length} imágenes`, {
    gameId,
    page,
    count: collected.length,
    firstImage: collected[0] ?? null,
  });
  return collected;
}

export async function fetchBggDetails(gameId: number, fallbackTitle?: string): Promise<BggGameDetails | null> {
  const t0 = performance.now();
  if (!gameId || gameId >= 10_000_000) {
    if (!fallbackTitle) return null;
    const imgs = await searchOpenWebGameImages(fallbackTitle);
    return {
      id: gameId || 0,
      name: fallbackTitle,
      year: null,
      description: '',
      manufacturer: '',
      minPlayers: 2,
      maxPlayers: 8,
      durationText: '25 min',
      imageUrl: imgs[0] ?? null,
      images: imgs.slice(0, 16),
    };
  }

  const apiUrl = `https://api.geekdo.com/api/geekitems?nosession=1&objectid=${gameId}&objecttype=thing`;
  const [itemData, gallery] = await Promise.all([
    fetchJsonCascade<{ item?: Record<string, unknown> }>(apiUrl, `bgg-details-${gameId}`),
    fetchBggGallery(gameId, 1),
  ]);

  const it = itemData?.item;
  const resolvedName = String(it?.name ?? fallbackTitle ?? `Juego #${gameId}`);
  const itemCover = it ? extractImageFromGeekdoObj(it) : null;
  let allImages = Array.from(new Set([...(itemCover ? [itemCover] : []), ...gallery]));

  // Si BGG bloqueó las imágenes pero tenemos el nombre del juego, buscamos portadas reales en tiendas ES / Wikidata / Web!
  if (allImages.length === 0 && resolvedName && !resolvedName.startsWith('Juego #')) {
    const webImgs = await searchOpenWebGameImages(resolvedName);
    allImages = webImgs;
  }

  if (!it && !allImages.length) {
    logDiag('warn', 'bgg', 'bgg-details:empty', `No se obtuvieron detalles ni imágenes para BGG #${gameId}`, {
      gameId,
      fallbackTitle,
    });
    return null;
  }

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

  const result: BggGameDetails = {
    id: gameId,
    name: resolvedName,
    year: Number(it?.yearpublished) || null,
    description: plainDesc.slice(0, 420),
    manufacturer: repMan || linksMan || '',
    minPlayers: Number(it?.minplayers) || 2,
    maxPlayers: Number(it?.maxplayers) || 8,
    durationText: formatDuration(it?.minplaytime, it?.maxplaytime),
    imageUrl: itemCover ?? allImages[0] ?? null,
    images: allImages.slice(0, 20),
  };

  logDiag(
    'info',
    'bgg',
    'bgg-details:done',
    `Ficha cargada para «${result.name}» (#${gameId}) con ${result.images.length} imágenes`,
    { gameId, name: result.name, imagesCount: result.images.length, cover: result.imageUrl },
    performance.now() - t0,
  );
  return result;
}

export async function searchBggGames(
  query: string,
  opts: { skipOpenImageFallback?: boolean } = {},
): Promise<BggSearchHit[]> {
  const q = query.trim();
  if (!q) return [];
  const t0 = performance.now();
  logDiag('info', 'bgg', 'search-games:start', `Buscando juego: «${q}»`, { query: q });

  // Si el usuario pegó directamente una URL (de BGG o de cualquier tienda/web)
  if (/^https?:\/\//i.test(q)) {
    const directBggId = /boardgamegeek\.com|geekdo\.com/i.test(q) ? extractBggId(q) : null;
    if (directBggId) {
      const slugMatch = q.match(/boardgame(?:expansion)?\/\d+\/([a-z0-9\-]+)/i);
      const hintName = slugMatch ? slugMatch[1].replace(/\-+/g, ' ') : undefined;
      const det = await fetchBggDetails(directBggId, hintName);
      if (det) {
        return [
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
            source: 'bgg-url',
          },
        ];
      }
    }
    // Cualquier otra URL de tienda (Zacatrus, Amazon, Devir...)
    const imgs = await extractImagesFromAnyWebUrl(q);
    const slugMatch = q.match(/\/([a-z0-9\-]{3,})(?:\.html|\/|\?|$)/i);
    const titleGuess = slugMatch ? slugMatch[1].replace(/\-+/g, ' ') : q;
    return [
      {
        id: hashCode(q),
        name: titleGuess,
        thumbnail: imgs[0] ?? null,
        images: imgs,
        source: 'web-url',
      },
    ];
  }

  // Búsqueda en paralelo en 3 motores:
  // 1) API JSON de Geekdo (`api.geekdo.com/api/geekitems`)
  // 2) Tabla HTML clásica `geeksearch.php` (incluye miniaturas en la propia búsqueda)
  // 3) Wikidata CORS nativo (resuelve títulos en español + ID BGG P2339 + foto Commons)
  const geekdoJsonTask = (async (): Promise<BggSearchHit[]> => {
    const url = `https://api.geekdo.com/api/geekitems?nosession=1&search=${encodeURIComponent(q)}&objecttype=thing&subtype=boardgame&pageid=1`;
    const data = await fetchJsonCascade<{ items?: Record<string, unknown>[] }>(url, 'bgg-geekitems-search');
    const out: BggSearchHit[] = [];
    for (const it of (data?.items ?? []).slice(0, 8)) {
      const id = Number(it.objectid) || 0;
      if (!id) continue;
      const thumb = extractImageFromGeekdoObj(it);
      const repMan = (it.rep_manufacturer as { name?: string } | undefined)?.name ?? '';
      out.push({
        id,
        name: String(it.name || q),
        year: Number(it.yearpublished) || null,
        manufacturer: repMan,
        minPlayers: Number(it.minplayers) || 2,
        maxPlayers: Number(it.maxplayers) || 8,
        durationText: formatDuration(it.minplaytime, it.maxplaytime),
        thumbnail: thumb,
        images: thumb ? [thumb] : [],
        source: 'geekdo-json',
      });
    }
    return out;
  })();

  const [jsonRes, htmlRes, wdRes] = await Promise.allSettled([
    geekdoJsonTask,
    searchBggClassicHtml(q),
    searchWikidataBoardGames(q),
  ]);

  const merged: BggSearchHit[] = [];
  const byId = new Map<number, BggSearchHit>();

  const ingest = (list: BggSearchHit[]) => {
    for (const item of list) {
      const existing = byId.get(item.id);
      if (!existing) {
        const copy = { ...item };
        byId.set(item.id, copy);
        merged.push(copy);
      } else {
        if (!existing.thumbnail && item.thumbnail) existing.thumbnail = item.thumbnail;
        if (!existing.year && item.year) existing.year = item.year;
        if (!existing.manufacturer && item.manufacturer) existing.manufacturer = item.manufacturer;
        if (!existing.description && item.description) existing.description = item.description;
        if ((!existing.images || !existing.images.length) && item.images?.length) existing.images = item.images;
      }
    }
  };

  // Priorizamos Wikidata en español (si tiene ID BGG real) + Geekdo JSON + BGG HTML
  if (wdRes.status === 'fulfilled') ingest(wdRes.value);
  if (jsonRes.status === 'fulfilled') ingest(jsonRes.value);
  if (htmlRes.status === 'fulfilled') ingest(htmlRes.value);

  // Si los primeros resultados no traen miniatura todavía, enriquecemos el top 3 con imágenes de tiendas ES / BGG Gallery
  if (!opts.skipOpenImageFallback && merged.length > 0 && !merged[0].thumbnail) {
    const storeImgs = await searchSpanishBoardgameStoreImages(q);
    if (storeImgs.length > 0) {
      merged[0].thumbnail = storeImgs[0];
      merged[0].images = Array.from(new Set([...(merged[0].images ?? []), ...storeImgs]));
    } else if (merged[0].id > 0 && merged[0].id < 10_000_000) {
      const gal = await fetchBggGallery(merged[0].id, 1);
      if (gal.length > 0) {
        merged[0].thumbnail = gal[0];
        merged[0].images = gal;
      }
    }
  }

  // Si ningún motor de BGG/Wikidata devolvió coincidencias (ej. juego español exclusivo en Zacatrus), creamos resultado con las imágenes de tiendas ES / Web!
  if (!opts.skipOpenImageFallback && merged.length === 0) {
    const openImgs = await searchOpenWebGameImages(q);
    if (openImgs.length > 0) {
      merged.push({
        id: hashCode(q),
        name: q,
        thumbnail: openImgs[0],
        images: openImgs,
        source: 'open-web-stores',
      });
    }
  }

  logDiag(
    merged.length > 0 ? 'info' : 'warn',
    'bgg',
    'search-games:done',
    `Búsqueda «${q}» finalizada con ${merged.length} resultados (${merged.filter((m) => Boolean(m.thumbnail)).length} con portada)`,
    {
      query: q,
      resultsCount: merged.length,
      topResults: merged.slice(0, 5).map((m) => ({
        id: m.id,
        name: m.name,
        hasThumbnail: Boolean(m.thumbnail),
        source: m.source,
      })),
    },
    performance.now() - t0,
  );

  return merged.slice(0, 10);
}
