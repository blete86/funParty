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
import { extractBggId, extractImagesFromAnyWebUrl, fetchBggDetails, searchBggGames, searchOpenWebGameImages } from '../lib/bgg';
import { logDiag } from '../lib/diagnostics';
import { searchOfficialRulebookPdfs } from '../lib/pdfStore';
import type { Game } from '../lib/types';
import { ensureVibrantGameColor } from '../lib/utils';
import { WORKER_URL_EVENT } from '../lib/workerUrl';
import { keys } from './queries';

export type AiUpdateScope =
  | 'missing'
  | 'all'
  | 'images'
  | 'overview'
  | 'rules'
  | 'scoring'
  | 'special_cards'
  | 'similar';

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
  if (g.duration_text) lines.push(`Duración: ${g.duration_text}`);
  if (g.category) lines.push(`Categoría: ${g.category}`);
  if (g.description) lines.push(`Descripción: ${g.description}`);
  if (g.objective) lines.push(`Objetivo: ${g.objective}`);
  if (g.rules?.length) lines.push(`Normas actuales: ${g.rules.join(' / ')}`);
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

async function discoverMissingImagesAndMeta(latest: Game): Promise<Partial<Game>> {
  logDiag('info', 'ai', 'auto-cover:start', `Buscando portada e imágenes para «${latest.name}»`);
  const rulesUrlBgg = latest.rules_url ? extractBggId(latest.rules_url) : null;
  const hits = latest.bgg_id || rulesUrlBgg ? [] : await searchBggGames(latest.name);
  const bggId =
    latest.bgg_id ??
    rulesUrlBgg ??
    (hits[0]?.id && hits[0].id < 10_000_000 ? hits[0].id : null);

  let imgs: string[] = hits[0]?.images?.length ? hits[0].images : hits[0]?.thumbnail ? [hits[0].thumbnail] : [];
  let cover: string | null = hits[0]?.thumbnail ?? imgs[0] ?? null;
  let man = '';
  let dur = '';

  if (bggId) {
    const det = await fetchBggDetails(bggId, latest.name);
    if (det?.images?.length) {
      imgs = Array.from(new Set([...det.images, ...imgs]));
      cover = det.imageUrl ?? imgs[0] ?? cover;
      man = det.manufacturer;
      dur = det.durationText;
    }
  }
  if ((!cover || imgs.length < 2) && latest.rules_url && /^https?:\/\//i.test(latest.rules_url)) {
    const fromUrl = await extractImagesFromAnyWebUrl(latest.rules_url);
    if (fromUrl.length) {
      imgs = Array.from(new Set([...imgs, ...fromUrl]));
      if (!cover) cover = fromUrl[0];
    }
  }
  if (!imgs.length) {
    imgs = await searchOpenWebGameImages(latest.name);
    cover = imgs[0] ?? null;
  }

  const out: Partial<Game> = {};
  if (bggId && !latest.bgg_id) out.bgg_id = bggId;
  if (imgs.length) {
    const merged = Array.from(new Set([...(latest.images ?? []), ...imgs]));
    out.images = merged;
    out.image_url = latest.image_url || cover || merged[0] || null;
  }
  if (!latest.manufacturer && man) out.manufacturer = man;
  if (!latest.duration_text && dur) out.duration_text = dur;

  logDiag('info', 'ai', 'auto-cover:done', `Imágenes descubiertas para «${latest.name}»: ${imgs.length}`, {
    gameName: latest.name,
    bggId,
    imagesCount: imgs.length,
  });
  return out;
}

export function useDeviceAiGeneration() {
  const qc = useQueryClient();
  const { available, device } = useAiAvailability();

  const updateWithScope = useCallback(
    async (game: Pick<Game, 'id' | 'name'> & Partial<Game>, scope: AiUpdateScope = 'all') => {
      if (scope !== 'images' && !available) {
        throw new Error('Configura al menos una clave gratuita (Gemini, Groq o NVIDIA) en Ajustes › IA.');
      }
      if (running.has(game.id)) return;
      setRunning(game.id, true);

      const refresh = () =>
        Promise.all([
          qc.invalidateQueries({ queryKey: keys.games }),
          qc.invalidateQueries({ queryKey: keys.game(game.id) }),
        ]);

      try {
        const latestBefore = await api.games.get(game.id);

        // Caso rápido: buscar únicamente portada, imágenes reales y PDF oficial
        if (scope === 'images') {
          const extraBgg = await discoverMissingImagesAndMeta(latestBefore);
          const pdfHits = latestBefore.rules_pdf_url
            ? []
            : await searchOfficialRulebookPdfs(latestBefore.name, latestBefore.manufacturer || extraBgg.manufacturer);
          if (!latestBefore.rules_pdf_url && pdfHits[0]?.url) {
            extraBgg.rules_pdf_url = pdfHits[0].url;
          }
          extraBgg.color = ensureVibrantGameColor(latestBefore.color, latestBefore.name);
          await api.games.update(game.id, extraBgg);
          await refresh();
          const count = extraBgg.images?.length ?? 0;
          toast.success(
            count > 0
              ? `Portada y ${count} imágenes actualizadas en «${latestBefore.name}»`
              : 'No se encontraron imágenes adicionales automáticamente; puedes usar Gestionar imágenes.',
          );
          return;
        }

        await api.games.update(game.id, { ai_status: 'pending', ai_error: null });
        await refresh();

        const needsImages = !latestBefore.image_url || !latestBefore.images?.length;
        const extraBgg = needsImages ? await discoverMissingImagesAndMeta(latestBefore) : {};

        const [{ sheet, usedProvider }, pdfHits] = await Promise.all([
          generateGameSheetSmart(latestBefore.name, gameContext({ ...latestBefore, ...extraBgg })),
          latestBefore.rules_pdf_url
            ? Promise.resolve([])
            : searchOfficialRulebookPdfs(latestBefore.name, latestBefore.manufacturer || extraBgg.manufacturer),
        ]);

        if (!latestBefore.rules_pdf_url && pdfHits[0]?.url) {
          extraBgg.rules_pdf_url = pdfHits[0].url;
        }

        const patch: Record<string, unknown> = {
          ...extraBgg,
          color: ensureVibrantGameColor(
            scope === 'all' ? (sheet.color ?? latestBefore.color) : (latestBefore.color || sheet.color),
            latestBefore.name,
          ),
          ai_status: 'ready',
          ai_error: null,
        };

        if (scope === 'all') {
          Object.assign(patch, sheet, extraBgg, {
            name: latestBefore.name || sheet.name || game.name,
            color: ensureVibrantGameColor(sheet.color ?? latestBefore.color, latestBefore.name),
          });
        } else if (scope === 'missing') {
          // Rellena SOLO los campos que estén vacíos o sin datos, respetando todo lo que el usuario ya tenga relleno
          if (!latestBefore.category && sheet.category) patch.category = sheet.category;
          if (!latestBefore.manufacturer && (extraBgg.manufacturer || sheet.manufacturer))
            patch.manufacturer = extraBgg.manufacturer || sheet.manufacturer;
          if ((!latestBefore.duration_text || latestBefore.duration_text === '25 min') && (extraBgg.duration_text || sheet.duration_text))
            patch.duration_text = extraBgg.duration_text || sheet.duration_text;
          if (!latestBefore.description && sheet.description) patch.description = sheet.description;
          if (!latestBefore.objective && sheet.objective) patch.objective = sheet.objective;
          if (!latestBefore.setup?.length && sheet.setup?.length) patch.setup = sheet.setup;
          if (!latestBefore.rules?.length && sheet.rules?.length) patch.rules = sheet.rules;
          if (!latestBefore.scoring_notes?.length && sheet.scoring_notes?.length) patch.scoring_notes = sheet.scoring_notes;
          if (!latestBefore.special_cards?.length && sheet.special_cards?.length) patch.special_cards = sheet.special_cards;
          if (!latestBefore.similar_games?.length && sheet.similar_games?.length) patch.similar_games = sheet.similar_games;
          if (!latestBefore.aliases?.length && sheet.aliases?.length) patch.aliases = sheet.aliases;
        } else if (scope === 'overview') {
          if (sheet.emoji) patch.emoji = sheet.emoji;
          if (sheet.category) patch.category = sheet.category;
          if (sheet.manufacturer) patch.manufacturer = sheet.manufacturer;
          if (sheet.duration_text) patch.duration_text = sheet.duration_text;
          if (sheet.description) patch.description = sheet.description;
          if (sheet.objective) patch.objective = sheet.objective;
          if (sheet.min_players) patch.min_players = sheet.min_players;
          if (sheet.max_players) patch.max_players = sheet.max_players;
        } else if (scope === 'rules') {
          if (sheet.objective) patch.objective = sheet.objective;
          if (sheet.setup?.length) patch.setup = sheet.setup;
          if (sheet.rules?.length) patch.rules = sheet.rules;
        } else if (scope === 'scoring') {
          if (sheet.scoring_notes?.length) patch.scoring_notes = sheet.scoring_notes;
          if (sheet.mode) patch.mode = sheet.mode;
          if (sheet.win_condition) patch.win_condition = sheet.win_condition;
          if (sheet.end_type) patch.end_type = sheet.end_type;
          if (sheet.target_score !== undefined) patch.target_score = sheet.target_score;
          if (sheet.rounds_count !== undefined) patch.rounds_count = sheet.rounds_count;
          if (sheet.entry_mode) patch.entry_mode = sheet.entry_mode;
          if (sheet.entry_label) patch.entry_label = sheet.entry_label;
          if (sheet.default_entry !== undefined) patch.default_entry = sheet.default_entry;
        } else if (scope === 'special_cards') {
          if (sheet.special_cards?.length) patch.special_cards = sheet.special_cards;
        } else if (scope === 'similar') {
          if (sheet.similar_games?.length) patch.similar_games = sheet.similar_games;
        }

        await api.games.update(game.id, patch);
        toast.success(`Ficha actualizada con ${AI_PROVIDERS[usedProvider].label}`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'No se pudo actualizar con IA';
        logDiag('error', 'ai', 'sheet-generation:error', msg, { gameId: game.id, gameName: game.name, scope });
        await api.games.update(game.id, { ai_status: 'error', ai_error: msg });
        toast.error(msg);
      } finally {
        setRunning(game.id, false);
        await refresh();
      }
    },
    [available, qc],
  );

  const fill = useCallback(
    async (game: Pick<Game, 'id' | 'name'> & Partial<Game>) => updateWithScope(game, 'all'),
    [updateWithScope],
  );

  const create = useCallback(
    async (name: string) => {
      const g = await api.games.create({ name });
      void updateWithScope(g, 'all');
      return g;
    },
    [updateWithScope],
  );

  return { cfg: device, create, fill, updateWithScope };
}
