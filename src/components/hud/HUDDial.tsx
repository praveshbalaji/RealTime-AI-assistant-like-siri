'use client';

import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

/**
 * HUDDial — circular gauge drawn on a canvas.
 *
 * Renders an arc from 0..value with the JARVIS cyan tone, tick marks
 * around the rim, and a numeric readout in the centre. Performant:
 * only redraws when value/size change.
 */
export function HUDDial({
  value,
  max = 100,
  size = 120,
  label,
  unit = '%',
  className,
  tone = 'hud',
}: {
  value: number;
  max?: number;
  size?: number;
  label?: string;
  unit?: string;
  className?: string;
  tone?: 'hud' | 'amber' | 'danger';
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 8;
    const start = Math.PI * 0.75; // 135deg
    const end = Math.PI * 2.25; // 405deg (270deg sweep)
    const sweep = end - start;

    const v = Math.max(0, Math.min(max, value));
    const pct = v / max;

    const colorVar =
      tone === 'amber'
        ? '--hud-amber'
        : tone === 'danger'
          ? '--hud-danger'
          : '--hud';

    const color = getComputedStyle(canvas).getPropertyValue(colorVar).trim() || '#22d3ee';
    const dim = getComputedStyle(canvas).getPropertyValue('--hud-dim').trim() || 'rgba(34,211,238,0.2)';
    const fg = getComputedStyle(canvas).getPropertyValue('--foreground').trim() || '#e2e8f0';

    ctx.clearRect(0, 0, size, size);

    // Background track
    ctx.beginPath();
    ctx.arc(cx, cy, radius, start, end);
    ctx.lineWidth = 3;
    ctx.strokeStyle = dim;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Tick marks
    for (let i = 0; i <= 24; i++) {
      const a = start + (sweep * i) / 24;
      const r1 = radius + 4;
      const r2 = radius + (i % 6 === 0 ? 9 : 6);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = i % 6 === 0 ? color : dim;
      ctx.stroke();
    }

    // Active arc
    ctx.beginPath();
    ctx.arc(cx, cy, radius, start, start + sweep * pct);
    ctx.lineWidth = 4;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Inner ring
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 12, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = dim;
    ctx.stroke();

    // Numeric readout
    ctx.fillStyle = color;
    ctx.font = `${Math.round(size * 0.22)}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(v.toFixed(0), cx, cy - 2);

    // Unit
    ctx.fillStyle = fg;
    ctx.font = `${Math.round(size * 0.09)}px ui-monospace, monospace`;
    ctx.fillText(unit, cx, cy + size * 0.13);

    // Label
    if (label) {
      ctx.fillStyle = fg;
      ctx.font = `${Math.round(size * 0.085)}px ui-monospace, monospace`;
      ctx.fillText(label.toUpperCase(), cx, cy + radius + 6);
    }
  }, [value, max, size, label, unit, tone]);

  return (
    <div className={cn('inline-flex flex-col items-center', className)}>
      <canvas ref={ref} style={{ width: size, height: size }} aria-label={`${label ?? 'gauge'}: ${value}${unit}`} />
    </div>
  );
}
