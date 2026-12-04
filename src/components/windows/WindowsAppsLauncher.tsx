'use client';

import { useEffect, useMemo, useState } from 'react';
import { AppWindow, Music, Search, Volume2, Camera, RefreshCw, Play } from 'lucide-react';
import { HUDPanel, HUDTag } from '@/components/hud';
import { jarvisClient } from '@/lib/jarvis-client';

interface WinApp {
  name: string;
  appId: string;
  source: string;
}

export function WindowsAppsLauncher() {
  const [apps, setApps] = useState<WinApp[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<string | null>(null);

  const loadApps = async (refresh = false) => {
    setLoading(true);
    try {
      const res = await jarvisClient.listWindowsApps(refresh);
      setApps(res.apps ?? []);
    } catch {
      setApps([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadApps(false);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return apps.slice(0, 24);
    return apps.filter((a) => a.name.toLowerCase().includes(q)).slice(0, 24);
  }, [apps, query]);

  const runAction = async (payload: { command: string } | { descriptor: Record<string, unknown> }) => {
    setStatus('Executing on Windows…');
    try {
      const res = await jarvisClient.executeWindowsCommand(payload);
      setStatus(res.summary || 'Done.');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Execution failed');
    }
  };

  return (
    <HUDPanel
      title="Windows OS Control"
      subtitle={`${apps.length} installed Windows apps indexed · Siri-style real OS execution`}
      right={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadApps(true)}
            className="hud-mono flex items-center gap-1 rounded border hud-border px-2 py-1 text-[10px] uppercase hud-text-soft hover:hud-text"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            Rescan
          </button>
          <HUDTag tone="hud">WIN32 ACTIVE</HUDTag>
        </div>
      }
      scanlines
    >
      <div className="space-y-3">
        {/* Quick OS actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runAction({ command: 'play music' })}
            className="hud-mono hud-clip-sm flex items-center gap-1.5 border hud-border hud-bg px-3 py-1.5 text-[11px] uppercase hud-tracking text-[var(--hud)] hover:hud-glow"
          >
            <Music className="h-3.5 w-3.5" /> Play Music in Browser
          </button>
          <button
            type="button"
            onClick={() => void runAction({ command: 'pause music' })}
            className="hud-mono hud-clip-sm flex items-center gap-1.5 border hud-border bg-card/40 px-3 py-1.5 text-[11px] uppercase hud-tracking text-muted-foreground hover:hud-text"
          >
            <Play className="h-3.5 w-3.5" /> Play / Pause Media
          </button>
          <button
            type="button"
            onClick={() => void runAction({ command: 'take screenshot' })}
            className="hud-mono hud-clip-sm flex items-center gap-1.5 border hud-border bg-card/40 px-3 py-1.5 text-[11px] uppercase hud-tracking text-muted-foreground hover:hud-text"
          >
            <Camera className="h-3.5 w-3.5" /> Screenshot
          </button>
          <button
            type="button"
            onClick={() => void runAction({ command: 'volume up' })}
            className="hud-mono hud-clip-sm flex items-center gap-1.5 border hud-border bg-card/40 px-3 py-1.5 text-[11px] uppercase hud-tracking text-muted-foreground hover:hud-text"
          >
            <Volume2 className="h-3.5 w-3.5" /> Volume +
          </button>
        </div>

        {/* Search installed Windows apps */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 hud-text-dim" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search any installed Windows app (Chrome, VS Code, Calculator, Spotify, Word…)"
              className="hud-mono h-8 w-full rounded-sm border hud-border bg-card/40 pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:hud-glow"
            />
          </div>
          {status && (
            <span className="hud-mono max-w-xs truncate text-[11px] text-[var(--hud)]">
              {status}
            </span>
          )}
        </div>

        {/* App grid */}
        <div className="grid max-h-44 grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {filtered.map((app) => (
            <button
              key={`${app.source}-${app.appId}-${app.name}`}
              type="button"
              onClick={() => void runAction({ descriptor: { type: 'open_app', app: app.name } })}
              title={`Launch ${app.name}`}
              className="hud-mono hud-clip-sm flex items-center gap-1.5 truncate border hud-border bg-card/30 px-2.5 py-1.5 text-left text-[11px] text-muted-foreground transition hover:hud-bg hover:hud-text"
            >
              <AppWindow className="h-3.5 w-3.5 shrink-0 text-[var(--hud)]" />
              <span className="truncate">{app.name}</span>
            </button>
          ))}
        </div>
      </div>
    </HUDPanel>
  );
}
