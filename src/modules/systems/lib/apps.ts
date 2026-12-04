/**
 * App registry for the Systems (virtual desktop) module.
 *
 * Each entry maps an `appId` to its display metadata + the React component
 * that renders inside a window. The registry is consumed by:
 *   - the Dock (shows all registered apps)
 *   - the Desktop (renders the right component for each open window)
 *
 * Components are imported eagerly because they're small and code-splitting
 * at the window level adds little benefit (the whole desktop mounts at once).
 */

import type { LucideIcon } from 'lucide-react';
import {
  Music2,
  CloudSun,
  Newspaper,
  Activity,
  StickyNote,
  Camera,
  TerminalSquare,
} from 'lucide-react';
import { MusicApp } from '../apps/MusicApp';
import { WeatherApp } from '../apps/WeatherApp';
import { NewsApp } from '../apps/NewsApp';
import { MonitorApp } from '../apps/MonitorApp';
import { NotesApp } from '../apps/NotesApp';
import { CameraApp } from '../apps/CameraApp';
import { ConsoleApp } from '../apps/ConsoleApp';

export interface AppRegistration {
  id: string;
  label: string;
  short: string;
  icon: LucideIcon;
  component: React.ComponentType<{ windowId: string }>;
  /** Voice cue — appended to the assistant's help hint. */
  voiceExamples: string[];
}

export const APP_REGISTRY: AppRegistration[] = [
  {
    id: 'music',
    label: 'Music Player',
    short: 'Music',
    icon: Music2,
    component: MusicApp,
    voiceExamples: ['open music', 'play music', 'set volume to 50'],
  },
  {
    id: 'weather',
    label: 'Weather',
    short: 'Weather',
    icon: CloudSun,
    component: WeatherApp,
    voiceExamples: ['open weather', 'refresh weather'],
  },
  {
    id: 'news',
    label: 'News Feed',
    short: 'News',
    icon: Newspaper,
    component: NewsApp,
    voiceExamples: ['open news', 'refresh news', 'next headline'],
  },
  {
    id: 'monitor',
    label: 'System Monitor',
    short: 'Monitor',
    icon: Activity,
    component: MonitorApp,
    voiceExamples: ['open monitor', 'pause monitor', 'reset monitor'],
  },
  {
    id: 'notes',
    label: 'Notes',
    short: 'Notes',
    icon: StickyNote,
    component: NotesApp,
    voiceExamples: ['open notes', 'new note', 'type hello into notes'],
  },
  {
    id: 'camera',
    label: 'Camera Feed',
    short: 'Camera',
    icon: Camera,
    component: CameraApp,
    voiceExamples: ['open camera', 'snapshot camera'],
  },
  {
    id: 'console',
    label: 'Terminal',
    short: 'Console',
    icon: TerminalSquare,
    component: ConsoleApp,
    voiceExamples: ['open console', 'clear console'],
  },
];

export function getApp(id: string): AppRegistration | undefined {
  return APP_REGISTRY.find((a) => a.id === id);
}
