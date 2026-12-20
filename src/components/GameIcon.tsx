import { useState } from 'react';
import type { Game } from '../lib/types';
import { alpha, cn } from '../lib/utils';

export function GameIcon({
  game,
  emoji,
  color,
  alt,
  className,
}: {
  game?: Pick<Game, 'image_url' | 'emoji' | 'color' | 'name'> | null;
  emoji?: string;
  color?: string;
  alt?: string;
  className?: string;
}) {
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState(false);
  const c = color ?? game?.color ?? '#8B5CF6';
  const e = emoji ?? game?.emoji ?? '🎴';
  const src = game?.image_url;

  return (
    <span
      className={cn('relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl text-2xl', className)}
      style={{ background: alpha(c, 0.22) }}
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
          className={cn('absolute inset-0 h-full w-full object-contain p-0.5 transition-opacity', ok ? 'opacity-100' : 'opacity-0')}
        />
      )}
    </span>
  );
}
