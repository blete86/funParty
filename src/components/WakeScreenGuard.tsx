import { Moon, Sun } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDisplayPrefs } from '../lib/displayPrefs';
import { cn } from '../lib/utils';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
  released?: boolean;
}

export function WakeScreenToggle({ matchActive }: { matchActive: boolean }) {
  const prefs = useDisplayPrefs();
  const [enabled, setEnabled] = useState(() => prefs.wakeLockDefault);
  const [dimmed, setDimmed] = useState(false);
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    if (!enabled || !matchActive || prefs.oledDimSeconds <= 0) return;
    idleTimerRef.current = setTimeout(() => {
      setDimmed(true);
    }, prefs.oledDimSeconds * 1000);
  }, [enabled, matchActive, prefs.oledDimSeconds]);

  useEffect(() => {
    if (enabled && matchActive) {
      void acquireWakeLock();
      resetIdleTimer();
    } else {
      setDimmed(false);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      void releaseWakeLock();
    }
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      void releaseWakeLock();
    };
  }, [enabled, matchActive, acquireWakeLock, releaseWakeLock, resetIdleTimer]);

  useEffect(() => {
    if (!enabled || !matchActive) return;
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void acquireWakeLock();
        resetIdleTimer();
      }
    };
    const onActivity = () => {
      if (!dimmed) resetIdleTimer();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
    };
  }, [enabled, matchActive, dimmed, acquireWakeLock, resetIdleTimer]);

  if (!matchActive) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setEnabled((v) => !v)}
        aria-pressed={enabled}
        title={
          enabled
            ? `Pantalla activa encendida${prefs.oledDimSeconds > 0 ? ` (ahorro negro a los ${prefs.oledDimSeconds}s)` : ''}`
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
        createPortal(
          <div
            role="button"
            tabIndex={0}
            aria-label="Toca la pantalla para volver a ver la partida"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDimmed(false);
              resetIdleTimer();
            }}
            onKeyDown={(e) => {
              e.preventDefault();
              setDimmed(false);
              resetIdleTimer();
            }}
            className="fixed inset-0 z-[120] flex cursor-pointer items-center justify-center bg-black select-none"
          >
            <p className="text-xs font-medium tracking-widest text-zinc-800 uppercase">
              Toca para ver la partida
            </p>
          </div>,
          document.body,
        )}
    </>
  );
}
