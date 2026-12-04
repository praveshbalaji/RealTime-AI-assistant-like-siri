'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RefreshCw, Star, ChevronRight } from 'lucide-react';
import { useConsumePendingAction, useDesktopStore } from '../hooks/useDesktop';

/**
 * NewsApp — a scrolling news feed.
 * Voice controls: refresh, next, previous, star.
 */

const HEADLINES = [
  { id: 1, src: 'Stark Daily', title: 'Mark LXXXV suit achieves full nanotech stabilization', starred: false },
  { id: 2, src: 'Edge Compute Weekly', title: 'J.A.R.V.I.S. inference latency drops below 40ms on edge', starred: false },
  { id: 3, src: 'Power Grid Times', title: 'Arc reactor output exceeds Stark Tower demand by 240%', starred: true },
  { id: 4, src: 'Holography Today', title: 'New holofloor protocol supports 360° volumetric rendering', starred: false },
  { id: 5, src: 'Iron Legion Post', title: 'Autonomous suit deployment drills complete over Mojave', starred: false },
  { id: 6, src: 'Neural Net Quarterly', title: 'F.R.I.D.A.Y. persona model hits 99.4% parity on Tone-7 bench', starred: false },
  { id: 7, src: 'Quantum Brief', title: 'Compact fusion cell passes 72-hour stress test', starred: true },
];

export function NewsApp({ windowId }: { windowId: string }) {
  const logClick = useDesktopStore((s) => s.logClick);
  const setWindowState = useDesktopStore((s) => s.setWindowState);
  const win = useDesktopStore((s) => s.windows.find((w) => w.id === windowId));
  const state = win?.state ?? {};

  const items = (state.items as typeof HEADLINES) ?? HEADLINES;
  const cursor = (state.cursor as number) ?? 0;

  const [refreshing, setRefreshing] = useState(false);

  const doRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      const shuffled = [...HEADLINES].sort(() => Math.random() - 0.5);
      setWindowState(windowId, { items: shuffled, cursor: 0 });
      setRefreshing(false);
      logClick({ windowId, appId: 'news', control: 'refresh', label: 'refreshed feed' });
    }, 700);
  };

  useConsumePendingAction('news', (action) => {
    if (action.intent !== 'system.click' || !action.control) return;
    switch (action.control) {
      case 'refresh':
        doRefresh();
        break;
      case 'next':
        setWindowState(windowId, { cursor: (cursor + 1) % items.length });
        logClick({ windowId, appId: 'news', control: 'next', label: 'next headline' });
        break;
      case 'previous':
        setWindowState(windowId, { cursor: (cursor - 1 + items.length) % items.length });
        logClick({ windowId, appId: 'news', control: 'previous', label: 'previous headline' });
        break;
      case 'star': {
        const next = items.map((it, i) => (i === cursor ? { ...it, starred: !it.starred } : it));
        setWindowState(windowId, { items: next });
        logClick({ windowId, appId: 'news', control: 'star', label: next[cursor].starred ? 'starred' : 'unstarred' });
        break;
      }
    }
  });

  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <div className="flex items-center justify-between">
        <p className="hud-mono text-[10px] uppercase hud-tracking hud-text-soft">Headlines</p>
        <button
          data-control="refresh"
          onClick={doRefresh}
          aria-label="Refresh news"
          className="flex h-7 w-7 items-center justify-center rounded-md border hud-border bg-card/40 text-[var(--hud)] transition hover:hud-bg"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Current headline — big card */}
      <AnimatePresence mode="wait">
        <motion.div
          key={`${items[cursor]?.id}-${cursor}`}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2 }}
          className="relative rounded-md border hud-border bg-card/40 p-3"
        >
          <div className="mb-1 flex items-center justify-between">
            <span className="hud-mono text-[9px] uppercase hud-tracking hud-text-dim">
              {items[cursor]?.src}
            </span>
            <button
              data-control="star"
              onClick={() => {
                const next = items.map((it, i) => (i === cursor ? { ...it, starred: !it.starred } : it));
                setWindowState(windowId, { items: next });
                logClick({ windowId, appId: 'news', control: 'star', label: next[cursor].starred ? 'starred' : 'unstarred' });
              }}
              aria-label="Star headline"
              className={items[cursor]?.starred ? 'text-[var(--hud)] hud-glow' : 'text-muted-foreground'}
            >
              <Star className={`h-3.5 w-3.5 ${items[cursor]?.starred ? 'fill-current' : ''}`} />
            </button>
          </div>
          <p className="text-sm font-medium leading-snug text-foreground">
            {items[cursor]?.title}
          </p>
        </motion.div>
      </AnimatePresence>

      {/* Next / prev */}
      <div className="flex gap-1">
        <button
          data-control="previous"
          onClick={() => {
            setWindowState(windowId, { cursor: (cursor - 1 + items.length) % items.length });
            logClick({ windowId, appId: 'news', control: 'previous', label: 'previous headline' });
          }}
          className="hud-mono hud-clip-sm flex-1 rounded-sm border hud-border bg-card/30 px-2 py-1 text-[10px] uppercase hud-tracking text-muted-foreground transition hover:hud-text hover:hud-bg"
        >
          ‹ Prev
        </button>
        <button
          data-control="next"
          onClick={() => {
            setWindowState(windowId, { cursor: (cursor + 1) % items.length });
            logClick({ windowId, appId: 'news', control: 'next', label: 'next headline' });
          }}
          className="hud-mono hud-clip-sm flex flex-1 items-center justify-center gap-1 rounded-sm border hud-border bg-card/30 px-2 py-1 text-[10px] uppercase hud-tracking text-muted-foreground transition hover:hud-text hover:hud-bg"
        >
          Next <ChevronRight className="h-3 w-3" />
        </button>
      </div>

      {/* List */}
      <div className="hud-scroll flex-1 space-y-0.5 overflow-y-auto">
        {items.map((it, i) => (
          <button
            key={it.id}
            onClick={() => setWindowState(windowId, { cursor: i })}
            className={`flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-[11px] transition ${
              i === cursor ? 'hud-bg hud-text-soft' : 'text-muted-foreground hover:bg-card/30'
            }`}
          >
            <span className="hud-mono text-[9px] hud-text-dim">{i + 1}</span>
            <span className="flex-1 truncate">{it.title}</span>
            {it.starred && <Star className="h-2.5 w-2.5 fill-current text-[var(--hud)]" />}
          </button>
        ))}
      </div>
    </div>
  );
}
