import { describe, expect, it } from 'vitest';
import {
  clearAiConfig,
  loadAiConfig,
  loadMultiAiStore,
  saveAiConfig,
  saveProviderConfig,
  type AiConfig,
} from './config';
import { generateGameSheet, testAiKey } from './index';
import { callAi } from './providers';

type Call = { url: string; init: RequestInit & { headers: Record<string, string> } };

function fakeFetch(status: number, body: unknown, calls: Call[] = []) {
  const f = (async (url: string, init: Call['init']) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const cfg = (provider: AiConfig['provider'], model = 'modelo-x', workerUrl?: string): AiConfig => ({
  provider,
  model,
  apiKey: 'clave-secreta',
  workerUrl,
});
const body = (c: Call) => JSON.parse(String(c.init.body));

describe('adaptadores Multi-IA (Gemini, Groq, NVIDIA NIM, Claude, ChatGPT)', () => {
  it('Gemini: modelo en la URL, x-goog-api-key y JSON', async () => {
    const { f, calls } = fakeFetch(200, { candidates: [{ content: { parts: [{ text: 'uno ' }, { text: 'dos' }] } }] });
    expect(await callAi(cfg('gemini', 'gemini-3.8-flash'), { prompt: 'p', json: true }, f, { skipDiscovery: true })).toBe('uno dos');
    expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    expect(calls[0].init.headers['x-goog-api-key']).toBe('clave-secreta');
    expect(body(calls[0]).generationConfig.responseMimeType).toBe('application/json');
  });

  it('Groq: endpoint OpenAI-compatible con Bearer y json_object', async () => {
    const { f, calls } = fakeFetch(200, { choices: [{ message: { content: '{"ok":true}' } }] });
    expect(await callAi(cfg('groq', 'meta-llama/llama-4-maverick-17b-128e-instruct'), { prompt: 'p', json: true }, f, { skipDiscovery: true })).toBe('{"ok":true}');
    expect(calls[0].url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(calls[0].init.headers.authorization).toBe('Bearer clave-secreta');
    expect(body(calls[0])).toMatchObject({ model: 'meta-llama/llama-4-maverick-17b-128e-instruct', response_format: { type: 'json_object' } });
  });

  it('NVIDIA NIM: enruta por el Cloudflare Worker configurado y exige Worker si falta', async () => {
    await expect(
      callAi(cfg('nvidia', 'nvidia/nemotron-3.5-lightning-30b-a3b'), { prompt: 'p' }, fetch, { skipDiscovery: true }),
    ).rejects.toThrow('Worker');
    const { f, calls } = fakeFetch(200, { choices: [{ message: { content: '<think>razonando</think>{"name":"Coup"}' } }] });
    const sheet = await generateGameSheet(
      cfg('nvidia', 'nvidia/nemotron-3.5-lightning-30b-a3b', 'https://funparty.ejemplo.workers.dev'),
      'Coup',
      undefined,
      f,
      { skipDiscovery: true },
    );
    expect(sheet).toEqual({ name: 'Coup' });
    expect(calls[0].url).toBe(
      'https://funparty.ejemplo.workers.dev?url=' +
        encodeURIComponent('https://integrate.api.nvidia.com/v1/chat/completions'),
    );
    expect(calls[0].init.headers.authorization).toBe('Bearer clave-secreta');
  });

  it('Claude y ChatGPT siguen funcionando igual', async () => {
    const { f: f1 } = fakeFetch(200, { content: [{ type: 'text', text: 'hola' }] });
    expect(await callAi(cfg('anthropic'), { prompt: 'p' }, f1, { skipDiscovery: true })).toBe('hola');
    const { f: f2, calls } = fakeFetch(200, { choices: [{ message: { content: 'OK' } }] });
    await testAiKey(cfg('openai'), f2, { skipDiscovery: true });
    expect(body(calls[0]).max_tokens).toBe(20);
  });
});

describe('almacenamiento Multi-IA en el dispositivo', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
  };

  it('guarda múltiples proveedores simultáneamente sin pisarse', () => {
    const s = mem();
    expect(loadAiConfig(s)).toBeNull();
    saveProviderConfig('gemini', 'AIza123', '', s);
    saveProviderConfig('groq', 'gsk_456', 'meta-llama/llama-4-maverick-17b-128e-instruct', s);
    const multi = loadMultiAiStore(s);
    expect(Object.keys(multi.providers)).toEqual(['gemini', 'groq']);
    saveAiConfig({ provider: 'gemini', apiKey: 'AIza999', model: '' }, s);
    expect(loadAiConfig(s)?.apiKey).toBe('AIza999');
    clearAiConfig(s);
    expect(loadAiConfig(s)).toBeNull();
  });
});
