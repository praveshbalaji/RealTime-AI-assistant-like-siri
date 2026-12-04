'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { History, Search } from 'lucide-react';
import { HUDPanel, HUDTag, HUDStatusDot } from '@/components/hud';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useLogs } from './hooks/useLogs';

const STATUS_TONE: Record<string, 'hud' | 'amber' | 'danger' | 'muted'> = {
  executed: 'hud',
  pending: 'amber',
  failed: 'danger',
};

export function LogsModule() {
  const { logs, intents, loading, filter, setFilter, query, setQuery } = useLogs();

  return (
    <div className="space-y-4 p-4 md:p-6">
      <HUDPanel
        title="Command Log"
        subtitle="voice + text history"
        right={<HUDTag>{logs.length} entries</HUDTag>}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 hud-text-dim" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search transcripts…"
              className="hud-mono hud-clip-sm h-9 border hud-border bg-card/40 pl-7 text-sm"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['all', ...intents].map((i) => (
              <button
                key={i}
                onClick={() => setFilter(i)}
                className={`hud-mono hud-clip-sm border px-2 py-1 text-[10px] uppercase transition ${
                  filter === i
                    ? 'hud-border hud-bg hud-text'
                    : 'hud-border bg-card/30 text-muted-foreground hover:hud-text-soft'
                }`}
              >
                {i}
              </button>
            ))}
          </div>
        </div>
      </HUDPanel>

      <HUDPanel title="Transcript" subtitle="most recent first" bodyClassName="p-0">
        <div className="hud-scroll max-h-[60vh] overflow-y-auto">
          {loading ? (
            <div className="space-y-2 p-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-12 hud-clip-sm" />
              ))}
            </div>
          ) : logs.length === 0 ? (
            <div className="hud-mono flex flex-col items-center gap-2 py-12 text-center">
              <History className="h-6 w-6 hud-text-dim" />
              <p className="text-[11px] uppercase hud-text-dim">no commands yet</p>
              <p className="text-sm text-muted-foreground">
                Tap the mic and say <span className="hud-text">“open dashboard”</span>.
              </p>
            </div>
          ) : (
            <ul role="log" aria-live="polite">
              <AnimatePresence initial={false}>
                {logs.map((l, i) => (
                  <motion.li
                    key={l.id}
                    layout
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className={`flex items-center gap-3 border-b hud-border px-3 py-2 ${
                      i % 2 === 0 ? 'bg-card/20' : ''
                    }`}
                  >
                    <HUDStatusDot
                      tone={STATUS_TONE[l.status] ?? 'muted'}
                      pulse={l.status === 'pending'}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm text-foreground">“{l.transcript}”</div>
                      <div className="hud-mono flex flex-wrap gap-2 text-[10px] uppercase">
                        <span className="hud-text-dim">intent</span>
                        <span className="hud-text-soft">{l.intent ?? 'unknown'}</span>
                        {l.target && (
                          <>
                            <span className="hud-text-dim">target</span>
                            <span className="hud-text-soft">{l.target}</span>
                          </>
                        )}
                        <span className="hud-text-dim">·</span>
                        <span className="hud-text-dim">{new Date(l.createdAt).toLocaleString()}</span>
                      </div>
                    </div>
                    <HUDTag tone={STATUS_TONE[l.status] ?? 'muted'}>{l.status}</HUDTag>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </div>
      </HUDPanel>
    </div>
  );
}
