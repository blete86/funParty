import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useMultiAiStore } from '../hooks/useAi';
import {
  AI_PROVIDER_ORDER,
  AI_PROVIDERS,
  discoverProviderModels,
  getDiscoveredModels,
  removeProviderConfig,
  saveDiscoveredModels,
  saveProviderConfig,
  setPreferredAiOption,
  testAiKey,
  type AiProvider,
  type PreferredAiOption,
} from '../lib/ai';
import { getCleanWorkerBaseUrl } from '../lib/workerUrl';
import { cn } from '../lib/utils';
import { Button } from './ui/Button';
import { useConfirm } from './ui/Confirm';

type TestState = { status: 'idle' | 'testing' | 'discovering' | 'ok' | 'error'; message?: string };

const maskKey = (k: string) => (k.length > 8 ? `••••${k.slice(-4)}` : '••••');

/**
 * Ajustes › IA: gestión simultánea de las 5 APIs (Google AI Studio / Gemini, Groq, NVIDIA NIM, Claude y ChatGPT),
 * con auto-descubrimiento en vivo de modelos (/models) y rotación automática inteligente.
 */
export function AiSettings() {
  const store = useMultiAiStore();
  const confirm = useConfirm();
  const [provider, setProvider] = useState<AiProvider>('gemini');
  const savedEntry = store.providers[provider];

  const [model, setModel] = useState(savedEntry?.model ?? AI_PROVIDERS.gemini.defaultModel);
  const [apiKey, setApiKey] = useState(savedEntry?.apiKey ?? '');
  const [showKey, setShowKey] = useState(false);
  const [test, setTest] = useState<TestState>({ status: 'idle' });
  const [discovered, setDiscovered] = useState<string[]>(() => getDiscoveredModels('gemini'));

  const workerUrl = getCleanWorkerBaseUrl();
  const info = AI_PROVIDERS[provider];

  useEffect(() => {
    const entry = store.providers[provider];
    setModel(entry?.model ?? AI_PROVIDERS[provider].defaultModel);
    setApiKey(entry?.apiKey ?? '');
    setDiscovered(getDiscoveredModels(provider));
    setTest({ status: 'idle' });
  }, [provider, store]);

  const dirty =
    !savedEntry ||
    savedEntry.apiKey !== apiKey.trim() ||
    savedEntry.model !== (model.trim() || info.defaultModel);

  const configuredCount = AI_PROVIDER_ORDER.filter((p) => Boolean(store.providers[p]?.apiKey)).length;

  async function detectLiveModels() {
    if (!apiKey.trim()) return toast.error('Pega primero tu clave API');
    if (provider === 'nvidia' && !workerUrl) {
      return toast.error('Configura primero la URL de tu Cloudflare Worker en Ajustes › Nube');
    }
    setTest({ status: 'discovering', message: 'Consultando catálogo en vivo…' });
    try {
      const list = await discoverProviderModels(provider, apiKey.trim(), workerUrl || undefined);
      saveDiscoveredModels(provider, list);
      setDiscovered(list);
      if (list.length && (!model.trim() || !list.includes(model.trim()))) {
        setModel(list[0]);
      }
      setTest({ status: 'ok', message: `${list.length} modelos activos detectados en tu cuenta` });
    } catch (e) {
      setTest({ status: 'error', message: (e as Error).message });
    }
  }

  async function runTest() {
    if (!apiKey.trim()) return toast.error('Pega primero tu clave API');
    setTest({ status: 'testing' });
    try {
      await testAiKey({
        provider,
        apiKey: apiKey.trim(),
        model: model.trim() || info.defaultModel,
        workerUrl: workerUrl || undefined,
      });
      setTest({ status: 'ok', message: `Clave y modelo «${model.trim() || info.defaultModel}» verificados` });
    } catch (e) {
      setTest({ status: 'error', message: (e as Error).message });
    }
  }

  function save() {
    if (!apiKey.trim()) return toast.error('Pega tu clave antes de guardar');
    saveProviderConfig(provider, apiKey.trim(), model.trim() || info.defaultModel);
    toast.success(`Clave de ${info.label} guardada en este dispositivo`);
  }

  async function removeCurrent() {
    const ok = await confirm({
      title: `¿Borrar la clave de ${info.label}?`,
      description: 'Se eliminará de este dispositivo. Las demás claves configuradas se conservan.',
      confirmLabel: 'Borrar',
      danger: true,
    });
    if (!ok) return;
    removeProviderConfig(provider);
    setApiKey('');
    setTest({ status: 'idle' });
    toast(`Clave de ${info.label} borrada`);
  }

  const modelChoices = Array.from(new Set([...discovered, ...info.fallbackModels]));

  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-[18px] border border-violet-500/30 bg-violet-500/10 p-4 text-sm text-violet-100">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <p>
          Configura una o varias claves de <b>Google AI Studio (Gemini)</b>, <b>Groq</b>, <b>NVIDIA NIM</b>,{' '}
          <b>Claude</b> y <b>ChatGPT</b>. Se guardan <b>solo en tu navegador</b> (y opcionalmente cifradas con
          AES-256-GCM en tu Bóveda de Cloudflare KV). Si tienes varias activas, la app rota automáticamente si una
          se satura o agota su cuota.
        </p>
      </div>

      {/* Selector de prioridad / enrutamiento automático */}
      <div className="card space-y-2.5 p-4">
        <div className="flex items-center justify-between">
          <label htmlFor="ai-pref" className="label mb-0 flex items-center gap-1.5">
            <Sparkles className="size-3.5 text-violet-400" /> Prioridad al crear fichas con IA
          </label>
          <span className="font-mono text-xs text-zinc-400">{configuredCount}/5 activas</span>
        </div>
        <select
          id="ai-pref"
          value={store.preferred}
          onChange={(e) => {
            setPreferredAiOption(e.target.value as PreferredAiOption);
            toast.success('Prioridad de IA actualizada');
          }}
          className="field text-sm"
        >
          <option value="auto">⚡ Automático Inteligente (rota entre las configuradas)</option>
          {AI_PROVIDER_ORDER.map((p) => (
            <option key={p} value={p}>
              Priorizar {AI_PROVIDERS[p].label} {store.providers[p]?.apiKey ? '✓' : '(sin clave)'}
            </option>
          ))}
        </select>

        {configuredCount > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {AI_PROVIDER_ORDER.filter((p) => Boolean(store.providers[p]?.apiKey)).map((p) => {
              const entry = store.providers[p]!;
              const needsW = p === 'nvidia' && !workerUrl;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setProvider(p)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs',
                    needsW
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                      : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200',
                  )}
                >
                  <KeyRound className="size-3" />
                  <b>{AI_PROVIDERS[p].label}</b>
                  <span className="font-mono opacity-80">{maskKey(entry.apiKey)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Selector de pestaña de proveedor para editar su clave y modelo */}
      <div className="card space-y-4 p-4">
        <div>
          <p className="label">Configurar proveedor</p>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {AI_PROVIDER_ORDER.map((p) => {
              const hasKey = Boolean(store.providers[p]?.apiKey);
              const active = provider === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setProvider(p)}
                  className={cn(
                    'flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors',
                    active
                      ? 'border-violet-500 bg-violet-600 text-white'
                      : 'border-line bg-surface-2/60 text-zinc-300 hover:bg-surface-2',
                  )}
                >
                  <span className="truncate">{AI_PROVIDERS[p].label.replace(' (Gemini)', '')}</span>
                  {hasKey && (
                    <span
                      className={cn(
                        'ml-1.5 size-2 shrink-0 rounded-full',
                        active ? 'bg-emerald-300' : 'bg-emerald-400',
                      )}
                      title="Clave guardada"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {info.requiresWorkerInBrowser && !workerUrl && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <div>
              <b>NVIDIA NIM requiere tu Cloudflare Worker</b> porque su servidor bloquea llamadas CORS directas desde
              navegadores. Pega la URL de tu Worker en{' '}
              <Link to="/ajustes?tab=nube" className="font-bold underline">
                Ajustes › Nube
              </Link>{' '}
              para activar NVIDIA NIM.
            </div>
          </div>
        )}

        <div>
          <label className="label" htmlFor="ai-key">
            Clave API de {info.label}
          </label>
          <div className="relative">
            <input
              id="ai-key"
              type={showKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              className="field pr-11 font-mono text-sm"
              placeholder={info.keyPlaceholder}
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                setTest({ status: 'idle' });
              }}
            />
            <button
              type="button"
              aria-label={showKey ? 'Ocultar clave' : 'Mostrar clave'}
              onClick={() => setShowKey((v) => !v)}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-zinc-400 hover:text-zinc-100"
            >
              {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
          <a
            href={info.keyUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-1.5 inline-flex items-center gap-1 text-xs text-violet-300"
          >
            Conseguir una clave de {info.label} <ExternalLink className="size-3" />
          </a>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="label mb-0" htmlFor="ai-model">
              Modelo activo
            </label>
            {info.supportsLiveDiscovery && (
              <button
                type="button"
                onClick={detectLiveModels}
                disabled={!apiKey.trim() || test.status === 'discovering'}
                className="inline-flex items-center gap-1 text-xs font-semibold text-violet-300 disabled:opacity-40"
              >
                <RefreshCw className={cn('size-3', test.status === 'discovering' && 'animate-spin')} />
                Detectar modelos de mi cuenta
              </button>
            )}
          </div>

          {modelChoices.length > 0 && (
            <select
              aria-label="Modelos sugeridos o detectados"
              className="field font-mono text-xs"
              value={modelChoices.includes(model) ? model : ''}
              onChange={(e) => {
                if (e.target.value) {
                  setModel(e.target.value);
                  setTest({ status: 'idle' });
                }
              }}
            >
              {!modelChoices.includes(model) && <option value="">— Modelo personalizado escrito abajo —</option>}
              {modelChoices.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          )}

          <input
            id="ai-model"
            className="field font-mono text-sm"
            placeholder={info.defaultModel}
            value={model}
            onChange={(e) => {
              setModel(e.target.value);
              setTest({ status: 'idle' });
            }}
          />
          <p className="text-xs text-zinc-500">
            Por defecto: <span className="font-mono">{info.defaultModel}</span>.{' '}
            <a href={info.modelsUrl} target="_blank" rel="noreferrer" className="text-violet-300">
              Ver catálogo oficial
            </a>
            .
          </p>
        </div>

        {test.status !== 'idle' && (
          <p
            role="status"
            className={
              test.status === 'ok'
                ? 'flex items-center gap-2 text-sm text-emerald-300'
                : test.status === 'error'
                  ? 'flex items-start gap-2 text-sm text-rose-300'
                  : 'flex items-center gap-2 text-sm text-zinc-400'
            }
          >
            {(test.status === 'testing' || test.status === 'discovering') && (
              <Loader2 className="size-4 animate-spin" />
            )}
            {test.status === 'ok' && <CheckCircle2 className="size-4 shrink-0" />}
            {test.status === 'error' && <XCircle className="mt-0.5 size-4 shrink-0" />}
            {test.status === 'testing' ? 'Probando la clave…' : test.message}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            onClick={runTest}
            disabled={!apiKey.trim() || test.status === 'testing' || test.status === 'discovering'}
          >
            Probar clave
          </Button>
          <Button onClick={save} disabled={!apiKey.trim() || !dirty}>
            Guardar
          </Button>
        </div>
        {savedEntry && (
          <Button variant="danger" className="w-full" onClick={removeCurrent}>
            <Trash2 className="size-4" /> Borrar clave de {info.label}
          </Button>
        )}
      </div>
    </div>
  );
}
