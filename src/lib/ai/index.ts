/** Funciones de IA de alto nivel con rotación automática entre proveedores configurados. */
import { AI_PROMPT, buildCardEffectPrompt, buildCardsDealtPrompt, buildHowToPlaySimplePrompt, buildRulesQaPrompt, parseJsonObject } from '../../core/ai-prompt';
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
    | 'components_text'
    | 'similar_games'
    | 'special_cards'
    | 'special_cards_shape'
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


export function buildLocalSimpleSummaryFallback(game: Game): string {
  const parts: string[] = [];
  if (game.objective) parts.push(`En ${game.name}, el objetivo es: ${game.objective.replace(/\.$/, '')}.`);
  else if (game.description) parts.push(`${game.name}: ${game.description.replace(/\.$/, '')}.`);
  if (game.setup?.[0]) parts.push(`Para empezar: ${game.setup[0].replace(/\.$/, '')}.`);
  if (game.rules?.length) {
    parts.push(game.rules.slice(0, 3).map((r) => r.replace(/\.$/, '')).join('. ') + '.');
  }
  return parts.join(' ') || `Aún no hay reglas guardadas en la ficha de ${game.name}.`;
}

export function buildLocalCardsDealtAnswer(game: Game): string {
  const rangeTxt =
    game.min_players === game.max_players
      ? `para ${game.min_players} jugadores`
      : `de ${game.min_players} a ${game.max_players} jugadores`;

  if (game.mode === 'dice_matrix') {
    return `${game.name} es un juego ${rangeTxt} y no usa cartas: se juega con 5 dados de póker y un cubilete.`;
  }

  const dealLines = [...(game.setup ?? []), ...(game.rules ?? [])].filter((line) =>
    /\b(reparte(?:n|s)?|repartir|coge(?:n)?|recibe(?:n)?|cartas?|fichas?|mano|boca abajo|boca arriba)\b/i.test(line),
  );

  if (dealLines.length > 0) {
    const cleanDeal = dealLines
      .slice(0, 2)
      .map((s) => s.trim().replace(/\.$/, ''))
      .join('. ');
    return `${game.name} es un juego ${rangeTxt}. ${cleanDeal}.`;
  }

  return `${game.name} es para ${rangeTxt}.${game.setup?.[0] ? ` ${game.setup[0]}` : ''}`;
}

export async function explainHowToPlaySimpleSmart(
  game: Game,
  fetchImpl?: typeof fetch,
): Promise<{ answer: string; providerLabel: string }> {
  const configs = getActiveAiConfigs(undefined, { requireWorkerForNvidia: true });
  if (configs.length > 0) {
    const { system, prompt } = buildHowToPlaySimplePrompt(game);
    for (const cfg of configs) {
      try {
        const raw = await callAi(cfg, { system, prompt, json: false, maxTokens: 650, timeoutMs: 24_000 }, fetchImpl);
        const clean = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^["'«]|["'»]$/g, '').trim();
        if (clean) {
          return { answer: clean, providerLabel: AI_PROVIDERS[cfg.provider].label };
        }
      } catch {
        // siguiente proveedor o respaldo local
      }
    }
  }
  return { answer: buildLocalSimpleSummaryFallback(game), providerLabel: 'Ficha local' };
}

export async function answerCardsDealtSmart(
  game: Game,
  fetchImpl?: typeof fetch,
): Promise<{ answer: string; providerLabel: string }> {
  const localText = buildLocalCardsDealtAnswer(game);
  // Si la ficha ya menciona explícitamente un número de cartas/fichas en Preparación, podemos usar IA si está activa para redactarlo natural o devolver el dato verificado al instante
  const configs = getActiveAiConfigs(undefined, { requireWorkerForNvidia: true });
  if (configs.length > 0) {
    const { system, prompt } = buildCardsDealtPrompt(game);
    for (const cfg of configs) {
      try {
        const raw = await callAi(cfg, { system, prompt, json: false, maxTokens: 350, timeoutMs: 20_000 }, fetchImpl);
        const clean = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^["'«]|["'»]$/g, '').trim();
        if (clean) {
          return { answer: clean, providerLabel: AI_PROVIDERS[cfg.provider].label };
        }
      } catch {
        // respaldo local
      }
    }
  }
  return { answer: localText, providerLabel: 'Ficha oficial' };
}


export async function explainCardEffectSmart(
  cardName: string,
  game: Game | null,
  gameNameFallback: string,
  fetchImpl?: typeof fetch,
): Promise<{ answer: string; providerLabel: string }> {
  const configs = getActiveAiConfigs(undefined, { requireWorkerForNvidia: true });
  if (!configs.length) {
    throw new AiError(
      'auth',
      game
        ? `No encuentro la carta «${cardName}» en la ficha de ${game.name}. Añádela en su sección de Cartas especiales o configura una clave de IA en Ajustes › IA.`
        : `No encuentro el juego «${gameNameFallback}» en tu catálogo. Añádelo o configura una clave gratuita en Ajustes › IA para consultarlo.`,
    );
  }

  const { system, prompt } = buildCardEffectPrompt(cardName, game, gameNameFallback);
  const errors: string[] = [];
  for (const cfg of configs) {
    try {
      const raw = await callAi(cfg, { system, prompt, json: false, maxTokens: 550, timeoutMs: 24_000 }, fetchImpl);
      const clean = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^["'«]|["'»]$/g, '').trim();
      if (clean) {
        return { answer: clean, providerLabel: AI_PROVIDERS[cfg.provider].label };
      }
    } catch (e) {
      errors.push(`${AI_PROVIDERS[cfg.provider].label}: ${(e as Error).message}`);
    }
  }
  throw new AiError('other', errors.join(' · ') || 'No se pudo consultar la carta a la IA.');
}
