'use client';

import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

/**
 * HUDReticle — rotating concentric ring / reticle decoration.
 * Purely visual; sits behind dials and the 3D orb as ambient HUD chrome.
 */
export function HUDReticle({
  size = 220,
  speed = 18,
  reverse = false,
  className,
  tone = 'hud',
}: {
  size?: number;
  speed?: number;
  reverse?: boolean;
  className?: string;
  tone?: 'hud' | 'amber';
}) {
  const stroke =
    tone === 'amber' ? 'stroke-[var(--hud-amber)]' : 'stroke-[var(--hud)]';
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={cn('opacity-60', className)}
      animate={{ rotate: reverse ? -360 : 360 }}
      transition={{ duration: speed, repeat: Infinity, ease: 'linear' }}
    >
      <circle
        cx="50"
        cy="50"
        r="48"
        fill="none"
        strokeWidth="0.5"
        className={stroke}
        strokeDasharray="2 4"
      />
      <circle
        cx="50"
        cy="50"
        r="40"
        fill="none"
        strokeWidth="0.4"
        className={stroke}
        strokeDasharray="0.5 6"
      />
      {/* Reticle ticks at cardinal points */}
      {[0, 90, 180, 270].map((deg) => (
        <g key={deg} transform={`rotate(${deg} 50 50)`}>
          <line x1="50" y1="2" x2="50" y2="8" strokeWidth="0.8" className={stroke} />
          <line x1="50" y1="92" x2="50" y2="98" strokeWidth="0.4" className={stroke} />
        </g>
      ))}
      {/* Crosshair */}
      <line x1="50" y1="20" x2="50" y2="30" strokeWidth="0.4" className={stroke} />
      <line x1="50" y1="70" x2="50" y2="80" strokeWidth="0.4" className={stroke} />
      <line x1="20" y1="50" x2="30" y2="50" strokeWidth="0.4" className={stroke} />
      <line x1="70" y1="50" x2="80" y2="50" strokeWidth="0.4" className={stroke} />
    </motion.svg>
  );
}

/** HUDCorner — L-shaped bracket for panel corners. */
export function HUDCorner({
  size = 14,
  className,
  position = 'tl',
}: {
  size?: number;
  className?: string;
  position?: 'tl' | 'tr' | 'bl' | 'br';
}) {
  const paths: Record<string, string> = {
    tl: `M0 ${size} L0 0 L${size} 0`,
    tr: `M0 0 L${size} 0 L${size} ${size}`,
    bl: `M0 0 L0 ${size} L${size} ${size}`,
    br: `M${size} 0 L${size} ${size} L0 ${size}`,
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={cn('absolute text-[var(--hud)]', className)}
      aria-hidden
    >
      <path
        d={paths[position]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="square"
      />
    </svg>
  );
}

/**
 * HUDScanner — animated vertical scan beam. Layer over a panel for that
 * "live sensor" feel.
 */
export function HUDScanner({ className }: { className?: string }) {
  return (
    <div className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)}>
      <motion.div
        className="absolute inset-x-0 h-px bg-[var(--hud)]"
        style={{ filter: 'blur(0.5px)', boxShadow: '0 0 12px 0 var(--hud)' }}
        animate={{ top: ['-5%', '105%'] }}
        transition={{ duration: 3.5, repeat: Infinity, ease: 'linear' }}
      />
    </div>
  );
}
