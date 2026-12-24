import { ArrowLeft, Pause, Play, Plus, RotateCcw, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CloudSyncButton } from '../components/AppShell';
import { Dialog } from '../components/ui/Dialog';
import { haptic, playTimerBeep } from '../lib/sound';
import { unlockAudioOutput } from '../lib/speech';
import { cn } from '../lib/utils';

const PRESETS_SECONDS = [
  { label: '15 s', sec: 15 },
  { label: '30 s', sec: 30 },
  { label: '45 s', sec: 45 },
  { label: '1 min', sec: 60 },
  { label: '90 s', sec: 90 },
  { label: '2 min', sec: 120 },
  { label: '3 min', sec: 180 },
  { label: '5 min', sec: 300 },
];

function formatClock(ms: number): { main: string; tenths: string } {
  const clamped = Math.max(0, ms);
  const totalSec = Math.ceil(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const tenths = Math.floor((clamped % 1000) / 100);
  return {
    main: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    tenths: String(tenths),
  };
}

/**
 * Temporizador de mesa a pantalla completa (móvil vertical, horizontal, tablet y TV):
 * - Del segundo 15 al 11: amarillo/ámbar de aviso.
 * - Últimos 10 segundos (10s .. 1s): rojo intenso + parpadeo + sonido "tic" cada segundo (10, 9, 8, 7... 1) y alarma en 0.
 * - Cuadrícula de tiempos rápidos (15s, 30s, 45s, 1m, 90s, 2m, 3m, 5m) siempre visible en móvil vertical y horizontal.
 */
export default function TimerPage() {
  const navigate = useNavigate();
  const [durationSec, setDurationSec] = useState<number>(() => {
    const saved = Number(localStorage.getItem('funparty.timer.sec') || 60);
    return Number.isFinite(saved) && saved >= 5 ? saved : 60;
  });
  const [customMin, setCustomMin] = useState(() => String(Math.floor(durationSec / 60)));
  const [customSec, setCustomSec] = useState(() => String(durationSec % 60).padStart(2, '0'));
  const [remainingMs, setRemainingMs] = useState(durationSec * 1000);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [configOpen, setConfigOpen] = useState(false);

  const endTsRef = useRef<number>(0);
  const lastBeepSecRef = useRef<number | null>(null);

  function selectDuration(sec: number) {
    unlockAudioOutput();
    haptic(12);
    const clean = Math.max(5, Math.min(3600 * 2, Math.round(sec)));
    localStorage.setItem('funparty.timer.sec', String(clean));
    setDurationSec(clean);
    setRemainingMs(clean * 1000);
    setRunning(false);
    setFinished(false);
    lastBeepSecRef.current = null;
    setCustomMin(String(Math.floor(clean / 60)));
    setCustomSec(String(clean % 60).padStart(2, '0'));
  }

  function applyCustomInput(e: React.FormEvent) {
    e.preventDefault();
    const m = Math.max(0, Number(customMin) || 0);
    const s = Math.max(0, Number(customSec) || 0);
    selectDuration(Math.max(5, m * 60 + s));
    setConfigOpen(false);
  }

  function toggleRun() {
    unlockAudioOutput();
    haptic(18);
    if (finished || remainingMs <= 0) {
      const ms = durationSec * 1000;
      setRemainingMs(ms);
      setFinished(false);
      // Inicializar lastBeepSecRef al segundo inicial para que si empieza en <=10 suene a partir del primer cambio de segundo (9s, 8s...)
      lastBeepSecRef.current = Math.ceil(ms / 1000);
      endTsRef.current = performance.now() + ms;
      setRunning(true);
      return;
    }
    if (running) {
      setRunning(false);
    } else {
      lastBeepSecRef.current = Math.ceil(remainingMs / 1000);
      endTsRef.current = performance.now() + remainingMs;
      setRunning(true);
    }
  }

  function resetTimer() {
    haptic(14);
    setRunning(false);
    setFinished(false);
    lastBeepSecRef.current = null;
    setRemainingMs(durationSec * 1000);
  }

  function addExtraSeconds(extra: number) {
    unlockAudioOutput();
    haptic(14);
    setFinished(false);
    setRemainingMs((prev) => {
      const next = prev + extra * 1000;
      if (running) {
        endTsRef.current = performance.now() + next;
        lastBeepSecRef.current = Math.ceil(next / 1000);
      }
      return next;
    });
  }

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const left = Math.max(0, endTsRef.current - performance.now());
      setRemainingMs(left);

      const secCeil = Math.ceil(left / 1000);
      if (secCeil !== lastBeepSecRef.current) {
        lastBeepSecRef.current = secCeil;
        if (soundOn) {
          if (secCeil >= 1 && secCeil <= 10) {
            // Tic sonoro en cada segundo de los últimos 10 (10s, 9s, 8s, 7s, 6s, 5s, 4s, 3s, 2s, 1s)
            playTimerBeep('tic');
          } else if (secCeil === 0) {
            playTimerBeep('end');
          }
        }
      }

      if (left <= 0) {
        setRunning(false);
        setFinished(true);
      }
    }, 45);
    return () => clearInterval(id);
  }, [running, soundOn]);

  const totalMs = Math.max(1000, durationSec * 1000);
  const ratio = Math.min(1, Math.max(0, remainingMs / totalMs));
  const secLeft = Math.ceil(remainingMs / 1000);

  // Reglas exactas de color y parpadeo:
  // - Rojo + parpadeo en los últimos 10 segundos (<= 10 s) o al terminar
  // - Amarillo del segundo 15 al 10 (> 10 s y <= 15 s)
  const isRedZone = finished || secLeft <= 10;
  const isRedBlinking = finished || (running && secLeft <= 10);
  const isYellowZone = !isRedZone && secLeft <= 15;
  const { main, tenths } = formatClock(remainingMs);

  return (
    <div className="safe-bottom fixed inset-0 z-[55] flex h-dvh flex-col justify-between overflow-hidden bg-page px-3.5 pt-3.5 pb-4 sm:p-6">
      {/* Barra superior compacta */}
      <div className="relative z-10 flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => {
              setRunning(false);
              navigate(-1);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-bold text-zinc-100 hover:bg-surface-2"
          >
            <ArrowLeft className="size-4" /> <span className="hidden min-[390px]:inline">Volver</span>
          </button>
          <button
            type="button"
            onClick={resetTimer}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-bold text-zinc-100 hover:bg-surface-2"
          >
            <RotateCcw className="size-4" /> <span className="hidden sm:inline">Reiniciar</span>
          </button>
          <button
            type="button"
            onClick={toggleRun}
            className={cn(
              'inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-extrabold text-white shadow-md',
              running ? 'bg-amber-600 hover:bg-amber-500' : 'bg-violet-600 hover:bg-violet-500',
            )}
          >
            {running ? <Pause className="size-4 fill-current" /> : <Play className="size-4 fill-current" />}
            {running ? 'Pausa' : finished ? 'Repetir' : 'Play'}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <CloudSyncButton compact />
          <button
            type="button"
            onClick={() => addExtraSeconds(15)}
            className="inline-flex h-10 items-center gap-1 rounded-xl border border-line-strong bg-surface px-2.5 text-xs font-bold text-zinc-200 hover:bg-surface-2"
            title="Sumar 15 segundos"
          >
            <Plus className="size-3.5" /> 15s
          </button>
          <button
            type="button"
            onClick={() => setConfigOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-2.5 text-xs font-bold text-zinc-200 hover:bg-surface-2"
          >
            <SlidersHorizontal className="size-3.5 text-violet-400" /> <span className="hidden min-[380px]:inline">Tiempo</span>
          </button>
          <button
            type="button"
            onClick={() => setSoundOn((v) => !v)}
            aria-label={soundOn ? 'Silenciar avisos' : 'Activar avisos sonoros'}
            className="flex size-10 items-center justify-center rounded-xl border border-line-strong bg-surface text-zinc-200 hover:bg-surface-2"
          >
            {soundOn ? <Volume2 className="size-4 text-violet-400" /> : <VolumeX className="size-4 text-zinc-500" />}
          </button>
        </div>
      </div>

      {/* Reloj central gigante */}
      <div
        role="button"
        tabIndex={0}
        onClick={toggleRun}
        onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), toggleRun())}
        className={cn(
          'relative my-2.5 flex min-h-0 flex-1 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[26px] border-2 px-4 transition-colors duration-200 select-none',
          isRedZone
            ? 'border-rose-500 bg-rose-600/25 shadow-[0_0_95px_-8px_rgba(244,63,94,0.8)]'
            : isYellowZone
              ? 'border-amber-400 bg-amber-500/20 shadow-[0_0_80px_-12px_rgba(250,204,21,0.65)]'
              : 'border-violet-500/50 bg-surface shadow-[0_0_60px_-20px_var(--color-violet-500)]',
          isRedBlinking && 'animate-pulse',
        )}
      >
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-3 bg-black/30">
          <div
            className={cn(
              'h-full transition-all duration-100',
              isRedZone ? 'bg-rose-500' : isYellowZone ? 'bg-amber-400' : 'bg-violet-500',
            )}
            style={{ width: `${ratio * 100}%` }}
          />
        </div>

        <p
          className={cn(
            'text-center text-xs font-extrabold tracking-[0.22em] uppercase sm:text-sm',
            isRedZone ? 'text-rose-400' : isYellowZone ? 'text-amber-400' : 'text-violet-400',
          )}
        >
          {finished
            ? '¡Tiempo agotado!'
            : running
              ? isRedZone
                ? '¡Últimos segundos!'
                : isYellowZone
                  ? '¡Atención · Recta final!'
                  : 'En marcha · Toca para pausar'
              : 'Toca o pulsa OK para iniciar'}
        </p>

        <div className="mt-2 flex items-baseline justify-center font-mono leading-none font-black tracking-tight">
          <span
            className={cn(
              'text-[min(22vw,28vh)] sm:text-[min(20vw,34vh)]',
              isRedZone ? 'text-rose-500' : isYellowZone ? 'text-amber-400' : 'text-zinc-50',
            )}
          >
            {main}
          </span>
          {secLeft <= 10 && !finished && (
            <span className="ml-1 text-[min(7vw,9vh)] text-rose-400">.{tenths}</span>
          )}
        </div>
      </div>

      {/* Botonera inferior de duraciones rápidas (15s, 30s, 45s, 1m, 90s, 2m, 3m, 5m) SIEMPRE visible en móvil vertical y horizontal */}
      <div className="relative z-10 shrink-0 pr-20 sm:pr-24">
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
          {PRESETS_SECONDS.map((p) => (
            <button
              key={p.sec}
              type="button"
              onClick={() => selectDuration(p.sec)}
              className={cn(
                'h-10 rounded-xl border font-mono text-xs font-extrabold transition-all active:scale-95',
                durationSec === p.sec
                  ? 'border-violet-500 bg-violet-600 text-white shadow-sm'
                  : 'border-line-strong bg-surface text-zinc-200 hover:bg-surface-2',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <Dialog
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        title="Personalizar tiempo"
        description="Elige los minutos y segundos exactos para la cuenta atrás."
        className="max-w-sm"
      >
        <form onSubmit={applyCustomInput} className="space-y-3 pt-2">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="tm-min" className="label text-xs">
                Minutos
              </label>
              <input
                id="tm-min"
                type="number"
                min={0}
                max={120}
                inputMode="numeric"
                className="field font-mono"
                value={customMin}
                onChange={(e) => setCustomMin(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="tm-sec" className="label text-xs">
                Segundos
              </label>
              <input
                id="tm-sec"
                type="number"
                min={0}
                max={59}
                inputMode="numeric"
                className="field font-mono"
                value={customSec}
                onChange={(e) => setCustomSec(e.target.value)}
              />
            </div>
          </div>
          <button
            type="submit"
            className="flex h-11 w-full items-center justify-center rounded-2xl bg-violet-600 text-sm font-bold text-white hover:bg-violet-500"
          >
            Aplicar duración
          </button>
        </form>
      </Dialog>
    </div>
  );
}
