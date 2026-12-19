/**
 * Configuración Multi-IA 100 % Local (Google AI Studio / Gemini, Groq, NVIDIA NIM, Claude y ChatGPT).
 * Todas las claves se guardan únicamente en el navegador (localStorage) y, si el usuario lo activa,
 * viajan cifradas con AES-256-GCM dentro de su Bóveda Zero-Knowledge de Cloudflare KV.
 * Jamás se incluyen en el repositorio ni en las copias JSON sin cifrar.
 */
import { getCleanWorkerBaseUrl } from '../workerUrl';

export type AiProvider = 'gemini' | 'groq' | 'nvidia' | 'anthropic' | 'openai';
export type PreferredAiOption = 'auto' | AiProvider;

export interface AiConfig {
  provider: AiProvider;
  model: string;
  apiKey: string;
  /** URL opcional del Cloudflare Worker (requerida en navegador para NVIDIA NIM por CORS). */
  workerUrl?: string;
}

export interface ProviderMeta {
  label: string;
  company: string;
  defaultModel: string;
  fallbackModels: string[];
  keyUrl: string;
  modelsUrl: string;
  keyPlaceholder: string;
  requiresWorkerInBrowser?: boolean;
  supportsLiveDiscovery: boolean;
}

export const AI_PROVIDER_ORDER: AiProvider[] = ['gemini', 'groq', 'nvidia', 'anthropic', 'openai'];

export const AI_PROVIDERS: Record<AiProvider, ProviderMeta> = {
  gemini: {
    label: 'Google AI Studio (Gemini)',
    company: 'Google',
    defaultModel: 'gemini-2.5-flash',
    fallbackModels: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    keyUrl: 'https://aistudio.google.com/apikey',
    modelsUrl: 'https://ai.google.dev/gemini-api/docs/models',
    keyPlaceholder: 'AIza…',
    supportsLiveDiscovery: true,
  },
  groq: {
    label: 'Groq',
    company: 'Groq Cloud',
    defaultModel: 'llama-3.3-70b-versatile',
    fallbackModels: [
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'meta-llama/llama-4-maverick-17b-128e-instruct',
      'llama-3.3-70b-versatile',
      'qwen/qwen3-32b',
    ],
    keyUrl: 'https://console.groq.com/keys',
    modelsUrl: 'https://console.groq.com/docs/models',
    keyPlaceholder: 'gsk_…',
    supportsLiveDiscovery: true,
  },
  nvidia: {
    label: 'NVIDIA NIM',
    company: 'NVIDIA',
    defaultModel: 'nvidia/llama-3.3-nemotron-super-49b-v1',
    fallbackModels: [
      'nvidia/llama-3.3-nemotron-super-49b-v1',
      'meta/llama-3.3-70b-instruct',
      'qwen/qwen2.5-72b-instruct',
      'mistralai/mistral-nemotron',
    ],
    keyUrl: 'https://build.nvidia.com/explore/discover',
    modelsUrl: 'https://build.nvidia.com/models',
    keyPlaceholder: 'nvapi-…',
    requiresWorkerInBrowser: true,
    supportsLiveDiscovery: true,
  },
  anthropic: {
    label: 'Claude',
    company: 'Anthropic',
    defaultModel: 'claude-sonnet-4-5',
    fallbackModels: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
    keyUrl: 'https://console.anthropic.com/settings/keys',
    modelsUrl: 'https://docs.claude.com/en/docs/about-claude/models/overview',
    keyPlaceholder: 'sk-ant-…',
    supportsLiveDiscovery: false,
  },
  openai: {
    label: 'ChatGPT',
    company: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    fallbackModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
    keyUrl: 'https://platform.openai.com/api-keys',
    modelsUrl: 'https://platform.openai.com/docs/models',
    keyPlaceholder: 'sk-…',
    supportsLiveDiscovery: true,
  },
};

export interface MultiAiStore {
  preferred: PreferredAiOption;
  providers: Partial<Record<AiProvider, { apiKey: string; model: string }>>;
  discovered?: Partial<Record<AiProvider, { models: string[]; ts: number }>>;
}

const MULTI_STORAGE_KEY = 'funparty.ai.multi.v2';
const LEGACY_STORAGE_KEY = 'funparty.ai.v1';
export const AI_CONFIG_EVENT = 'funparty:ai-config';

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const defaultStore = (): KV | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export const isAiProvider = (p: unknown): p is AiProvider =>
  p === 'gemini' || p === 'groq' || p === 'nvidia' || p === 'anthropic' || p === 'openai';

export function loadMultiAiStore(storage: KV | null = defaultStore()): MultiAiStore {
  try {
    const raw = storage?.getItem(MULTI_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MultiAiStore>;
      const pref = parsed.preferred === 'auto' || isAiProvider(parsed.preferred) ? parsed.preferred : 'auto';
      const providers: MultiAiStore['providers'] = {};
      for (const p of AI_PROVIDER_ORDER) {
        const entry = parsed.providers?.[p];
        if (entry && typeof entry.apiKey === 'string' && entry.apiKey.trim()) {
          providers[p] = {
            apiKey: entry.apiKey.trim(),
            model: (entry.model || '').trim() || AI_PROVIDERS[p].defaultModel,
          };
        }
      }
      return { preferred: pref, providers, discovered: parsed.discovered ?? {} };
    }

    // Migración transparente desde v1 si existía
    const legacyRaw = storage?.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const c = JSON.parse(legacyRaw) as Partial<AiConfig>;
      if (isAiProvider(c.provider) && typeof c.apiKey === 'string' && c.apiKey.trim()) {
        return {
          preferred: c.provider,
          providers: {
            [c.provider]: {
              apiKey: c.apiKey.trim(),
              model: c.model?.trim() || AI_PROVIDERS[c.provider].defaultModel,
            },
          },
          discovered: {},
        };
      }
    }
  } catch {
    // ignore corrupt JSON
  }
  return { preferred: 'auto', providers: {}, discovered: {} };
}

function writeMultiStore(data: MultiAiStore, storage: KV | null = defaultStore()) {
  storage?.setItem(MULTI_STORAGE_KEY, JSON.stringify(data));
  globalThis.dispatchEvent?.(new Event(AI_CONFIG_EVENT));
}

export function saveProviderConfig(
  provider: AiProvider,
  apiKey: string,
  model?: string,
  storage: KV | null = defaultStore(),
) {
  const cur = loadMultiAiStore(storage);
  const cleanKey = apiKey.trim();
  const cleanModel = (model ?? '').trim() || AI_PROVIDERS[provider].defaultModel;
  if (cleanKey) {
    cur.providers[provider] = { apiKey: cleanKey, model: cleanModel };
  } else {
    delete cur.providers[provider];
  }
  writeMultiStore(cur, storage);
}

export function removeProviderConfig(provider: AiProvider, storage: KV | null = defaultStore()) {
  const cur = loadMultiAiStore(storage);
  delete cur.providers[provider];
  if (cur.preferred === provider) cur.preferred = 'auto';
  writeMultiStore(cur, storage);
}

export function setPreferredAiOption(preferred: PreferredAiOption, storage: KV | null = defaultStore()) {
  const cur = loadMultiAiStore(storage);
  cur.preferred = preferred;
  writeMultiStore(cur, storage);
}

export function saveDiscoveredModels(
  provider: AiProvider,
  models: string[],
  storage: KV | null = defaultStore(),
) {
  if (!models.length) return;
  const cur = loadMultiAiStore(storage);
  cur.discovered = { ...(cur.discovered ?? {}), [provider]: { models: models.slice(0, 30), ts: Date.now() } };
  writeMultiStore(cur, storage);
}

export function getDiscoveredModels(provider: AiProvider, storage: KV | null = defaultStore()): string[] {
  const cur = loadMultiAiStore(storage);
  return cur.discovered?.[provider]?.models ?? [];
}

/**
 * Devuelve la lista ordenada de proveedores listos para usarse (con rotación automática).
 * Si `includeWorkerCheck` es true, NVIDIA solo entra en rotación automática si hay Worker configurado.
 */
export function getActiveAiConfigs(
  storage: KV | null = defaultStore(),
  { requireWorkerForNvidia = true }: { requireWorkerForNvidia?: boolean } = {},
): AiConfig[] {
  const st = loadMultiAiStore(storage);
  const workerUrl = getCleanWorkerBaseUrl();

  const idealOrder: AiProvider[] =
    st.preferred !== 'auto'
      ? [st.preferred, ...AI_PROVIDER_ORDER.filter((p) => p !== st.preferred)]
      : ['groq', 'gemini', 'nvidia', 'anthropic', 'openai'];

  const out: AiConfig[] = [];
  for (const p of idealOrder) {
    const entry = st.providers[p];
    if (!entry?.apiKey) continue;
    if (p === 'nvidia' && requireWorkerForNvidia && !workerUrl) continue;
    out.push({
      provider: p,
      apiKey: entry.apiKey,
      model: entry.model || AI_PROVIDERS[p].defaultModel,
      workerUrl: workerUrl || undefined,
    });
  }
  return out;
}

/** Compatibilidad directa: devuelve el proveedor prioritario activo (o null si ninguno). */
export function loadAiConfig(storage: KV | null = defaultStore()): AiConfig | null {
  const list = getActiveAiConfigs(storage, { requireWorkerForNvidia: false });
  if (!list.length) return null;
  const { provider, model, apiKey } = list[0];
  return { provider, model, apiKey };
}

export function saveAiConfig(config: AiConfig, storage: KV | null = defaultStore()) {
  saveProviderConfig(config.provider, config.apiKey, config.model, storage);
  setPreferredAiOption(config.provider, storage);
}

export function clearAiConfig(storage: KV | null = defaultStore()) {
  storage?.removeItem(MULTI_STORAGE_KEY);
  storage?.removeItem(LEGACY_STORAGE_KEY);
  globalThis.dispatchEvent?.(new Event(AI_CONFIG_EVENT));
}

/** Exportar/importar claves para la Bóveda Cifrada AES-256-GCM de Cloudflare KV. */
export function exportAiVaultBundle(storage: KV | null = defaultStore()) {
  const st = loadMultiAiStore(storage);
  return {
    preferred: st.preferred,
    providers: st.providers,
  };
}

export function importAiVaultBundle(
  bundle: { preferred?: PreferredAiOption; providers?: MultiAiStore['providers'] } | undefined,
  { overwriteExisting = false }: { overwriteExisting?: boolean } = {},
  storage: KV | null = defaultStore(),
) {
  if (!bundle || typeof bundle !== 'object') return;
  const cur = loadMultiAiStore(storage);
  for (const p of AI_PROVIDER_ORDER) {
    const incoming = bundle.providers?.[p];
    if (!incoming?.apiKey?.trim()) continue;
    if (overwriteExisting || !cur.providers[p]?.apiKey) {
      cur.providers[p] = {
        apiKey: incoming.apiKey.trim(),
        model: incoming.model?.trim() || AI_PROVIDERS[p].defaultModel,
      };
    }
  }
  if (bundle.preferred && (overwriteExisting || cur.preferred === 'auto')) {
    cur.preferred = bundle.preferred;
  }
  writeMultiStore(cur, storage);
}
