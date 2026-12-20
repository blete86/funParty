/**
 * Navegación espacial con cruceta (D-Pad ↑ ↓ ← →, Enter/OK, Escape/Back) para TV y tablets con teclado,
 * más detección global del botón de Micrófono / Voz / Búsqueda del mando a distancia de la TV.
 */
import { useEffect } from 'react';

export const TV_VOICE_TRIGGER_EVENT = 'funparty:tv-voice-trigger';

const VOICE_REMOTE_KEYS = new Set([
  'AudioInput',
  'MicrophoneToggle',
  'VoiceDial',
  'SpeechInputToggle',
  'BrowserSearch',
  'Search',
  'LaunchAssistant',
  'F2', // Atajo universal rápido en mandos / teclados inalámbricos de TV
]);

const VOICE_KEYCODES = new Set([
  84,  // Android KEYCODE_SEARCH
  219, // Android KEYCODE_ASSIST
  231, // Android KEYCODE_VOICE_ASSIST
]);

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    const inp = el as HTMLInputElement;
    if (tag === 'INPUT' && ['button', 'checkbox', 'radio', 'submit'].includes(inp.type)) return false;
    return true;
  }
  return (el as HTMLElement).isContentEditable;
}

function getVisibleFocusables(): HTMLElement[] {
  const rootModal = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).pop();
  const scope: ParentNode = rootModal ?? document;

  const nodes = scope.querySelectorAll<HTMLElement>(
    'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [role="button"]:not([aria-disabled="true"]), [tabindex="0"]',
  );

  return Array.from(nodes).filter((el) => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 4 && rect.height > 4;
  });
}

function moveSpatialFocus(dir: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): boolean {
  const items = getVisibleFocusables();
  if (!items.length) return false;

  const active = document.activeElement as HTMLElement | null;
  if (!active || !items.includes(active)) {
    items[0].focus({ preventScroll: false });
    return true;
  }

  const r0 = active.getBoundingClientRect();
  const cx0 = r0.left + r0.width / 2;
  const cy0 = r0.top + r0.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const cand of items) {
    if (cand === active) continue;
    const r = cand.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dx = cx - cx0;
    const dy = cy - cy0;

    if (dir === 'ArrowRight' && dx <= 6) continue;
    if (dir === 'ArrowLeft' && dx >= -6) continue;
    if (dir === 'ArrowDown' && dy <= 6) continue;
    if (dir === 'ArrowUp' && dy >= -6) continue;

    const primary = dir === 'ArrowLeft' || dir === 'ArrowRight' ? Math.abs(dx) : Math.abs(dy);
    const cross = dir === 'ArrowLeft' || dir === 'ArrowRight' ? Math.abs(dy) : Math.abs(dx);
    // Penalizamos desviación transversal para que la cruceta salte de forma natural en rejillas
    const score = primary + cross * 2.35;
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  if (best) {
    best.focus({ preventScroll: false });
    best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    return true;
  }
  return false;
}

export function useTvRemoteNavigation() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // 1) Botón de micrófono / búsqueda por voz del mando a distancia de la TV
      if (VOICE_REMOTE_KEYS.has(e.key) || VOICE_REMOTE_KEYS.has(e.code) || VOICE_KEYCODES.has(e.keyCode)) {
        e.preventDefault();
        window.dispatchEvent(new Event(TV_VOICE_TRIGGER_EVENT));
        return;
      }

      // Atajo 'm' o 'v' cuando NO se está escribiendo en un campo de texto (ideal para mandos Bluetooth/TV)
      if (!isEditableElement(document.activeElement) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'm' || e.key === 'M') {
          e.preventDefault();
          window.dispatchEvent(new Event(TV_VOICE_TRIGGER_EVENT));
          return;
        }
      }

      // 2) Cruceta direccional (↑ ↓ ← →) cuando no estamos moviendo el cursor dentro de un input de texto
      if (
        (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        !isEditableElement(document.activeElement)
      ) {
        if (moveSpatialFocus(e.key)) {
          e.preventDefault();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
