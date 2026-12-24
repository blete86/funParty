import {
  CheckCircle2,
  Eye,
  EyeOff,
  Mic,
  Plus,
  RotateCcw,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useGames } from '../hooks/queries';
import { speak, unlockAudioOutput } from '../lib/speech';
import { cn } from '../lib/utils';
import { DICE_FACE_BY_KEY } from '../engine/dice';
import { parseCommand } from '../lib/voice';
import {
  BUILTIN_VOICE_DOCS,
  createCustomVoiceRule,
  CUSTOM_ACTION_META,
  DEFAULT_VOICE_CONFIG,
  loadVoiceConfig,
  saveVoiceConfig,
  VOICE_CONFIG_EVENT,
  type BuiltinCommandId,
  type CustomVoiceAction,
  type VoiceUserConfig,
} from '../lib/voiceConfig';
import { Button } from './ui/Button';
import { useConfirm } from './ui/Confirm';

const TOKENS = ['{jugador}', '{jugadores}', '{puntos}', '{juego}'] as const;

export function VoiceSettings() {
  const { data: games = [] } = useGames();
  const confirm = useConfirm();

  const [cfg, setCfg] = useState<VoiceUserConfig>(DEFAULT_VOICE_CONFIG);
  const [action, setAction] = useState<CustomVoiceAction>('score_player');
  const [phrase, setPhrase] = useState('');
  const [fixedPoints, setFixedPoints] = useState('');
  const [testPhrase, setTestPhrase] = useState('');
  const [testResult, setTestResult] = useState<string | null>(null);
  const [showDisabled, setShowDisabled] = useState(false);

  useEffect(() => {
    const reload = () => void loadVoiceConfig().then(setCfg);
    reload();
    window.addEventListener(VOICE_CONFIG_EVENT, reload);
    return () => window.removeEventListener(VOICE_CONFIG_EVENT, reload);
  }, []);

  const meta = CUSTOM_ACTION_META[action];
  const phraseHasPointsToken = /\{puntos\}/i.test(phrase);

  async function updateCfg(next: VoiceUserConfig, msg?: string) {
    setCfg(next);
    await saveVoiceConfig(next);
    if (msg) toast.success(msg);
  }

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    const clean = phrase.trim();
    if (!clean) return toast.error('Escribe la frase o plantilla que quieres decir');

    if (meta.needsPlayers === 'one' && !/\{jugador\}/i.test(clean)) {
      return toast.error('Incluye el comodín {jugador} para saber a quién anotar');
    }
    if (meta.needsPlayers === 'multi' && !/\{jugadores\}/i.test(clean)) {
      return toast.error('Incluye el comodín {jugadores} para saber a quiénes anotar');
    }
    if (meta.needsGame && !/\{juego\}/i.test(clean)) {
      return toast.error('Incluye el comodín {juego} en la frase');
    }

    let pts: number | null = null;
    if (meta.needsPoints && !phraseHasPointsToken) {
      if (fixedPoints.trim() === '' || !Number.isFinite(Number(fixedPoints))) {
        return toast.error('Incluye {puntos} en la frase o indica un valor fijo de puntos abajo');
      }
      pts = Number(fixedPoints);
    }

    const rule = createCustomVoiceRule({ phrase: clean, action, fixedPoints: pts });
    await updateCfg(
      { ...cfg, customRules: [rule, ...cfg.customRules] },
      'Comando de voz añadido (se guarda en IndexedDB)',
    );
    setPhrase('');
    setFixedPoints('');
  }

  async function toggleCustomRule(id: string) {
    const nextRules = cfg.customRules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r));
    await updateCfg({ ...cfg, customRules: nextRules });
  }

  async function removeCustomRule(id: string, label: string) {
    const ok = await confirm({
      title: '¿Eliminar comando personalizado?',
      description: `Se borrará «${label}» de tus comandos de voz.`,
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    await updateCfg(
      { ...cfg, customRules: cfg.customRules.filter((r) => r.id !== id) },
      'Comando eliminado',
    );
  }

  async function toggleBuiltin(id: BuiltinCommandId, title: string) {
    const isDis = cfg.disabledBuiltins.includes(id);
    const nextDis = isDis
      ? cfg.disabledBuiltins.filter((x) => x !== id)
      : [...cfg.disabledBuiltins, id];
    await updateCfg(
      { ...cfg, disabledBuiltins: nextDis },
      isDis ? `«${title}» reactivado` : `«${title}» desactivado`,
    );
  }

  function testAudioNow() {
    unlockAudioOutput();
    speak('Audio de Fun Party listo y funcionando al instante.', {
      enabled: true,
      rate: cfg.ttsRate,
    });
  }

  function runDryParse(input: string) {
    setTestPhrase(input);
    if (!input.trim()) {
      setTestResult(null);
      return;
    }
    const parsed = parseCommand(input, games, cfg);
    switch (parsed.type) {
      case 'score':
        setTestResult(`✅ Anotar ${parsed.value} pts a «${parsed.playerText}»${parsed.game ? ` en ${parsed.game.name}` : ''}`);
        break;
      case 'score_multi':
        setTestResult(`✅ Anotar ${parsed.value} pts a varios: ${parsed.playerTexts.map((p) => `«${p}»`).join(', ')}`);
        break;
      case 'score_all':
        setTestResult(`✅ Anotar ${parsed.value} pts a TODOS los jugadores`);
        break;
      case 'all_scores':
        setTestResult('✅ Leer por voz la puntuación de todos en orden de clasificación');
        break;
      case 'who':
        setTestResult('✅ Decir quién va ganando');
        break;
      case 'losing':
        setTestResult('✅ Decir quién va perdiendo');
        break;
      case 'points_to_win':
        setTestResult(
          `✅ Decir cuántos puntos faltan para ganar${parsed.game ? ` en ${parsed.game.name}` : ''}${parsed.playerText ? ` (${parsed.playerText})` : ''}`,
        );
        break;
      case 'player_score':
        setTestResult(`✅ Decir cuántos puntos lleva «${parsed.playerText}»`);
        break;
      case 'leader_gap':
        setTestResult('✅ Decir la ventaja del primero sobre el segundo');
        break;
      case 'round_info':
        setTestResult('✅ Decir ronda actual y turno sugerido');
        break;
      case 'dice_score':
        setTestResult(
          parsed.count === null
            ? `✅ Dados: vaciar casilla ${DICE_FACE_BY_KEY[parsed.face].shortName} de «${parsed.playerText}»`
            : `✅ Dados: anotar ${parsed.count} dados en ${DICE_FACE_BY_KEY[parsed.face].shortName} a «${parsed.playerText}»`,
        );
        break;
      case 'draw_starter':
        setTestResult('✅ Sortear al azar quién empieza la partida');
        break;
      case 'card_effect':
        setTestResult(
          `✅ Explicar carta «${parsed.cardText}» (uso rápido + ampliación/ejemplo)${parsed.game ? ` en ${parsed.game.name}` : parsed.gameHint ? ` en ${parsed.gameHint}` : ''}`,
        );
        break;
      case 'how_to_play':
        setTestResult(
          `✅ Explicación sencilla con IA de cómo se juega${parsed.game ? ` a ${parsed.game.name}` : parsed.gameHint ? ` a ${parsed.gameHint}` : ''}`,
        );
        break;
      case 'cards_dealt':
        setTestResult(
          `✅ Consultar cartas a repartir y jugadores${parsed.game ? ` en ${parsed.game.name}` : parsed.gameHint ? ` en ${parsed.gameHint}` : ''}`,
        );
        break;
      case 'read_rules':
        setTestResult(
          `✅ Leer en voz alta Preparación, Cómo se juega y Puntuación${parsed.game ? ` de ${parsed.game.name}` : parsed.gameHint ? ` de ${parsed.gameHint}` : ''}`,
        );
        break;
      case 'rule_question':
        setTestResult(
          `✅ Consulta IA de reglamento${parsed.game ? ` (${parsed.game.name})` : parsed.gameHint ? ` (${parsed.gameHint})` : ''}: «${parsed.question}»`,
        );
        break;
      case 'open_timer':
        setTestResult('✅ Abrir pantalla del Temporizador');
        break;
      case 'rematch':
        setTestResult('✅ Iniciar revancha con los mismos jugadores');
        break;
      case 'create':
        setTestResult(`✅ Crear partida de ${parsed.game?.name ?? `«${parsed.gameText}»`}`);
        break;
      case 'undo':
        setTestResult('✅ Deshacer última anotación');
        break;
      case 'skip':
        setTestResult('✅ Siguiente jugador / Pasar turno');
        break;
      case 'finish':
        setTestResult('✅ Finalizar la partida actual');
        break;
      case 'summary':
        setTestResult('✅ Abrir panel de Resumen');
        break;
      case 'rules':
        setTestResult('✅ Abrir panel de Normas');
        break;
      default:
        setTestResult('⚠️ Frase no reconocida todavía (puedes crearla arriba)');
    }
  }

  const activeBuiltins = BUILTIN_VOICE_DOCS.filter((c) => !cfg.disabledBuiltins.includes(c.id));
  const disabledBuiltinsList = BUILTIN_VOICE_DOCS.filter((c) => cfg.disabledBuiltins.includes(c.id));

  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-[18px] border border-violet-500/30 bg-violet-500/10 p-4 text-sm text-violet-100">
        <Mic className="mt-0.5 size-4 shrink-0" />
        <p>
          Pulsa el botón morado del micrófono (abajo a la derecha) para hablar o escribir comandos. Aquí puedes{' '}
          <b>crear tus propias frases</b> sin tocar código, <b>desactivar o eliminar</b> las que no quieras usar y
          ajustar la voz de respuesta. Todo se guarda en <b>IndexedDB</b> (y se sincroniza con tu nube cifrada).
        </p>
      </div>

      {/* Ajustes de Audio y Respuesta de Voz Instantánea */}
      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-bold">Respuesta hablada (altavoz)</p>
            <p className="text-xs text-zinc-400">
              Usa voz local en español y pre-activa el canal multimedia para sonar al instante sin retardo.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={testAudioNow}>
            <Volume2 className="size-3.5" /> Probar voz
          </Button>
        </div>

        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface-2/40 px-3 py-2.5 text-sm">
          <span>Leer confirmaciones y puntuaciones en voz alta</span>
          <input
            type="checkbox"
            checked={cfg.ttsEnabled}
            onChange={(e) => void updateCfg({ ...cfg, ttsEnabled: e.target.checked })}
            className="size-4 accent-violet-500"
          />
        </label>

        <div className="flex items-center gap-3">
          <label htmlFor="tts-rate" className="text-xs text-zinc-400">
            Velocidad ({cfg.ttsRate.toFixed(2)}x)
          </label>
          <input
            id="tts-rate"
            type="range"
            min={0.85}
            max={1.35}
            step={0.05}
            value={cfg.ttsRate}
            onChange={(e) => void updateCfg({ ...cfg, ttsRate: Number(e.target.value) })}
            className="flex-1 accent-violet-500"
          />
        </div>
      </div>

      {/* Creador de nuevos comandos personalizados */}
      <form onSubmit={handleAddRule} className="card space-y-3 p-4">
        <div className="flex items-center gap-2">
          <Wand2 className="size-4 text-violet-400" />
          <p className="font-bold">Añadir nuevo comando personalizado</p>
        </div>

        <div>
          <label htmlFor="voice-action" className="label">
            1. ¿Qué acción debe ejecutar?
          </label>
          <select
            id="voice-action"
            value={action}
            onChange={(e) => setAction(e.target.value as CustomVoiceAction)}
            className="field text-sm"
          >
            {(Object.keys(CUSTOM_ACTION_META) as CustomVoiceAction[]).map((k) => (
              <option key={k} value={k}>
                {CUSTOM_ACTION_META[k].label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-zinc-500">{meta.hint}</p>
        </div>

        <div>
          <label htmlFor="voice-phrase" className="label">
            2. Frase o plantilla a decir
          </label>
          <input
            id="voice-phrase"
            className="field text-sm"
            placeholder={
              action === 'score_player'
                ? 'Ej: enchufa {puntos} a {jugador}'
                : action === 'score_multi'
                  ? 'Ej: castiga a {jugadores} con {puntos}'
                  : action === 'score_all'
                    ? 'Ej: ronda de {puntos} para toda la mesa'
                    : 'Ej: quien lleva el farolillo rojo'
            }
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-zinc-500">Insertar comodín:</span>
            {TOKENS.map((tok) => (
              <button
                key={tok}
                type="button"
                onClick={() => setPhrase((p) => `${p}${p.endsWith(' ') || !p ? '' : ' '}${tok} `)}
                className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 font-mono text-xs text-violet-200 hover:bg-violet-500/20"
              >
                {tok}
              </button>
            ))}
          </div>
        </div>

        {meta.needsPoints && !phraseHasPointsToken && (
          <div>
            <label htmlFor="voice-fixed-pts" className="label">
              Puntos fijos a aplicar (opcional si no usas {'{puntos}'} en la frase)
            </label>
            <input
              id="voice-fixed-pts"
              type="number"
              inputMode="numeric"
              placeholder="Ej: 10 o -5"
              className="field font-mono text-sm"
              value={fixedPoints}
              onChange={(e) => setFixedPoints(e.target.value)}
            />
          </div>
        )}

        <Button type="submit" className="w-full">
          <Plus className="size-4" /> Guardar comando de voz
        </Button>
      </form>

      {/* Lista de comandos personalizados del usuario */}
      {cfg.customRules.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-bold tracking-wider text-zinc-400 uppercase">
            Mis comandos personalizados ({cfg.customRules.length})
          </p>
          {cfg.customRules.map((r) => (
            <div
              key={r.id}
              className={cn(
                'card flex items-center gap-3 px-3.5 py-3',
                !r.enabled && 'opacity-55',
              )}
            >
              <div className="min-w-0 flex-1">
                <code className="block truncate font-mono text-xs text-cyan-300">«{r.phrase}»</code>
                <p className="mt-0.5 text-xs text-zinc-400">
                  {CUSTOM_ACTION_META[r.action]?.label}
                  {typeof r.fixedPoints === 'number' ? ` (${r.fixedPoints > 0 ? '+' : ''}${r.fixedPoints} pts)` : ''}
                </p>
              </div>
              <button
                type="button"
                aria-label={r.enabled ? 'Desactivar comando' : 'Activar comando'}
                onClick={() => void toggleCustomRule(r.id)}
                className="rounded-lg p-2 text-zinc-400 hover:bg-surface-2"
                title={r.enabled ? 'Activo (toca para pausar)' : 'Pausado (toca para activar)'}
              >
                {r.enabled ? <CheckCircle2 className="size-4 text-emerald-400" /> : <EyeOff className="size-4" />}
              </button>
              <button
                type="button"
                aria-label="Eliminar comando"
                onClick={() => void removeCustomRule(r.id, r.phrase)}
                className="rounded-lg p-2 text-rose-300 hover:bg-surface-2"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Simulador instantáneo para probar cualquier frase sin crear partida */}
      <div className="card space-y-2 p-4">
        <label htmlFor="voice-tester" className="label mb-0">
          Simulador rápido (comprueba cómo entiende la app cualquier frase)
        </label>
        <input
          id="voice-tester"
          className="field text-sm"
          placeholder="Escribe aquí una frase para probarla…"
          value={testPhrase}
          onChange={(e) => runDryParse(e.target.value)}
        />
        {testResult && <p className="text-xs text-zinc-300">{testResult}</p>}
      </div>

      {/* Comandos integrados de serie (con opción de ocultar/eliminar los que no quieras) */}
      <div className="space-y-2.5 pt-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold tracking-wider text-zinc-400 uppercase">
            Comandos incluidos ({activeBuiltins.length})
          </p>
          {disabledBuiltinsList.length > 0 && (
            <button
              type="button"
              onClick={() => setShowDisabled((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300"
            >
              {showDisabled ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
              {showDisabled
                ? 'Ver activos'
                : `Eliminados / desactivados (${disabledBuiltinsList.length})`}
            </button>
          )}
        </div>

        {(showDisabled ? disabledBuiltinsList : activeBuiltins).map((c) => {
          const isDis = cfg.disabledBuiltins.includes(c.id);
          return (
            <div key={c.id} className="card p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="font-bold">{c.title}</p>
                <button
                  type="button"
                  onClick={() => void toggleBuiltin(c.id, c.title)}
                  title={isDis ? 'Restaurar este comando' : 'Eliminar / desactivar este comando'}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium',
                    isDis
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                      : 'border-line text-zinc-400 hover:bg-surface-2 hover:text-rose-300',
                  )}
                >
                  {isDis ? (
                    <>
                      <RotateCcw className="size-3" /> Restaurar
                    </>
                  ) : (
                    <>
                      <Trash2 className="size-3" /> Quitar
                    </>
                  )}
                </button>
              </div>
              <code className="mt-2 block rounded-lg bg-black/30 px-2 py-1.5 font-mono text-xs text-cyan-300">
                {c.syntax}
              </code>
              <ul className="mt-2 space-y-1 text-sm text-zinc-300">
                {c.examples.map((e) => (
                  <li key={e}>🎙️ «{e}»</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
