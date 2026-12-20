import { Maximize2, Minimize2, Pause, Play, Plus, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PageHeader } from '../components/AppShell';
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

export default function TimerPage() {
  const [durationSec, setDurationSec] = useState<number>(() => {
    const saved = Number(localStorage.getItem('funparty.timer.sec') || 60);
    return Number.isFinite(saved) && saved >= 5 ? saved : 60;
  });
  const [customMin, setCustomMin] = useState('1');
  const [customSec, setCustomSec] = useState('00');
  const [remainingMs, setRemainingMs] = useState(durationSec * 1000);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [expanded, setExpanded] = useState(false);

  const endTsRef = useRef<number>(0);
  const lastBeepSecRef = useRef<number | null>(null);

  function selectDuration(sec: number) {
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
    const total = Math.max(5, m * 60 + s);
    selectDuration(total);
  }

  function toggleRun() {
    unlockAudioOutput();
    haptic(18);
    if (finished || remainingMs <= 0) {
      const ms = durationSec * 1000;
      setRemainingMs(ms);
      setFinished(false);
      lastBeepSecRef.current = null;
      endTsRef.current = performance.now() + ms;
      setRunning(true);
      setExpanded(true);
      return;
    }
    if (running) {
      setRunning(false);
    } else {
      endTsRef.current = performance.now() + remainingMs;
      setRunning(true);
      setExpanded(true);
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
      if (running) endTsRef.current = performance.now() + next;
      return next;
    });
  }

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const left = Math.max(0, endTsRef.current - performance.now());
      setRemainingMs(left);

      const secCeil = Math.ceil(left / 1000);
      if (soundOn && secCeil !== lastBeepSecRef.current) {
        if (secCeil === 10 && durationSec >= 20) {
          lastBeepSecRef.current = secCeil;
          playTimerBeep('warn');
        } else if (secCeil >= 1 && secCeil <= 5) {
          lastBeepSecRef.current = secCeil;
          playTimerBeep('urgent');
        } else if (secCeil === 0) {
          lastBeepSecRef.current = 0;
          playTimerBeep('end');
        }
      }

      if (left <= 0) {
        setRunning(false);
        setFinished(true);
      }
    }, 60);
    return () => clearInterval(id);
  }, [running, soundOn, durationSec]);

  const totalMs = Math.max(1000, durationSec * 1000);
  const ratio = Math.min(1, Math.max(0, remainingMs / totalMs));
  const secLeft = Math.ceil(remainingMs / 1000);

  const isCritical = finished || (secLeft <= 10 && ratio <= 0.35) || secLeft <= 5;
  const isUrgentBlink = finished || (running && secLeft <= 5);
  const isWarning = !isCritical && (ratio <= 0.35 || secLeft <= 15);

  const { main, tenths } = formatClock(remainingMs);

  return (
    <div className={cn(expanded && 'fixed inset-0 z-[75] flex flex-col justify-between overflow-y-auto bg-[#090A10] p-5')}>
      {!expanded && (
        <PageHeader
          eyebrow="Utilidad de mesa"
          title="Temporizador"
          subtitle="Cuenta atrás gigante con avisos sonoros para cualquier juego de mesa."
          action={
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setSoundOn((v) => !v)}
                aria-label={soundOn ? 'Silenciar avisos' : 'Activar avisos sonoros'}
                className="flex size-10 items-center justify-center rounded-xl border border-line-strong bg-surface text-zinc-200 hover:bg-surface-2"
              >
                {soundOn ? <Volume2 className="size-4 text-violet-300" /> : <VolumeX className="size-4 text-zinc-500" />}
              </button>
              <button
                type="button"
                onClick={() => setExpanded(true)}
                aria-label="Pantalla completa"
                className="flex size-10 items-center justify-center rounded-xl border border-line-strong bg-surface text-zinc-200 hover:bg-surface-2"
              >
                <Maximize2 className="size-4" />
              </button>
            </div>
          }
        />
      )}

      {expanded && (
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={resetTimer}
            className="flex h-9 items-center gap-1.5 rounded-xl border border-line-strong bg-surface/90 px-3 text-xs font-bold text-zinc-200"
          >
            <RotateCcw className="size-3.5" /> Reiniciar
          </button>
          <button
            type="button"
            onClick={toggleRun}
            className="flex h-9 items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 text-xs font-bold text-white"
          >
            {running ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            {running ? 'Pausa' : 'Play'}
          </button>
          <button
            type="button"
            onClick={() => {
              setRunning(false);
              setExpanded(false);
            }}
            className="flex h-9 items-center gap-1.5 rounded-xl border border-line-strong bg-surface/90 px-3 text-xs font-bold text-zinc-200"
          >
            <Minimize2 className="size-3.5" /> Volver
          </button>
        </div>
      )}

      <div
        role="button"
        tabIndex={0}
        onClick={toggleRun}
        onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), toggleRun())}
        className={cn(
          'relative my-2 flex flex-1 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[28px] border-2 px-4 py-10 transition-all select-none sm:py-14',
          isCritical
            ? 'border-rose-500 bg-rose-950/55 shadow-[0_0_90px_-10px_rgba(244,63,94,0.65)]'
            : isWarning
              ? 'border-amber-500/80 bg-amber-950/35 shadow-[0_0_70px_-15px_rgba(245,158,11,0.45)]'
              : 'border-violet-500/45 bg-surface shadow-[0_0_60px_-20px_rgba(139,92,246,0.4)]',
          isUrgentBlink && 'animate-pulse',
        )}
      >
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2.5 bg-black/40">
          <div
            className={cn(
              'h-full transition-all duration-100',
              isCritical ? 'bg-rose-500' : isWarning ? 'bg-amber-400' : 'bg-violet-500',
            )}
            style={{ width: `${ratio * 100}%` }}
          />
        </div>

        <p
          className={cn(
            'text-xs font-extrabold tracking-[0.25em] uppercase',
            finished ? 'text-rose-300' : isCritical ? 'text-rose-300' : isWarning ? 'text-amber-300' : 'text-violet-300',
          )}
        >
          {finished ? '¡Tiempo agotado!' : running ? 'En marcha · Toca para pausar' : 'Listo · Toca para iniciar'}
        </p>

        <div className="mt-2 flex items-baseline justify-center font-mono leading-none font-black tracking-tight">
          <span
            className={cn(
              expanded ? 'text-[20vw] sm:text-[130px]' : 'text-7xl sm:text-8xl',
              isCritical ? 'text-rose-200' : isWarning ? 'text-amber-200' : 'text-white',
            )}
          >
            {main}
          </span>
          {secLeft <= 10 && !finished && (
            <span className="ml-1 text-3xl text-rose-300 sm:text-4xl">.{tenths}</span>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={resetTimer}
          className="flex h-13 items-center justify-center gap-2 rounded-2xl border border-line-strong bg-surface text-sm font-bold text-zinc-200 hover:bg-surface-2"
        >
          <RotateCcw className="size-4" /> Reiniciar
        </button>
        <button
          type="button"
          onClick={toggleRun}
          className={cn(
            'flex h-13 items-center justify-center gap-2 rounded-2xl text-base font-extrabold text-white transition-colors',
            running ? 'bg-amber-600 hover:bg-amber-500' : 'bg-violet-600 hover:bg-violet-500',
          )}
        >
          {running ? <Pause className="size-5 fill-current" /> : <Play className="size-5 fill-current" />}
          {running ? 'Pausar' : finished ? 'Repetir' : 'Iniciar'}
        </button>
        <button
          type="button"
          onClick={() => addExtraSeconds(15)}
          className="flex h-13 items-center justify-center gap-1.5 rounded-2xl border border-line-strong bg-surface text-sm font-bold text-zinc-200 hover:bg-surface-2"
        >
          <Plus className="size-4" /> 15 s
        </button>
      </div>

      <div className="card mt-4 space-y-3 p-4">
        <p className="text-xs font-bold tracking-wider text-zinc-400 uppercase">Duración rápida</p>
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
          {PRESETS_SECONDS.map((p) => (
            <button
              key={p.sec}
              type="button"
              onClick={() => selectDuration(p.sec)}
              className={cn(
                'h-9 rounded-xl border font-mono text-xs font-bold transition-colors',
                durationSec === p.sec
                  ? 'border-violet-500 bg-violet-600 text-white'
                  : 'border-line bg-surface-2/60 text-zinc-300 hover:bg-surface-2',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>

        <form onSubmit={applyCustomInput} className="flex flex-wrap items-end gap-2 pt-1">
          <div className="w-24">
            <label htmlFor="tm-min" className="label text-[11px]">
              Minutos
            </label>
            <input
              id="tm-min"
              type="number"
              min={0}
              max={120}
              inputMode="numeric"
              className="field h-10 font-mono text-sm"
              value={customMin}
              onChange={(e) => setCustomMin(e.target.value)}
            />
          </div>
          <div className="w-24">
            <label htmlFor="tm-sec" className="label text-[11px]">
              Segundos
            </label>
            <input
              id="tm-sec"
              type="number"
              min={0}
              max={59}
              inputMode="numeric"
              className="field h-10 font-mono text-sm"
              value={customSec}
              onChange={(e) => setCustomSec(e.target.value)}
            />
          </div>
          <button
            type="submit"
            className="h-10 flex-1 rounded-xl border border-violet-500/40 bg-violet-500/15 px-4 text-xs font-bold text-violet-200 hover:bg-violet-500/25"
          >
            Aplicar tiempo personalizado
          </button>
        </form>
      </div>
    </div>
  );
}
