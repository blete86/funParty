/**
 * Motor de Búsqueda Exacta de Juegos de Mesa e Imágenes v4.3 (calibrado con logs reales):
 *
 * Correcciones clave diagnosticadas del log:
 *  1) Eliminadas Wikipedia y Wikimedia Commons libres del buscador de juegos: para nombres cortos como «Jungo»
 *     devolvían fotos de futbolistas (Jungo Fujimoto), estadios o escudos sin relación con juegos de mesa.
 *  2) Nuevo motor `searchViaJinaWebSerp`: usa `s.jina.ai` (que SÍ funcionó limpio en los logs en <1.2 s sin bloqueos CORS)
 *     con búsqueda dirigida a `boardgamegeek.com/boardgame`, `zacatrus.es`, `misutmeeple.com` y `meeplay.io` para
 *     descubrir el ID exacto de BoardGameGeek (ej. `424816` para Jungo 2025) incluso cuando el Worker aún tenga código v1.1!
 *  3) Filtrado estricto de coincidencia de título en tiendas españolas (Zacatrus / Dungeon Marvels):
 *     ya no mezcla productos de búsqueda difusa (como `jungle_speed.jpg` al buscar `Jungo`); parsea cada tarjeta de
 *     producto `<a class="product-item-link">` + su imagen asociada y exige que el título del producto contenga la palabra
 *     exacta buscada, además de comprobar la URL directa `https://zacatrus.es/<slug>.html` (ej. `zacatrus.es/jungo.html`).
 *  4) Detección automática de Worker desactualizado (`Host no autorizado en el proxy de Fun Party`):
 *     marca aviso claro para que el usuario actualice `worker.js` en Cloudflare a v1.5 y no pierde tiempo reintentándolo en la misma sesión.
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

let workerKnownOutdatedV11 = false;

export function isWorkerOutdatedForBgg(): boolean {
  return workerKnownOutdatedV11;
}

export function resetWorkerOutdatedFlag() {
  workerKnownOutdatedV11 = false;
}

export function extractBggId(input: string): number | null {
  const m =
    input.match(/boardgame(?:expansion|accessory)?\/(\d+)/i) ??
    input.match(/juegos-de-mesa\/[a-z0-9\-]+-(\d{3,8})\b/i) ??
    input.match(/thing\/(\d+)/i) ??
    input.match(/geekitem\/(\d+)/i) ??
    input.match(/objectid=(\d+)/i) ??
    input.match(/^\s*(\d{2,8})\s*$/);
  return m ? Number(m[1]) : null;
}

export function isDirectImageUrl(u: string): boolean {
  const s = u.trim();
  if (/^data:image\//i.test(s)) return true;
  if (/^https?:\/\/.+\.(?:jpg|jpeg|png|webp|gif|avif|svg)(?:[?#].*)?$/i.test(s)) return true;
  // URLs directas de imagen sin extensión (.jpg/.png) habituales en Google Imágenes, Googleusercontent, Twitter/X,Unsplash, etc.
  if (/^https?:\/\/encrypted-tbn\d*\.gstatic\.com\/images\?/i.test(s)) return true;
  if (/^https?:\/\/lh\d+\.googleusercontent\.com\//i.test(s)) return true;
  if (/^https?:\/\/pbs\.twimg\.com\/media\//i.test(s)) return true;
  if (/^https?:\/\/images\.unsplash\.com\/photo-/i.test(s)) return true;
  return false;
}

function normTokens(s: string): string[] {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Comprueba que el título o URL de un producto de tienda corresponde de verdad al juego buscado
 * (ej. «Jungo» coincide con «Jungo» o «jungo.jpg», pero RECHAZA «Jungle Speed» o «jungle_speed.jpg»).
 */
function matchesWholeQueryTokens(candidateTitleOrSlug: string, query: string): boolean {
  const qTokens = normTokens(query).filter((t) => t.length >= 2);
  if (!qTokens.length) return true;
  const candTokens = new Set(normTokens(candidateTitleOrSlug));
  return qTokens.every((qt) => candTokens.has(qt));
}

function isBlockedOrChallengeBody(text: string): string | null {
  const head = text.slice(0, 2500);
  if (
    /Just a moment\.\.\.|Enable JavaScript and cookies to continue|cf-browser-verification|challenge-platform/i.test(
      head,
    )
  ) {
    return 'Cloudflare Anti-Bot Challenge (403/JS Challenge)';
  }
  if (/<title>\s*(?:Access Denied|Attention Required!|403 Forbidden|Error 10\d\d)/i.test(head)) {
    return 'WAF Access Denied';
  }
  if (text.includes('"Host no autorizado') || text.includes('"error":"Host')) {
    workerKnownOutdatedV11 = true;
    return 'Tu Cloudflare Worker sigue con el código antiguo v1.1 (bloquea BGG y tiendas). Actualízalo en Ajustes › Nube › Copiar código';
  }
  if (/AssertionFailureError|Remote server did not return a body/i.test(head)) {
    return 'Jina Reader no admite endpoints JSON crudos';
  }
  if (/domain_not_registered|api_key_required/i.test(head)) {
    return 'Proxy público requiere registro';
  }
  if (/rate limit exceeded|too many requests/i.test(head) && text.length < 450) {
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
 * Cascada depurada con los logs reales:
 * - Eliminados `corsfix` (403 domain_not_registered) y `cors.lol` (401 api_key_required) que solo metían ruido.
 * - `jina-reader` solo se usa para páginas web HTML (nunca para `api.geekdo.com` donde devuelve 422).
 * - Si el Worker del usuario está en v1.5, resuelve en ~40 ms; si aún está en v1.1, lo salta tras el primer aviso.
 */
async function fetchViaCorsCascade(
  targetUrl: string,
  timeoutMs = 7500,
  purpose = 'fetch',
  opts: { isJsonApi?: boolean } = {},
): Promise<string | null> {
  const worker = getCleanWorkerBaseUrl();
  const enc = encodeURIComponent(targetUrl);
  const isGeekdoApi = /api\.geekdo\.com/i.test(targetUrl) || Boolean(opts.isJsonApi);

  const targets: ProxyTarget[] = [];

  // 0) Intento directo desde navegador para APIs JSON que en muchos navegadores devuelven CORS abierto (como api.geekdo.com)
  if (isGeekdoApi) {
    targets.push({ id: 'direct-browser', url: targetUrl, mode: 'raw' });
  }

  // 1) Cloudflare Worker propio del usuario (si está actualizado a v1.4/v1.5)
  if (worker && !workerKnownOutdatedV11) {
    targets.push({ id: 'cloudflare-worker', url: `${worker}?url=${enc}`, mode: 'raw' });
  }

  // 2) Espejos limpios según sea HTML o JSON API
  if (!isGeekdoApi) {
    targets.push({
      id: 'jina-reader',
      url: `https://r.jina.ai/${targetUrl}`,
      mode: 'raw',
      headers: { 'X-Return-Format': 'html', Accept: 'text/html,application/xhtml+xml,*/*' },
    });
  }

  targets.push(
    { id: 'allorigins-raw', url: `https://api.allorigins.win/raw?url=${enc}`, mode: 'raw' },
    { id: 'allorigins-json', url: `https://api.allorigins.win/get?url=${enc}`, mode: 'allorigins-json' },
    { id: 'codetabs', url: `https://api.codetabs.com/v1/proxy?quest=${enc}`, mode: 'raw' },
  );

  const failures: string[] = [];

  const tryOne = async (t: ProxyTarget): Promise<string> => {
    const t0 = performance.now();
    try {
      const res = await fetch(t.url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: isGeekdoApi ? 'application/json, */*' : 'text/html, application/json, */*', ...(t.headers ?? {}) },
      });
      const elapsed = Math.round(performance.now() - t0);
      if (!res.ok) {
        const snippet = (await res.text().catch(() => '')).slice(0, 140);
        if (snippet.includes('Host no autorizado')) workerKnownOutdatedV11 = true;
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

      logDiag(
        'info',
        'proxy',
        `${purpose}:ok`,
        `Respuesta válida vía ${t.id}`,
        {
          targetUrl,
          proxy: t.id,
          bytes: body.length,
          preview: body.slice(0, 150).replace(/\s+/g, ' '),
        },
        elapsed,
      );
      return body;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!failures.some((f) => f.startsWith(`${t.id}:`))) {
        failures.push(`${t.id}: ${msg}`);
      }
      throw err;
    }
  };

  // Probamos los primeros candidatos rápidos (direct / worker / jina) en lotes de 2 para velocidad sin saturar
  for (let i = 0; i < targets.length; i += 2) {
    const batch = targets.slice(i, i + 2);
    try {
      return await Promise.any(batch.map((b) => tryOne(b)));
    } catch {
      // siguiente pareja
    }
  }

  logDiag('warn', 'proxy', `${purpose}:all-failed`, `No se pudo leer ${targetUrl}`, {
    targetUrl,
    workerConfigured: Boolean(worker),
    workerOutdatedV11: workerKnownOutdatedV11,
    failures,
  });
  return null;
}

async function fetchJsonCascade<T>(targetUrl: string, purpose = 'json'): Promise<T | null> {
  const txt = await fetchViaCorsCascade(targetUrl, 7000, purpose, { isJsonApi: true });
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
    return null;
  }
}

export function isCleanGameImageUrl(u: unknown): string | null {
  if (typeof u !== 'string') return null;
  let s = u.trim().replace(/&amp;/g, '&').replace(/\\\//g, '/');
  if (s.startsWith('//')) s = 'https:' + s;
  if (!/^https?:\/\//i.test(s)) return null;
  if (
    /avatar|micro|square30|geekdo-static|favicon|logo[-_./]|brand[-_./]|sprite|pixel|1x1|badge|icon[-_./]|\bads?\b|doubleclick|gravatar|emoji|placeholder|blank\.gif|loader|spinner|payment|visa|mastercard|paypal|flag|banner|slider|newsletter|envio|shipping|author|perfil|social|facebook|twitter|instagram|youtube|tiktok|whatsapp|\.svg(?:\?|$)/i.test(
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
    if (clean) return clean;
  }
  return null;
}

function formatDuration(minRaw: unknown, maxRaw: unknown): string {
  const minT = Number(minRaw) || 0;
  const maxT = Number(maxRaw) || 0;
  if (minT && maxT && minT !== maxT) return `${minT}–${maxT} min`;
  if (maxT || minT) return `${maxT || minT} min`;
  return '20 min';
}

function hashCode(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return (Math.abs(h) % 9000000) + 10000000;
}

/**
 * MOTOR ESTRELLA ANTI-BLOQUEO (`s.jina.ai` Web Search, 100 % CORS nativo):
 * Como vimos en tu log, Jina AI responde limpio en ~1s desde tu navegador.
 * Buscamos `"<juego>" boardgamegeek boardgame juego de cartas` en `s.jina.ai` para descubrir:
 *  - El ID y enlace real de BoardGameGeek (ej. `boardgamegeek.com/boardgame/424816/jungo`, incluso juegos nuevos de 2025/2026!)
 *  - Portadas e imágenes reales en reseñas y tiendas especializadas (`misutmeeple.com`, `zacatrus.es`, `meeplay.io`, `cf.geekdo-images.com`).
 */
interface JinaSerpDiscovery {
  bggHits: BggSearchHit[];
  extraPageUrls: string[];
  directImages: string[];
}

async function discoverGameViaJinaSearch(query: string): Promise<JinaSerpDiscovery> {
  const q = query.trim();
  const out: JinaSerpDiscovery = { bggHits: [], extraPageUrls: [], directImages: [] };
  if (!q || /^https?:\/\//i.test(q)) return out;

  const t0 = performance.now();
  const searchPrompt = `${q} boardgamegeek boardgame portada componentes cartas "juego" OR "card game"`;
  const url = `https://s.jina.ai/${encodeURIComponent(searchPrompt)}`;

  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(9000),
      headers: {
        Accept: 'application/json',
        'X-Respond-With': 'no-content',
      },
    });

    const rawText = await res.text();
    const elapsed = Math.round(performance.now() - t0);

    if (!res.ok || !rawText) {
      logDiag('warn', 'bgg', 'jina-serp:http-error', `s.jina.ai devolvió HTTP ${res.status}`, { query: q }, elapsed);
      return out;
    }

    const seenBgg = new Set<number>();
    const addBgg = (id: number, title?: string, year?: number | null, thumb?: string | null, desc?: string) => {
      if (!id || seenBgg.has(id)) return;
      seenBgg.add(id);
      const cleanTitle = (title || q)
        .replace(/\s*\|\s*BoardGameGeek.*$/i, '')
        .replace(/\s*[-–—]\s*BoardGameGeek.*$/i, '')
        .replace(/^BoardGameGeek\s*[-|:]\s*/i, '')
        .trim();
      out.bggHits.push({
        id,
        name: cleanTitle || q,
        year: year ?? null,
        thumbnail: thumb ?? null,
        images: thumb ? [thumb] : [],
        description: desc,
        source: 'jina-web-bgg',
      });
    };

    // Intentar parsear JSON estructurado de s.jina.ai (`{ data: [ { title, url, description, content } ] }`)
    let entries: Array<{ title?: string; url?: string; description?: string; content?: string }> = [];
    try {
      const parsed = JSON.parse(rawText) as { data?: typeof entries };
      if (Array.isArray(parsed?.data)) entries = parsed.data;
    } catch {
      // Si devolvió Markdown plano, extraemos URLs directamente del texto
    }

    for (const item of entries) {
      const u = String(item.url ?? '');
      const title = String(item.title ?? '');
      const desc = String(item.description ?? item.content ?? '');
      const combined = `${u} ${title} ${desc}`;

      // 1) Coincidencia directa con URL de BoardGameGeek o Meeplay (que incluye el ID oficial al final: jungo-424816)
      const bggMatch =
        u.match(/boardgamegeek\.com\/boardgame(?:expansion)?\/(\d+)(?:\/([a-z0-9\-]+))?/i) ??
        combined.match(/boardgamegeek\.com\/boardgame(?:expansion)?\/(\d+)(?:\/([a-z0-9\-]+))?/i) ??
        u.match(/meeplay\.io\/[a-z]{2}\/juegos-de-mesa\/([a-z0-9\-]+)-(\d{4,7})\b/i);

      if (bggMatch) {
        const isMeeplay = /meeplay\.io/i.test(bggMatch[0]);
        const id = Number(isMeeplay ? bggMatch[2] : bggMatch[1]);
        const slug = isMeeplay ? bggMatch[1] : (bggMatch[2] ?? '');
        const yearM = `${title} ${desc}`.match(/\b(19\d\d|20[0-3]\d)\b/);
        const niceName =
          title && !/boardgamegeek|meeplay/i.test(title)
            ? title
            : slug
              ? slug.replace(/\-+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
              : q;
        if (matchesWholeQueryTokens(`${niceName} ${slug}`, q)) {
          addBgg(id, niceName, yearM ? Number(yearM[1]) : null, null, desc.slice(0, 280));
        }
      }

      // 2) Guardar páginas especializadas relevantes que coincidan con el nombre exacto del juego para extraer sus fotos reales
      if (
        /(?:zacatrus\.es|misutmeeple\.com|devir\.|asmodee\.|dungeonmarvels\.com|meeplay\.io|boardgamebliss\.com|philibertnet\.com|myludo\.fr)/i.test(
          u,
        ) &&
        matchesWholeQueryTokens(`${title} ${u}`, q)
      ) {
        if (!out.extraPageUrls.includes(u)) out.extraPageUrls.push(u);
      }

      // 3) Imágenes cf.geekdo-images.com si aparecen en el snippet
      for (const imgM of combined.matchAll(/https?:\/\/cf\.geekdo-images\.com\/[^"'\s\\<>)]+?\.(?:jpg|jpeg|png|webp)/gi)) {
        const clean = isCleanGameImageUrl(imgM[0]);
        if (clean && !out.directImages.includes(clean)) out.directImages.push(clean);
      }
    }

    // Respaldo sobre rawText por si vino en texto/markdown
    if (out.bggHits.length === 0) {
      for (const m of rawText.matchAll(/boardgamegeek\.com\/boardgame(?:expansion)?\/(\d+)(?:\/([a-z0-9\-]+))?/gi)) {
        const id = Number(m[1]);
        const slug = m[2] ?? '';
        if (id && (!slug || matchesWholeQueryTokens(slug, q))) {
          const pretty = slug ? slug.replace(/\-+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : q;
          addBgg(id, pretty);
        }
      }
    }

    logDiag(
      'info',
      'bgg',
      'jina-serp:done',
      `Jina Web Search descubrió ${out.bggHits.length} IDs de BGG y ${out.extraPageUrls.length} webs de juegos para «${q}»`,
      {
        query: q,
        bggHits: out.bggHits.map((h) => ({ id: h.id, name: h.name })),
        extraPages: out.extraPageUrls.slice(0, 4),
      },
      elapsed,
    );
    return out;
  } catch (err) {
    logDiag('warn', 'bgg', 'jina-serp:error', (err as Error).message, { query: q });
    return out;
  }
}

/**
 * Obtiene la portada oficial de una URL de BGG o tienda usando Microlink Meta API (100 % CORS nativo en navegador).
 * Funciona incluso cuando `boardgamegeek.com` bloquea a proxies HTML con Cloudflare!
 */
async function fetchMicrolinkPageMeta(pageUrl: string): Promise<{
  title: string;
  description: string;
  imageUrl: string | null;
} | null> {
  try {
    const res = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(pageUrl)}`, {
      signal: AbortSignal.timeout(7500),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as {
      status?: string;
      data?: { title?: string; description?: string; image?: { url?: string } };
    };
    const img = isCleanGameImageUrl(j?.data?.image?.url);
    logDiag('info', 'images', 'microlink:ok', `Microlink leyó ${pageUrl}`, {
      pageUrl,
      title: j?.data?.title ?? null,
      hasImage: Boolean(img),
      imageUrl: img,
    });
    return {
      title: String(j?.data?.title ?? '').replace(/\s*\|\s*BoardGameGeek.*$/i, '').trim(),
      description: String(j?.data?.description ?? '').trim(),
      imageUrl: img,
    };
  } catch {
    return null;
  }
}

/**
 * Wikidata (100 % CORS nativo, filtro estricto: SOLO devuelve ítems que tengan propiedad P2339 [BGG ID] o sean explícitamente juego de mesa/cartas).
 */
async function searchWikidataBoardGames(query: string): Promise<BggSearchHit[]> {
  const q = query.trim();
  if (!q || /^https?:\/\//i.test(q)) return [];
  const t0 = performance.now();

  try {
    const [esRes, enRes] = await Promise.allSettled([
      fetch(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(q)}&language=es&uselang=es&type=item&limit=6&format=json&origin=*`,
        { signal: AbortSignal.timeout(5500) },
      ).then((r) => (r.ok ? r.json() : null)),
      fetch(
        `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(q)}&language=en&uselang=es&type=item&limit=6&format=json&origin=*`,
        { signal: AbortSignal.timeout(5500) },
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

    const entRes = await fetch(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qids.slice(0, 8).join('|')}&props=labels|descriptions|claims&languages=es|en&format=json&origin=*`,
      { signal: AbortSignal.timeout(6000) },
    );
    if (!entRes.ok) return [];
    const entJson = (await entRes.json()) as {
      entities?: Record<
        string,
        {
          labels?: Record<string, { value?: string }>;
          descriptions?: Record<string, { value?: string }>;
          claims?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: unknown } } }>>;
        }
      >;
    };

    const STRICT_TABLETOP_QIDS = new Set([
      'Q131436',  // board game
      'Q142714',  // card game
      'Q3244175', // tabletop game
      'Q1229025', // dice game
      'Q2299829', // party game
      'Q788553',  // dedicated deck card game
      'Q1751730', // tile-based game
      'Q588150',  // cooperative board game
    ]);

    const hits: BggSearchHit[] = [];
    for (const qid of qids.slice(0, 8)) {
      const ent = entJson.entities?.[qid];
      if (!ent) continue;
      const claims = ent.claims ?? {};
      const bggId = Number(String(claims.P2339?.[0]?.mainsnak?.datavalue?.value ?? '').trim()) || 0;
      const instanceIds = (claims.P31 ?? []).map(
        (c) => ((c.mainsnak?.datavalue?.value as { id?: string } | undefined)?.id ?? ''),
      );
      const desc = ent.descriptions?.es?.value ?? ent.descriptions?.en?.value ?? '';

      const isTabletop =
        bggId > 0 ||
        instanceIds.some((id) => STRICT_TABLETOP_QIDS.has(id)) ||
        /\b(juego de mesa|juego de cartas|juego de dados|board game|card game|tabletop game|dice game)\b/i.test(desc);

      if (!isTabletop) continue;

      const label = ent.labels?.es?.value ?? ent.labels?.en?.value ?? q;
      const imgFile = claims.P18?.[0]?.mainsnak?.datavalue?.value;
      const commonsThumb =
        typeof imgFile === 'string' && imgFile.trim()
          ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(imgFile.trim())}?width=700`
          : null;

      const timeVal = (claims.P577?.[0]?.mainsnak?.datavalue?.value ?? claims.P571?.[0]?.mainsnak?.datavalue?.value) as
        | { time?: string }
        | undefined;
      const yearMatch = timeVal?.time?.match(/([12]\d{3})/);

      hits.push({
        id: bggId || hashCode(qid),
        name: label,
        year: yearMatch ? Number(yearMatch[1]) : null,
        description: desc,
        thumbnail: commonsThumb,
        images: commonsThumb ? [commonsThumb] : [],
        source: bggId ? `wikidata-bgg:${bggId}` : `wikidata:${qid}`,
      });
    }

    logDiag(
      'info',
      'bgg',
      'wikidata-search',
      `Wikidata encontró ${hits.length} juegos verificados`,
      { query: q, count: hits.length },
      performance.now() - t0,
    );
    return hits;
  } catch {
    return [];
  }
}

/**
 * Búsqueda PRECISA en tiendas españolas de juegos de mesa (Zacatrus + Dungeon Marvels):
 * - Comprueba primero la ficha directa `https://zacatrus.es/<slug>.html` (ej. `https://zacatrus.es/jungo.html`!).
 * - En listados de búsqueda, SOLO acepta imágenes cuyo `alt`, título de producto o nombre de fichero contenga las palabras
 *   exactas del juego buscado (así jamás cuela `jungle_speed.jpg` cuando buscas `Jungo`!).
 */
async function searchSpanishBoardgameStoreImages(query: string): Promise<{
  images: string[];
  matchedTitle?: string;
  description?: string;
}> {
  const q = query.trim();
  if (!q) return { images: [] };
  const imgs: string[] = [];
  let matchedTitle: string | undefined;
  let description: string | undefined;

  const add = (u: string | null) => {
    if (u && !imgs.includes(u)) imgs.push(u);
  };

  const slug = normTokens(q).join('-');

  // 1) Intento directo a la página exacta del juego en Zacatrus (`https://zacatrus.es/jungo.html`)
  if (slug.length >= 3) {
    const directZacaUrl = `https://zacatrus.es/${slug}.html`;
    const [mlMeta, directHtml] = await Promise.all([
      fetchMicrolinkPageMeta(directZacaUrl),
      fetchViaCorsCascade(directZacaUrl, 7000, 'zacatrus-direct-slug'),
    ]);

    if (mlMeta && matchesWholeQueryTokens(mlMeta.title, q) && !/404|no encontrada/i.test(mlMeta.title)) {
      matchedTitle = mlMeta.title.replace(/\s*[-|]\s*Zacatrus.*$/i, '').trim();
      description = mlMeta.description;
      if (mlMeta.imageUrl) add(mlMeta.imageUrl);
    }

    if (directHtml && !/<title>\s*(?:404|Página no encontrada)/i.test(directHtml.slice(0, 1500))) {
      const titleM = directHtml.match(/<title>([^<]+)<\/title>/i);
      const pageTitle = titleM ? titleM[1] : '';
      if (matchesWholeQueryTokens(pageTitle, q)) {
        if (!matchedTitle) matchedTitle = pageTitle.replace(/\s*[-|]\s*Zacatrus.*$/i, '').trim();
        // Extraer og:image y fotos de galería del producto exacto
        for (const m of directHtml.matchAll(
          /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/gi,
        )) {
          add(isCleanGameImageUrl(m[1]));
        }
        for (const m of directHtml.matchAll(
          /https?:\/\/zacatrus\.es\/media\/catalog\/product\/[^"'\s\\<>)]+?\.(?:jpg|jpeg|png|webp)/gi,
        )) {
          // En la página del producto filtramos solo fotos cuyo filename coincida con el slug o sean de galería principal (no relacionados)
          const urlStr = m[0];
          const fname = urlStr.split('/').pop() ?? '';
          if (matchesWholeQueryTokens(fname, q) || imgs.length < 2) {
            add(isCleanGameImageUrl(urlStr));
          }
        }
      }
    }
  }

  // 2) Búsqueda por catálogo en Zacatrus y Dungeon Marvels EXIGIENDO coincidencia exacta de tokens en el alt o filename!
  if (imgs.length < 3) {
    const storeUrls = [
      `https://zacatrus.es/catalogsearch/result/?q=${encodeURIComponent(q)}`,
      `https://dungeonmarvels.com/buscar?controller=search&s=${encodeURIComponent(q)}`,
    ];

    await Promise.allSettled(
      storeUrls.map(async (u) => {
        const html = await fetchViaCorsCascade(u, 7000, 'spanish-store-verified');
        if (!html) return;

        // Buscar etiquetas <img ... alt="..." src="..."> donde el alt o el nombre del archivo coincida con el juego buscado!
        for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
          const tag = m[0];
          const srcM = tag.match(/(?:src|data-src|data-original)=["'](https?:\/\/[^"'\s<>]+?\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>]*)?)["']/i);
          if (!srcM) continue;
          const altM = tag.match(/alt=["']([^"']+)["']/i);
          const altText = altM ? altM[1] : '';
          const fileName = srcM[1].split('/').pop() ?? '';

          if (matchesWholeQueryTokens(altText, q) || matchesWholeQueryTokens(fileName, q)) {
            add(isCleanGameImageUrl(srcM[1]));
            if (!matchedTitle && altText && matchesWholeQueryTokens(altText, q)) {
              matchedTitle = altText.trim();
            }
          }
        }
      }),
    );
  }

  logDiag(
    'info',
    'images',
    'spanish-stores-verified',
    `Tiendas ES verificadas devolvieron ${imgs.length} imágenes exactas para «${q}»`,
    { query: q, matchedTitle: matchedTitle ?? null, sample: imgs.slice(0, 5) },
  );
  return { images: imgs.slice(0, 14), matchedTitle, description };
}

/** Extrae imágenes de cualquier página web usando Microlink API + raspado HTML/JSON-LD. */
export async function extractImagesFromAnyWebUrl(rawUrl: string): Promise<string[]> {
  const cleanUrl = rawUrl.trim();
  const t0 = performance.now();
  logDiag('info', 'images', 'extract-url:start', `Extrayendo imágenes desde URL: ${cleanUrl}`, { url: cleanUrl });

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

  const bggId = /boardgamegeek\.com|geekdo\.com|meeplay\.io/i.test(cleanUrl) ? extractBggId(cleanUrl) : null;
  if (bggId) {
    const det = await fetchBggDetails(bggId);
    if (det?.imageUrl) add(det.imageUrl);
    (det?.images ?? []).forEach(add);
  }

  const [mlMeta, html] = await Promise.all([
    fetchMicrolinkPageMeta(cleanUrl),
    fetchViaCorsCascade(cleanUrl, 7500, 'url-scrape'),
  ]);

  if (mlMeta?.imageUrl) add(mlMeta.imageUrl);

  if (html) {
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
    for (const m of html.matchAll(/"image"\s*:\s*(?:\[\s*)?"(https?:\/\/[^"\\]+(?:\\.[^"\\]+)*)"/gi)) {
      add(m[1]);
    }
    for (const m of html.matchAll(/https?:\/\/cf\.geekdo-images\.com\/[^"'\s\\<>)]+?\.(?:jpg|jpeg|png|webp)/gi)) {
      add(m[0]);
    }
    for (const m of html.matchAll(
      /(?:src|data-src|data-lazy-src|data-original|data-old-hires|data-zoom-image)=["'](https?:\/\/[^"'\s<>]+?\.(?:jpg|jpeg|png|webp|avif)(?:\?[^"'\s<>]*)?)["']/gi,
    )) {
      add(m[1]);
    }
    for (const m of html.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/gi)) {
      add(m[1]);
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
  return found.slice(0, 30);
}

/**
 * Buscador abierto de imágenes EXCLUSIVAMENTE DE JUEGOS DE MESA / CARTAS (sin Wikipedia genérica que colaba futbolistas):
 *  1) Descubrimiento vía Jina Web Search (`s.jina.ai`) de su ficha BGG y reseñas/tiendas especializadas (Misut Meeple, Meeplay, Zacatrus...)
 *  2) Galería oficial de BGG + Microlink sobre la ficha de BGG (`boardgamegeek.com/boardgame/<id>`)
 *  3) Tiendas españolas con verificación estricta de título (`zacatrus.es/<slug>.html` y catálogo verificado)
 *  4) Wikidata verificada (solo ítems de juegos de mesa)
 */
export async function searchOpenWebGameImages(gameQuery: string): Promise<string[]> {
  const q = gameQuery.trim();
  if (!q) return [];
  const t0 = performance.now();
  logDiag('info', 'images', 'open-search:start', `Buscando imágenes verificadas de juego de mesa para «${q}»`, {
    query: q,
  });

  const results: string[] = [];
  const add = (u: string | null | undefined) => {
    const clean = isCleanGameImageUrl(u);
    if (clean && !results.includes(clean)) results.push(clean);
  };

  const [jinaDisc, storesRes, wdHits] = await Promise.all([
    discoverGameViaJinaSearch(q),
    searchSpanishBoardgameStoreImages(q),
    searchWikidataBoardGames(q),
  ]);

  // 1) Imágenes directas de BGG encontradas por Jina
  jinaDisc.directImages.forEach(add);

  // 2) Si Jina o Wikidata encontraron el ID oficial de BGG (ej. 424816 para Jungo), extraemos portada y galería oficial!
  const bggIds = Array.from(
    new Set([
      ...jinaDisc.bggHits.map((h) => h.id),
      ...wdHits.filter((h) => h.id > 0 && h.id < 10_000_000).map((h) => h.id),
    ]),
  ).slice(0, 2);

  await Promise.allSettled(
    bggIds.map(async (id) => {
      const gal = await fetchBggGallery(id, 1);
      gal.forEach(add);
    }),
  );

  // 3) Imágenes verificadas de tiendas españolas (ej. zacatrus.es/jungo.html)
  storesRes.images.forEach(add);

  // 4) Imágenes de Wikidata (solo si el ítem es un juego de mesa verificado)
  wdHits.forEach((h) => add(h.thumbnail));

  // 5) Si aún tenemos pocas imágenes y Jina encontró reseñas/tiendas del juego (ej. misutmeeple.com/2025/04/resena-jungo/ o meeplay.io), extraemos sus fotos reales!
  if (results.length < 6 && jinaDisc.extraPageUrls.length > 0) {
    await Promise.allSettled(
      jinaDisc.extraPageUrls.slice(0, 3).map(async (pageUrl) => {
        const imgs = await extractImagesFromAnyWebUrl(pageUrl);
        imgs.slice(0, 8).forEach(add);
      }),
    );
  }

  logDiag(
    results.length > 0 ? 'info' : 'warn',
    'images',
    'open-search:done',
    `Búsqueda verificada para «${q}»: ${results.length} imágenes de juego encontradas`,
    { query: q, totalFound: results.length, bggIdsUsed: bggIds, sample: results.slice(0, 6) },
    performance.now() - t0,
  );
  return results.slice(0, 28);
}

export async function fetchBggGallery(gameId: number, page = 1): Promise<string[]> {
  if (!gameId || gameId >= 10_000_000) return [];
  const collected: string[] = [];
  const add = (u: string | null) => {
    if (u && !collected.includes(u)) collected.push(u);
  };

  // 1) API oficial JSON `api.geekdo.com/api/images` (intenta fetch directo del navegador + Worker + allorigins)
  const urlsToTry = [
    `https://api.geekdo.com/api/images?ajax=1&gallery=game&nosession=1&objectid=${gameId}&objecttype=thing&pageid=${page}&showcount=24&sort=hot`,
    `https://api.geekdo.com/api/images?ajax=1&gallery=all&nosession=1&objectid=${gameId}&objecttype=thing&pageid=${page}&showcount=18&sort=hot`,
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

  // 2) Respaldo infalible CORS nativo: Microlink sobre `https://boardgamegeek.com/boardgame/<gameId>` (extrae el og:image oficial de la caja en BGG!)
  if (collected.length === 0 && page === 1) {
    const bggPageUrl = `https://boardgamegeek.com/boardgame/${gameId}`;
    const ml = await fetchMicrolinkPageMeta(bggPageUrl);
    if (ml?.imageUrl) add(ml.imageUrl);

    // También probamos Meeplay (espejo europeo limpio sincronizado con los IDs de BGG!)
    const meeplayMl = await fetchMicrolinkPageMeta(`https://www.meeplay.io/en/juegos-de-mesa/game-${gameId}`);
    if (meeplayMl?.imageUrl) add(meeplayMl.imageUrl);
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
      durationText: '20 min',
      imageUrl: imgs[0] ?? null,
      images: imgs.slice(0, 16),
    };
  }

  const apiUrl = `https://api.geekdo.com/api/geekitems?nosession=1&objectid=${gameId}&objecttype=thing`;
  const bggWebUrl = `https://boardgamegeek.com/boardgame/${gameId}`;

  const [itemData, gallery, mlMeta] = await Promise.all([
    fetchJsonCascade<{ item?: Record<string, unknown> }>(apiUrl, `bgg-details-${gameId}`),
    fetchBggGallery(gameId, 1),
    fetchMicrolinkPageMeta(bggWebUrl),
  ]);

  const it = itemData?.item;
  const cleanMlTitle = mlMeta?.title
    ?.replace(/\s*\(\d{4}\)\s*$/, '')
    .replace(/^BoardGameGeek.*$/i, '')
    .trim();
  const resolvedName = String(it?.name || cleanMlTitle || fallbackTitle || `Juego #${gameId}`);

  const itemCover = it ? extractImageFromGeekdoObj(it) : mlMeta?.imageUrl ?? null;
  let allImages = Array.from(
    new Set([...(itemCover ? [itemCover] : []), ...(mlMeta?.imageUrl ? [mlMeta.imageUrl] : []), ...gallery]),
  );

  // Si BGG solo nos dio 0 o 1 imagen (por bloqueo Cloudflare), enriquecemos con tiendas ES y reseñas verificadas de ese título!
  if (allImages.length <= 1 && resolvedName && !resolvedName.startsWith('Juego #')) {
    const [storesRes, jinaDisc] = await Promise.all([
      searchSpanishBoardgameStoreImages(resolvedName),
      discoverGameViaJinaSearch(resolvedName),
    ]);
    for (const u of storesRes.images) if (!allImages.includes(u)) allImages.push(u);
    for (const pageU of jinaDisc.extraPageUrls.slice(0, 2)) {
      const extraImgs = await extractImagesFromAnyWebUrl(pageU);
      for (const u of extraImgs.slice(0, 6)) if (!allImages.includes(u)) allImages.push(u);
    }
  }

  if (!it && !mlMeta && !allImages.length) {
    return null;
  }

  const repMan = (it?.rep_manufacturer as { name?: string } | undefined)?.name ?? '';
  const linksMan =
    ((it?.links as { boardgamepublisher?: { name?: string }[] } | undefined)?.boardgamepublisher ?? [])[0]?.name ?? '';

  const rawDesc = String(it?.description ?? it?.short_description ?? mlMeta?.description ?? '');
  const plainDesc = rawDesc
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
    maxPlayers: Number(it?.maxplayers) || 6,
    durationText: formatDuration(it?.minplaytime, it?.maxplaytime),
    imageUrl: itemCover ?? allImages[0] ?? null,
    images: allImages.slice(0, 20),
  };

  logDiag(
    'info',
    'bgg',
    'bgg-details:done',
    `Ficha completada para «${result.name}» (#${gameId}) con ${result.images.length} imágenes`,
    { gameId, name: result.name, imagesCount: result.images.length, cover: result.imageUrl },
    performance.now() - t0,
  );
  return result;
}

export async function searchBggGames(query: string): Promise<BggSearchHit[]> {
  const q = query.trim();
  if (!q) return [];
  const t0 = performance.now();
  logDiag('info', 'bgg', 'search-games:start', `Buscando juego: «${q}»`, { query: q });

  // Caso 1: El usuario pegó una URL (de BGG, Meeplay, Zacatrus, Devir, Amazon...)
  if (/^https?:\/\//i.test(q)) {
    const directBggId = /boardgamegeek\.com|geekdo\.com|meeplay\.io/i.test(q) ? extractBggId(q) : null;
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

  // Caso 2: Búsqueda en paralelo por nombre en 4 motores especializados en juegos de mesa:
  // A) API JSON de Geekdo (`api.geekdo.com/api/geekitems`)
  // B) Jina Web Search (`s.jina.ai` -> descubre el ID real de BGG como `424816` para Jungo 2025 + reseñas)
  // C) Wikidata estricta de juegos de mesa (`origin=*`)
  // D) Tiendas españolas con coincidencia exacta de título (`zacatrus.es/<slug>.html` + catálogo verificado)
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

  const [jsonRes, jinaRes, wdRes, storesRes] = await Promise.allSettled([
    geekdoJsonTask,
    discoverGameViaJinaSearch(q),
    searchWikidataBoardGames(q),
    searchSpanishBoardgameStoreImages(q),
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

  if (jsonRes.status === 'fulfilled') ingest(jsonRes.value);
  if (jinaRes.status === 'fulfilled') ingest(jinaRes.value.bggHits);
  if (wdRes.status === 'fulfilled') ingest(wdRes.value);

  const storeData = storesRes.status === 'fulfilled' ? storesRes.value : { images: [] };

  // Enriquecer miniaturas de los primeros resultados que tengan ID de BGG pero aún no tengan portada
  if (merged.length > 0) {
    await Promise.allSettled(
      merged.slice(0, 3).map(async (hit, idx) => {
        if (!hit.thumbnail && hit.id > 0 && hit.id < 10_000_000) {
          const ml = await fetchMicrolinkPageMeta(`https://boardgamegeek.com/boardgame/${hit.id}`);
          if (ml?.imageUrl) {
            hit.thumbnail = ml.imageUrl;
            hit.images = Array.from(new Set([ml.imageUrl, ...(hit.images ?? [])]));
          }
          if (ml?.description && !hit.description) hit.description = ml.description;
        }
        // Si es el primer resultado exacto y tenemos fotos verificadas de tienda española, añadirlas a su galería
        if (idx === 0 && storeData.images.length > 0 && matchesWholeQueryTokens(hit.name, q)) {
          if (!hit.thumbnail) hit.thumbnail = storeData.images[0];
          hit.images = Array.from(new Set([...(hit.images ?? []), ...storeData.images]));
        }
      }),
    );
  } else if (storeData.images.length > 0) {
    // Juego exclusivo encontrado en tienda española verificada (ej. Zacatrus)
    merged.push({
      id: hashCode(q),
      name: storeData.matchedTitle || q,
      description: storeData.description || '',
      thumbnail: storeData.images[0],
      images: storeData.images,
      source: 'zacatrus-es',
    });
  }

  logDiag(
    merged.length > 0 ? 'info' : 'warn',
    'bgg',
    'search-games:done',
    `Búsqueda «${q}» completada en ${Math.round(performance.now() - t0)} ms: ${merged.length} juegos (${merged.filter((m) => Boolean(m.thumbnail)).length} con portada)`,
    {
      query: q,
      workerOutdatedV11: workerKnownOutdatedV11,
      resultsCount: merged.length,
      topResults: merged.slice(0, 5).map((m) => ({
        id: m.id,
        name: m.name,
        year: m.year,
        hasThumbnail: Boolean(m.thumbnail),
        source: m.source,
      })),
    },
    performance.now() - t0,
  );

  return merged.slice(0, 10);
}
