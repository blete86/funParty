import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AI_CONFIG_EVENT,
  AI_PROVIDERS,
  generateGameSheetSmart,
  getActiveAiConfigs,
  loadMultiAiStore,
  type AiConfig,
  type MultiAiStore,
} from '../lib/ai';
import { api } from '../lib/api';
import { fetchBggDetails, searchBggGames, searchOpenWebGameImages } from '../lib/bgg';
import { logDiag } from '../lib/diagnostics';
import { searchOfficialRulebookPdfs } from '../lib/pdfStore';
import type { Game } from '../lib/types';
import { WORKER_URL_EVENT } from '../lib/workerUrl';
import { keys } from './queries';

export function useMultiAiStore(): MultiAiStore {
  const [store, setStore] = useState(() => loadMultiAiStore());
  useEffect(() => {
    const update = () => setStore(loadMultiAiStore());
    window.addEventListener(AI_CONFIG_EVENT, update);
    window.addEventListener(WORKER_URL_EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(AI_CONFIG_EVENT, update);
      window.removeEventListener(WORKER_URL_EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, []);
  return store;
}

export function useAiAvailability() {
  const store = useMultiAiStore();
  const activeConfigs: AiConfig[] = getActiveAiConfigs(undefined, { requireWorkerForNvidia: true });
  const allSavedConfigs: AiConfig[] = getActiveAiConfigs(undefined, { requireWorkerForNvidia: false });
  const primary = activeConfigs[0] ?? allSavedConfigs[0] ?? null;

  return {
    server: false,
    device: primary,
    activeConfigs,
    store,
    available: activeConfigs.length > 0,
    source: activeConfigs.length > 0 ? ('device' as const) : null,
  };
}

export function gameContext(g: Partial<Game>): string {
  const lines: string[] = [];
  if (g.manufacturer) lines.push(`Editorial: ${g.manufacturer}`);
  if (g.min_players || g.max_players) lines.push(`Jugadores: ${g.min_players ?? '?'}–${g.max_players ?? '?'}`);
  if (g.category) lines.push(`Categoría: ${g.category}`);
  if (g.description) lines.push(`Descripción: ${g.description}`);
  if (g.objective) lines.push(`Objetivo: ${g.objective}`);
  if (g.rules?.length) lines.push(`Normas ya escritas: ${g.rules.join(' / ')}`);
  return lines.join('\n');
}

const running = new Set<string>();
const RUNNING_EVENT = 'funparty:ai-running';
const setRunning = (id: string, on: boolean) => {
  if (on) running.add(id);
  else running.delete(id);
  window.dispatchEvent(new Event(RUNNING_EVENT));
};

export function useAiRunning(id: string) {
  const [on, setOn] = useState(() => running.has(id));
  useEffect(() => {
    const update = () => setOn(running.has(id));
    update();
    window.addEventListener(RUNNING_EVENT, update);
    return () => window.removeEventListener(RUNNING_EVENT, update);
  }, [id]);
  return on;
}

export function useDeviceAiGeneration() {
  const qc = useQueryClient();
  const { available, device } = useAiAvailability();

  const fill = useCallback(
    async (game: Pick<Game, 'id' | 'name'> & Partial<Game>) => {
      if (!available) throw new Error('Configura al menos una clave de IA en Ajustes › IA');
      const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: keys.games })]);
      if (running.has(game.id)) return;
      setRunning(game.id, true);
      await api.games.update(game.id, { ai_status: 'pending', ai_error: null });
      await refresh();
      try {
        // Si la ficha aún no tiene imágenes reales, intentamos traer portada y galería de BoardGameGeek en paralelo
        const latestBefore = await api.games.get(game.id);
        let extraBgg: Partial<Game> = {};
        if (!latestBefore.images?.length) {
          logDiag('info', 'ai', 'auto-cover:start', `Buscando imágenes automáticas para ficha IA «${game.name}»`);
          const hits = latestBefore.bgg_id ? [] : await searchBggGames(game.name);
          const bggId = latestBefore.bgg_id ?? (hits[0]?.id && hits[0].id < 10_000_000 ? hits[0].id : null);
          let imgs: string[] = hits[0]?.images?.length ? hits[0].images : hits[0]?.thumbnail ? [hits[0].thumbnail] : [];
          let cover: string | null = hits[0]?.thumbnail ?? imgs[0] ?? null;
          let man = '';
          let dur = '';

          if (bggId) {
            const det = await fetchBggDetails(bggId, game.name);
            if (det?.images?.length) {
              imgs = Array.from(new Set([...det.images, ...imgs]));
              cover = det.imageUrl ?? imgs[0] ?? cover;
              man = det.manufacturer;
              dur = det.durationText;
            }
          }
          if (!imgs.length) {
            imgs = await searchOpenWebGameImages(game.name);
            cover = imgs[0] ?? null;
          }
          if (imgs.length) {
            extraBgg = {
              ...(bggId ? { bgg_id: bggId } : {}),
              image_url: cover ?? imgs[0],
              images: imgs,
              ...(latestBefore.manufacturer || !man ? {} : { manufacturer: man }),
              ...(latestBefore.duration_text || !dur ? {} : { duration_text: dur }),
            };
          }
          logDiag('info', 'ai', 'auto-cover:done', `Imágenes automáticas para «${game.name}»: ${imgs.length}`, {
            gameName: game.name,
            bggId,
            imagesCount: imgs.length,
          });
        }
        const [{ sheet, usedProvider }, pdfHits] = await Promise.all([
          generateGameSheetSmart(game.name, gameContext({ ...latestBefore, ...extraBgg })),
          latestBefore.rules_pdf_url ? Promise.resolve([]) : searchOfficialRulebookPdfs(game.name, latestBefore.manufacturer || extraBgg.manufacturer),
        ]);
        if (!latestBefore.rules_pdf_url && pdfHits[0]?.url) {
          extraBgg.rules_pdf_url = pdfHits[0].url;
        }
        await api.games.update(game.id, {
          ...sheet,
          ...extraBgg,
          name: latestBefore.name || sheet.name || game.name,
          manufacturer: latestBefore.manufacturer || extraBgg.manufacturer || sheet.manufacturer || '',
          ai_status: 'ready',
          ai_error: null,
        });
        toast.success(`Ficha de ${sheet.name || game.name} creada con ${AI_PROVIDERS[usedProvider].label}`);
      } catch (e) {
        await api.games.update(game.id, { ai_status: 'error', ai_error: (e as Error).message });
        toast.error((e as Error).message);
      } finally {
        setRunning(game.id, false);
        await refresh();
      }
    },
    [available, qc],
  );

  const create = useCallback(
    async (name: string) => {
      const g = await api.games.create({ name });
      void fill(g);
      return g;
    },
    [fill],
  );

  return { cfg: device, create, fill };
}
