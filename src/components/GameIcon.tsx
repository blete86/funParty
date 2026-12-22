import { useState } from 'react';
import type { Game } from '../lib/types';
import { alpha, cn, ensureVibrantGameColor } from '../lib/utils';
import { ResilientGameImg } from './ResilientGameImg';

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
  adaptive?: boolean;
  className?: string;
}) {
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState(false);
  const c = ensureVibrantGameColor(color ?? game?.color, game?.name);
  const e = emoji ?? game?.emoji ?? '🎴';
  const src = game?.image_url;

  if (adaptive) {
    if (src && !err) {
      return (
        <span className={cn('relative inline-flex shrink-0 items-center justify-center', className)}>
          {!ok && (
            <span
              className="flex h-34 w-26 items-center justify-center rounded-2xl border-2 text-5xl shadow-md"
              style={{ background: alpha(c, 0.18), borderColor: alpha(c, 0.5) }}
              aria-hidden
            >
              {e}
            </span>
          )}
          <ResilientGameImg
            src={src}
            alt={alt ?? game?.name ?? ''}
            onLoadSuccess={() => setOk(true)}
            onAllFailed={() => setErr(true)}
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
          'inline-flex h-34 w-26 shrink-0 items-center justify-center rounded-2xl border-2 text-5xl shadow-md',
          className,
        )}
        style={{ background: alpha(c, 0.18), borderColor: alpha(c, 0.5) }}
      >
        <span aria-hidden>{e}</span>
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
        <ResilientGameImg
          src={src}
          alt={alt ?? game?.name ?? ''}
          onLoadSuccess={() => setOk(true)}
          onAllFailed={() => setErr(true)}
          className={cn('h-full w-full object-cover transition-opacity', ok ? 'opacity-100' : 'opacity-0')}
        />
      )}
    </span>
  );
}
