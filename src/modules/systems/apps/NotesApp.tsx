'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Save, Trash2, Plus, StickyNote } from 'lucide-react';
import { useConsumePendingAction, useDesktopStore } from '../hooks/useDesktop';
import { HUDTag } from '@/components/hud';

/**
 * NotesApp — a multi-note scratchpad.
 * Voice controls: new, save, clear, delete, type (text).
 */

interface Note {
  id: string;
  body: string;
  savedAt?: number;
}

export function NotesApp({ windowId }: { windowId: string }) {
  const logClick = useDesktopStore((s) => s.logClick);
  const setWindowState = useDesktopStore((s) => s.setWindowState);
  const win = useDesktopStore((s) => s.windows.find((w) => w.id === windowId));
  const state = win?.state ?? {};

  const notes = (state.notes as Note[]) ?? [
    { id: 'n1', body: 'Operator briefing:\n- Mark LXXXV field test at 0900\n- Arc reactor calibration 1300\n- F.R.I.D.A.Y. integration debrief 1700' },
  ];
  const activeId = (state.activeId as string) ?? notes[0]?.id ?? '';
  const active = notes.find((n) => n.id === activeId);

  const update = (next: Partial<{ notes: Note[]; activeId: string }>) =>
    setWindowState(windowId, next);

  useConsumePendingAction('notes', (action) => {
    if (action.intent === 'system.type' && action.text) {
      const next = notes.map((n) =>
        n.id === activeId ? { ...n, body: n.body ? `${n.body}\n${action.text}` : action.text! } : n,
      );
      update({ notes: next });
      logClick({ windowId, appId: 'notes', control: 'type', label: `+${action.text!.slice(0, 24)}` });
      return;
    }
    if (action.intent !== 'system.click' || !action.control) return;
    switch (action.control) {
      case 'new': {
        const id = `n-${Date.now()}`;
        update({ notes: [...notes, { id, body: '' }], activeId: id });
        logClick({ windowId, appId: 'notes', control: 'new', label: 'new note' });
        break;
      }
      case 'save': {
        const next = notes.map((n) => (n.id === activeId ? { ...n, savedAt: Date.now() } : n));
        update({ notes: next });
        logClick({ windowId, appId: 'notes', control: 'save', label: 'saved' });
        break;
      }
      case 'clear': {
        const next = notes.map((n) => (n.id === activeId ? { ...n, body: '' } : n));
        update({ notes: next });
        logClick({ windowId, appId: 'notes', control: 'clear', label: 'cleared' });
        break;
      }
      case 'delete': {
        const next = notes.filter((n) => n.id !== activeId);
        update({ notes: next, activeId: next[0]?.id ?? '' });
        logClick({ windowId, appId: 'notes', control: 'delete', label: 'deleted' });
        break;
      }
    }
  });

  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <div className="flex items-center justify-between">
        <span className="hud-mono text-[10px] uppercase hud-tracking hud-text-soft">
          {notes.length} note{notes.length === 1 ? '' : 's'}
        </span>
        <div className="flex gap-1">
          <button
            data-control="new"
            onClick={() => {
              const id = `n-${Date.now()}`;
              update({ notes: [...notes, { id, body: '' }], activeId: id });
              logClick({ windowId, appId: 'notes', control: 'new', label: 'new note' });
            }}
            className="flex h-6 w-6 items-center justify-center rounded-sm border hud-border bg-card/40 text-[var(--hud)] transition hover:hud-bg"
            aria-label="New note"
          >
            <Plus className="h-3 w-3" />
          </button>
          <button
            data-control="save"
            onClick={() => {
              const next = notes.map((n) => (n.id === activeId ? { ...n, savedAt: Date.now() } : n));
              update({ notes: next });
              logClick({ windowId, appId: 'notes', control: 'save', label: 'saved' });
            }}
            className="flex h-6 w-6 items-center justify-center rounded-sm border hud-border bg-card/40 text-[var(--hud)] transition hover:hud-bg"
            aria-label="Save note"
          >
            <Save className="h-3 w-3" />
          </button>
          <button
            data-control="clear"
            onClick={() => {
              const next = notes.map((n) => (n.id === activeId ? { ...n, body: '' } : n));
              update({ notes: next });
              logClick({ windowId, appId: 'notes', control: 'clear', label: 'cleared' });
            }}
            className="flex h-6 w-6 items-center justify-center rounded-sm border hud-border bg-card/40 text-muted-foreground transition hover:text-[var(--hud-amber)]"
            aria-label="Clear note"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Notes list */}
      <div className="flex gap-1 overflow-x-auto">
        <AnimatePresence>
          {notes.map((n) => (
            <motion.button
              key={n.id}
              layout
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              onClick={() => update({ activeId: n.id })}
              className={`flex shrink-0 items-center gap-1 rounded-sm border px-2 py-1 text-[10px] transition ${
                n.id === activeId
                  ? 'hud-border hud-bg hud-text'
                  : 'hud-border bg-card/30 text-muted-foreground hover:hud-text-soft'
              }`}
            >
              <StickyNote className="h-2.5 w-2.5" />
              <span className="hud-mono uppercase">{n.body.split('\n')[0]?.slice(0, 12) || 'empty'}</span>
              {n.savedAt && <span className="h-1 w-1 rounded-full bg-[var(--hud)]" />}
            </motion.button>
          ))}
        </AnimatePresence>
      </div>

      {/* Editor */}
      <textarea
        value={active?.body ?? ''}
        onChange={(e) => {
          const next = notes.map((n) => (n.id === activeId ? { ...n, body: e.target.value } : n));
          update({ notes: next });
        }}
        placeholder="Type or dictate — try saying ‘type meeting at 3pm into notes’."
        className="hud-mono hud-scroll flex-1 resize-none rounded-md border hud-border bg-card/30 p-2 text-xs text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:hud-glow"
      />

      <div className="flex items-center justify-between">
        <HUDTag tone={active?.savedAt ? 'hud' : 'muted'}>
          {active?.savedAt ? 'saved' : 'unsaved'}
        </HUDTag>
        <span className="hud-mono text-[9px] hud-text-dim">
          {active?.body.length ?? 0} chars
        </span>
      </div>
    </div>
  );
}
