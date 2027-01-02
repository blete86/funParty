import { useEffect, useMemo, useState } from 'react';
import { logDiag } from '../lib/diagnostics';
import { getCleanWorkerBaseUrl } from '../lib/workerUrl';

export interface ImageAttempt {
  url: string;
  noReferrer: boolean;
  label: string;
}

export function buildResilientImageAttempts(src: string): ImageAttempt[] {
  const s = (src || '').trim();
  if (!s) return [];
  if (s.startsWith('data:') || s.startsWith('blob:') || !/^https?:\/\//i.test(s)) {
    return [{ url: s, noReferrer: false, label: 'local-data' }];
  }

  const enc = encodeURIComponent(s);
  const stripped = s.replace(/^https?:\/\//i, '');
  const hasQuery = s.includes('?');
  const worker = getCleanWorkerBaseUrl();

  const attempts: ImageAttempt[] = [
    { url: s, noReferrer: false, label: 'direct-standard' },
    { url: s, noReferrer: true, label: 'direct-no-referrer' },
  ];

  if (worker) {
    attempts.push({ url: `${worker}?url=${enc}`, noReferrer: true, label: 'cloudflare-worker' });
  }

  attempts.push(
    { url: `https://wsrv.nl/?url=${enc}&w=900`, noReferrer: true, label: 'wsrv-nl' },
    { url: `https://api.allorigins.win/raw?url=${enc}`, noReferrer: true, label: 'allorigins-raw' },
  );

  // WordPress Photon elimina query strings (?q=tbn:...), así que solo aplica a rutas estáticas sin '?'
  if (!hasQuery) {
    attempts.push({ url: `https://i0.wp.com/${stripped}`, noReferrer: true, label: 'wp-photon' });
  }

  return attempts;
}

export function ResilientGameImg({
  src,
  alt = '',
  className,
  style,
  loading = 'lazy',
  draggable,
  onLoadSuccess,
  onAllFailed,
}: {
  src: string;
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
  loading?: 'lazy' | 'eager';
  draggable?: boolean;
  onLoadSuccess?: () => void;
  onAllFailed?: () => void;
}) {
  const attempts = useMemo(() => buildResilientImageAttempts(src), [src]);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
  }, [src]);

  if (!attempts.length || idx >= attempts.length) return null;
  const active = attempts[idx];

  return (
    <img
      key={`${active.label}-${active.url.slice(0, 120)}`}
      src={active.url}
      alt={alt}
      loading={loading}
      draggable={draggable}
      referrerPolicy={active.noReferrer ? 'no-referrer' : undefined}
      style={style}
      className={className}
      onLoad={() => {
        if (idx > 1) {
          logDiag('info', 'img-render', 'proxy-recovered', `Imagen recuperada vía ${active.label}`, {
            originalUrl: src.slice(0, 220),
            mirrorUsed: active.label,
          });
        }
        onLoadSuccess?.();
      }}
      onError={() => {
        const nextIdx = idx + 1;
        if (nextIdx < attempts.length) {
          setIdx(nextIdx);
        } else {
          logDiag('warn', 'img-render', 'all-mirrors-failed', 'No se pudo renderizar la imagen', {
            originalUrl: src.startsWith('data:') ? `${src.slice(0, 48)}... (len=${src.length})` : src,
            triedCount: attempts.length,
          });
          onAllFailed?.();
        }
      }}
    />
  );
}
