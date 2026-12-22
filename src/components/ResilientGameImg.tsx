import { useEffect, useMemo, useState } from 'react';
import { logDiag } from '../lib/diagnostics';
import { getCleanWorkerBaseUrl } from '../lib/workerUrl';

export function buildResilientImageChain(src: string): string[] {
  const s = (src || '').trim();
  if (!s) return [];
  if (s.startsWith('data:') || s.startsWith('blob:') || !/^https?:\/\//i.test(s)) return [s];

  const enc = encodeURIComponent(s);
  const stripped = s.replace(/^https?:\/\//i, '');
  const worker = getCleanWorkerBaseUrl();

  const chain: string[] = [
    s,
    `https://wsrv.nl/?url=${enc}&w=900&output=webp`,
    `https://i0.wp.com/${stripped}`,
  ];
  if (worker) {
    chain.push(`${worker}?url=${enc}`);
  }
  return Array.from(new Set(chain));
}

export function ResilientGameImg({
  src,
  alt = '',
  className,
  style,
  loading = 'lazy',
  onLoadSuccess,
  onAllFailed,
}: {
  src: string;
  alt?: string;
  className?: string;
  style?: React.CSSProperties;
  loading?: 'lazy' | 'eager';
  onLoadSuccess?: () => void;
  onAllFailed?: () => void;
}) {
  const chain = useMemo(() => buildResilientImageChain(src), [src]);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    setIdx(0);
  }, [src]);

  if (!chain.length || idx >= chain.length) return null;
  const activeSrc = chain[idx];

  return (
    <img
      src={activeSrc}
      alt={alt}
      loading={loading}
      referrerPolicy="no-referrer"
      style={style}
      className={className}
      onLoad={() => {
        if (idx > 0) {
          logDiag('info', 'img-render', 'proxy-recovered', `Imagen recuperada vía espejo #${idx + 1}`, {
            originalUrl: src,
            mirrorUsed: activeSrc,
          });
        }
        onLoadSuccess?.();
      }}
      onError={() => {
        const nextIdx = idx + 1;
        if (nextIdx < chain.length) {
          setIdx(nextIdx);
        } else {
          logDiag('warn', 'img-render', 'all-mirrors-failed', 'No se pudo renderizar la imagen en ningún espejo', {
            originalUrl: src,
            triedCount: chain.length,
          });
          onAllFailed?.();
        }
      }}
    />
  );
}
