'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';

/**
 * HUDFrame — the outer holographic frame that wraps the whole page.
 * Includes:
 *  - corner brackets
 *  - top status strip with operator id + clock + module name
 *  - slow rotating reticles in the corners
 *  - bottom sweep line
 */
export function HUDFrame({
  operator = 'OPERATOR',
  moduleName,
  status = 'ONLINE',
  children,
  className,
}: {
  operator?: string;
  moduleName?: string;
  status?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('relative min-h-screen hud-grid', className)}>
      {/* Radial glow */}
      <div className="pointer-events-none absolute inset-0 hud-radial" />
      {/* Scanline overlay */}
      <div className="pointer-events-none absolute inset-0 hud-scanlines opacity-40" />

      {/* Corner brackets */}
      <div className="pointer-events-none absolute left-3 top-3 z-30">
        <HUDCornerBracket size={28} position="tl" />
      </div>
      <div className="pointer-events-none absolute right-3 top-3 z-30">
        <HUDCornerBracket size={28} position="tr" />
      </div>
      <div className="pointer-events-none absolute left-3 bottom-3 z-30">
        <HUDCornerBracket size={28} position="bl" />
      </div>
      <div className="pointer-events-none absolute right-3 bottom-3 z-30">
        <HUDCornerBracket size={28} position="br" />
      </div>

      {/* Slow rotating reticles behind everything */}
      <div className="pointer-events-none absolute -left-32 -top-32 z-0 opacity-30">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 60, repeat: Infinity, ease: 'linear' }}
          className="h-[260px] w-[260px] rounded-full border hud-border"
          style={{
            maskImage: 'radial-gradient(circle, black 30%, transparent 70%)',
          }}
        />
      </div>
      <div className="pointer-events-none absolute -right-40 -bottom-40 z-0 opacity-30">
        <motion.div
          animate={{ rotate: -360 }}
          transition={{ duration: 80, repeat: Infinity, ease: 'linear' }}
          className="h-[320px] w-[320px] rounded-full border hud-border"
          style={{
            maskImage: 'radial-gradient(circle, black 30%, transparent 70%)',
          }}
        />
      </div>

      {/* Top status strip */}
      <header className="relative z-20 flex items-center justify-between gap-4 border-b hud-border bg-card/30 px-4 py-2 backdrop-blur-sm md:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <Logo />
          <div className="hud-mono text-[11px] uppercase hud-tracking">
            <span className="hud-text">MINNIE</span>
            <span className="hud-text-dim">{' // '}realtime assistant</span>
          </div>
        </div>
        <div className="hud-mono hidden text-[10px] uppercase hud-tracking sm:flex items-center gap-4">
          <span className="hud-text-dim">operator</span>
          <span className="hud-text-soft">{operator}</span>
          <span className="hud-text-dim">|</span>
          {moduleName && (
            <>
              <span className="hud-text-dim">module</span>
              <span className="hud-text-soft">{moduleName}</span>
              <span className="hud-text-dim">|</span>
            </>
          )}
          <span className="hud-text-dim">status</span>
          <span className="hud-text">{status}</span>
        </div>
        <Clock />
      </header>

      {/* Page body */}
      <main className="relative z-10">{children}</main>
    </div>
  );
}

function HUDCornerBracket({
  size,
  position,
}: {
  size: number;
  position: 'tl' | 'tr' | 'bl' | 'br';
}) {
  const paths: Record<string, string> = {
    tl: `M0 ${size} L0 0 L${size} 0`,
    tr: `M0 0 L${size} 0 L${size} ${size}`,
    bl: `M0 0 L0 ${size} L${size} ${size}`,
    br: `M${size} 0 L${size} ${size} L0 ${size}`,
  };
  const pos: Record<string, string> = {
    tl: 'left-0 top-0',
    tr: 'right-0 top-0',
    bl: 'left-0 bottom-0',
    br: 'right-0 bottom-0',
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={`text-[var(--hud)] ${pos[position]}`}
      aria-hidden
    >
      <path
        d={paths[position]}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="square"
      />
    </svg>
  );
}

function Logo() {
  return (
    <motion.div
      className="relative h-7 w-7"
      animate={{ rotate: 360 }}
      transition={{ duration: 24, repeat: Infinity, ease: 'linear' }}
    >
      <svg viewBox="0 0 40 40" className="h-7 w-7 text-[var(--hud)]" aria-hidden>
        <circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="2 3" />
        <circle cx="20" cy="20" r="12" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="20" cy="20" r="4" fill="currentColor" />
        <line x1="20" y1="2" x2="20" y2="6" stroke="currentColor" strokeWidth="1.5" />
        <line x1="20" y1="34" x2="20" y2="38" stroke="currentColor" strokeWidth="1.5" />
        <line x1="2" y1="20" x2="6" y2="20" stroke="currentColor" strokeWidth="1.5" />
        <line x1="34" y1="20" x2="38" y2="20" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </motion.div>
  );
}

function Clock() {
  const [time, setTime] = useState<string>('--:--:--');
  useEffect(() => {
    const tick = () => {
      const t = new Date();
      const hh = String(t.getUTCHours()).padStart(2, '0');
      const mm = String(t.getUTCMinutes()).padStart(2, '0');
      const ss = String(t.getUTCSeconds()).padStart(2, '0');
      setTime(`${hh}:${mm}:${ss}Z`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="hud-mono flex items-center gap-2 text-[11px]">
      <motion.span
        className="h-1.5 w-1.5 rounded-full bg-[var(--hud)]"
        animate={{ opacity: [1, 0.3, 1] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
      />
      <span className="hud-text-soft tabular-nums">{time}</span>
    </div>
  );
}
