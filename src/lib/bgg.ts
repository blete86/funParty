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
}

export interface BggGameDetails {
  id: number;
  name: string;
  description: string;
  manufacturer: string;
  minPlayers: number;
  maxPlayers: number;
  durationText: string;
  imageUrl: string | null;
  images: string[];
}

export function extractBggId(input: string): number | null {
  const m = input.match(/boardgame(?:expansion)?\/(\d+)/i) ?? input.match(/\b(\d{2,7})\b/);
  return m ? Number(m[1]) : null;
}

function proxyUrl(target: string): string {
  const w = getCleanWorkerBaseUrl();
  return w ? `${w}?url=${encodeURIComponent(target)}` : target;
}

export async function searchBggGames(query: string): Promise<BggSearchHit[]> {
  const q = query.trim();
  if (!q) return [];
  const directId = extractBggId(q);
  if (directId && /^https?:\/\//i.test(q)) {
    const det = await fetchBggDetails(directId);
    return det
      ? [
          {
            id: det.id,
            name: det.name,
            manufacturer: det.manufacturer,
            minPlayers: det.minPlayers,
            maxPlayers: det.maxPlayers,
            durationText: det.durationText,
            thumbnail: det.imageUrl,
          },
        ]
      : [];
  }

  try {
    const url = `https://api.geekdo.com/api/geekitems?nosession=1&search=${encodeURIComponent(q)}&objecttype=thing&subtype=boardgame&pageid=1`;
    const res = await fetch(proxyUrl(url), { signal: AbortSignal.timeout(9000) });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      items?: {
        objectid?: number;
        name?: string;
        yearpublished?: string;
        rep_manufacturer?: { name?: string };
        minplayers?: string;
        maxplayers?: string;
        minplaytime?: string;
        maxplaytime?: string;
        imageurl?: string;
      }[];
    };
    return (data.items ?? []).slice(0, 8).map((it) => {
      const minT = Number(it.minplaytime) || 0;
      const maxT = Number(it.maxplaytime) || 0;
      const dur = minT && maxT && minT !== maxT ? `${minT}–${maxT} min` : maxT || minT ? `${maxT || minT} min` : '25 min';
      return {
        id: Number(it.objectid) || 0,
        name: it.name || q,
        year: Number(it.yearpublished) || null,
        manufacturer: it.rep_manufacturer?.name || '',
        minPlayers: Number(it.minplayers) || 2,
        maxPlayers: Number(it.maxplayers) || 8,
        durationText: dur,
        thumbnail: it.imageurl || null,
      };
    }).filter((x) => x.id > 0);
  } catch {
    return [];
  }
}

export async function fetchBggGallery(gameId: number, page = 1): Promise<string[]> {
  try {
    const url = `https://api.geekdo.com/api/images?ajax=1&gallery=all&nosession=1&objectid=${gameId}&objecttype=thing&pageid=${page}&showcount=18&sort=hot`;
    const res = await fetch(proxyUrl(url), { signal: AbortSignal.timeout(9000) });
    if (!res.ok) return [];
    const data = (await res.json()) as { images?: { imageurl_lg?: string; imageurl?: string }[] };
    const urls = (data.images ?? [])
      .map((im) => im.imageurl_lg || im.imageurl || '')
      .filter((u) => /^https?:\/\//i.test(u));
    return Array.from(new Set(urls));
  } catch {
    return [];
  }
}

export async function fetchBggDetails(gameId: number): Promise<BggGameDetails | null> {
  try {
    const url = `https://api.geekdo.com/api/geekitems?nosession=1&objectid=${gameId}&objecttype=thing`;
    const res = await fetch(proxyUrl(url), { signal: AbortSignal.timeout(9000) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      item?: {
        objectid?: number;
        name?: string;
        description?: string;
        rep_manufacturer?: { name?: string };
        minplayers?: string;
        maxplayers?: string;
        minplaytime?: string;
        maxplaytime?: string;
        imageurl?: string;
      };
    };
    const it = data.item;
    if (!it) return null;
    const gallery = await fetchBggGallery(gameId, 1);
    const images = Array.from(new Set([...(it.imageurl ? [it.imageurl] : []), ...gallery]));
    const minT = Number(it.minplaytime) || 0;
    const maxT = Number(it.maxplaytime) || 0;
    const durationText = minT && maxT && minT !== maxT ? `${minT}–${maxT} min` : maxT || minT ? `${maxT || minT} min` : '25 min';
    const plainDesc = (it.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return {
      id: gameId,
      name: it.name || `Juego ${gameId}`,
      description: plainDesc.slice(0, 320),
      manufacturer: it.rep_manufacturer?.name || '',
      minPlayers: Number(it.minplayers) || 2,
      maxPlayers: Number(it.maxplayers) || 8,
      durationText,
      imageUrl: images[0] ?? it.imageurl ?? null,
      images,
    };
  } catch {
    return null;
  }
}
