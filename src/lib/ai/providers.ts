import { getCleanWorkerBaseUrl } from '../workerUrl';
import { AI_PROVIDERS, RETIRED_MODELS_RE, sanitizeModelForProvider, type AiConfig, type AiProvider } from './config';

export class AiError extends Error {
  kind: 'auth' | 'quota' | 'model' | 'busy' | 'network' | 'timeout' | 'worker' | 'other';
  constructor(kind: AiError['kind'], message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface AiRequest {
  system?: string;
  prompt: string;
  json?: boolean;
  maxTokens?: number;
  timeoutMs?: number;
}

type Fetch = typeof fetch;

const NON_CHAT_MODEL_RE =
  /(?:whisper|tts|playai|orpheus|embed|rerank|moderation|guard|shield|safety|vision-only|pixtral|voxtral|ocr|bge-|e5-|nv-embed|clip|sdxl|stable-diffusion|flux|cosmos|vila|neva|deplot|paligemma|fuyu|streampetr|vista3d|alphafold|molmim|genmol|evo2|imagen|veo|aqa|bisheng|live|native-audio|transcribe)/i;

function resolveNvidiaEndpoint(path: string, explicitWorkerUrl?: string): string {
  const target = `https://integrate.api.nvidia.com/v1${path}`;
  const worker = getCleanWorkerBaseUrl(explicitWorkerUrl);
  if (!worker) {
    throw new AiError(
      'worker',
      'NVIDIA NIM requiere la URL de tu Cloudflare Worker en Ajustes › Nube para evitar CORS.',
    );
  }
  return `${worker}?url=${encodeURIComponent(target)}`;
}

function providerMessage(data: unknown): string {
  const d = data as { error?: { message?: string } | string; message?: string; detail?: string };
  if (typeof d?.error === 'string') return d.error;
  return d?.error?.message ?? d?.message ?? d?.detail ?? '';
}

export function translateError(status: number, data: unknown, cfg: AiConfig): AiError {
  const name = AI_PROVIDERS[cfg.provider].label;
  const msg = providerMessage(data);
  const low = msg.toLowerCase();
  if (status === 401 || status === 403 || /api key not valid|invalid.*api|authentication|unauthorized/.test(low)) {
    return new AiError('auth', `La clave de ${name} no es válida o no tiene permisos.`);
  }
  if (status === 402 || /credit|billing|insufficient/.test(low)) {
    return new AiError('quota', `Tu cuenta de ${name} no tiene saldo o requiere facturación.`);
  }
  if (status === 503 || status === 529 || /overloaded|high demand|unavailable/.test(low)) {
    return new AiError('busy', `Los servidores de ${name} están saturados ahora mismo.`);
  }
  if (status === 429) {
    return new AiError('quota', `${name} ha limitado temporalmente las peticiones.`);
  }
  if (status === 404 || status === 410 || /end of life|no longer available|decommissioned|not found|does not exist/.test(low)) {
    return new AiError('model', `El modelo «${cfg.model}» no está disponible en ${name}.`);
  }
  return new AiError('other', `${name} (${status})${msg ? `: ${msg}` : ''}.`);
}

export async function discoverProviderModels(
  provider: AiProvider,
  apiKey: string,
  workerUrl?: string,
  fetchImpl: Fetch = fetch,
): Promise<string[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) return [];
  if (provider === 'anthropic') return AI_PROVIDERS.anthropic.fallbackModels;

  if (provider === 'gemini') {
    const res = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models', {
      headers: { 'x-goog-api-key': cleanKey },
    });
    const data = (await res.json().catch(() => ({}))) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[];
    };
    if (!res.ok) throw translateError(res.status, data, { provider, apiKey: cleanKey, model: 'models' });
    const list = (data.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => String(m.name ?? '').replace(/^models\//, ''))
      .filter((id) => id.startsWith('gemini-') && !NON_CHAT_MODEL_RE.test(id) && !RETIRED_MODELS_RE.test(id));
    list.sort((a, b) => {
      const rank = (s: string) => (s.includes('flash') && !s.includes('lite') ? 3 : s.includes('flash-lite') ? 2 : 1);
      return rank(b) - rank(a) || b.localeCompare(a);
    });
    return list.length ? list : AI_PROVIDERS.gemini.fallbackModels;
  }

  const endpoint =
    provider === 'groq'
      ? 'https://api.groq.com/openai/v1/models'
      : provider === 'nvidia'
        ? resolveNvidiaEndpoint('/models', workerUrl)
        : 'https://api.openai.com/v1/models';

  const res = await fetchImpl(endpoint, { headers: { authorization: `Bearer ${cleanKey}`, accept: 'application/json' } });
  const data = (await res.json().catch(() => ({}))) as { data?: { id?: string }[] };
  if (!res.ok) throw translateError(res.status, data, { provider, apiKey: cleanKey, model: 'models' });
  const ids = (data.data ?? [])
    .map((m) => String(m.id ?? '').trim())
    .filter((id) => id && !NON_CHAT_MODEL_RE.test(id) && !RETIRED_MODELS_RE.test(id));
  return ids.length ? ids : AI_PROVIDERS[provider].fallbackModels;
}

async function callSingleModel(cfg: AiConfig, req: AiRequest, fetchImpl: Fetch): Promise<string> {
  const maxTokens = req.maxTokens ?? 4000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), req.timeoutMs ?? 45_000);

  let url = '';
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  let body: unknown;

  if (cfg.provider === 'gemini') {
    url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;
    headers['x-goog-api-key'] = cfg.apiKey;
    body = {
      ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
      contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
      generationConfig: { maxOutputTokens: maxTokens, ...(req.json ? { responseMimeType: 'application/json' } : {}) },
    };
  } else if (cfg.provider === 'anthropic') {
    url = 'https://api.anthropic.com/v1/messages';
    headers['x-api-key'] = cfg.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    body = {
      model: cfg.model,
      max_tokens: maxTokens,
      ...(req.system ? { system: req.system } : {}),
      messages: [{ role: 'user', content: req.prompt }],
    };
  } else {
    url =
      cfg.provider === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : cfg.provider === 'nvidia'
          ? resolveNvidiaEndpoint('/chat/completions', cfg.workerUrl)
          : 'https://api.openai.com/v1/chat/completions';
    headers.authorization = `Bearer ${cfg.apiKey}`;
    body = {
      model: cfg.model,
      max_tokens: maxTokens,
      temperature: 0.2,
      messages: [
        ...(req.system ? [{ role: 'system', content: req.system }] : []),
        { role: 'user', content: req.prompt },
      ],
      ...(req.json && cfg.provider !== 'nvidia' ? { response_format: { type: 'json_object' } } : {}),
    };
  }

  let res: Response;
  try {
    res = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new AiError('timeout', 'La IA tardó demasiado en responder.');
    throw new AiError('network', 'No se pudo conectar con la IA.');
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw translateError(res.status, data, cfg);

  const text =
    cfg.provider === 'gemini'
      ? ((data as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] }).candidates?.[0]?.content?.parts ?? [])
          .filter((p) => !p.thought)
          .map((p) => p.text ?? '')
          .join('')
      : cfg.provider === 'anthropic'
        ? ((data as { content?: { type: string; text?: string }[] }).content ?? [])
            .filter((c) => c.type === 'text')
            .map((c) => c.text ?? '')
            .join('')
        : (data as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? '';

  if (!text.trim()) throw new AiError('other', 'La IA devolvió una respuesta vacía.');
  return text;
}

export async function callAi(
  cfg: AiConfig,
  req: AiRequest,
  fetchImpl: Fetch = fetch,
  opts: { skipDiscovery?: boolean } = {},
): Promise<string> {
  const candidates: string[] = [];
  const push = (m: string) => {
    const clean = m.trim();
    if (clean && !RETIRED_MODELS_RE.test(clean) && !candidates.includes(clean)) candidates.push(clean);
  };
  push(sanitizeModelForProvider(cfg.provider, cfg.model));

  if (!opts.skipDiscovery) {
    try {
      const live = await discoverProviderModels(cfg.provider, cfg.apiKey, cfg.workerUrl, fetchImpl);
      for (const m of live.slice(0, 5)) push(m);
    } catch {
      // ignore discovery error and try fallbacks
    }
  }
  for (const m of AI_PROVIDERS[cfg.provider].fallbackModels) push(m);

  let lastErr: unknown = null;
  for (const model of candidates.slice(0, 5)) {
    try {
      return await callSingleModel({ ...cfg, model }, req, fetchImpl);
    } catch (e) {
      lastErr = e;
      if (e instanceof AiError && e.kind === 'auth') throw e;
    }
  }
  throw lastErr ?? new AiError('other', 'No se pudo completar la petición.');
}
