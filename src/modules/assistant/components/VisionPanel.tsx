'use client';

import { useCallback, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Eye, Upload, Loader2, Send, ImageIcon, X } from 'lucide-react';
import { jarvisClient } from '@/lib/jarvis-client';
import { useAssistantStore } from '@/store/assistant-store';
import { HUDPanel, HUDTag, HUDSweep } from '@/components/hud';
import { Button } from '@/components/ui/button';

/**
 * VisionPanel — lets the operator upload an image and ask JARVIS to
 * describe / analyze it via the VLM (`/api/jarvis/vision`).
 *
 * The resulting description is also pushed into the chat thread so the
 * conversation has full context of what was "seen".
 */
export function VisionPanel() {
  const [preview, setPreview] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const appendMessage = useAssistantStore((s) => s.appendMessage);
  const conversationId = useAssistantStore((s) => s.conversationId);

  const handleFile = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('Only image files are supported.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError('Image must be under 4 MB.');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      setPreview(reader.result as string);
      setResult(null);
      setElapsed(null);
    };
    reader.readAsDataURL(file);
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file) handleFile(file);
    },
    [handleFile],
  );

  const submit = useCallback(async () => {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await jarvisClient.describeImage(
        preview,
        prompt.trim() || undefined,
      );
      setResult(res.description);
      setElapsed(res.elapsedMs);

      // Push into the chat thread so context is preserved.
      appendMessage({
        id: `vision-${Date.now()}`,
        conversationId: conversationId ?? 'pending',
        role: 'assistant',
        content: `[Vision analysis]\n${res.description}`,
        model: res.model,
        createdAt: new Date().toISOString(),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'vision inference failed');
    } finally {
      setBusy(false);
    }
  }, [preview, prompt, busy, appendMessage, conversationId]);

  const clear = () => {
    setPreview(null);
    setResult(null);
    setElapsed(null);
    setError(null);
    setPrompt('');
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <HUDPanel
      title="Vision Analysis"
      subtitle="VLM · glm-4v"
      right={<HUDTag tone="amber">{busy ? 'ANALYZING' : 'READY'}</HUDTag>}
      bodyClassName="space-y-4"
    >
      <p className="text-sm text-muted-foreground">
        Upload an image and Minnie will analyze it through the vision-language model.
        Try a screenshot, a photo, or a diagram — the description will also be added to the chat thread.
      </p>
      <HUDSweep />

      {/* Drop zone / preview */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={`relative flex min-h-[200px] items-center justify-center overflow-hidden hud-clip-sm border-2 border-dashed hud-border transition ${
          dragOver ? 'hud-bg hud-glow' : 'bg-card/30'
        }`}
      >
        {preview ? (
          <div className="relative w-full">
            <img
              src={preview}
              alt="Vision preview"
              className="max-h-[280px] w-full object-contain"
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Remove image"
              onClick={clear}
              className="absolute right-2 top-2 h-8 w-8 border hud-border bg-card/80 text-[var(--hud-danger)] hover:bg-[color-mix(in_oklab,var(--hud-danger)_18%,transparent)]"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex flex-col items-center gap-2 px-6 py-8 text-center"
          >
            <ImageIcon className="h-8 w-8 hud-text-dim" />
            <span className="hud-mono text-[11px] uppercase hud-text-soft">
              Drop image or click to upload
            </span>
            <span className="hud-mono text-[10px] hud-text-dim">
              PNG / JPG / WebP · max 4 MB
            </span>
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFile(file);
          }}
        />
      </div>

      {/* Optional prompt */}
      <div className="flex items-center gap-2">
        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Optional question — e.g. 'What device is shown?'"
          disabled={busy || !preview}
          className="hud-mono h-9 flex-1 rounded-sm border hud-border bg-card/40 px-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:hud-glow"
        />
        <Button
          type="button"
          onClick={submit}
          disabled={!preview || busy}
          className="hud-clip-sm hud-mono hud-tracking border hud-border hud-bg text-[var(--hud)] hover:hud-glow"
        >
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
          ANALYZE
        </Button>
      </div>

      {/* Result */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="hud-mono hud-clip-sm border hud-border bg-[color-mix(in_oklab,var(--hud-danger)_12%,transparent)] p-3 text-[11px] text-[var(--hud-danger)]"
          >
            {error}
          </motion.div>
        )}
        {result && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="hud-clip-sm border hud-border bg-card/30 p-4"
          >
            <header className="hud-mono mb-2 flex items-center justify-between text-[10px] uppercase">
              <span className="flex items-center gap-2 hud-text">
                <Eye className="h-3.5 w-3.5" /> JARVIS vision report
              </span>
              {elapsed !== null && (
                <span className="hud-text-dim">{elapsed} ms</span>
              )}
            </header>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
              {result}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Tip footer */}
      <div className="hud-mono text-[10px] uppercase hud-text-dim">
        tip: try asking <span className="hud-text">“open assistant”</span> then upload a screenshot of the dashboard.
      </div>
    </HUDPanel>
  );
}
