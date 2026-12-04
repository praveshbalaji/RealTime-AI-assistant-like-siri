'use client';

import { useState } from 'react';
import { RefreshCw, Thermometer, Droplets, Wind } from 'lucide-react';
import { useConsumePendingAction, useDesktopStore } from '../hooks/useDesktop';
import { HUDTag } from '@/components/hud';

/**
 * WeatherApp — a simulated weather forecast card.
 * Voice controls: refresh, celsius, fahrenheit.
 */

interface Forecast {
  day: string;
  hi: number;
  lo: number;
  cond: string;
}

const CONDITIONS = ['Clear', 'Cloudy', 'Rain', 'Storm', 'Snow', 'Fog'];

function seedForecast(seed: number): Forecast[] {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  return days.map((day, i) => {
    const r = (seed + i * 7) % CONDITIONS.length;
    return {
      day,
      hi: 18 + ((seed + i * 3) % 12),
      lo: 8 + ((seed + i * 5) % 8),
      cond: CONDITIONS[r],
    };
  });
}

export function WeatherApp({ windowId }: { windowId: string }) {
  const logClick = useDesktopStore((s) => s.logClick);
  const setWindowState = useDesktopStore((s) => s.setWindowState);
  const win = useDesktopStore((s) => s.windows.find((w) => w.id === windowId));
  const state = win?.state ?? {};

  const unit = (state.unit as 'C' | 'F') ?? 'C';
  const seed = (state.seed as number) ?? 42;
  const location = (state.location as string) ?? 'Stark Tower, NYC';

  const [refreshing, setRefreshing] = useState(false);
  const [forecast] = useState<Forecast[]>(() => seedForecast(seed));

  const doRefresh = () => {
    setRefreshing(true);
    const nextSeed = Math.floor(Math.random() * 1000);
    setWindowState(windowId, { seed: nextSeed });
    setTimeout(() => {
      setRefreshing(false);
      logClick({ windowId, appId: 'weather', control: 'refresh', label: 'refreshed forecast' });
    }, 600);
  };

  useConsumePendingAction('weather', (action) => {
    if (action.intent !== 'system.click' || !action.control) return;
    switch (action.control) {
      case 'refresh':
        doRefresh();
        break;
      case 'celsius':
        setWindowState(windowId, { unit: 'C' });
        logClick({ windowId, appId: 'weather', control: 'celsius', label: '°C' });
        break;
      case 'fahrenheit':
        setWindowState(windowId, { unit: 'F' });
        logClick({ windowId, appId: 'weather', control: 'fahrenheit', label: '°F' });
        break;
    }
  });

  const toUnit = (c: number) => (unit === 'F' ? Math.round(c * 1.8 + 32) : c);
  const today = forecast[0];

  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-foreground">{location}</p>
          <p className="hud-mono text-[10px] uppercase hud-text-dim">5-day forecast</p>
        </div>
        <button
          data-control="refresh"
          onClick={doRefresh}
          aria-label="Refresh weather"
          className="flex h-7 w-7 items-center justify-center rounded-md border hud-border bg-card/40 text-[var(--hud)] transition hover:hud-bg"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Current */}
      <div className="relative flex items-center justify-between rounded-md border hud-border bg-card/30 p-3">
        <div>
          <p className="text-3xl font-light hud-text">{toUnit(today.hi)}°</p>
          <p className="hud-mono text-[10px] uppercase hud-text-dim">{today.cond}</p>
        </div>
        <div className="space-y-1 text-right">
          <div className="hud-mono flex items-center justify-end gap-1 text-[10px] hud-text-soft">
            <Thermometer className="h-3 w-3" /> H {toUnit(today.hi)}° / L {toUnit(today.lo)}°
          </div>
          <div className="hud-mono flex items-center justify-end gap-1 text-[10px] hud-text-soft">
            <Droplets className="h-3 w-3" /> 62%
          </div>
          <div className="hud-mono flex items-center justify-end gap-1 text-[10px] hud-text-soft">
            <Wind className="h-3 w-3" /> 14 km/h
          </div>
        </div>
      </div>

      {/* Unit toggle */}
      <div className="flex gap-1">
        {(['C', 'F'] as const).map((u) => (
          <button
            key={u}
            data-control={u === 'C' ? 'celsius' : 'fahrenheit'}
            onClick={() => {
              setWindowState(windowId, { unit: u });
              logClick({ windowId, appId: 'weather', control: u === 'C' ? 'celsius' : 'fahrenheit', label: `°${u}` });
            }}
            className={`hud-mono flex-1 rounded-sm border px-2 py-1 text-[10px] uppercase hud-tracking transition ${
              unit === u ? 'hud-border hud-bg hud-text' : 'hud-border bg-card/30 text-muted-foreground hover:hud-text'
            }`}
          >
            °{u}
          </button>
        ))}
      </div>

      {/* Forecast list */}
      <div className="flex-1 space-y-1 overflow-y-auto">
        {forecast.map((f) => (
          <div key={f.day} className="flex items-center justify-between rounded-sm border hud-border/50 bg-card/20 px-2 py-1.5 text-xs">
            <span className="hud-mono uppercase hud-text-dim">{f.day}</span>
            <span className="text-muted-foreground">{f.cond}</span>
            <span className="hud-mono hud-text-soft">
              {toUnit(f.hi)}° / {toUnit(f.lo)}°
            </span>
          </div>
        ))}
      </div>

      <HUDTag tone="muted">seed {seed}</HUDTag>
    </div>
  );
}
