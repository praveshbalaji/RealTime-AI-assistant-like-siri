'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Sparkles, Download, Trash2, Wand2 } from 'lucide-react';

function SketchStudioInner() {
  const params = useSearchParams();
  const initialPrompt = params.get('prompt') || 'glowing arc reactor';

  const [prompt, setPrompt] = useState(initialPrompt);
  const [svg, setSvg] = useState('');
  const [model, setModel] = useState('');
  const [loading, setLoading] = useState(false);

  const generate = useCallback(async (targetPrompt: string) => {
    setLoading(true);
    try {
      const res = await fetch('/api/jarvis/sketch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: targetPrompt }),
      });
      const data = (await res.json()) as { svg?: string; model?: string };
      if (data.svg) setSvg(data.svg);
      if (data.model) setModel(data.model);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void generate(initialPrompt);
  }, [initialPrompt, generate]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    void generate(prompt.trim());
  };

  const downloadSvg = () => {
    if (!svg) return;
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `minnie-sketch-${Date.now()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#060b14] p-4 text-slate-100 md:p-8">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cyan-500/35 bg-slate-950/80 p-4">
          <div className="flex items-center gap-2 font-mono text-sm tracking-widest text-cyan-300">
            <Sparkles className="h-4 w-4" />
            <span>MINNIE // VOICE SKETCHPAD</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-xs text-slate-400">
            <span>{model || 'vector core'}</span>
            <button
              type="button"
              onClick={downloadSvg}
              disabled={!svg}
              className="flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> Save SVG
            </button>
            <button
              type="button"
              onClick={() => setSvg('')}
              className="flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-rose-200 hover:bg-rose-500/25"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe what to draw (house, star, flowchart, arc reactor)..."
            className="h-10 flex-1 rounded-lg border border-cyan-500/35 bg-slate-950/80 px-3 font-mono text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="flex items-center gap-1.5 rounded-lg border border-cyan-400/50 bg-cyan-500/20 px-4 font-mono text-xs uppercase tracking-wider text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-50"
          >
            <Wand2 className="h-4 w-4" /> {loading ? 'Drawing…' : 'Draw'}
          </button>
        </form>

        <div className="flex min-h-[440px] items-center justify-center overflow-hidden rounded-xl border border-cyan-500/35 bg-[#060b14] p-4 shadow-[0_0_32px_rgba(34,211,238,0.15)]">
          {svg ? (
            <div
              className="w-full max-w-[600px]"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          ) : (
            <p className="font-mono text-xs text-slate-500">Canvas cleared. Say or type something to draw.</p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SketchPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#060b14]" />}>
      <SketchStudioInner />
    </Suspense>
  );
}
