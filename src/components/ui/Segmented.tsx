import { motion } from 'motion/react';
import { useId } from 'react';
import { useAppearance } from '../../lib/themes';
import { cn } from '../../lib/utils';

interface Option<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

/** Selector segmentado con píldora deslizante elástica en Prisma / Nova. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
}: {
  value: T;
  onChange: (v: T) => void;
  options: Option<T>[];
  className?: string;
  size?: 'sm' | 'md';
}) {
  const uid = useId();
  const { designSystem } = useAppearance();
  const isPrisma = designSystem === 'prisma';

  return (
    <div
      className={cn(
        'relative flex gap-1 border border-line bg-surface-2/70 p-1',
        isPrisma ? 'rounded-[18px]' : 'rounded-2xl',
        className,
      )}
      role="radiogroup"
    >
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cn(
              'relative z-10 flex-1 rounded-xl px-2 font-bold transition-colors',
              size === 'md' ? 'h-9 text-[13px]' : 'h-8 text-xs',
              active ? 'text-white' : 'text-zinc-400 hover:text-zinc-100',
              o.disabled && 'opacity-40',
            )}
          >
            {active && (
              <motion.span
                layoutId={`seg-pill-${uid}`}
                transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                className="pointer-events-none absolute inset-0 -z-10 rounded-xl shadow-md"
                style={{
                  background: isPrisma
                    ? 'linear-gradient(135deg, var(--color-violet-600), color-mix(in srgb, var(--color-violet-500) 65%, var(--color-secondary-500)))'
                    : 'var(--color-violet-600)',
                }}
              />
            )}
            <span className="relative z-10 truncate">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Pestañas desplazables sin solapamiento con indicador deslizante animado (spring). */
export function Tabs<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  className?: string;
}) {
  const uid = useId();
  const { designSystem } = useAppearance();
  const isPrisma = designSystem === 'prisma';

  return (
    <div
      className={cn(
        'no-scrollbar relative flex gap-1 overflow-x-auto p-1',
        isPrisma
          ? 'rounded-2xl border border-line bg-surface/80 backdrop-blur-md'
          : 'rounded-xl bg-surface-2/60',
        className,
      )}
      role="tablist"
    >
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'relative z-10 h-8.5 shrink-0 whitespace-nowrap rounded-xl px-3.5 text-sm font-bold transition-colors',
              active ? (isPrisma ? 'text-white' : 'text-zinc-100') : 'text-zinc-400 hover:text-zinc-200',
            )}
          >
            {active && (
              <motion.span
                layoutId={`tab-pill-${uid}`}
                transition={{ type: 'spring', stiffness: 450, damping: 33 }}
                className={cn(
                  'pointer-events-none absolute inset-0 -z-10 rounded-xl',
                  isPrisma ? 'shadow-md' : 'border border-line-strong bg-surface-3',
                )}
                style={
                  isPrisma
                    ? {
                        background:
                          'linear-gradient(135deg, var(--color-violet-600), color-mix(in srgb, var(--color-violet-500) 70%, var(--color-secondary-500)))',
                      }
                    : undefined
                }
              />
            )}
            <span className="relative z-10">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Interruptor elástico (Elastic Spring Switch) para opciones booleanas modernas. */
export function ElasticSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 transition-colors',
        checked ? 'border-violet-500 bg-violet-600' : 'border-line-strong bg-surface-3',
      )}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 560, damping: 26 }}
        className={cn(
          'block size-5.5 rounded-full bg-white shadow-md',
          checked ? 'ml-auto' : 'ml-0',
        )}
      />
    </button>
  );
}
