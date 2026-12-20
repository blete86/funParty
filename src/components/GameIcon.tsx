import { useState } from 'react';
import type { Game } from '../lib/types';
import { alpha, cn } from '../lib/utils';

export function GameIcon({
  game,
  emoji,
  color,
  alt,
  adaptive = false,
  className,
}: {
  game?: Pick<Game, 'image_url' | 'emoji' | 'color' | 'name'> | null;
  emoji?: string;
  color?: string;
  alt?: string;
  /** Si es true, se adapta a la proporción natural de la portada (vertical/cuadrada/horizontal) sin marco interior y respetando tamaño máximo. */
  adaptive?: boolean;
  className?: string;
}) {
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState(false);
  const c = color ?? game?.color ?? '#8B5CF6';
  const e = emoji ?? game?.emoji ?? '🎴';
  const src = game?.image_url;

  if (adaptive && src && !err) {
    return (
      <span className={cn('relative inline-flex shrink-0 items-center justify-center', className)}>
        {!ok && (
          <span
            className="flex size-28 items-center justify-center rounded-2xl border border-line-strong text-5xl"
            style={{ background: alpha(c, 0.18) }}
            aria-hidden
          >
            {e}
          </span>
        )}
        <img
          src={src}
          alt={alt ?? game?.name ?? ''}
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={() => setOk(true)}
          onError={() => setErr(true)}
          style={{ borderColor: alpha(c, 0.55) }}
          className={cn(
            'block h-auto max-h-40 w-auto max-w-[155px] rounded-2xl border-2 shadow-[0_10px_28px_-8px_rgba(0,0,0,0.55)] transition-opacity sm:max-h-44 sm:max-w-[180px]',
            ok ? 'opacity-100' : 'absolute opacity-0',
          )}
        />
      </span>
    );
  }

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line-strong text-2xl',
        className,
      )}
      style={{ background: alpha(c, 0.2), borderColor: src && ok && !err ? alpha(c, 0.5) : undefined }}
    >
      {(!src || !ok || err) && <span aria-hidden>{e}</span>}
      {src && !err && (
        <img
          src={src}
          alt={alt ?? game?.name ?? ''}
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={() => setOk(true)}
          onError={() => setErr(true)}
          className={cn('h-full w-full object-cover transition-opacity', ok ? 'opacity-100' : 'opacity-0')}
        />
      )}
    </span>
  );
}
