'use client';

import { cn } from '@/lib/utils';
import { motion } from 'framer-motion';

/**
 * HUDPanel — the base shell for every JARVIS panel.
 * Bevelled corners via clip-path, soft cyan glow, optional title bar.
 */
export function HUDPanel({
  title,
  subtitle,
  right,
  className,
  bodyClassName,
  children,
  glow = true,
  scanlines = false,
}: {
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
  glow?: boolean;
  scanlines?: boolean;
}) {
  return (
    <section
      className={cn(
        'relative hud-clip border hud-border bg-card/40 backdrop-blur-sm',
        glow && 'hud-glow',
        scanlines && 'hud-scanlines',
        className,
      )}
    >
      {(title || right) && (
        <header className="flex items-center justify-between gap-2 border-b hud-border px-4 py-2">
          <div className="flex items-baseline gap-2 min-w-0">
            {title && (
              <h2 className="hud-mono hud-tracking text-[11px] uppercase hud-text truncate">
                {title}
              </h2>
            )}
            {subtitle && (
              <span className="hud-mono text-[10px] hud-text-dim truncate">
                {subtitle}
              </span>
            )}
          </div>
          {right && <div className="shrink-0">{right}</div>}
        </header>
      )}
      <div className={cn('p-4', bodyClassName)}>{children}</div>
    </section>
  );
}

/** A pulsing status dot — used everywhere to indicate live state. */
export function HUDStatusDot({
  tone = 'hud',
  pulse = true,
  className,
}: {
  tone?: 'hud' | 'amber' | 'danger' | 'muted';
  pulse?: boolean;
  className?: string;
}) {
  const color =
    tone === 'amber'
      ? 'bg-[var(--hud-amber)]'
      : tone === 'danger'
        ? 'bg-[var(--hud-danger)]'
        : tone === 'muted'
          ? 'bg-muted-foreground/60'
          : 'bg-[var(--hud)]';
  return (
    <span className={cn('relative inline-flex h-2 w-2', className)}>
      <span
        className={cn(
          'inline-flex h-2 w-2 rounded-full',
          color,
          pulse && 'animate-ping opacity-75',
        )}
      />
      <span className={cn('absolute inset-0 rounded-full', color)} />
    </span>
  );
}

/** Labelled tag chip in HUD style. */
export function HUDTag({
  children,
  tone = 'hud',
  className,
}: {
  children: React.ReactNode;
  tone?: 'hud' | 'amber' | 'danger' | 'muted';
  className?: string;
}) {
  const color =
    tone === 'amber'
      ? 'text-[var(--hud-amber)] border-[color-mix(in_oklab,var(--hud-amber)_45%,transparent)] bg-[color-mix(in_oklab,var(--hud-amber)_12%,transparent)]'
      : tone === 'danger'
        ? 'text-[var(--hud-danger)] border-[color-mix(in_oklab,var(--hud-danger)_45%,transparent)] bg-[color-mix(in_oklab,var(--hud-danger)_12%,transparent)]'
        : tone === 'muted'
          ? 'text-muted-foreground border-border bg-muted/40'
          : 'hud-text hud-border hud-bg';
  return (
    <span
      className={cn(
        'hud-mono inline-flex items-center rounded-sm border px-2 py-[2px] text-[10px] uppercase hud-tracking',
        color,
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Animated horizontal sweep line, used as a divider. */
export function HUDSweep({ className }: { className?: string }) {
  return (
    <div className={cn('relative h-px w-full overflow-hidden hud-border', className)}>
      <motion.div
        className="absolute inset-y-0 w-1/3 bg-[var(--hud)]"
        style={{ filter: 'blur(0.5px)' }}
        animate={{ x: ['-30%', '320%'] }}
        transition={{ duration: 4, repeat: Infinity, ease: 'linear' }}
      />
    </div>
  );
}
