import { Bold, Highlighter, Italic, Strikethrough, Underline } from 'lucide-react';
import { Fragment, useRef, type ReactNode } from 'react';
import { cn } from '../../lib/utils';

/** Elimina marcas de formato ligero para búsquedas o lectura por voz (TTS). */
export function stripRichFormatting(input: string): string {
  if (!input) return '';
  return input
    .replace(/<\/?(?:b|strong|i|em|u|s|del|mark|code)>/gi, '')
    .replace(/==([^=\n]+)==/g, '$1')
    .replace(/~~([^~\n]+)~~/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1');
}

const INLINE_TOKEN_RE =
  /(<b>[\s\S]*?<\/b>|<strong>[\s\S]*?<\/strong>|<u>[\s\S]*?<\/u>|<i>[\s\S]*?<\/i>|<em>[\s\S]*?<\/em>|<s>[\s\S]*?<\/s>|<del>[\s\S]*?<\/del>|<mark>[\s\S]*?<\/mark>|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|==[^=\n]+==|\*[^*\n]+\*|`[^`\n]+`)/gi;

/**
 * Convierte de forma segura (sin dangerouslySetInnerHTML ni riesgo XSS) marcas de:
 * - Negrita: **texto** o <b>texto</b>
 * - Subrayado: __texto__ o <u>texto</u>
 * - Cursiva: *texto* o <i>texto</i>
 * - Tachado: ~~texto~~ o <s>texto</s>
 * - Resaltado: ==texto== o <mark>texto</mark>
 * - Código/Etiqueta: `texto`
 * Admite anidamiento (ej. **__negrita y subrayado__** o ***negrita y cursiva***).
 */
export function parseFormattedInline(text: string, depth = 0): ReactNode {
  if (!text || depth > 5) return text;

  // Caso especial frecuente: ***negrita + cursiva***
  const tripleReplaced = text.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<b><i>$1</i></b>');

  const parts = tripleReplaced.split(INLINE_TOKEN_RE);
  if (parts.length === 1) return text;

  return parts.map((part, idx) => {
    if (!part) return null;
    const lower = part.toLowerCase();

    if ((lower.startsWith('<b>') && lower.endsWith('</b>')) || (lower.startsWith('<strong>') && lower.endsWith('</strong>'))) {
      const inner = part.replace(/^<(?:b|strong)>/i, '').replace(/<\/(?:b|strong)>$/i, '');
      return (
        <strong key={idx} className="font-extrabold text-zinc-50">
          {parseFormattedInline(inner, depth + 1)}
        </strong>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-extrabold text-zinc-50">
          {parseFormattedInline(part.slice(2, -2), depth + 1)}
        </strong>
      );
    }

    if (lower.startsWith('<u>') && lower.endsWith('</u>')) {
      const inner = part.slice(3, -4);
      return (
        <u key={idx} className="underline decoration-current decoration-2 underline-offset-2">
          {parseFormattedInline(inner, depth + 1)}
        </u>
      );
    }
    if (part.startsWith('__') && part.endsWith('__') && part.length > 4) {
      return (
        <u key={idx} className="underline decoration-current decoration-2 underline-offset-2">
          {parseFormattedInline(part.slice(2, -2), depth + 1)}
        </u>
      );
    }

    if ((lower.startsWith('<i>') && lower.endsWith('</i>')) || (lower.startsWith('<em>') && lower.endsWith('</em>'))) {
      const inner = part.replace(/^<(?:i|em)>/i, '').replace(/<\/(?:i|em)>$/i, '');
      return (
        <em key={idx} className="italic">
          {parseFormattedInline(inner, depth + 1)}
        </em>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {parseFormattedInline(part.slice(1, -1), depth + 1)}
        </em>
      );
    }

    if ((lower.startsWith('<s>') && lower.endsWith('</s>')) || (lower.startsWith('<del>') && lower.endsWith('</del>'))) {
      const inner = part.replace(/^<(?:s|del)>/i, '').replace(/<\/(?:s|del)>$/i, '');
      return (
        <s key={idx} className="line-through opacity-80">
          {parseFormattedInline(inner, depth + 1)}
        </s>
      );
    }
    if (part.startsWith('~~') && part.endsWith('~~') && part.length > 4) {
      return (
        <s key={idx} className="line-through opacity-80">
          {parseFormattedInline(part.slice(2, -2), depth + 1)}
        </s>
      );
    }

    if (lower.startsWith('<mark>') && lower.endsWith('</mark>')) {
      const inner = part.slice(6, -7);
      return (
        <mark key={idx} className="rounded bg-amber-400/25 px-1 py-0.5 text-amber-100">
          {parseFormattedInline(inner, depth + 1)}
        </mark>
      );
    }
    if (part.startsWith('==') && part.endsWith('==') && part.length > 4) {
      return (
        <mark key={idx} className="rounded bg-amber-400/25 px-1 py-0.5 text-amber-100">
          {parseFormattedInline(part.slice(2, -2), depth + 1)}
        </mark>
      );
    }

    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[0.9em] font-bold text-violet-200">
          {part.slice(1, -1)}
        </code>
      );
    }

    return <Fragment key={idx}>{part}</Fragment>;
  });
}

export function FormattedText({ text, className }: { text: string; className?: string }) {
  if (!text) return null;
  const lines = text.split('\n');
  return (
    <span className={className}>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {parseFormattedInline(line)}
        </Fragment>
      ))}
    </span>
  );
}

type FormatMarker = '**' | '*' | '__' | '~~' | '==';

function toggleWrapSelection(
  el: HTMLTextAreaElement | HTMLInputElement,
  value: string,
  marker: FormatMarker,
  onChange: (next: string) => void,
) {
  const start = el.selectionStart ?? value.length;
  const end = el.selectionEnd ?? value.length;
  const mLen = marker.length;
  const selected = value.slice(start, end);

  // 1) Si el texto seleccionado ya incluye los marcadores por fuera (ej. justo entre ** y **) -> quitarlos
  const before = value.slice(Math.max(0, start - mLen), start);
  const after = value.slice(end, end + mLen);
  if (
    before === marker &&
    after === marker &&
    !(marker === '*' && value.slice(Math.max(0, start - 2), start) === '**')
  ) {
    const next = value.slice(0, start - mLen) + selected + value.slice(end + mLen);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start - mLen, end - mLen);
    });
    return;
  }

  // 2) Si el propio rango seleccionado empieza y termina por el marcador -> desenvolverlo
  if (
    selected.length >= mLen * 2 &&
    selected.startsWith(marker) &&
    selected.endsWith(marker) &&
    !(marker === '*' && selected.startsWith('**'))
  ) {
    const unwrapped = selected.slice(mLen, selected.length - mLen);
    const next = value.slice(0, start) + unwrapped + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start, start + unwrapped.length);
    });
    return;
  }

  // 3) Envolver la selección actual (o insertar marcador vacío dejando el cursor en medio)
  const next = value.slice(0, start) + marker + selected + marker + value.slice(end);
  onChange(next);
  requestAnimationFrame(() => {
    el.focus();
    if (selected.length > 0) {
      el.setSelectionRange(start + mLen, end + mLen);
    } else {
      el.setSelectionRange(start + mLen, start + mLen);
    }
  });
}

/**
 * Campo de escritura enriquecida (multilínea o 1 línea) con barra compacta de formato:
 * Negrita (** · Ctrl+B), Cursiva (* · Ctrl+I), Subrayado (__ · Ctrl+U), Tachado (~~) y Resaltado (==).
 */
export function RichTextField({
  label,
  labelClassName,
  value,
  onChange,
  rows = 3,
  multiline = true,
  placeholder,
  maxLength,
  required,
  fieldClassName,
}: {
  label?: ReactNode;
  labelClassName?: string;
  value: string;
  onChange: (next: string) => void;
  rows?: number;
  multiline?: boolean;
  placeholder?: string;
  maxLength?: number;
  required?: boolean;
  fieldClassName?: string;
}) {
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);

  function apply(marker: FormatMarker) {
    if (!ref.current) return;
    toggleWrapSelection(ref.current, value, marker, onChange);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'b') {
      e.preventDefault();
      apply('**');
    } else if (k === 'i') {
      e.preventDefault();
      apply('*');
    } else if (k === 'u') {
      e.preventDefault();
      apply('__');
    }
  }

  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        {label ? <label className={cn('label mb-0', labelClassName)}>{label}</label> : <span />}

        <div
          className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-surface-2/85 p-0.5"
          role="toolbar"
          aria-label="Formato de texto"
        >
          <button
            type="button"
            tabIndex={-1}
            title="Negrita (Ctrl+B)"
            aria-label="Negrita"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => apply('**')}
            className="flex size-6 items-center justify-center rounded-md text-zinc-300 transition-colors hover:bg-surface-3 hover:text-white"
          >
            <Bold className="size-3.5 stroke-[2.6]" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            title="Cursiva (Ctrl+I)"
            aria-label="Cursiva"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => apply('*')}
            className="flex size-6 items-center justify-center rounded-md text-zinc-300 transition-colors hover:bg-surface-3 hover:text-white"
          >
            <Italic className="size-3.5" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            title="Subrayado (Ctrl+U)"
            aria-label="Subrayado"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => apply('__')}
            className="flex size-6 items-center justify-center rounded-md text-zinc-300 transition-colors hover:bg-surface-3 hover:text-white"
          >
            <Underline className="size-3.5" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            title="Tachado"
            aria-label="Tachado"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => apply('~~')}
            className="flex size-6 items-center justify-center rounded-md text-zinc-300 transition-colors hover:bg-surface-3 hover:text-white"
          >
            <Strikethrough className="size-3.5" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            title="Resaltar texto"
            aria-label="Resaltar"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => apply('==')}
            className="flex size-6 items-center justify-center rounded-md text-amber-300/90 transition-colors hover:bg-surface-3 hover:text-amber-200"
          >
            <Highlighter className="size-3.5" />
          </button>
        </div>
      </div>

      {multiline ? (
        <textarea
          ref={ref}
          rows={rows}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          maxLength={maxLength}
          required={required}
          className={cn('textarea', fieldClassName)}
        />
      ) : (
        <input
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          maxLength={maxLength}
          required={required}
          className={cn('field', fieldClassName)}
        />
      )}
    </div>
  );
}
