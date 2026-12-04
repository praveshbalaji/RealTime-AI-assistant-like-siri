'use client';

import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Shuffle,
  Repeat,
  Volume2,
} from 'lucide-react';
import { useDesktopStore, useConsumePendingAction } from '../hooks/useDesktop';
import { HUDTag } from '@/components/hud';

/**
 * MusicApp — a voice-controllable music player.
 *
 * Voice controls (handled by `useConsumePendingAction`):
 *   - system.click / play     → play / pause toggle
 *   - system.click / pause    → play / pause toggle
 *   - system.click / next     → next track
 *   - system.click / previous → previous track
 *   - system.click / shuffle  → toggle shuffle
 *   - system.click / repeat   → toggle repeat
 *   - system.update / volume  → set volume (0-100)
 *
 * The `data-control` attribute on each button matches the control name
 * used by the intent parser, so the VoiceCursor can locate the click
 * target visually.
 */

interface Track {
  title: string;
  artist: string;
  duration: string;
}

const PLAYLIST: Track[] = [
  { title: 'Arc Reactor Hum', artist: 'Stark Industries', duration: '3:42' },
  { title: 'Mark VII Protocol', artist: 'J.A.R.V.I.S. Ensemble', duration: '4:18' },
  { title: 'Holographic Drift', artist: 'F.R.I.D.A.Y.', duration: '5:02' },
  { title: 'Suit Up Suite', artist: 'Iron Legion', duration: '2:55' },
  { title: 'Magnetron Field', artist: 'Levitation Co.', duration: '3:21' },
];

export function MusicApp({ windowId }: { windowId: string }) {
  const logClick = useDesktopStore((s) => s.logClick);
  const setWindowState = useDesktopStore((s) => s.setWindowState);
  const win = useDesktopStore((s) => s.windows.find((w) => w.id === windowId));

  // Pull local state from the window's scratchpad so it survives a re-mount.
  const state = win?.state ?? {};
  const trackIdx = (state.trackIdx as number) ?? 0;
  const playing = (state.playing as boolean) ?? false;
  const shuffle = (state.shuffle as boolean) ?? false;
  const repeat = (state.repeat as boolean) ?? false;
  const volume = (state.volume as number) ?? 60;

  const [progress, setProgress] = useState(0);

  // Simulated playback timer
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => {
      setProgress((p) => (p >= 100 ? (repeat ? 0 : 100) : p + 0.4));
    }, 200);
    return () => clearInterval(t);
  }, [playing, repeat]);

  // Consume voice actions targeted at the music app.
  useConsumePendingAction('music', (action) => {
    if (action.intent === 'system.update' && action.control === 'volume') {
      let nextVol: number;
      if (typeof action.value === 'number') {
        // value of 1/-1 means "nudge up/down"; otherwise absolute
        nextVol = action.value <= 1 && action.value >= -1 ? volume + action.value * 10 : action.value;
      } else {
        nextVol = volume;
      }
      nextVol = Math.max(0, Math.min(100, Math.round(nextVol)));
      setWindowState(windowId, { volume: nextVol });
      logClick({ windowId, appId: 'music', control: 'volume', label: `volume → ${nextVol}` });
      return;
    }
    if (action.intent !== 'system.click' || !action.control) return;

    switch (action.control) {
      case 'play':
      case 'pause':
        setWindowState(windowId, { playing: !playing });
        logClick({ windowId, appId: 'music', control: action.control, label: !playing ? 'play' : 'pause' });
        break;
      case 'next':
        setWindowState(windowId, {
          trackIdx: shuffle ? Math.floor(Math.random() * PLAYLIST.length) : (trackIdx + 1) % PLAYLIST.length,
          playing: true,
        });
        setProgress(0);
        logClick({ windowId, appId: 'music', control: 'next', label: 'next track' });
        break;
      case 'previous':
        setWindowState(windowId, {
          trackIdx: (trackIdx - 1 + PLAYLIST.length) % PLAYLIST.length,
          playing: true,
        });
        setProgress(0);
        logClick({ windowId, appId: 'music', control: 'previous', label: 'previous track' });
        break;
      case 'shuffle':
        setWindowState(windowId, { shuffle: !shuffle });
        logClick({ windowId, appId: 'music', control: 'shuffle', label: !shuffle ? 'shuffle on' : 'shuffle off' });
        break;
      case 'repeat':
        setWindowState(windowId, { repeat: !repeat });
        logClick({ windowId, appId: 'music', control: 'repeat', label: !repeat ? 'repeat on' : 'repeat off' });
        break;
    }
  });

  const track = PLAYLIST[trackIdx];

  const click = (control: string, fn: () => void, label: string) => {
    fn();
    logClick({ windowId, appId: 'music', control, label });
  };

  return (
    <div className="flex h-full flex-col gap-2 p-3">
      {/* Album art */}
      <div className="relative flex h-24 items-center justify-center overflow-hidden rounded-md hud-bg hud-scanlines">
        <motion.div
          animate={playing ? { rotate: 360 } : { rotate: 0 }}
          transition={playing ? { duration: 6, repeat: Infinity, ease: 'linear' } : { duration: 0 }}
          className="h-16 w-16 rounded-full border-2 border-[var(--hud)] hud-glow"
          style={{
            background:
              'radial-gradient(circle at 50% 50%, var(--hud) 0%, transparent 70%)',
          }}
        />
        <AnimatePresence>
          {playing && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="hud-mono absolute bottom-1 right-2 text-[9px] uppercase hud-tracking hud-text"
            >
              ▶ playing
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Track info */}
      <div className="space-y-0.5 text-center">
        <p className="truncate text-sm font-medium text-foreground">{track.title}</p>
        <p className="hud-mono truncate text-[10px] uppercase hud-text-dim">{track.artist}</p>
      </div>

      {/* Progress */}
      <div className="space-y-1">
        <div className="h-1 overflow-hidden rounded-full bg-card/60">
          <motion.div
            className="h-full bg-[var(--hud)]"
            animate={{ width: `${progress}%` }}
            transition={{ duration: 0.2 }}
          />
        </div>
        <div className="hud-mono flex justify-between text-[9px] hud-text-dim">
          <span>{Math.floor((progress / 100) * 180)}s</span>
          <span>{track.duration}</span>
        </div>
      </div>

      {/* Transport controls */}
      <div className="flex items-center justify-center gap-1.5">
        <IconBtn control="shuffle" active={shuffle} onClick={() => click('shuffle', () => setWindowState(windowId, { shuffle: !shuffle }), !shuffle ? 'shuffle on' : 'shuffle off')}>
          <Shuffle className="h-3.5 w-3.5" />
        </IconBtn>
        <IconBtn control="previous" onClick={() => click('previous', () => { setWindowState(windowId, { trackIdx: (trackIdx - 1 + PLAYLIST.length) % PLAYLIST.length, playing: true }); setProgress(0); }, 'previous track')}>
          <SkipBack className="h-4 w-4" />
        </IconBtn>
        <IconBtn control="play" active={playing} large onClick={() => click('play', () => setWindowState(windowId, { playing: !playing }), !playing ? 'play' : 'pause')}>
          {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
        </IconBtn>
        <IconBtn control="next" onClick={() => click('next', () => { setWindowState(windowId, { trackIdx: (trackIdx + 1) % PLAYLIST.length, playing: true }); setProgress(0); }, 'next track')}>
          <SkipForward className="h-4 w-4" />
        </IconBtn>
        <IconBtn control="repeat" active={repeat} onClick={() => click('repeat', () => setWindowState(windowId, { repeat: !repeat }), !repeat ? 'repeat on' : 'repeat off')}>
          <Repeat className="h-3.5 w-3.5" />
        </IconBtn>
      </div>

      {/* Volume */}
      <div className="mt-1 flex items-center gap-2">
        <Volume2 className="h-3.5 w-3.5 hud-text-dim" />
        <input
          type="range"
          min={0}
          max={100}
          value={volume}
          data-control="volume"
          onChange={(e) => {
            const v = Number(e.target.value);
            setWindowState(windowId, { volume: v });
          }}
          className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-card/60 accent-[var(--hud)]"
          aria-label="Volume"
        />
        <HUDTag>{volume}</HUDTag>
      </div>
    </div>
  );
}

function IconBtn({
  children,
  onClick,
  active,
  large,
  control,
}: {
  children: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  large?: boolean;
  control: string;
}) {
  return (
    <button
      data-control={control}
      onClick={onClick}
      aria-label={control}
      className={`flex items-center justify-center rounded-md border transition ${
        large ? 'h-9 w-9' : 'h-7 w-7'
      } ${
        active
          ? 'hud-border hud-bg hud-text hud-glow'
          : 'hud-border bg-card/40 text-muted-foreground hover:hud-text hover:hud-bg'
      }`}
    >
      {children}
    </button>
  );
}
