'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Camera as CameraIcon, Circle, Square } from 'lucide-react';
import { useConsumePendingAction, useDesktopStore } from '../hooks/useDesktop';
import { HUDTag } from '@/components/hud';

/**
 * CameraApp — a simulated CCTV-style camera feed.
 * Voice controls: snapshot, record, stop.
 *
 * Renders an animated "feed" of moving particles so snapshots feel real.
 */

export function CameraApp({ windowId }: { windowId: string }) {
  const logClick = useDesktopStore((s) => s.logClick);
  const setWindowState = useDesktopStore((s) => s.setWindowState);
  const win = useDesktopStore((s) => s.windows.find((w) => w.id === windowId));
  const state = win?.state ?? {};

  const recording = (state.recording as boolean) ?? false;
  const snapshots = (state.snapshots as number[]) ?? [];
  const brightness = (state.brightness as number) ?? 70;

  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Animate the feed
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let t = 0;
    const particles = Array.from({ length: 24 }, () => ({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.004,
      vy: (Math.random() - 0.5) * 0.004,
    }));

    const draw = () => {
      t += 1;
      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = `rgba(15, 22, 30, ${0.3})`;
      ctx.fillRect(0, 0, w, h);

      // grid
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.18)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= w; x += 24) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y <= h; y += 24) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // particles
      ctx.fillStyle = `rgba(34, 211, 238, ${brightness / 100})`;
      particles.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0 || p.x > 1) p.vx *= -1;
        if (p.y < 0 || p.y > 1) p.vy *= -1;
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, 1.5, 0, Math.PI * 2);
        ctx.fill();
      });

      // scanline
      const sy = (t * 1.4) % h;
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();

      // overlay text
      ctx.fillStyle = 'rgba(125, 211, 252, 0.8)';
      ctx.font = '9px ui-monospace, monospace';
      ctx.fillText(`CAM-01 · STARK-TOWER · ${new Date().toISOString().slice(11, 19)}`, 6, 12);

      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [brightness]);

  // Resize canvas to fit container
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.max(120, r.width);
      canvas.height = Math.max(80, r.height);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  useConsumePendingAction('camera', (action) => {
    if (action.intent === 'system.update' && action.control === 'brightness') {
      let v: number;
      if (typeof action.value === 'number') {
        v = action.value <= 1 && action.value >= -1 ? brightness + action.value * 10 : action.value;
      } else v = brightness;
      v = Math.max(0, Math.min(100, Math.round(v)));
      setWindowState(windowId, { brightness: v });
      logClick({ windowId, appId: 'camera', control: 'brightness', label: `brightness → ${v}` });
      return;
    }
    if (action.intent !== 'system.click' || !action.control) return;
    switch (action.control) {
      case 'snapshot':
        setWindowState(windowId, { snapshots: [Date.now(), ...snapshots].slice(0, 8) });
        logClick({ windowId, appId: 'camera', control: 'snapshot', label: 'snapshot taken' });
        break;
      case 'record':
        setWindowState(windowId, { recording: true });
        logClick({ windowId, appId: 'camera', control: 'record', label: 'recording' });
        break;
      case 'stop':
        setWindowState(windowId, { recording: false });
        logClick({ windowId, appId: 'camera', control: 'stop', label: 'stopped' });
        break;
    }
  });

  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <div className="relative flex-1 overflow-hidden rounded-md border hud-border bg-black/60">
        <canvas ref={canvasRef} className="block h-full w-full" />
        {recording && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: [1, 0.4, 1] }}
            transition={{ duration: 1, repeat: Infinity }}
            className="hud-mono absolute right-2 top-2 flex items-center gap-1 text-[10px] uppercase hud-tracking text-[var(--hud-danger)]"
          >
            <Circle className="h-2.5 w-2.5 fill-current" /> REC
          </motion.div>
        )}
        <div className="hud-mono absolute left-2 bottom-2 text-[9px] uppercase hud-text-dim">
          {brightness}% brightness
        </div>
      </div>

      <div className="flex items-center justify-between">
        <div className="flex gap-1">
          <button
            data-control="snapshot"
            onClick={() => {
              setWindowState(windowId, { snapshots: [Date.now(), ...snapshots].slice(0, 8) });
              logClick({ windowId, appId: 'camera', control: 'snapshot', label: 'snapshot taken' });
            }}
            className="hud-mono hud-clip-sm flex items-center gap-1 rounded-sm border hud-border bg-card/40 px-2 py-1 text-[10px] uppercase hud-tracking text-muted-foreground transition hover:hud-text hover:hud-bg"
          >
            <CameraIcon className="h-3 w-3" /> Snap
          </button>
          {recording ? (
            <button
              data-control="stop"
              onClick={() => {
                setWindowState(windowId, { recording: false });
                logClick({ windowId, appId: 'camera', control: 'stop', label: 'stopped' });
              }}
              className="hud-mono hud-clip-sm flex items-center gap-1 rounded-sm border border-[var(--hud-danger)]/40 bg-[var(--hud-danger)]/15 px-2 py-1 text-[10px] uppercase hud-tracking text-[var(--hud-danger)]"
            >
              <Square className="h-2.5 w-2.5 fill-current" /> Stop
            </button>
          ) : (
            <button
              data-control="record"
              onClick={() => {
                setWindowState(windowId, { recording: true });
                logClick({ windowId, appId: 'camera', control: 'record', label: 'recording' });
              }}
              className="hud-mono hud-clip-sm flex items-center gap-1 rounded-sm border hud-border bg-card/40 px-2 py-1 text-[10px] uppercase hud-tracking text-muted-foreground transition hover:hud-text hover:hud-bg"
            >
              <Circle className="h-2.5 w-2.5" /> Rec
            </button>
          )}
        </div>
        <HUDTag tone="muted">{snapshots.length} snaps</HUDTag>
      </div>
    </div>
  );
}
