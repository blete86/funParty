import { motion } from 'motion/react';
import { useRef, useState } from 'react';
import { cn } from '../../lib/utils';

export function MagneticButton({
  children,
  className,
  onClick,
  title,
  ariaLabel,
  strength = 0.24,
}: {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  title?: string;
  ariaLabel?: string;
  strength?: number;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  function handleMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (e.pointerType === 'touch' || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    setOffset({ x: dx * strength, y: dy * strength });
  }

  return (
    <motion.button
      ref={ref}
      type="button"
      title={title}
      aria-label={ariaLabel}
      onClick={onClick}
      onPointerMove={handleMove}
      onPointerLeave={() => setOffset({ x: 0, y: 0 })}
      animate={{ x: offset.x, y: offset.y }}
      whileTap={{ scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 360, damping: 22, mass: 0.5 }}
      className={cn(className)}
    >
      {children}
    </motion.button>
  );
}
