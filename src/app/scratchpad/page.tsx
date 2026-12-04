'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MousePointer2,
  Play,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Monitor,
  FileCode2,
} from 'lucide-react';
import { speak, stopSpeaking } from '@/lib/voice/speech';

interface AgentStep {
  id: number;
  label: string;
  status: 'running' | 'done' | 'error';
}

const SAMPLE_DOC = `Dear Team,

Welcome to Minnie's Antigravity-style Scratchpad!
Try typing a command below such as:
- highlight Welcome and replace with Vanakkam
- select line 4 and replace with Good morning PB
- write a quick Python hello world function
- open notepad, type Hello PB, highlight Hello and replace with Vanakkam`;

export default function MinnieScratchpadPage() {
  const [doc, setDoc] = useState(SAMPLE_DOC);
  const [cmd, setCmd] = useState('');
  const [mode, setMode] = useState<'scratchpad' | 'desktop'>('scratchpad');
  const [voiceOn, setVoiceOn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [cursorPos, setCursorPos] = useState({ x: 260, y: 120, active: false, clicking: false });
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [cursorInfo, setCursorInfo] = useState('Line 1, Col 1');

  const stageRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const docRef = useRef(doc);
  docRef.current = doc;

  const addStep = useCallback((label: string, status: AgentStep['status'] = 'done') => {
    setSteps((prev) => [{ id: Date.now() + Math.random(), label, status }, ...prev].slice(0, 14));
  }, []);

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const updateCursorHud = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const pos = el.selectionStart ?? 0;
    const upto = el.value.slice(0, pos);
    const lines = upto.split('\n');
    const line = lines.length;
    const col = (lines[lines.length - 1]?.length ?? 0) + 1;
    const selLen = Math.max(0, (el.selectionEnd ?? pos) - pos);
    setCursorInfo(selLen > 0 ? `Line ${line}, Col ${col} (${selLen} selected)` : `Line ${line}, Col ${col}`);
  }, []);

  /** Smoothly animate visible glowing pointer to a line + column inside the scratchpad editor. */
  const glidePointerToIndex = useCallback(async (charIndex: number, clickFlash = true) => {
    const stage = stageRef.current;
    const el = editorRef.current;
    if (!stage || !el) return;
    const stageRect = stage.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();

    const upto = el.value.slice(0, Math.max(0, charIndex));
    const lines = upto.split('\n');
    const lineIdx = lines.length - 1;
    const colIdx = lines[lines.length - 1]?.length ?? 0;

    const lineHeight = 22.4;
    const charWidth = 7.8;
    const targetX = Math.min(
      elRect.right - stageRect.left - 24,
      Math.max(elRect.left - stageRect.left + 18, elRect.left - stageRect.left + 16 + colIdx * charWidth),
    );
    const targetY = Math.min(
      elRect.bottom - stageRect.top - 24,
      Math.max(elRect.top - stageRect.top + 18, elRect.top - stageRect.top + 18 + lineIdx * lineHeight - el.scrollTop),
    );

    setCursorPos({ x: targetX, y: targetY, active: true, clicking: false });
    await sleep(340);
    if (clickFlash) {
      setCursorPos({ x: targetX, y: targetY, active: true, clicking: true });
      await sleep(160);
      setCursorPos({ x: targetX, y: targetY, active: true, clicking: false });
    }
  }, []);

  /** Type text visibly character-by-character at an editor index / selection. */
  const typeWithAnimation = useCallback(
    async (startIdx: number, endIdx: number, insertText: string) => {
      const el = editorRef.current;
      let current = docRef.current;
      const before = current.slice(0, startIdx);
      const after = current.slice(endIdx);
      let built = '';

      const stepSize = insertText.length > 140 ? 4 : insertText.length > 55 ? 2 : 1;
      for (let i = 0; i < insertText.length; i += stepSize) {
        built = insertText.slice(0, i + stepSize);
        current = before + built + after;
        docRef.current = current;
        setDoc(current);
        if (el) {
          el.focus();
          const caret = before.length + built.length;
          el.setSelectionRange(caret, caret);
        }
        await sleep(14);
      }
      updateCursorHud();
    },
    [updateCursorHud],
  );

  const speakFeedback = useCallback(
    (msg: string) => {
      if (!voiceOn || !msg) return;
      speak(msg);
    },
    [voiceOn],
  );

  const runDesktopCommand = useCallback(
    async (rawCmd: string) => {
      addStep(`Desktop OS: "${rawCmd}"`, 'running');
      const res = await fetch('/api/jarvis/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: rawCmd, clientPlatform: 'windows-desktop' }),
      });
      if (!res.ok || !res.body) {
        addStep('Command failed to execute on Windows', 'error');
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let full = '';
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n\n');
        buf = lines.pop() ?? '';
        for (const frame of lines) {
          if (!frame.startsWith('data:')) continue;
          try {
            const payload = JSON.parse(frame.slice(5).trim()) as { delta?: string };
            if (payload.delta) full += payload.delta;
          } catch {
            /* ignore */
          }
        }
      }
      const clean = full.trim() || 'Done, PB.';
      addStep(clean, 'done');
      speakFeedback(clean);
    },
    [addStep, speakFeedback],
  );

  const executeScratchpadCommand = useCallback(
    async (rawCmd: string) => {
      const clean = rawCmd.trim();
      if (!clean) return;
      const el = editorRef.current;
      const text = docRef.current;

      // Desktop / 3rd-party explicit routing even in Scratchpad mode
      const forceDesktop =
        mode === 'desktop' ||
        /\b(?:open\s+(?:notepad|chrome|edge|word|code|calculator|whatsapp|spotify|youtube)|on\s+(?:my\s+)?screen|click\s+(?:the\s+)?[a-z]+\s+button|dropdown|radio|toggle)\b/i.test(
          clean,
        );
      if (forceDesktop) {
        await runDesktopCommand(clean);
        return;
      }

      if (/^(?:clear|wipe|reset)\s*(?:scratchpad|editor|all|text)?$/i.test(clean)) {
        await glidePointerToIndex(0);
        if (el) {
          el.focus();
          el.setSelectionRange(0, text.length);
          updateCursorHud();
        }
        addStep('Selected all text', 'done');
        await sleep(320);
        docRef.current = '';
        setDoc('');
        updateCursorHud();
        addStep('Cleared scratchpad', 'done');
        speakFeedback('Cleared the scratchpad, PB.');
        return;
      }

      // Select & replace phrase: "highlight Welcome and replace with Vanakkam"
      const selReplace = clean.match(
        /^(?:select|highlight|find\s+and\s+select)\s+["']?(.+?)["']?\s+and\s+(?:replace|overwrite|change)(?:\s+it)?\s+with\s+["']?(.+?)["']?$/i,
      );
      if (selReplace) {
        const needle = selReplace[1].trim();
        const rep = selReplace[2].trim();
        const idx = text.toLowerCase().indexOf(needle.toLowerCase());
        if (idx === -1) {
          addStep(`Couldn't find "${needle}" in scratchpad`, 'error');
          speakFeedback(`I couldn't find ${needle}, PB.`);
          return;
        }
        await glidePointerToIndex(idx);
        if (el) {
          el.focus();
          el.setSelectionRange(idx, idx + needle.length);
          updateCursorHud();
        }
        addStep(`Moved cursor & selected "${needle}"`, 'done');
        await sleep(420);
        await typeWithAnimation(idx, idx + needle.length, rep);
        addStep(`Typed "${rep}"`, 'done');
        speakFeedback(`Replaced ${needle} with ${rep}, PB.`);
        return;
      }

      // Select line N and replace with ...
      const lineReplace = clean.match(
        /^(?:select|highlight|go\s+to)\s+line\s+(\d{1,5})\s+and\s+(?:replace|overwrite|write|type)\s+(?:with\s+)?["']?(.+?)["']?$/i,
      );
      if (lineReplace) {
        const lineNum = Math.max(1, Number(lineReplace[1]));
        const rep = lineReplace[2].trim();
        const lines = text.split('\n');
        if (lineNum > lines.length) {
          addStep(`Line ${lineNum} does not exist yet`, 'error');
          return;
        }
        let start = 0;
        for (let i = 0; i < lineNum - 1; i++) start += lines[i].length + 1;
        const end = start + lines[lineNum - 1].length;
        await glidePointerToIndex(start);
        if (el) {
          el.focus();
          el.setSelectionRange(start, end);
          updateCursorHud();
        }
        addStep(`Selected line ${lineNum}`, 'done');
        await sleep(420);
        await typeWithAnimation(start, end, rep);
        addStep(`Updated line ${lineNum}`, 'done');
        speakFeedback(`Updated line ${lineNum}, PB.`);
        return;
      }

      // Highlight / select word or phrase
      const selOnly = clean.match(/^(?:select|highlight|find)\s+(?:text\s+|word\s+)?["']?(.+?)["']?$/i);
      if (selOnly) {
        const lineOnly = clean.match(/^(?:select|highlight|go\s+to)\s+line\s+(\d{1,5})$/i);
        if (lineOnly) {
          const ln = Math.max(1, Number(lineOnly[1]));
          const lines = text.split('\n');
          let start = 0;
          for (let i = 0; i < Math.min(ln - 1, lines.length - 1); i++) start += lines[i].length + 1;
          const end = start + (lines[ln - 1]?.length ?? 0);
          await glidePointerToIndex(start);
          if (el) {
            el.focus();
            el.setSelectionRange(start, end);
            updateCursorHud();
          }
          addStep(`Selected line ${ln}`, 'done');
          speakFeedback(`Selected line ${ln}, PB.`);
          return;
        }

        const needle = selOnly[1].trim();
        const idx = text.toLowerCase().indexOf(needle.toLowerCase());
        if (idx === -1) {
          addStep(`Couldn't find "${needle}"`, 'error');
          speakFeedback(`I couldn't find ${needle}, PB.`);
          return;
        }
        await glidePointerToIndex(idx);
        if (el) {
          el.focus();
          el.setSelectionRange(idx, idx + needle.length);
          updateCursorHud();
        }
        addStep(`Selected "${needle}"`, 'done');
        speakFeedback(`Highlighted ${needle}, PB.`);
        return;
      }

      // Direct type / write / append command
      const directType = clean.match(/^(?:type|insert|append)\s+["']?(.+?)["']?$/i);
      if (directType) {
        const ins = directType[1];
        const pos = el?.selectionStart ?? text.length;
        const end = el?.selectionEnd ?? pos;
        await glidePointerToIndex(pos);
        await typeWithAnimation(pos, end, ins);
        addStep(`Typed "${ins}" at cursor`, 'done');
        speakFeedback('Typed at your cursor, PB.');
        return;
      }

      // Move cursor to top / end / line
      if (/^(?:move\s+cursor|go)\s+to\s+(?:the\s+)?(?:start|top|beginning)$/i.test(clean)) {
        await glidePointerToIndex(0);
        if (el) {
          el.focus();
          el.setSelectionRange(0, 0);
          updateCursorHud();
        }
        addStep('Moved cursor to top', 'done');
        return;
      }
      if (/^(?:move\s+cursor|go)\s+to\s+(?:the\s+)?(?:end|bottom)$/i.test(clean)) {
        await glidePointerToIndex(text.length);
        if (el) {
          el.focus();
          el.setSelectionRange(text.length, text.length);
          updateCursorHud();
        }
        addStep('Moved cursor to end', 'done');
        return;
      }

      // AI-powered Antigravity Scratchpad generation / edit via Google Gemini
      addStep(`Thinking: "${clean}"`, 'running');
      const selStart = el?.selectionStart ?? text.length;
      const selEnd = el?.selectionEnd ?? text.length;
      const selectedSnippet = selEnd > selStart ? text.slice(selStart, selEnd) : '';

      const prompt = selectedSnippet
        ? `User instruction: "${clean}"\nSelected text to transform/replace:\n${selectedSnippet}\n\nReturn ONLY the clean replacement text or code (no markdown code fences unless requested).`
        : `User instruction for scratchpad: "${clean}"\nExisting scratchpad context:\n${text.slice(-900)}\n\nReturn ONLY the clean text/code to insert at the cursor (concise, ready to paste).`;

      const aiRes = await fetch('/api/jarvis/google-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      });
      if (aiRes.ok) {
        const data = (await aiRes.json()) as { reply?: string };
        const out = (data.reply ?? '').replace(/^```[a-z]*\n?|```$/gi, '').trim();
        if (out) {
          const insertAt = selEnd > selStart ? selStart : text.length;
          const replaceEnd = selEnd > selStart ? selEnd : text.length;
          const prefix = insertAt > 0 && insertAt === text.length && !text.endsWith('\n') ? '\n\n' : '';
          await glidePointerToIndex(insertAt);
          await typeWithAnimation(insertAt, replaceEnd, prefix + out);
          addStep(selEnd > selStart ? 'Replaced selection with AI output' : 'Generated & typed into scratchpad', 'done');
          speakFeedback('Done, PB! Check the scratchpad.');
          return;
        }
      }

      addStep('Could not generate scratchpad output', 'error');
    },
    [addStep, glidePointerToIndex, mode, runDesktopCommand, speakFeedback, typeWithAnimation, updateCursorHud],
  );

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmd.trim() || busy) return;
    const current = cmd.trim();
    setCmd('');
    setBusy(true);
    try {
      await executeScratchpadCommand(current);
    } finally {
      setBusy(false);
      setTimeout(() => setCursorPos((p) => ({ ...p, active: false })), 900);
    }
  };

  useEffect(() => {
    updateCursorHud();
    return () => stopSpeaking();
  }, [updateCursorHud]);

  return (
    <div className="flex min-h-screen flex-col bg-[#060b14] text-slate-100">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-cyan-500/25 bg-slate-950/90 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <Sparkles className="h-4 w-4 text-cyan-400" />
          <span className="font-mono text-xs font-semibold tracking-widest text-cyan-200">
            MINNIE // ANTIGRAVITY SCRATCHPAD
          </span>
          <span className="rounded-full border border-cyan-400/35 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] text-cyan-300">
            {cursorInfo}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMode(mode === 'scratchpad' ? 'desktop' : 'scratchpad')}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] transition ${
              mode === 'desktop'
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                : 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
            }`}
          >
            {mode === 'desktop' ? <Monitor className="h-3.5 w-3.5" /> : <FileCode2 className="h-3.5 w-3.5" />}
            <span>{mode === 'desktop' ? 'MODE: ALL WINDOWS OS' : 'MODE: SCRATCHPAD'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !voiceOn;
              setVoiceOn(next);
              if (!next) stopSpeaking();
            }}
            className="rounded-full border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200"
            title={voiceOn ? 'Mute voice' : 'Enable Tamil baby-girl voice'}
          >
            {voiceOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setDoc('');
              docRef.current = '';
              setSteps([]);
            }}
            className="rounded-full border border-rose-500/40 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
            title="Clear scratchpad"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Main Editor + Live Cursor Stage + Agent Trace */}
      <div className="grid flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-4">
        <div
          ref={stageRef}
          className="relative col-span-1 flex flex-col overflow-hidden rounded-2xl border border-cyan-500/30 bg-slate-950/90 shadow-[0_0_30px_rgba(34,211,238,0.1)] lg:col-span-3"
        >
          {/* Floating Animated Minnie Cursor */}
          {cursorPos.active && (
            <div
              className="pointer-events-none absolute z-30 transition-all duration-300 ease-out"
              style={{ left: `${cursorPos.x}px`, top: `${cursorPos.y}px` }}
            >
              <div
                className={`flex items-center gap-1 transition-transform ${
                  cursorPos.clicking ? 'scale-75' : 'scale-100'
                }`}
              >
                <MousePointer2 className="h-5 w-5 fill-cyan-400 text-slate-950 drop-shadow-[0_0_10px_rgba(34,211,238,0.95)]" />
                <span className="rounded-full bg-cyan-400 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-950 shadow">
                  Minnie
                </span>
              </div>
            </div>
          )}

          <textarea
            ref={editorRef}
            value={doc}
            onChange={(e) => {
              setDoc(e.target.value);
              docRef.current = e.target.value;
              updateCursorHud();
            }}
            onClick={updateCursorHud}
            onKeyUp={updateCursorHud}
            onSelect={updateCursorHud}
            spellCheck={false}
            className="min-h-[420px] flex-1 resize-none bg-transparent p-4 font-mono text-[13px] leading-[22.4px] text-slate-100 selection:bg-cyan-400/35 selection:text-white focus:outline-none"
          />
        </div>

        {/* Autonomous Execution Trace */}
        <aside className="flex flex-col rounded-2xl border border-cyan-500/25 bg-slate-950/85 p-3">
          <div className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
            Auto Cursor & Selection Trace
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto text-xs">
            {steps.length === 0 ? (
              <p className="text-slate-500">
                Type a command below. Watch Minnie move the cursor, highlight/select text, click controls, and type live.
              </p>
            ) : (
              steps.map((s) => (
                <div
                  key={s.id}
                  className={`rounded-lg border px-2.5 py-1.5 ${
                    s.status === 'error'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                      : s.status === 'running'
                        ? 'border-amber-400/40 bg-amber-500/10 text-amber-200'
                        : 'border-cyan-500/25 bg-slate-900/80 text-slate-200'
                  }`}
                >
                  {s.label}
                </div>
              ))
            )}
          </div>
        </aside>
      </div>

      {/* Antigravity Text Command Bar */}
      <form
        onSubmit={handleRun}
        className="flex items-center gap-2 border-t border-cyan-500/25 bg-slate-950/95 px-4 py-3"
      >
        <input
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          placeholder='Command Minnie (e.g. "highlight Welcome and replace with Vanakkam", "select line 4 and replace with ...", or "open notepad and write ...")'
          className="h-10 flex-1 rounded-xl border border-cyan-500/35 bg-slate-900/90 px-3.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!cmd.trim() || busy}
          className="flex h-10 items-center gap-1.5 rounded-xl border border-cyan-400/60 bg-cyan-500/20 px-4 font-mono text-xs font-semibold text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-40"
        >
          <Play className="h-3.5 w-3.5" />
          <span>{busy ? 'Running…' : 'Execute'}</span>
        </button>
      </form>
    </div>
  );
}
