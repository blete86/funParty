/**
 * Adaptadores Multi-IA desde navegador:
 * - Google AI Studio (Gemini)
 * - Groq (OpenAI-compatible)
 * - NVIDIA NIM (OpenAI-compatible enrutado por tu Cloudflare Worker para salvar CORS)
 * - Claude (Anthropic)
 * - ChatGPT (OpenAI)
 * Incluye auto-descubrimiento en vivo del catálogo `/models` de cada cuenta.
 */
import { getCleanWorkerBaseUrl } from '../workerUrl';
import { AI_PROVIDERS, type AiConfig, type AiProvider } from './config';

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

interface Prepared {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  read: (data: unknown) => string;
}

const NON_CHAT_MODEL_RE =
  /(?:whisper|tts|playai|orpheus|embed|rerank|moderation|guard|shield|safety|vision-only|pixtral|voxtral|ocr|bge-|e5-|nv-embed|clip|sdxl|stable-diffusion|flux|cosmos|vila|neva|deplot|paligemma|fuyu|streampetr|vista3d|alphafold|molmim|genmol|evo2|imagen|veo|aqa|bisheng)/i;

function resolveNvidiaEndpoint(path: string, explicitWorkerUrl?: string): string {
  const target = `https://integrate.api.nvidia.com/v1${path}`;
  const worker = getCleanWorkerBaseUrl(explicitWorkerUrl);
  if (!worker) {
    throw new AiError(
      'worker',
      'NVIDIA NIM bloquea llamadas directas desde el navegador (CORS). Configura primero la URL de tu Cloudflare Worker en Ajustes › Nube.',
    );
  }
  return `${worker}?url=${encodeURIComponent(target)}`;
}

function prepare(cfg: AiConfig, req: AiRequest): Prepared {
  const maxTokens = req.maxTokens ?? 4000;
  switch (cfg.provider) {
    case 'anthropic':
      return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: {
          'content-type': 'application/json',
          'x-api-key': cfg.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: {
          model: cfg.model,
          max_tokens: maxTokens,
          ...(req.system ? { system: req.system } : {}),
          messages: [{ role: 'user', content: req.prompt }],
        },
        read: (d) =>
          ((d as { content?: { type: string; text?: string }[] }).content ?? [])
            .filter((c) => c.type === 'text')
            .map((c) => c.text ?? '')
            .join(''),
      };

    case 'openai':
      return {
        url: 'https://api.openai.com/v1/chat/completions',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
        body: {
          model: cfg.model,
          max_completion_tokens: maxTokens,
          messages: [
            ...(req.system ? [{ role: 'system', content: req.system }] : []),
            { role: 'user', content: req.prompt },
          ],
          ...(req.json ? { response_format: { type: 'json_object' } } : {}),
        },
        read: (d) => (d as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? '',
      };

    case 'groq':
      return {
        url: 'https://api.groq.com/openai/v1/chat/completions',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
        body: {
          model: cfg.model,
          max_tokens: maxTokens,
          temperature: 0.2,
          messages: [
            ...(req.system ? [{ role: 'system', content: req.system }] : []),
            { role: 'user', content: req.prompt },
          ],
          ...(req.json ? { response_format: { type: 'json_object' } } : {}),
        },
        read: (d) => (d as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? '',
      };

    case 'nvidia':
      return {
        url: resolveNvidiaEndpoint('/chat/completions', cfg.workerUrl),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
        body: {
          model: cfg.model,
          max_tokens: maxTokens,
          temperature: 0.2,
          messages: [
            ...(req.system ? [{ role: 'system', content: req.system }] : []),
            { role: 'user', content: req.prompt },
          ],
        },
        read: (d) => (d as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? '',
      };

    case 'gemini':
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.apiKey },
        body: {
          ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
          contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
          generationConfig: {
            maxOutputTokens: maxTokens,
            ...(req.json ? { responseMimeType: 'application/json' } : {}),
          },
        },
        read: (d) =>
          ((d as { candidates?: { content?: { parts?: { text?: string }[] } }[] }).candidates?.[0]?.content?.parts ?? [])
            .map((p) => p.text ?? '')
            .join(''),
      };
  }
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
  if (
    status === 401 ||
    status === 403 ||
    /api key not valid|invalid.*(api|x-api)[- ]?key|incorrect api key|authentication|unauthorized/.test(low)
  ) {
    return new AiError('auth', `La clave de ${name} no es válida o no tiene permisos.`);
  }
  if (status === 402 || /credit|billing|insufficient|quota/.test(low)) {
    return new AiError('quota', `Tu cuenta de ${name} no tiene saldo o ha superado su cuota.`);
  }
  if (status === 503 || status === 529 || /overloaded|high demand|unavailable/.test(low)) {
    return new AiError(
      'busy',
      `Los servidores de ${name} están saturados ahora mismo con el modelo «${cfg.model}».`,
    );
  }
  if (status === 429) {
    return new AiError('quota', `${name} ha limitado temporalmente las peticiones (rate limit).`);
  }
  if (status === 404 || /model.*(not found|does not exist|not supported|invalid|decommissioned)|unknown model/.test(low)) {
    return new AiError(
      'model',
      `El modelo «${cfg.model}» no está disponible en tu cuenta de ${name}. Pulsa «Detectar modelos» en Ajustes › IA.`,
    );
  }
  return new AiError('other', `${name} respondió con un error (${status})${msg ? `: ${msg}` : ''}.`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function callAi(
  cfg: AiConfig,
  req: AiRequest,
  fetchImpl: Fetch = fetch,
  retryDelaysMs = [2000, 5000],
): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await callOnce(cfg, req, fetchImpl);
    } catch (e) {
      if (!(e instanceof AiError) || e.kind !== 'busy' || attempt >= retryDelaysMs.length) throw e;
      await sleep(retryDelaysMs[attempt]);
    }
  }
}

async function callOnce(cfg: AiConfig, req: AiRequest, fetchImpl: Fetch): Promise<string> {
  const p = prepare(cfg, req);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), req.timeoutMs ?? 60_000);
  let res: Response;
  try {
    res = await fetchImpl(p.url, {
      method: 'POST',
      headers: p.headers,
      body: JSON.stringify(p.body),
      signal: ctrl.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') {
      throw new AiError('timeout', 'La IA ha tardado demasiado en responder. Inténtalo de nuevo.');
    }
    throw new AiError('network', 'No se pudo conectar con la IA. Comprueba tu conexión o el Worker.');
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw translateError(res.status, data, cfg);
  const text = p.read(data);
  if (!text.trim()) throw new AiError('other', 'La IA devolvió una respuesta vacía.');
  return text;
}

/**
 * Consulta en vivo `/models` del proveedor con la clave del usuario para descubrir
 * qué modelos de texto/chat están activos hoy en su cuenta (evitando modelos retirados).
 */
export async function discoverProviderModels(
  provider: AiProvider,
  apiKey: string,
  workerUrl?: string,
  fetchImpl: Fetch = fetch,
): Promise<string[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) return [];

  if (provider === 'anthropic') {
    return AI_PROVIDERS.anthropic.fallbackModels;
  }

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
      .filter((id) => id.startsWith('gemini-') && !NON_CHAT_MODEL_RE.test(id));
    // Priorizar flash modernos arriba
    list.sort((a, b) => {
      const score = (s: string) => (s.includes('flash') ? 2 : 0) + (s.includes('2.5') || s.includes('3.') ? 3 : 0);
      return score(b) - score(a) || b.localeCompare(a);
    });
    return list.length ? list : AI_PROVIDERS.gemini.fallbackModels;
  }

  const endpoint =
    provider === 'groq'
      ? 'https://api.groq.com/openai/v1/models'
      : provider === 'nvidia'
        ? resolveNvidiaEndpoint('/models', workerUrl)
        : 'https://api.openai.com/v1/models';

  const res = await fetchImpl(endpoint, {
    headers: { authorization: `Bearer ${cleanKey}`, accept: 'application/json' },
  });
  const data = (await res.json().catch(() => ({}))) as { data?: { id?: string }[] };
  if (!res.ok) throw translateError(res.status, data, { provider, apiKey: cleanKey, model: 'models' });

  const ids = (data.data ?? [])
    .map((m) => String(m.id ?? '').trim())
    .filter((id) => id && !NON_CHAT_MODEL_RE.test(id));

  return ids.length ? ids : AI_PROVIDERS[provider].fallbackModels;
}
