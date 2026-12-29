import { touchLastEditModification } from '../editLock';
import { getCleanWorkerBaseUrl } from '../workerUrl';

export type AiProvider = 'gemini' | 'groq' | 'nvidia' | 'anthropic' | 'openai';
export type PreferredAiOption = 'auto' | AiProvider;

export interface AiConfig {
  provider: AiProvider;
  model: string;
  apiKey: string;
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

export const RETIRED_MODELS_RE =
  /(?:^gemini-1\.|^gemini-2\.0|^gemini-2\.5-|^gemini-3-pro|^gemini-3\.7-flash|^llama-3\.1-8b-instant$|^llama-3\.3-70b-versatile$|^groq\/compound|^meta\/llama-3\.1-70b-instruct$|^nvidia\/llama-3\.3-nemotron-super-49b-v1$|^deepseek-ai\/deepseek-r1$)/i;

export const AI_PROVIDER_ORDER: AiProvider[] = ['gemini', 'groq', 'nvidia', 'anthropic', 'openai'];

export const AI_PROVIDERS: Record<AiProvider, ProviderMeta> = {
  gemini: {
    label: 'Google AI Studio (Gemini)',
    company: 'Google',
    defaultModel: 'gemini-3.8-flash',
    fallbackModels: ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-4-hydrogen'],
    keyUrl: 'https://aistudio.google.com/apikey',
    modelsUrl: 'https://ai.google.dev/gemini-api/docs/models',
    keyPlaceholder: 'AIza…',
    supportsLiveDiscovery: true,
  },
  groq: {
    label: 'Groq',
    company: 'Groq Cloud',
    defaultModel: 'meta-llama/llama-4-maverick-17b-128e-instruct',
    fallbackModels: [
      'meta-llama/llama-4-maverick-17b-128e-instruct',
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'openai/gpt-oss-120b',
      'moonshotai/kimi-k2-instruct-0905',
    ],
    keyUrl: 'https://console.groq.com/keys',
    modelsUrl: 'https://console.groq.com/docs/models',
    keyPlaceholder: 'gsk_…',
    supportsLiveDiscovery: true,
  },
  nvidia: {
    label: 'NVIDIA NIM',
    company: 'NVIDIA',
    defaultModel: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    fallbackModels: [
      'nvidia/nemotron-3.5-lightning-30b-a3b',
      'qwen/qwen3-235b-a22b',
      'deepseek-ai/deepseek-v4-flash-0731',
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
    defaultModel: 'claude-sonnet-5-5',
    fallbackModels: ['claude-sonnet-5-5', 'claude-sonnet-4-5', 'claude-3-7-sonnet-latest'],
    keyUrl: 'https://console.anthropic.com/settings/keys',
    modelsUrl: 'https://docs.claude.com/en/docs/about-claude/models/overview',
    keyPlaceholder: 'sk-ant-…',
    supportsLiveDiscovery: false,
  },
  openai: {
    label: 'ChatGPT',
    company: 'OpenAI',
    defaultModel: 'gpt-4.1-mini',
    fallbackModels: ['gpt-4.1-mini', 'gpt-4o-mini', 'gpt-4o'],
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

export function sanitizeModelForProvider(provider: AiProvider, model?: string): string {
  const clean = (model || '').trim();
  if (!clean || RETIRED_MODELS_RE.test(clean)) return AI_PROVIDERS[provider].defaultModel;
  return clean;
}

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
            model: sanitizeModelForProvider(p, entry.model),
          };
        }
      }
      return { preferred: pref, providers, discovered: parsed.discovered ?? {} };
    }
    const legacyRaw = storage?.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const c = JSON.parse(legacyRaw) as Partial<AiConfig>;
      if (isAiProvider(c.provider) && typeof c.apiKey === 'string' && c.apiKey.trim()) {
        return {
          preferred: c.provider,
          providers: {
            [c.provider]: {
              apiKey: c.apiKey.trim(),
              model: sanitizeModelForProvider(c.provider, c.model),
            },
          },
          discovered: {},
        };
      }
    }
  } catch {
    // ignore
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
  const cleanModel = sanitizeModelForProvider(provider, model);
  if (cleanKey) cur.providers[provider] = { apiKey: cleanKey, model: cleanModel };
  else delete cur.providers[provider];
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

export function saveDiscoveredModels(provider: AiProvider, models: string[], storage: KV | null = defaultStore()) {
  const clean = models.filter((m) => m && !RETIRED_MODELS_RE.test(m));
  if (!clean.length) return;
  const cur = loadMultiAiStore(storage);
  cur.discovered = { ...(cur.discovered ?? {}), [provider]: { models: clean.slice(0, 30), ts: Date.now() } };
  writeMultiStore(cur, storage);
}

export function getDiscoveredModels(provider: AiProvider, storage: KV | null = defaultStore()): string[] {
  const cur = loadMultiAiStore(storage);
  return (cur.discovered?.[provider]?.models ?? []).filter((m) => !RETIRED_MODELS_RE.test(m));
}

export function getActiveAiConfigs(
  storage: KV | null = defaultStore(),
  { requireWorkerForNvidia = true }: { requireWorkerForNvidia?: boolean } = {},
): AiConfig[] {
  const st = loadMultiAiStore(storage);
  const workerUrl = getCleanWorkerBaseUrl();
  const idealOrder: AiProvider[] =
    st.preferred !== 'auto'
      ? [st.preferred, ...AI_PROVIDER_ORDER.filter((p) => p !== st.preferred)]
      : ['gemini', 'groq', 'nvidia', 'anthropic', 'openai'];

  const out: AiConfig[] = [];
  for (const p of idealOrder) {
    const entry = st.providers[p];
    if (!entry?.apiKey) continue;
    if (p === 'nvidia' && requireWorkerForNvidia && !workerUrl) continue;
    out.push({
      provider: p,
      apiKey: entry.apiKey,
      model: sanitizeModelForProvider(p, entry.model),
      workerUrl: workerUrl || undefined,
    });
  }
  return out;
}

export function loadAiConfig(storage: KV | null = defaultStore()): AiConfig | null {
  const list = getActiveAiConfigs(storage, { requireWorkerForNvidia: false });
  return list[0] ?? null;
}

export function saveAiConfig(config: AiConfig, storage: KV | null = defaultStore()) {
  touchLastEditModification();
  saveProviderConfig(config.provider, config.apiKey, config.model, storage);
  setPreferredAiOption(config.provider, storage);
}

export function clearAiConfig(storage: KV | null = defaultStore()) {
  storage?.removeItem(MULTI_STORAGE_KEY);
  storage?.removeItem(LEGACY_STORAGE_KEY);
  globalThis.dispatchEvent?.(new Event(AI_CONFIG_EVENT));
}

export function exportAiVaultBundle(storage: KV | null = defaultStore()) {
  const st = loadMultiAiStore(storage);
  return { preferred: st.preferred, providers: st.providers };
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
      cur.providers[p] = { apiKey: incoming.apiKey.trim(), model: sanitizeModelForProvider(p, incoming.model) };
    }
  }
  if (bundle.preferred && (overwriteExisting || cur.preferred === 'auto')) cur.preferred = bundle.preferred;
  writeMultiStore(cur, storage);
}
