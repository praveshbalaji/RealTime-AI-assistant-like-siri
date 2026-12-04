'use client';

import { useState } from 'react';
import { Mic, Moon, Sun, Gauge, Volume2, Save, Check } from 'lucide-react';
import { HUDPanel, HUDTag, HUDSweep } from '@/components/hud';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { useTheme } from 'next-themes';
import { useMounted } from '@/hooks/use-mounted-client';
import { usePreferences } from './hooks/usePreferences';

export function SettingsModule() {
  const { preferences, update, saving, savedAt } = usePreferences();
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();

  return (
    <div className="space-y-4 p-4 md:p-6">
      <HUDPanel title="PB Preferences" subtitle="Minnie runtime config" right={<HUDTag>{preferences.defaultModel}</HUDTag>}>
        <p className="text-sm text-muted-foreground">
          These settings are persisted server-side and reflected across every Minnie client.
          Voice params drive both the Web Speech API (browser TTS) and Minnie's voice response.
        </p>
        <HUDSweep className="mt-3" />
      </HUDPanel>

      <div className="grid gap-4 md:grid-cols-2">
        <HUDPanel title="Appearance" subtitle="theme + motion">
          <Row icon={mounted && theme === 'dark' ? Moon : Sun} label="Dark HUD theme">
            <Switch
              checked={mounted ? theme === 'dark' : true}
              onCheckedChange={(v) => setTheme(v ? 'dark' : 'light')}
              aria-label="Toggle dark theme"
            />
          </Row>
          <Row icon={Gauge} label="Reduced motion">
            <Switch
              checked={preferences.reducedMotion}
              onCheckedChange={(v) => update({ reducedMotion: v })}
              aria-label="Toggle reduced motion"
            />
          </Row>
          <Row icon={Mic} label="Persona">
            <select
              value={preferences.persona}
              onChange={(e) => update({ persona: e.target.value as typeof preferences.persona })}
              className="hud-mono hud-clip-sm border hud-border bg-card/40 px-2 py-1 text-xs text-foreground"
            >
              <option value="minnie">minnie</option>
              <option value="jarvis">jarvis</option>
              <option value="custom">custom</option>
            </select>
          </Row>
        </HUDPanel>

        <HUDPanel title="Voice Pipeline" subtitle="stt / tts / rate">
          <Row icon={Mic} label="Push to talk (auto-send on release)">
            <Switch
              checked={preferences.voice.pushToTalk}
              onCheckedChange={(v) => update({ voice: { ...preferences.voice, pushToTalk: v } })}
            />
          </Row>
          <Row icon={Volume2} label="Auto-speak responses">
            <Switch
              checked={preferences.voice.autoSpeak}
              onCheckedChange={(v) => update({ voice: { ...preferences.voice, autoSpeak: v } })}
            />
          </Row>
          <SliderRow
            label="Rate"
            value={preferences.voice.rate}
            min={0.5}
            max={2}
            step={0.05}
            onChange={(v) => update({ voice: { ...preferences.voice, rate: v } })}
          />
          <SliderRow
            label="Pitch"
            value={preferences.voice.pitch}
            min={0}
            max={2}
            step={0.05}
            onChange={(v) => update({ voice: { ...preferences.voice, pitch: v } })}
          />
          <SliderRow
            label="Volume"
            value={preferences.voice.volume}
            min={0}
            max={1}
            step={0.05}
            onChange={(v) => update({ voice: { ...preferences.voice, volume: v } })}
          />
        </HUDPanel>

        <HUDPanel title="Backend" subtitle=".net api contract">
          <Row icon={Gauge} label="Default model">
            <select
              value={preferences.defaultModel}
              onChange={(e) => update({ defaultModel: e.target.value })}
              className="hud-mono hud-clip-sm border hud-border bg-card/40 px-2 py-1 text-xs text-foreground"
            >
              <option value="glm-4.6">glm-4.6</option>
              <option value="glm-4.5">glm-4.5</option>
              <option value="glm-4-air">glm-4-air</option>
            </select>
          </Row>
          <div className="mt-2 space-y-1 hud-mono text-[10px] uppercase hud-text-dim">
            <div>base url: <span className="hud-text-soft">/api/jarvis</span> (mock .net)</div>
            <div>cache: <span className="hud-text-soft">in-memory (redis-shaped)</span></div>
            <div>db: <span className="hud-text-soft">sqlite via prisma</span></div>
            <div>stream: <span className="hud-text-soft">sse / chunked</span></div>
          </div>
        </HUDPanel>

        <HUDPanel title="Session" subtitle="persisted locally">
          <div className="space-y-2 text-sm text-muted-foreground">
            <p>The conversation transcript and current module are persisted to <code className="hud-mono hud-text">localStorage</code> so a refresh doesn't lose context.</p>
            <Button
              variant="ghost"
              size="sm"
              className="hud-mono hud-clip-sm border hud-border hud-bg text-[var(--hud)]"
              onClick={() => {
                localStorage.removeItem('jarvis-assistant-v1');
                location.reload();
              }}
            >
              Reset local session
            </Button>
          </div>
        </HUDPanel>
      </div>

      <div className="flex items-center justify-end gap-2">
        {savedAt && (
          <span className="hud-mono text-[10px] uppercase hud-text-dim">
            saved at {savedAt.toLocaleTimeString()}
          </span>
        )}
        <Button
          disabled={saving}
          className="hud-clip-sm hud-mono border hud-border hud-bg text-[var(--hud)] hover:hud-glow"
          onClick={() => update(preferences)}
        >
          {saving ? <Save className="mr-2 h-4 w-4 animate-pulse" /> : <Check className="mr-2 h-4 w-4" />}
          {saving ? 'SAVING…' : 'SYNCED'}
        </Button>
      </div>
    </div>
  );
}

function Row({ icon: Icon, label, children }: { icon: typeof Mic; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b hud-border py-2 last:border-0">
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 hud-text-dim" />
        <Label className="text-sm text-foreground">{label}</Label>
      </div>
      {children}
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="py-2">
      <div className="hud-mono mb-1 flex items-center justify-between text-[10px] uppercase">
        <span className="hud-text-dim">{label}</span>
        <span className="hud-text-soft tabular-nums">{value.toFixed(2)}</span>
      </div>
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={([v]) => onChange(v)}
        aria-label={label}
      />
    </div>
  );
}
