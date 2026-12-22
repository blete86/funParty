import { Moon, Sun } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useDisplayPrefs } from '../lib/displayPrefs';
import { cn } from '../lib/utils';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
  released?: boolean;
}

/**
 * Protección de pantalla encendida + Ahorro negro OLED:
 * - Solo existe y actúa cuando se está jugando una partida activa (`matchActive === true` en ruta `/partida/...`).
 * - Si `suspendDim` es true (p. ej. mientras consultas Cartas especiales, Normas o PDF), pausa el apagado a negro
 *   para que nunca oscurezca la pantalla mientras lees.
 */
export function WakeScreenToggle({
  matchActive,
  suspendDim = false,
}: {
  matchActive: boolean;
  suspendDim?: boolean;
}) {
  const prefs = useDisplayPrefs();
  const location = useLocation();
  const isPlayingActiveMatch = matchActive && location.pathname.startsWith('/partida/');

  const [enabled, setEnabled] = useState(() => prefs.wakeLockDefault);
  const [dimmed, setDimmed] = useState(false);

  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const dimmedRef = useRef<boolean>(false);
  const suspendDimRef = useRef<boolean>(suspendDim);

  useEffect(() => {
    dimmedRef.current = dimmed;
  }, [dimmed]);

  useEffect(() => {
    suspendDimRef.current = suspendDim;
    lastActivityRef.current = Date.now();
    if (suspendDim) {
      setDimmed(false);
    }
  }, [suspendDim]);

  const acquireWakeLock = useCallback(async () => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (!nav.wakeLock) return;
      if (sentinelRef.current && !sentinelRef.current.released) return;
      sentinelRef.current = await nav.wakeLock.request('screen');
    } catch {
      // ignore
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    try {
      await sentinelRef.current?.release();
    } catch {
      // ignore
    }
    sentinelRef.current = null;
  }, []);

  useEffect(() => {
    if (enabled && isPlayingActiveMatch) {
      lastActivityRef.current = Date.now();
      void acquireWakeLock();
    } else {
      setDimmed(false);
      void releaseWakeLock();
    }
    return () => {
      setDimmed(false);
      void releaseWakeLock();
    };
  }, [enabled, isPlayingActiveMatch, acquireWakeLock, releaseWakeLock]);

  useEffect(() => {
    if (!enabled || !isPlayingActiveMatch) {
      setDimmed(false);
      return;
    }

    lastActivityRef.current = Date.now();

    const markActive = () => {
      if (!dimmedRef.current) {
        lastActivityRef.current = Date.now();
      }
    };

    const onVis = () => {
      if (document.visibilityState === 'visible') {
        lastActivityRef.current = Date.now();
        setDimmed(false);
        void acquireWakeLock();
      }
    };

    const events: (keyof WindowEventMap)[] = [
      'pointerdown',
      'pointermove',
      'pointerup',
      'touchstart',
      'touchmove',
      'touchend',
      'wheel',
      'scroll',
      'click',
      'keydown',
    ];

    for (const ev of events) {
      window.addEventListener(ev, markActive, { capture: true, passive: true });
    }
    document.addEventListener('visibilitychange', onVis);

    const checkInterval = setInterval(() => {
      if (suspendDimRef.current) {
        lastActivityRef.current = Date.now();
        if (dimmedRef.current) setDimmed(false);
        return;
      }
      if (prefs.oledDimSeconds <= 0 || dimmedRef.current) return;
      const idleMs = Date.now() - lastActivityRef.current;
      if (idleMs >= prefs.oledDimSeconds * 1000) {
        setDimmed(true);
      }
    }, 1000);

    return () => {
      clearInterval(checkInterval);
      for (const ev of events) {
        window.removeEventListener(ev, markActive, { capture: true });
      }
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled, isPlayingActiveMatch, prefs.oledDimSeconds, acquireWakeLock]);

  if (!isPlayingActiveMatch) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          lastActivityRef.current = Date.now();
          setEnabled((v) => !v);
        }}
        aria-pressed={enabled}
        title={
          enabled
            ? `Pantalla activa durante la partida${prefs.oledDimSeconds > 0 ? ` (pantalla negra tras ${prefs.oledDimSeconds}s sin tocar)` : ''}`
            : 'Activar pantalla siempre encendida durante la partida'
        }
        className={cn(
          'flex size-9 items-center justify-center rounded-xl border transition-colors',
          enabled
            ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
            : 'border-line-strong bg-surface/70 text-zinc-400 hover:bg-surface-2',
        )}
      >
        {enabled ? <Sun className="size-4" /> : <Moon className="size-4" />}
      </button>

      {dimmed &&
        !suspendDim &&
        createPortal(
          <div
            role="button"
            tabIndex={0}
            aria-label="Toca la pantalla para volver a ver la partida"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              lastActivityRef.current = Date.now();
              setDimmed(false);
            }}
            onTouchStart={(e) => {
              e.preventDefault();
              e.stopPropagation();
              lastActivityRef.current = Date.now();
              setDimmed(false);
            }}
            onKeyDown={(e) => {
              e.preventDefault();
              lastActivityRef.current = Date.now();
              setDimmed(false);
            }}
            className="fixed inset-0 z-[120] flex cursor-pointer items-center justify-center bg-black select-none"
          >
            <p className="text-xs font-medium tracking-widest text-zinc-800 uppercase">
              Toca para volver a la partida
            </p>
          </div>,
          document.body,
        )}
    </>
  );
}
