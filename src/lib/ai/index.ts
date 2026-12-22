/** Funciones de IA de alto nivel con rotación automática entre proveedores configurados. */
import { AI_PROMPT, buildRulesQaPrompt, parseJsonObject } from '../../core/ai-prompt';
import type { Game } from '../types';
import {
  AI_CONFIG_EVENT,
  AI_PROVIDER_ORDER,
  AI_PROVIDERS,
  clearAiConfig,
  exportAiVaultBundle,
  getActiveAiConfigs,
  getDiscoveredModels,
  importAiVaultBundle,
  loadAiConfig,
  loadMultiAiStore,
  removeProviderConfig,
  saveAiConfig,
  saveDiscoveredModels,
  saveProviderConfig,
  setPreferredAiOption,
  type AiConfig,
  type AiProvider,
  type MultiAiStore,
  type PreferredAiOption,
} from './config';
import { AiError, callAi, discoverProviderModels } from './providers';

export {
  AI_CONFIG_EVENT,
  AI_PROVIDER_ORDER,
  AI_PROVIDERS,
  AiError,
  clearAiConfig,
  discoverProviderModels,
  exportAiVaultBundle,
  getActiveAiConfigs,
  getDiscoveredModels,
  importAiVaultBundle,
  loadAiConfig,
  loadMultiAiStore,
  removeProviderConfig,
  saveAiConfig,
  saveDiscoveredModels,
  saveProviderConfig,
  setPreferredAiOption,
};
export type { AiConfig, AiProvider, MultiAiStore, PreferredAiOption };

/** Petición mínima para verificar que la clave y el modelo funcionan. */
export async function testAiKey(cfg: AiConfig, fetchImpl?: typeof fetch, opts?: { skipDiscovery?: boolean }): Promise<void> {
  await callAi(cfg, { prompt: 'Responde únicamente con la palabra OK.', maxTokens: 20, timeoutMs: 30_000 }, fetchImpl, opts);
}

export type AiSheet = Partial<
  Pick<
    Game,
    | 'name'
    | 'emoji'
    | 'category'
    | 'description'
    | 'manufacturer'
    | 'objective'
    | 'setup'
    | 'rules'
    | 'scoring_notes'
    | 'mode'
    | 'win_condition'
    | 'end_type'
    | 'target_score'
    | 'rounds_count'
    | 'start_score_default'
    | 'entry_mode'
    | 'entry_label'
    | 'default_entry'
    | 'alert_margin'
    | 'min_players'
    | 'max_players'
    | 'teams'
    | 'color'
    | 'duration_text'
    | 'similar_games'
    | 'special_cards'
    | 'aliases'
  >
>;

/** Genera la ficha usando un proveedor concreto. */
export async function generateGameSheet(
  cfg: AiConfig,
  name: string,
  context?: string,
  fetchImpl?: typeof fetch,
  opts?: { skipDiscovery?: boolean },
): Promise<AiSheet> {
  const text = await callAi(cfg, { prompt: AI_PROMPT(name, context), json: true, maxTokens: 4000 }, fetchImpl, opts);
  try {
    return parseJsonObject(text) as AiSheet;
  } catch (e) {
    throw new AiError('other', (e as Error).message);
  }
}

/**
 * Genera la ficha probando en orden los proveedores configurados por el usuario
 * (según su preferencia o Automático Inteligente). Si uno falla por cuota, modelo o saturación,
 * rota automáticamente al siguiente proveedor activo.
 */
export async function generateGameSheetSmart(
  name: string,
  context?: string,
  fetchImpl?: typeof fetch,
): Promise<{ sheet: AiSheet; usedProvider: AiProvider; usedModel: string }> {
  const configs = getActiveAiConfigs(undefined, { requireWorkerForNvidia: true });
  if (!configs.length) {
    const rawAny = getActiveAiConfigs(undefined, { requireWorkerForNvidia: false });
    if (rawAny.some((c) => c.provider === 'nvidia')) {
      throw new AiError(
        'worker',
        'Tienes clave de NVIDIA NIM, pero falta configurar la URL de tu Cloudflare Worker en Ajustes › Nube para evitar el bloqueo CORS.',
      );
    }
    throw new AiError('auth', 'Configura al menos una clave de IA en Ajustes › IA.');
  }

  const errors: string[] = [];
  for (const cfg of configs) {
    try {
      const sheet = await generateGameSheet(cfg, name, context, fetchImpl);
      return { sheet, usedProvider: cfg.provider, usedModel: cfg.model };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`${AI_PROVIDERS[cfg.provider].label}: ${msg}`);
    }
  }

  throw new AiError('other', errors.join(' · '));
}

export const providerLabel = (cfg: AiConfig | null) =>
  cfg ? `${AI_PROVIDERS[cfg.provider].label} (${cfg.model})` : 'sin configurar';


export async function answerGameRuleQuestionSmart(
  game: Game,
  question: string,
  fetchImpl?: typeof fetch,
): Promise<{ answer: string; usedProvider: AiProvider; usedModel: string }> {
  const configs = getActiveAiConfigs(undefined, { requireWorkerForNvidia: true });
  if (!configs.length) {
    throw new AiError(
      'auth',
      'Para consultar dudas de reglamento a la IA, configura primero una clave gratuita (Gemini, Groq o NVIDIA) en Ajustes › IA.',
    );
  }

  const { system, prompt } = buildRulesQaPrompt(game, question);
  const errors: string[] = [];

  for (const cfg of configs) {
    try {
      const raw = await callAi(cfg, { system, prompt, json: false, maxTokens: 900, timeoutMs: 28_000 }, fetchImpl);
      const clean = raw
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/^["'«]|["'»]$/g, '')
        .trim();
      if (clean) {
        return { answer: clean, usedProvider: cfg.provider, usedModel: cfg.model };
      }
    } catch (e) {
      errors.push(`${AI_PROVIDERS[cfg.provider].label}: ${(e as Error).message}`);
    }
  }
  throw new AiError('other', errors.join(' · ') || 'No se pudo obtener respuesta de la IA.');
}
