'use client';

import { useEffect, useRef, useState } from 'react';
import { Eraser, Terminal as TerminalIcon, X } from 'lucide-react';
import { useConsumePendingAction, useDesktopStore } from '../hooks/useDesktop';

/**
 * ConsoleApp — a faux terminal that JARVIS can clear / run commands on.
 * Voice controls: clear, run, cancel.
 */

interface Line {
  id: string;
  kind: 'in' | 'out' | 'sys';
  text: string;
}

const BOOT_LINES: Line[] = [
  { id: 'b1', kind: 'sys', text: 'Minnie shell v3.14 — secure session established' },
  { id: 'b2', kind: 'out', text: 'connecting to edge cluster……… ok' },
  { id: 'b3', kind: 'out', text: 'mounting /minnie/core……… ok' },
  { id: 'b4', kind: 'out', text: 'initializing inference core……… ok' },
  { id: 'b5', kind: 'sys', text: 'type a command or ask Minnie to run one' },
];

export function ConsoleApp({ windowId }: { windowId: string }) {
  const logClick = useDesktopStore((s) => s.logClick);
  const setWindowState = useDesktopStore((s) => s.setWindowState);
  const win = useDesktopStore((s) => s.windows.find((w) => w.id === windowId));
  const state = win?.state ?? {};

  const lines = (state.lines as Line[]) ?? BOOT_LINES;
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo(0, scrollRef.current.scrollHeight);
  }, [lines]);

  const push = (next: Line[]) => setWindowState(windowId, { lines: [...lines, ...next] });

  const runCommand = (cmd: string) => {
    const out: Line[] = [{ id: `in-${Date.now()}`, kind: 'in', text: `minnie> ${cmd}` }];
    const c = cmd.trim().toLowerCase();
    if (c === 'help' || c === '?') {
      out.push({ id: `o-${Date.now()}`, kind: 'out', text: 'commands: status, suits, devices, clear, help' });
    } else if (c === 'status') {
      out.push({ id: `o-${Date.now()}`, kind: 'out', text: 'all systems nominal · cpu 18% · mem 42% · net 64Mb/s' });
    } else if (c === 'suits') {
      out.push({ id: `o-${Date.now()}`, kind: 'out', text: 'mark I–VII archived · mark XLII deployed · mark LXXXV standby' });
    } else if (c === 'devices') {
      out.push({ id: `o-${Date.now()}`, kind: 'out', text: '6 endpoints · 5 online · 1 standby (edge-gateway-02)' });
    } else if (c === 'clear') {
      setWindowState(windowId, { lines: [] });
      logClick({ windowId, appId: 'console', control: 'clear', label: 'cleared' });
      return;
    } else if (!c) {
      // no-op
    } else {
      out.push({ id: `o-${Date.now()}`, kind: 'sys', text: `command not found: ${cmd}` });
    }
    push(out);
  };

  useConsumePendingAction('console', (action) => {
    if (action.intent !== 'system.click' || !action.control) return;
    switch (action.control) {
      case 'clear':
        setWindowState(windowId, { lines: [] });
        logClick({ windowId, appId: 'console', control: 'clear', label: 'cleared' });
        break;
      case 'run':
        runCommand('status');
        logClick({ windowId, appId: 'console', control: 'run', label: 'ran status' });
        break;
      case 'cancel':
        setWindowState(windowId, { lines: BOOT_LINES });
        logClick({ windowId, appId: 'console', control: 'cancel', label: 'reset' });
        break;
    }
  });

  return (
    <div className="flex h-full flex-col gap-1 p-2">
      <div className="flex items-center justify-between px-1">
        <span className="hud-mono flex items-center gap-1 text-[10px] uppercase hud-tracking hud-text-soft">
          <TerminalIcon className="h-3 w-3" /> minnie-shell
        </span>
        <div className="flex gap-1">
          <button
            data-control="run"
            onClick={() => { runCommand('status'); logClick({ windowId, appId: 'console', control: 'run', label: 'ran status' }); }}
            className="flex h-5 w-5 items-center justify-center rounded-sm border hud-border bg-card/40 text-[var(--hud)] transition hover:hud-bg"
            aria-label="Run status"
          >
            <TerminalIcon className="h-2.5 w-2.5" />
          </button>
          <button
            data-control="clear"
            onClick={() => { setWindowState(windowId, { lines: [] }); logClick({ windowId, appId: 'console', control: 'clear', label: 'cleared' }); }}
            className="flex h-5 w-5 items-center justify-center rounded-sm border hud-border bg-card/40 text-muted-foreground transition hover:text-[var(--hud-amber)]"
            aria-label="Clear"
          >
            <Eraser className="h-2.5 w-2.5" />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="hud-scroll flex-1 overflow-y-auto rounded-sm border hud-border bg-black/50 p-1.5">
        {lines.length === 0 && (
          <p className="hud-mono text-[10px] hud-text-dim">— cleared —</p>
        )}
        {lines.map((l) => (
          <p
            key={l.id}
            className={`hud-mono whitespace-pre-wrap text-[10px] leading-relaxed ${
              l.kind === 'in'
                ? 'hud-text'
                : l.kind === 'sys'
                  ? 'text-[var(--hud-amber)]'
                  : 'text-foreground/80'
            }`}
          >
            {l.text}
          </p>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!input.trim()) return;
          runCommand(input);
          setInput('');
        }}
        className="flex items-center gap-1"
      >
        <span className="hud-mono hud-text text-[10px]">jarvis&gt;</span>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="status · suits · devices · help"
          className="hud-mono h-6 flex-1 rounded-sm border hud-border bg-card/30 px-1.5 text-[10px] text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:hud-glow"
        />
        <button
          type="submit"
          className="hud-mono hud-clip-sm border hud-border bg-card/40 px-2 py-0.5 text-[9px] uppercase hud-tracking text-[var(--hud)] hover:hud-bg"
        >
          ↵
        </button>
      </form>
    </div>
  );
}
