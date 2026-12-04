/**
 * WindowsAutomationService — full Windows OS control layer for Minnie
 *
 * Gives JARVIS Siri-like control over the host Windows machine:
 *   - Discover & launch any installed Windows app (Start Menu, UWP, Win32, Settings)
 *   - Open, search, focus, minimize, maximize, and reliably close any app (incl. Chrome/Edge/Code/Explorer)
 *   - Browser tab control via Windows UI Automation (close specific tab, switch tab, new/close tab)
 *   - System-wide file, folder, and drive search & launch
 *   - Auto-play music in browser (YouTube / Spotify) + system media keys
 *   - CoreAudio volume, display brightness, keyboard typing, hotkeys, screenshots, lock, telemetry
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { cache } from '@/lib/cache';
import { askJarvisBrain } from '@/lib/ai-brain';
import { GEMINI_CHAT_MODELS, callGeminiGenerateContent, getGeminiApiKey } from '@/lib/google-ai-config';

const execFileAsync = promisify(execFile);

export interface WindowsAppEntry {
  name: string;
  appId: string;
  source: 'startapps' | 'builtin' | 'uri';
  keywords?: string[];
}

export interface WindowsActionResult {
  ok: boolean;
  action: string;
  summary: string;
  detail?: string;
  data?: unknown;
}

export type WindowsActionDescriptor =
  | { type: 'play_music'; query?: string; platform?: 'youtube' | 'youtube-music' | 'spotify' }
  | { type: 'open_app'; app: string }
  | { type: 'close_app'; app: string }
  | { type: 'focus_app'; app: string }
  | { type: 'minimize_app'; app: string }
  | { type: 'maximize_app'; app: string }
  | { type: 'close_browser_tab'; tabQuery?: string }
  | { type: 'switch_browser_tab'; tabQuery: string }
  | { type: 'open_file'; query: string }
  | { type: 'create_folder'; name: string; location?: string }
  | { type: 'open_url'; url: string }
  | { type: 'web_search'; query: string; engine?: 'google' | 'youtube' | 'bing' }
  | { type: 'media_key'; key: 'play_pause' | 'next' | 'previous' | 'stop' }
  | { type: 'volume'; mode: 'up' | 'down' | 'mute' | 'unmute' | 'set'; level?: number }
  | { type: 'brightness'; mode: 'up' | 'down' | 'set'; level?: number }
  | { type: 'type_text'; text: string }
  | { type: 'hotkey'; name: string }
  | { type: 'open_folder'; folder: string }
  | { type: 'screenshot' }
  | { type: 'lock_screen' }
  | { type: 'empty_recycle_bin' }
  | { type: 'show_desktop' }
  | { type: 'active_window'; mode: 'close' | 'minimize' | 'maximize' }
  | { type: 'list_open_windows' }
  | { type: 'read_clipboard' }
  | { type: 'read_file'; query: string }
  | { type: 'write_file'; target: string; content: string; append?: boolean }
  | { type: 'edit_file'; target: string; instruction: string }
  | { type: 'chat_message'; app?: string; target?: string; message: string }
  | { type: 'run_shell'; command: string }
  | { type: 'ui_overwrite'; field?: string; text: string; app?: string }
  | { type: 'ui_select_dropdown'; dropdown?: string; option: string; app?: string }
  | { type: 'ui_click_button'; label: string; kind?: 'button' | 'radio' | 'toggle'; state?: 'on' | 'off' | 'toggle'; app?: string }
  | { type: 'screen_assist'; question: string }
  | { type: 'cursor_action'; op: 'move' | 'click' | 'double_click' | 'right_click'; target?: string; x?: number; y?: number; app?: string }
  | {
      type: 'editor_cursor';
      op:
        | 'select_all'
        | 'select_line'
        | 'select_lines'
        | 'select_word'
        | 'select_text'
        | 'replace_selection'
        | 'move_line'
        | 'move_cursor'
        | 'delete_selection'
        | 'goto_start'
        | 'goto_end';
      target?: string;
      replacement?: string;
      direction?: 'up' | 'down' | 'left' | 'right';
      unit?: 'char' | 'word' | 'line' | 'doc';
      count?: number;
    }
  | { type: 'make_call'; target: string; platform?: 'phone' | 'whatsapp' | 'teams' }
  | { type: 'end_call' }
  | { type: 'send_email'; to?: string; subject?: string; body?: string }
  | { type: 'proofread'; text?: string; replace?: boolean }
  | { type: 'generate_code'; prompt?: string; fromComment?: boolean }
  | { type: 'draw'; prompt: string }
  | { type: 'system_status' }
  | { type: 'network_info' };

const APPS_CACHE_KEY = 'jarvis:windows:installed-apps';

const BUILTIN_APPS: WindowsAppEntry[] = [
  { name: 'Settings', appId: 'ms-settings:', source: 'uri', keywords: ['windows settings', 'system settings', 'preferences'] },
  { name: 'Wi-Fi Settings', appId: 'ms-settings:network-wifi', source: 'uri', keywords: ['wifi', 'wi-fi', 'network'] },
  { name: 'Bluetooth Settings', appId: 'ms-settings:bluetooth', source: 'uri', keywords: ['bluetooth'] },
  { name: 'Display Settings', appId: 'ms-settings:display', source: 'uri', keywords: ['display', 'screen settings'] },
  { name: 'Sound Settings', appId: 'ms-settings:sound', source: 'uri', keywords: ['audio settings', 'sound settings'] },
  { name: 'Windows Update', appId: 'ms-settings:windowsupdate', source: 'uri', keywords: ['windows update'] },
  { name: 'Notepad', appId: 'notepad.exe', source: 'builtin', keywords: ['text editor', 'notes'] },
  { name: 'Calculator', appId: 'calc.exe', source: 'builtin', keywords: ['calc'] },
  { name: 'File Explorer', appId: 'explorer.exe', source: 'builtin', keywords: ['explorer', 'files', 'my computer', 'this pc'] },
  { name: 'Task Manager', appId: 'taskmgr.exe', source: 'builtin', keywords: ['taskmgr', 'processes'] },
  { name: 'Command Prompt', appId: 'cmd.exe', source: 'builtin', keywords: ['cmd', 'console'] },
  { name: 'PowerShell', appId: 'powershell.exe', source: 'builtin', keywords: ['terminal', 'shell'] },
  { name: 'Windows Terminal', appId: 'wt.exe', source: 'builtin', keywords: ['terminal', 'wt'] },
  { name: 'Paint', appId: 'mspaint.exe', source: 'builtin', keywords: ['mspaint', 'draw'] },
  { name: 'Control Panel', appId: 'control.exe', source: 'builtin', keywords: ['control panel'] },
  { name: 'Device Manager', appId: 'devmgmt.msc', source: 'builtin', keywords: ['device manager'] },
  { name: 'Snipping Tool', appId: 'ms-screenclip:', source: 'uri', keywords: ['snip', 'screen capture'] },
  { name: 'Recycle Bin', appId: 'shell:RecycleBinFolder', source: 'uri', keywords: ['trash', 'bin'] },
];

const APP_ALIASES: Record<string, string> = {
  vscode: 'Visual Studio Code',
  'vs code': 'Visual Studio Code',
  code: 'Visual Studio Code',
  chrome: 'Google Chrome',
  browser: 'Google Chrome',
  edge: 'Microsoft Edge',
  'ms edge': 'Microsoft Edge',
  word: 'Word',
  'ms word': 'Word',
  excel: 'Excel',
  'ms excel': 'Excel',
  powerpoint: 'PowerPoint',
  ppt: 'PowerPoint',
  calc: 'Calculator',
  files: 'File Explorer',
  explorer: 'File Explorer',
  'my computer': 'File Explorer',
  'this pc': 'File Explorer',
  terminal: 'Windows Terminal',
  cmd: 'Command Prompt',
  taskmgr: 'Task Manager',
  'task manager': 'Task Manager',
  paint: 'Paint',
  settings: 'Settings',
  'wi-fi': 'Wi-Fi Settings',
  wifi: 'Wi-Fi Settings',
  bluetooth: 'Bluetooth Settings',
  whatsapp: 'WhatsApp',
  spotify: 'Spotify',
  discord: 'Discord',
  telegram: 'Telegram',
  vlc: 'VLC media player',
  obs: 'OBS Studio',
  steam: 'Steam',
  teams: 'Microsoft Teams',
  outlook: 'Outlook',
  antigravity: 'Antigravity',
};

/** Maps user-friendly app nouns to real Windows ProcessName substrings for close/focus/minimize. */
const PROCESS_ALIASES: Record<string, string[]> = {
  browser: ['chrome', 'msedge', 'firefox', 'brave', 'opera'],
  'web browser': ['chrome', 'msedge', 'firefox', 'brave', 'opera'],
  chrome: ['chrome'],
  'google chrome': ['chrome'],
  edge: ['msedge'],
  'microsoft edge': ['msedge'],
  firefox: ['firefox'],
  brave: ['brave'],
  vscode: ['Code'],
  'vs code': ['Code'],
  'visual studio code': ['Code'],
  code: ['Code'],
  notepad: ['notepad'],
  calculator: ['CalculatorApp', 'calc'],
  calc: ['CalculatorApp', 'calc'],
  terminal: ['WindowsTerminal', 'wt', 'cmd', 'powershell'],
  'windows terminal': ['WindowsTerminal', 'wt'],
  cmd: ['cmd'],
  'command prompt': ['cmd'],
  powershell: ['powershell', 'pwsh'],
  word: ['WINWORD'],
  excel: ['EXCEL'],
  powerpoint: ['POWERPNT'],
  outlook: ['OUTLOOK', 'olk'],
  teams: ['ms-teams', 'Teams'],
  spotify: ['Spotify'],
  discord: ['Discord'],
  whatsapp: ['WhatsApp'],
  telegram: ['Telegram'],
  vlc: ['vlc'],
  paint: ['mspaint'],
  'task manager': ['Taskmgr'],
};

const KNOWN_WEBSITES: Record<string, string> = {
  youtube: 'https://www.youtube.com',
  'youtube music': 'https://music.youtube.com',
  yt: 'https://www.youtube.com',
  google: 'https://www.google.com',
  gmail: 'https://mail.google.com',
  mail: 'https://mail.google.com',
  github: 'https://github.com',
  chatgpt: 'https://chatgpt.com',
  claude: 'https://claude.ai',
  gemini: 'https://gemini.google.com',
  spotify: 'https://open.spotify.com',
  netflix: 'https://www.netflix.com',
  reddit: 'https://www.reddit.com',
  twitter: 'https://x.com',
  x: 'https://x.com',
  linkedin: 'https://www.linkedin.com',
  whatsapp: 'https://web.whatsapp.com',
  maps: 'https://maps.google.com',
  'google maps': 'https://maps.google.com',
  instagram: 'https://www.instagram.com',
  amazon: 'https://www.amazon.com',
  wikipedia: 'https://www.wikipedia.org',
};

const PROTECTED_PROCESSES = new Set([
  'system',
  'idle',
  'smss',
  'csrss',
  'wininit',
  'services',
  'lsass',
  'svchost',
  'winlogon',
  'dwm',
  'explorer',
  'fontdrvhost',
  'sihost',
  'taskhostw',
  'electron',
]);

function isWindows(): boolean {
  return process.platform === 'win32';
}

function psEscape(str: string): string {
  return str.replace(/'/g, "''");
}

async function runPowerShell(script: string, timeoutMs = 15000): Promise<string> {
  if (!isWindows()) {
    throw new Error('Windows automation is only available when running on Windows.');
  }
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { timeout: timeoutMs, windowsHide: true, maxBuffer: 6 * 1024 * 1024 },
  );
  return stdout.trim();
}

async function runPowerShellBuffer(script: string, timeoutMs = 15000): Promise<Buffer> {
  if (!isWindows()) {
    throw new Error('Windows automation is only available when running on Windows.');
  }
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024, encoding: 'buffer' },
  );
  return stdout;
}

async function openWithShell(target: string): Promise<void> {
  if (!isWindows()) {
    throw new Error('Windows shell launch is only available on Windows.');
  }
  const safe = psEscape(target);
  await runPowerShell(`Start-Process -FilePath '${safe}'`);
}

async function findYouTubeWatchUrl(query: string): Promise<string | null> {
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(searchUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    if (match?.[1]) {
      return `https://www.youtube.com/watch?v=${match[1]}&autoplay=1`;
    }
    return null;
  } catch {
    return null;
  }
}

function scoreAppMatch(app: WindowsAppEntry, queryLower: string): number {
  const nameLower = app.name.toLowerCase();
  if (nameLower === queryLower) return 100;
  if (app.keywords?.some((k) => k.toLowerCase() === queryLower)) return 95;
  if (nameLower.startsWith(queryLower)) return 85;
  const words = nameLower.split(/[\s\-_]+/);
  if (words.some((w) => w === queryLower)) return 80;
  if (nameLower.includes(queryLower)) return 65;
  if (app.keywords?.some((k) => k.toLowerCase().includes(queryLower))) return 60;
  const queryTokens = queryLower.split(/\s+/).filter(Boolean);
  if (queryTokens.length > 1 && queryTokens.every((t) => nameLower.includes(t))) return 70;
  return 0;
}

function buildProcessTargets(appQuery: string): string[] {
  const cleaned = appQuery.trim().toLowerCase();
  const mapped = PROCESS_ALIASES[cleaned];
  if (mapped && mapped.length > 0) return mapped;
  const appAlias = APP_ALIASES[cleaned];
  const targets = [cleaned];
  if (appAlias && !targets.includes(appAlias.toLowerCase())) {
    targets.push(appAlias.toLowerCase());
  }
  return targets;
}

export const windowsAutomationService = {
  async listInstalledApps(forceRefresh = false): Promise<WindowsAppEntry[]> {
    if (!isWindows()) return BUILTIN_APPS;
    if (!forceRefresh) {
      const cached = await cache.getJSON<WindowsAppEntry[]>(APPS_CACHE_KEY);
      if (cached && cached.length > 0) return cached;
    }

    const apps: WindowsAppEntry[] = [...BUILTIN_APPS];
    try {
      const json = await runPowerShell(
        'Get-StartApps | Where-Object { $_.Name -and $_.AppID } | Sort-Object Name | Select-Object Name, AppID | ConvertTo-Json -Compress',
        12000,
      );
      if (json) {
        const parsed = JSON.parse(json) as
          | { Name: string; AppID: string }
          | { Name: string; AppID: string }[];
        const list = Array.isArray(parsed) ? parsed : [parsed];
        const seen = new Set(apps.map((a) => a.name.toLowerCase()));
        for (const item of list) {
          if (!item.Name || !item.AppID) continue;
          const key = item.Name.trim().toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          apps.push({
            name: item.Name.trim(),
            appId: item.AppID.trim(),
            source: 'startapps',
          });
        }
      }
    } catch {
      // Fall back to built-ins if StartApps query fails
    }

    apps.sort((a, b) => a.name.localeCompare(b.name));
    await cache.setJSON(APPS_CACHE_KEY, apps, 300);
    return apps;
  },

  async findApp(query: string): Promise<WindowsAppEntry | null> {
    const cleaned = query
      .toLowerCase()
      .replace(/\b(?:app|application|program|software|please|for me)\b/g, '')
      .trim();
    if (!cleaned) return null;

    const aliased = APP_ALIASES[cleaned] ?? cleaned;
    const apps = await this.listInstalledApps();

    let best: { app: WindowsAppEntry; score: number } | null = null;
    for (const app of apps) {
      const score = Math.max(
        scoreAppMatch(app, aliased.toLowerCase()),
        scoreAppMatch(app, cleaned),
      );
      if (score > 0 && (!best || score > best.score)) {
        best = { app, score };
      }
    }
    return best ? best.app : null;
  },

  async openFileOrPath(query: string): Promise<WindowsActionResult> {
    const cleaned = query.trim().replace(/^["']|["']$/g, '');
    if (!cleaned) {
      return { ok: false, action: 'open_file', summary: 'Please specify a file or folder name, PB.' };
    }

    // Drive letter e.g. "c drive", "d drive", "D:\"
    const driveMatch = cleaned.match(/^([a-z])\s*(?:drive|:?\\?)$/i);
    if (driveMatch) {
      const driveRoot = `${driveMatch[1].toUpperCase()}:\\`;
      await openWithShell(driveRoot);
      return {
        ok: true,
        action: 'open_file',
        summary: `Opened ${driveRoot} in File Explorer, PB.`,
        detail: driveRoot,
      };
    }

    // Direct absolute path
    if (/^[a-z]:\\/i.test(cleaned) || cleaned.startsWith('\\\\')) {
      try {
        await fs.access(cleaned);
        await openWithShell(cleaned);
        return {
          ok: true,
          action: 'open_file',
          summary: `Opened ${path.basename(cleaned) || cleaned}, PB.`,
          detail: cleaned,
        };
      } catch {
        return {
          ok: false,
          action: 'open_file',
          summary: `Path "${cleaned}" does not exist on this system, PB.`,
        };
      }
    }

    // Search common user directories up to depth 3
    const safeQ = psEscape(cleaned);
    const found = await runPowerShell(
      `
      $q = '*${safeQ}*'
      $roots = @(
        [Environment]::GetFolderPath('Desktop'),
        [Environment]::GetFolderPath('MyDocuments'),
        (Join-Path $env:USERPROFILE 'Downloads'),
        [Environment]::GetFolderPath('MyPictures'),
        [Environment]::GetFolderPath('MyVideos'),
        [Environment]::GetFolderPath('MyMusic')
      ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -Unique
      $hit = $null
      foreach ($r in $roots) {
        $hit = Get-ChildItem -Path $r -Filter $q -Recurse -Depth 3 -ErrorAction SilentlyContinue |
          Sort-Object @{Expression={ $_.PSIsContainer }; Ascending=$false}, LastWriteTime -Descending |
          Select-Object -First 1
        if ($hit) { break }
      }
      if ($hit) { $hit.FullName }
      `,
      15000,
    );

    if (found) {
      await openWithShell(found);
      return {
        ok: true,
        action: 'open_file',
        summary: `Opened ${path.basename(found)}, PB.`,
        detail: found,
      };
    }

    return {
      ok: false,
      action: 'open_file',
      summary: `Could not find a file or folder matching "${cleaned}", PB.`,
    };
  },

  async createFolder(name: string, location = 'desktop'): Promise<WindowsActionResult> {
    const cleanName = name.trim().replace(/[<>:"/\\|?*]/g, '');
    if (!cleanName) {
      return { ok: false, action: 'create_folder', summary: 'Invalid folder name, PB.' };
    }
    const baseMap: Record<string, string> = {
      desktop: path.join(os.homedir(), 'Desktop'),
      documents: path.join(os.homedir(), 'Documents'),
      downloads: path.join(os.homedir(), 'Downloads'),
      home: os.homedir(),
    };
    const baseDir = baseMap[location.toLowerCase()] ?? path.join(os.homedir(), 'Desktop');
    const target = path.join(baseDir, cleanName);
    await fs.mkdir(target, { recursive: true });
    await openWithShell(target);
    return {
      ok: true,
      action: 'create_folder',
      summary: `Created folder "${cleanName}" on ${location} and opened it, PB.`,
      detail: target,
    };
  },

  async openApp(appQuery: string): Promise<WindowsActionResult> {
    const cleaned = appQuery.trim();
    const lower = cleaned.toLowerCase();

    // Check drive letters or explicit Windows paths first
    if (/^[a-z]\s*(?:drive|:?\\?)$/i.test(cleaned) || /^[a-z]:\\/i.test(cleaned)) {
      return this.openFileOrPath(cleaned);
    }

    const match = await this.findApp(cleaned);
    if (match) {
      if (match.source === 'startapps') {
        const safeId = psEscape(`shell:AppsFolder\\${match.appId}`);
        await runPowerShell(`Start-Process -FilePath 'explorer.exe' -ArgumentList '${safeId}'`);
      } else {
        await openWithShell(match.appId);
      }
      return {
        ok: true,
        action: 'open_app',
        summary: `Opened ${match.name}, PB.`,
        detail: match.appId,
        data: { app: match },
      };
    }

    // Known websites
    if (KNOWN_WEBSITES[lower]) {
      await openWithShell(KNOWN_WEBSITES[lower]);
      return {
        ok: true,
        action: 'open_url',
        summary: `Opening ${cleaned} in your browser, PB.`,
        detail: KNOWN_WEBSITES[lower],
      };
    }
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(cleaned)) {
      const url = cleaned.startsWith('http') ? cleaned : `https://${cleaned}`;
      await openWithShell(url);
      return {
        ok: true,
        action: 'open_url',
        summary: `Opening ${url} in your browser, PB.`,
        detail: url,
      };
    }

    // Try searching user files/folders if not an installed app
    const fileAttempt = await this.openFileOrPath(cleaned);
    if (fileAttempt.ok) return fileAttempt;

    // Last resort: try Windows Shell directly (e.g. anything on PATH)
    try {
      await openWithShell(cleaned);
      return {
        ok: true,
        action: 'open_app',
        summary: `Launched ${cleaned}, PB.`,
        detail: cleaned,
      };
    } catch {
      return {
        ok: false,
        action: 'open_app',
        summary: `I could not locate an app, website, or file named "${cleaned}" on Windows, PB.`,
      };
    }
  },

  async playMusic(
    query?: string,
    platform: 'youtube' | 'youtube-music' | 'spotify' = 'youtube',
  ): Promise<WindowsActionResult> {
    const cleanQuery = query?.trim();

    if (platform === 'spotify') {
      const spotifyApp = await this.findApp('spotify');
      const target = cleanQuery
        ? `https://open.spotify.com/search/${encodeURIComponent(cleanQuery)}`
        : 'https://open.spotify.com';
      if (spotifyApp && !cleanQuery) {
        await this.openApp('spotify');
        setTimeout(() => {
          void this.mediaControl('play_pause').catch(() => {});
        }, 1800);
        return {
          ok: true,
          action: 'play_music',
          summary: 'Launching Spotify and starting playback, PB.',
        };
      }
      await openWithShell(target);
      return {
        ok: true,
        action: 'play_music',
        summary: cleanQuery
          ? `Opening Spotify for "${cleanQuery}" in your browser, PB.`
          : 'Opening Spotify in your browser, PB.',
        detail: target,
      };
    }

    if (platform === 'youtube-music' && !cleanQuery) {
      const url = 'https://music.youtube.com';
      await openWithShell(url);
      return {
        ok: true,
        action: 'play_music',
        summary: 'Opening YouTube Music in your browser, PB.',
        detail: url,
      };
    }

    const searchTerm = cleanQuery || 'lofi hip hop music mix';
    const watchUrl = await findYouTubeWatchUrl(searchTerm);
    if (watchUrl) {
      await openWithShell(watchUrl);
      return {
        ok: true,
        action: 'play_music',
        summary: cleanQuery
          ? `Playing "${cleanQuery}" in your browser, PB.`
          : 'Opening your browser and playing music now, PB.',
        detail: watchUrl,
      };
    }

    const fallbackUrl =
      platform === 'youtube-music'
        ? `https://music.youtube.com/search?q=${encodeURIComponent(searchTerm)}`
        : `https://www.youtube.com/results?search_query=${encodeURIComponent(searchTerm)}`;
    await openWithShell(fallbackUrl);
    return {
      ok: true,
      action: 'play_music',
      summary: `Opened music search for "${searchTerm}" in your browser, PB.`,
      detail: fallbackUrl,
    };
  },

  async webSearch(query: string, engine: 'google' | 'youtube' | 'bing' = 'google'): Promise<WindowsActionResult> {
    const q = query.trim();
    const url =
      engine === 'youtube'
        ? `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
        : engine === 'bing'
          ? `https://www.bing.com/search?q=${encodeURIComponent(q)}`
          : `https://www.google.com/search?q=${encodeURIComponent(q)}`;
    await openWithShell(url);
    return {
      ok: true,
      action: 'web_search',
      summary: `Searching ${engine} for "${q}" in your browser, PB.`,
      detail: url,
    };
  },

  async openUrl(url: string): Promise<WindowsActionResult> {
    const lower = url.trim().toLowerCase();
    const resolved =
      KNOWN_WEBSITES[lower] ??
      (url.startsWith('http://') || url.startsWith('https://') ? url : `https://${url}`);
    await openWithShell(resolved);
    return {
      ok: true,
      action: 'open_url',
      summary: `Opened ${resolved} in your browser, PB.`,
      detail: resolved,
    };
  },

  async manageBrowserTab(mode: 'close' | 'switch', tabQuery?: string): Promise<WindowsActionResult> {
    const cleanTab = tabQuery?.trim().toLowerCase();

    // Closing the active tab when no specific tab title is named
    if (mode === 'close' && (!cleanTab || /^(?:this|current|active)$/.test(cleanTab))) {
      const out = await runPowerShell(`
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type @"
          using System;
          using System.Runtime.InteropServices;
          public class TabWinFocus {
            [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
            [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
          }
"@
        $p = Get-Process chrome, msedge, brave, firefox, opera -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
        if ($p) {
          [TabWinFocus]::ShowWindow($p.MainWindowHandle, 9) | Out-Null
          [TabWinFocus]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
          Start-Sleep -Milliseconds 100
          [System.Windows.Forms.SendKeys]::SendWait('^w')
          $p.ProcessName
        }
      `);
      if (!out) {
        return { ok: false, action: 'close_browser_tab', summary: 'No open browser window found, PB.' };
      }
      return { ok: true, action: 'close_browser_tab', summary: 'Closed the current browser tab, PB.' };
    }

    // Specific tab match using Windows UI Automation across all open browser windows
    const safeTab = psEscape(cleanTab ?? '');
    const script = `
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class BrowserTabFocus {
          [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
          [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
        }
"@
      $q = '${safeTab}'
      $browserPids = (Get-Process chrome, msedge, brave, firefox, opera -ErrorAction SilentlyContinue).Id
      if (-not $browserPids) { Write-Output 'NO_BROWSER'; exit 0 }

      $root = [System.Windows.Automation.AutomationElement]::RootElement
      $winList = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
      $tabCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::TabItem
      )
      $btnCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Button
      )

      foreach ($w in $winList) {
        try {
          if ($browserPids -notcontains $w.Current.ProcessId) { continue }
          $tabs = $w.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tabCond)
          foreach ($t in $tabs) {
            $name = [string]$t.Current.Name
            if ($name.ToLower().Contains($q)) {
              if ('${mode}' -eq 'close') {
                # Try clicking the tab's own Close button first (works without stealing focus)
                $btns = $t.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond)
                foreach ($b in $btns) {
                  if ([string]$b.Current.Name -match 'Close') {
                    try {
                      $inv = $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
                      $inv.Invoke()
                      Write-Output ("CLOSED:" + $name)
                      exit 0
                    } catch {}
                  }
                }
                # Fallback: select the tab, focus the window, and send Ctrl+W
                try {
                  $sel = $t.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
                  $sel.Select()
                } catch {}
                $hwnd = [IntPtr]$w.Current.NativeWindowHandle
                if ($hwnd -ne [IntPtr]::Zero) {
                  [BrowserTabFocus]::ShowWindow($hwnd, 9) | Out-Null
                  [BrowserTabFocus]::SetForegroundWindow($hwnd) | Out-Null
                  Start-Sleep -Milliseconds 120
                  [System.Windows.Forms.SendKeys]::SendWait('^w')
                  Write-Output ("CLOSED:" + $name)
                  exit 0
                }
              } else {
                try {
                  $sel = $t.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
                  $sel.Select()
                } catch {}
                $hwnd = [IntPtr]$w.Current.NativeWindowHandle
                if ($hwnd -ne [IntPtr]::Zero) {
                  [BrowserTabFocus]::ShowWindow($hwnd, 9) | Out-Null
                  [BrowserTabFocus]::SetForegroundWindow($hwnd) | Out-Null
                }
                Write-Output ("SWITCHED:" + $name)
                exit 0
              }
            }
          }
        } catch {}
      }
      Write-Output 'NOT_FOUND'
    `;

    const res = await runPowerShell(script, 15000);
    if (res === 'NO_BROWSER') {
      return { ok: false, action: `${mode}_browser_tab`, summary: 'No browser window is currently open, PB.' };
    }
    if (res.startsWith('CLOSED:')) {
      const title = res.slice(7).trim();
      return { ok: true, action: 'close_browser_tab', summary: `Closed tab "${title}", PB.` };
    }
    if (res.startsWith('SWITCHED:')) {
      const title = res.slice(9).trim();
      return { ok: true, action: 'switch_browser_tab', summary: `Switched to tab "${title}", PB.` };
    }
    return {
      ok: false,
      action: `${mode}_browser_tab`,
      summary: `Could not find an open browser tab matching "${tabQuery}", PB.`,
    };
  },

  async manageWindow(
    mode: 'focus' | 'close' | 'minimize' | 'maximize',
    appQuery: string,
  ): Promise<WindowsActionResult> {
    const cleaned = appQuery.trim().toLowerCase();

    // Special handling for File Explorer windows so we never kill the desktop shell
    if (mode === 'close' && /^(?:explorer|file explorer|files|folder|folders)$/.test(cleaned)) {
      const closed = await runPowerShell(`
        $shell = New-Object -ComObject Shell.Application
        $wins = @($shell.Windows())
        $count = 0
        foreach ($w in $wins) {
          try { $w.Quit(); $count++ } catch {}
        }
        $count
      `);
      return Number(closed) > 0
        ? { ok: true, action: 'close_app', summary: 'Closed File Explorer windows, PB.' }
        : { ok: false, action: 'close_app', summary: 'No File Explorer windows are open, PB.' };
    }

    const targets = buildProcessTargets(cleaned);
    const psTargets = targets.map((t) => `'${psEscape(t.toLowerCase())}'`).join(',');

    if (mode === 'close') {
      const out = await runPowerShell(`
        $targets = @(${psTargets})
        $protected = @(${Array.from(PROTECTED_PROCESSES).map((p) => `'${p}'`).join(',')})
        $all = Get-Process | Where-Object { $_.ProcessName.ToLower() -notin $protected }
        $matched = @()
        foreach ($p in $all) {
          $pn = $p.ProcessName.ToLower()
          $wt = if ($p.MainWindowTitle) { $p.MainWindowTitle.ToLower() } else { '' }
          $hit = $false
          foreach ($t in $targets) {
            if ($pn -eq $t -or $pn.Contains($t) -or ($wt -and $wt.Contains($t))) {
              $hit = $true; break
            }
          }
          if ($hit) { $matched += $p }
        }
        $closed = @()
        foreach ($p in $matched) {
          if ($p.MainWindowHandle -ne 0) {
            $null = $p.CloseMainWindow()
          }
          $closed += $p.ProcessName
        }
        Start-Sleep -Milliseconds 300
        foreach ($p in $matched) {
          try {
            if (-not $p.HasExited -and $p.MainWindowHandle -ne 0) {
              Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
            }
          } catch {}
        }
        # If UWP app (e.g. Calculator) runs under ApplicationFrameHost or background helper without MainWindowHandle
        if ($closed.Count -eq 0 -and $matched.Count -gt 0) {
          foreach ($p in $matched) {
            Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
            $closed += $p.ProcessName
          }
        }
        $closed | Select-Object -Unique | ConvertTo-Json -Compress
      `);

      if (!out || out === 'null' || out === '[]') {
        return {
          ok: false,
          action: 'close_app',
          summary: `No open window matched "${appQuery}", PB.`,
        };
      }
      return {
        ok: true,
        action: 'close_app',
        summary: `Closed ${appQuery}, PB.`,
        detail: out,
      };
    }

    const showCmd = mode === 'minimize' ? 6 : mode === 'maximize' ? 3 : 9;
    const script = `
      Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class WinFocus {
          [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
          [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
        }
"@
      $targets = @(${psTargets})
      $procs = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 }
      $found = $null
      foreach ($p in $procs) {
        $pn = $p.ProcessName.ToLower()
        $wt = if ($p.MainWindowTitle) { $p.MainWindowTitle.ToLower() } else { '' }
        foreach ($t in $targets) {
          if ($pn -eq $t -or $pn.Contains($t) -or ($wt -and $wt.Contains($t))) {
            $found = $p; break
          }
        }
        if ($found) { break }
      }
      if ($found) {
        [WinFocus]::ShowWindow($found.MainWindowHandle, ${showCmd}) | Out-Null
        if (${mode === 'focus' || mode === 'maximize' ? '$true' : '$false'}) {
          [WinFocus]::SetForegroundWindow($found.MainWindowHandle) | Out-Null
        }
        if ($found.MainWindowTitle) { $found.MainWindowTitle } else { $found.ProcessName }
      }
    `;
    const title = await runPowerShell(script);
    if (!title) {
      return {
        ok: false,
        action: `${mode}_app`,
        summary: `Could not find a running window for "${appQuery}", PB.`,
      };
    }
    const verb = mode === 'focus' ? 'Focused' : mode === 'minimize' ? 'Minimized' : 'Maximized';
    return {
      ok: true,
      action: `${mode}_app`,
      summary: `${verb} ${title || appQuery}, PB.`,
    };
  },

  async mediaControl(key: 'play_pause' | 'next' | 'previous' | 'stop'): Promise<WindowsActionResult> {
    const vkMap: Record<typeof key, number> = {
      play_pause: 0xb3,
      next: 0xb0,
      previous: 0xb1,
      stop: 0xb2,
    };
    const vk = vkMap[key];
    await runPowerShell(`
      Add-Type @"
        using System.Runtime.InteropServices;
        public class MediaKeys {
          [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, int dwExtraInfo);
        }
"@
      [MediaKeys]::keybd_event(${vk}, 0, 0, 0)
      [MediaKeys]::keybd_event(${vk}, 0, 2, 0)
    `);
    const labelMap: Record<typeof key, string> = {
      play_pause: 'Toggled media playback',
      next: 'Skipped to next track',
      previous: 'Returned to previous track',
      stop: 'Stopped media playback',
    };
    return {
      ok: true,
      action: 'media_key',
      summary: `${labelMap[key]}, PB.`,
    };
  },

  async volumeControl(
    mode: 'up' | 'down' | 'mute' | 'unmute' | 'set',
    level?: number,
  ): Promise<WindowsActionResult> {
    if (mode === 'up' || mode === 'down') {
      const vk = mode === 'up' ? 0xaf : 0xae;
      await runPowerShell(`
        Add-Type @"
          using System.Runtime.InteropServices;
          public class VolKeys {
            [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, int dwExtraInfo);
          }
"@
        for ($i = 0; $i -lt 5; $i++) {
          [VolKeys]::keybd_event(${vk}, 0, 0, 0)
          [VolKeys]::keybd_event(${vk}, 0, 2, 0)
        }
      `);
      return {
        ok: true,
        action: 'volume',
        summary: mode === 'up' ? 'Turned system volume up, PB.' : 'Turned system volume down, PB.',
      };
    }

    const clamped = Math.max(0, Math.min(100, Math.round(level ?? 50)));
    const coreAudio = `
      Add-Type -TypeDefinition @"
        using System;
        using System.Runtime.InteropServices;
        [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IAudioEndpointVolume {
          int RegisterControlChangeNotify(IntPtr pNotify);
          int UnregisterControlChangeNotify(IntPtr pNotify);
          int GetChannelCount(out uint pnChannelCount);
          int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
          int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
          int GetMasterVolumeLevel(out float pfLevelDB);
          int GetMasterVolumeLevelScalar(out float pfLevel);
          int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);
          int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);
          int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
          int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
          int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
          int GetMute(out bool pbMute);
        }
        [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IMMDevice {
          int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
        }
        [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IMMDeviceEnumerator {
          int NotImpl1();
          int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
        }
        [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
        class MMDeviceEnumeratorCom {}
        public class AudioCtl {
          static IAudioEndpointVolume Vol() {
            var en = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom());
            IMMDevice dev;
            en.GetDefaultAudioEndpoint(0, 1, out dev);
            Guid g = typeof(IAudioEndpointVolume).GUID;
            object o;
            dev.Activate(ref g, 23, IntPtr.Zero, out o);
            return (IAudioEndpointVolume)o;
          }
          public static void SetLevel(float v) {
            Guid g = Guid.Empty;
            Vol().SetMasterVolumeLevelScalar(v, ref g);
          }
          public static void SetMute(bool m) {
            Guid g = Guid.Empty;
            Vol().SetMute(m, ref g);
          }
        }
"@
    `;

    if (mode === 'mute') {
      await runPowerShell(`${coreAudio}\n[AudioCtl]::SetMute($true)`);
      return { ok: true, action: 'volume', summary: 'Muted system audio, PB.' };
    }
    if (mode === 'unmute') {
      await runPowerShell(`${coreAudio}\n[AudioCtl]::SetMute($false)`);
      return { ok: true, action: 'volume', summary: 'Unmuted system audio, PB.' };
    }
    const scalar = (clamped / 100).toFixed(2);
    await runPowerShell(`${coreAudio}\n[AudioCtl]::SetMute($false)\n[AudioCtl]::SetLevel(${scalar})`);
    return {
      ok: true,
      action: 'volume',
      summary: `Set system volume to ${clamped}%, PB.`,
    };
  },

  async brightnessControl(
    mode: 'up' | 'down' | 'set',
    level?: number,
  ): Promise<WindowsActionResult> {
    try {
      const script =
        mode === 'set'
          ? `$v = ${Math.max(5, Math.min(100, Math.round(level ?? 70)))}; (Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1, $v); $v`
          : `
            $cur = (Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightness).CurrentBrightness
            $next = [Math]::Max(5, [Math]::Min(100, $cur + (${mode === 'up' ? 15 : -15})))
            (Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods).WmiSetBrightness(1, $next)
            $next
          `;
      const result = await runPowerShell(script);
      return {
        ok: true,
        action: 'brightness',
        summary: `Adjusted display brightness to ${result}%, PB.`,
      };
    } catch {
      return {
        ok: false,
        action: 'brightness',
        summary: 'Display brightness control is not supported on this monitor, PB.',
      };
    }
  },

  async typeText(text: string): Promise<WindowsActionResult> {
    const safe = psEscape(text);
    await runPowerShell(`
      Add-Type -AssemblyName System.Windows.Forms
      Set-Clipboard -Value '${safe}'
      [System.Windows.Forms.SendKeys]::SendWait('^v')
    `);
    return {
      ok: true,
      action: 'type_text',
      summary: `Typed "${text.slice(0, 48)}${text.length > 48 ? '…' : ''}" into the active window, PB.`,
    };
  },

  async pressHotkey(name: string): Promise<WindowsActionResult> {
    const keyMap: Record<string, string> = {
      copy: '^c',
      paste: '^v',
      cut: '^x',
      undo: '^z',
      redo: '^y',
      save: '^s',
      find: '^f',
      print: '^p',
      'select all': '^a',
      'new tab': '^t',
      'close tab': '^w',
      'reopen tab': '^+t',
      'reopen closed tab': '^+t',
      'next tab': '^{TAB}',
      'previous tab': '^+{TAB}',
      'go back': '%{LEFT}',
      'go forward': '%{RIGHT}',
      'zoom in': '^{ADD}',
      'zoom out': '^{SUBTRACT}',
      'reset zoom': '^0',
      fullscreen: '{F11}',
      refresh: '{F5}',
      'switch window': '%{TAB}',
      'alt tab': '%{TAB}',
      enter: '{ENTER}',
      escape: '{ESC}',
      backspace: '{BACKSPACE}',
      space: ' ',
      'scroll down': '{PGDN}',
      'scroll up': '{PGUP}',
      'page down': '{PGDN}',
      'page up': '{PGUP}',
      'top of page': '^{HOME}',
      'bottom of page': '^{END}',
    };

    if (name === 'show desktop') {
      await runPowerShell('(New-Object -ComObject Shell.Application).ToggleDesktop()');
      return { ok: true, action: 'hotkey', summary: 'Toggled desktop view, PB.' };
    }

    const keys = keyMap[name.toLowerCase()];
    if (!keys) {
      return { ok: false, action: 'hotkey', summary: `Unknown shortcut "${name}", PB.` };
    }
    await runPowerShell(`
      Add-Type -AssemblyName System.Windows.Forms
      [System.Windows.Forms.SendKeys]::SendWait('${psEscape(keys)}')
    `);
    return { ok: true, action: 'hotkey', summary: `Executed ${name}, PB.` };
  },

  async openFolder(folder: string): Promise<WindowsActionResult> {
    const map: Record<string, string> = {
      downloads: path.join(os.homedir(), 'Downloads'),
      documents: path.join(os.homedir(), 'Documents'),
      desktop: path.join(os.homedir(), 'Desktop'),
      pictures: path.join(os.homedir(), 'Pictures'),
      screenshots: path.join(os.homedir(), 'Pictures', 'Screenshots'),
      music: path.join(os.homedir(), 'Music'),
      videos: path.join(os.homedir(), 'Videos'),
      home: os.homedir(),
    };
    const target = map[folder.toLowerCase()] ?? os.homedir();
    await openWithShell(target);
    return {
      ok: true,
      action: 'open_folder',
      summary: `Opened your ${folder} folder in File Explorer, PB.`,
      detail: target,
    };
  },

  async takeScreenshot(): Promise<WindowsActionResult> {
    const dir = path.join(os.homedir(), 'Pictures', 'Screenshots');
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, `MINNIE-${Date.now()}.png`);
    const safeFile = psEscape(file);
    await runPowerShell(`
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type -AssemblyName System.Drawing
      $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
      $bmp.Save('${safeFile}', [System.Drawing.Imaging.ImageFormat]::Png)
      $g.Dispose()
      $bmp.Dispose()
    `);
    return {
      ok: true,
      action: 'screenshot',
      summary: `Captured screenshot and saved to ${path.basename(file)}, PB.`,
      detail: file,
    };
  },

  async lockScreen(): Promise<WindowsActionResult> {
    await runPowerShell('rundll32.exe user32.dll,LockWorkStation');
    return { ok: true, action: 'lock_screen', summary: 'Locking workstation now, PB.' };
  },

  async emptyRecycleBin(): Promise<WindowsActionResult> {
    await runPowerShell('Clear-RecycleBin -Force -ErrorAction SilentlyContinue');
    return { ok: true, action: 'empty_recycle_bin', summary: 'Emptied the Recycle Bin, PB.' };
  },

  async getSystemStatus(): Promise<WindowsActionResult> {
    const raw = await runPowerShell(`
      $os = Get-CimInstance Win32_OperatingSystem
      $cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
      $bat = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
      $totalGb = [Math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
      $freeGb = [Math]::Round($os.FreePhysicalMemory / 1MB, 1)
      $usedGb = [Math]::Round($totalGb - $freeGb, 1)
      [PSCustomObject]@{
        cpu = $cpu
        usedGb = $usedGb
        totalGb = $totalGb
        battery = if ($bat) { $bat.EstimatedChargeRemaining } else { $null }
      } | ConvertTo-Json -Compress
    `);
    const info = JSON.parse(raw) as {
      cpu: number | null;
      usedGb: number;
      totalGb: number;
      battery: number | null;
    };
    const batteryPart = info.battery !== null ? ` Battery is at ${info.battery}%.` : '';
    return {
      ok: true,
      action: 'system_status',
      summary: `Windows CPU load is ${info.cpu ?? 0}%, memory usage is ${info.usedGb} of ${info.totalGb} GB.${batteryPart}`,
      data: info,
    };
  },

  async getNetworkInfo(): Promise<WindowsActionResult> {
    const ip = await runPowerShell(`
      (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } |
        Select-Object -First 1 -ExpandProperty IPAddress)
    `);
    return {
      ok: true,
      action: 'network_info',
      summary: ip ? `Your local IPv4 address is ${ip}, PB.` : 'No active local IPv4 network interface detected, PB.',
      data: { ip },
    };
  },

  async controlActiveWindow(mode: 'close' | 'minimize' | 'maximize'): Promise<WindowsActionResult> {
    const showCmd = mode === 'minimize' ? 6 : 3;
    const out = await runPowerShell(`
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class ActiveWin {
          [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
          [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
          [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
        }
"@
      $hwnd = [ActiveWin]::GetForegroundWindow()
      $wpid = 0
      [ActiveWin]::GetWindowThreadProcessId($hwnd, [ref]$wpid) | Out-Null
      $p = Get-Process -Id $wpid -ErrorAction SilentlyContinue
      if (-not $p -or $p.ProcessName.ToLower() -in @('electron', 'explorer', 'dwm', 'shellexperiencehost')) {
        Write-Output 'PROTECTED'
        exit 0
      }
      if ('${mode}' -eq 'close') {
        $null = $p.CloseMainWindow()
        Write-Output ("CLOSED:" + $p.ProcessName)
      } else {
        [ActiveWin]::ShowWindow($hwnd, ${showCmd}) | Out-Null
        Write-Output ("DONE:" + $p.ProcessName)
      }
    `);
    if (out === 'PROTECTED' || !out) {
      return { ok: false, action: 'active_window', summary: 'No closable foreground application window is active, PB.' };
    }
    const name = out.split(':')[1] || 'window';
    const verb = mode === 'close' ? 'Closed' : mode === 'minimize' ? 'Minimized' : 'Maximized';
    return { ok: true, action: 'active_window', summary: `${verb} ${name}, PB.` };
  },

  async listOpenWindows(): Promise<WindowsActionResult> {
    const raw = await runPowerShell(`
      Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -and $_.ProcessName -ne 'electron' } |
        Select-Object -ExpandProperty MainWindowTitle | Select-Object -Unique | ConvertTo-Json -Compress
    `);
    if (!raw || raw === 'null') {
      return { ok: true, action: 'list_open_windows', summary: 'No other desktop windows are currently open, PB.' };
    }
    const parsed = JSON.parse(raw) as string | string[];
    const titles = (Array.isArray(parsed) ? parsed : [parsed]).slice(0, 6);
    return {
      ok: true,
      action: 'list_open_windows',
      summary: `Open windows include: ${titles.join(', ')}.`,
      data: { titles },
    };
  },

  async readClipboard(): Promise<WindowsActionResult> {
    const text = await runPowerShell('Get-Clipboard -Raw -ErrorAction SilentlyContinue');
    if (!text) {
      return { ok: true, action: 'read_clipboard', summary: 'Your clipboard is empty, PB.' };
    }
    return {
      ok: true,
      action: 'read_clipboard',
      summary: `Clipboard contents: ${text.slice(0, 180)}`,
    };
  },

  async makeCall(
    target: string,
    platform: 'phone' | 'whatsapp' | 'teams' = 'phone',
  ): Promise<WindowsActionResult> {
    const cleaned = target.trim();
    const digits = cleaned.replace(/[^\d+]/g, '');

    if (platform === 'whatsapp') {
      if (digits.length >= 7) {
        const url = `https://wa.me/${digits.replace(/^\+/, '')}`;
        await openWithShell(url);
        return {
          ok: true,
          action: 'make_call',
          summary: `Opening WhatsApp to call ${cleaned}, PB.`,
          data: { clientAction: { type: 'open_url', value: url } },
        };
      }
      await this.openApp('whatsapp');
      if (isWindows() && cleaned) {
        const safeTarget = psEscape(cleaned);
        await runPowerShell(`
          Add-Type -AssemblyName System.Windows.Forms
          Add-Type -AssemblyName UIAutomationClient
          Add-Type -AssemblyName UIAutomationTypes
          Start-Sleep -Milliseconds 1100
          $wp = Get-Process WhatsApp -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
          if ($wp) {
            Set-Clipboard -Value '${safeTarget}'
            [System.Windows.Forms.SendKeys]::SendWait('^f')
            Start-Sleep -Milliseconds 250
            [System.Windows.Forms.SendKeys]::SendWait('^a^v')
            Start-Sleep -Milliseconds 650
            [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
            Start-Sleep -Milliseconds 500
            $root = [System.Windows.Automation.AutomationElement]::FromHandle($wp.MainWindowHandle)
            $cond = New-Object System.Windows.Automation.PropertyCondition(
              [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
              [System.Windows.Automation.ControlType]::Button
            )
            $btns = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
            foreach ($b in $btns) {
              $n = $b.Current.Name
              if ($n -match 'Voice call|Audio call|Call') {
                $pat = $null
                if ($b.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pat)) {
                  $pat.Invoke()
                  break
                }
              }
            }
          }
        `, 12000).catch(() => {});
      }
      return {
        ok: true,
        action: 'make_call',
        summary: `Calling ${cleaned} on WhatsApp, PB.`,
      };
    }

    if (digits.length >= 3) {
      const telUri = `tel:${digits}`;
      if (isWindows()) {
        await openWithShell(telUri).catch(async () => {
          await openWithShell('ms-phone:');
        });
      }
      return {
        ok: true,
        action: 'make_call',
        summary: `Dialing ${cleaned} now, PB.`,
        data: { clientAction: { type: 'tel', value: telUri } },
      };
    }

    if (isWindows()) {
      await openWithShell('ms-phone:').catch(() => {});
      const safeName = psEscape(cleaned);
      await runPowerShell(`
        Add-Type -AssemblyName System.Windows.Forms
        Start-Sleep -Milliseconds 1100
        Set-Clipboard -Value '${safeName}'
        [System.Windows.Forms.SendKeys]::SendWait('^f')
        Start-Sleep -Milliseconds 250
        [System.Windows.Forms.SendKeys]::SendWait('^a^v')
        Start-Sleep -Milliseconds 450
        [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
      `, 9000).catch(() => {});
    }
    return {
      ok: true,
      action: 'make_call',
      summary: `Opening Phone Link to call ${cleaned}, PB.`,
      data: { clientAction: { type: 'tel', value: `tel:${encodeURIComponent(cleaned)}` } },
    };
  },

  async endCall(): Promise<WindowsActionResult> {
    if (!isWindows()) {
      return {
        ok: false,
        action: 'end_call',
        summary: 'Call termination is handled natively on your phone, PB.',
      };
    }
    const res = await runPowerShell(`
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class CallEndWin {
          [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
          [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
        }
"@
      $callProcs = Get-Process PhoneExperienceHost, YourPhone, WhatsApp, Teams, ms-teams, Zoom, Skype, Discord, chrome, msedge -ErrorAction SilentlyContinue |
        Where-Object { $_.MainWindowHandle -ne 0 }

      $endedApp = $null
      $btnCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Button
      )

      foreach ($p in $callProcs) {
        try {
          $root = [System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
          $btns = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond)
          foreach ($b in $btns) {
            $name = $b.Current.Name
            if ($name -match 'End call|Hang up|Leave call|Leave meeting|Disconnect|Decline|Drop call') {
              [CallEndWin]::ShowWindow($p.MainWindowHandle, 9) | Out-Null
              [CallEndWin]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
              Start-Sleep -Milliseconds 80
              $pat = $null
              if ($b.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pat)) {
                $pat.Invoke()
                $endedApp = $p.ProcessName
                break
              }
            }
          }
          if ($endedApp) { break }
        } catch {}
      }

      if (-not $endedApp) {
        $fallback = $callProcs | Where-Object { $_.ProcessName -notmatch 'chrome|msedge' } | Select-Object -First 1
        if ($fallback) {
          [CallEndWin]::ShowWindow($fallback.MainWindowHandle, 9) | Out-Null
          [CallEndWin]::SetForegroundWindow($fallback.MainWindowHandle) | Out-Null
          Start-Sleep -Milliseconds 120
          if ($fallback.ProcessName -match 'Teams|Skype') {
            [System.Windows.Forms.SendKeys]::SendWait('^+h')
          } elseif ($fallback.ProcessName -match 'Zoom') {
            [System.Windows.Forms.SendKeys]::SendWait('%q')
          } else {
            [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
          }
          $endedApp = $fallback.ProcessName
        }
      }
      if ($endedApp) { $endedApp }
    `, 12000);

    if (res) {
      return { ok: true, action: 'end_call', summary: `Ended the active call in ${res}, PB.` };
    }
    return {
      ok: false,
      action: 'end_call',
      summary: 'No active call window was found to hang up, PB.',
    };
  },

  async resolveFilePath(query: string, createOnDesktopIfMissing = false): Promise<string | null> {
    const cleaned = query.trim().replace(/^["']|["']$/g, '');
    if (!cleaned) return null;
    if (/^[a-z]:\\/i.test(cleaned) || cleaned.startsWith('\\\\')) {
      return cleaned;
    }
    const safeQ = psEscape(cleaned);
    const found = await runPowerShell(`
      $q = '*${safeQ}*'
      $roots = @(
        [Environment]::GetFolderPath('Desktop'),
        [Environment]::GetFolderPath('MyDocuments'),
        (Join-Path $env:USERPROFILE 'Downloads'),
        '${psEscape(process.cwd())}'
      ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -Unique
      foreach ($r in $roots) {
        $exact = Join-Path $r '${safeQ}'
        if (Test-Path $exact) { $exact; exit 0 }
      }
      foreach ($r in $roots) {
        $hit = Get-ChildItem -Path $r -Filter $q -File -Recurse -Depth 3 -ErrorAction SilentlyContinue |
          Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if ($hit) { $hit.FullName; exit 0 }
      }
    `, 10000);
    if (found) return found;
    if (createOnDesktopIfMissing) {
      return path.join(os.homedir(), 'Desktop', cleaned);
    }
    return null;
  },

  async readFileContent(query: string): Promise<WindowsActionResult> {
    const resolved = await this.resolveFilePath(query, false);
    if (!resolved) {
      return { ok: false, action: 'read_file', summary: `I couldn't find the file "${query}", PB.` };
    }
    try {
      const content = await fs.readFile(resolved, 'utf8');
      const snippet = content.trim().slice(0, 420);
      return {
        ok: true,
        action: 'read_file',
        summary: snippet
          ? `Here is ${path.basename(resolved)}: ${snippet}`
          : `${path.basename(resolved)} is currently empty, PB.`,
        detail: resolved,
        data: { path: resolved, content },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to read file';
      return { ok: false, action: 'read_file', summary: `Could not read ${path.basename(resolved)}: ${msg}` };
    }
  },

  async writeFileContent(target: string, content: string, append = false): Promise<WindowsActionResult> {
    const resolved = await this.resolveFilePath(target, true);
    if (!resolved) {
      return { ok: false, action: 'write_file', summary: 'Please tell me which file to write to, PB.' };
    }
    await fs.mkdir(path.dirname(resolved), { recursive: true });
    if (append) {
      await fs.appendFile(resolved, (content.endsWith('\n') ? content : `${content}\n`), 'utf8');
    } else {
      await fs.writeFile(resolved, content, 'utf8');
    }
    return {
      ok: true,
      action: 'write_file',
      summary: `${append ? 'Added to' : 'Saved'} ${path.basename(resolved)}, PB.`,
      detail: resolved,
    };
  },

  async editFileContent(target: string, instruction: string): Promise<WindowsActionResult> {
    const resolved = await this.resolveFilePath(target, false);
    if (!resolved) {
      return { ok: false, action: 'edit_file', summary: `I couldn't find "${target}" to edit, PB.` };
    }
    const existing = await fs.readFile(resolved, 'utf8');
    const replaceMatch = instruction.match(/^replace\s+["']?(.+?)["']?\s+with\s+["']?(.+?)["']?$/i);
    let updated = existing;
    if (replaceMatch) {
      updated = existing.split(replaceMatch[1]).join(replaceMatch[2]);
    } else {
      const brain = await askJarvisBrain([
        {
          role: 'system',
          content: 'Apply the requested edit to the provided file and return ONLY the complete updated file contents without markdown fences.',
        },
        {
          role: 'user',
          content: `Edit instruction: ${instruction}\n\nCurrent file (${path.basename(resolved)}):\n${existing.slice(0, 12000)}`,
        },
      ]);
      if (!brain?.text) {
        return { ok: false, action: 'edit_file', summary: 'Could not generate the file edit right now, PB.' };
      }
      updated = brain.text.replace(/^```[a-zA-Z]*\n?/gm, '').replace(/```$/gm, '');
    }
    await fs.writeFile(resolved, updated, 'utf8');
    return {
      ok: true,
      action: 'edit_file',
      summary: `Updated ${path.basename(resolved)}, PB.`,
      detail: resolved,
    };
  },

  async sendThirdPartyChat(appName: string | undefined, target: string | undefined, message: string): Promise<WindowsActionResult> {
    const cleanMsg = message.trim();
    if (!cleanMsg) {
      return { ok: false, action: 'chat_message', summary: 'Tell me what message you want to send, PB.' };
    }
    const appLower = (appName ?? '').trim().toLowerCase();
    const digits = (target ?? '').replace(/[^\d+]/g, '');

    if (isWindows()) {
      if (appLower === 'whatsapp' && digits.length >= 7) {
        const uri = `whatsapp://send?phone=${encodeURIComponent(digits)}&text=${encodeURIComponent(cleanMsg)}`;
        await openWithShell(uri);
        await runPowerShell(`
          Add-Type -AssemblyName System.Windows.Forms
          Start-Sleep -Milliseconds 1300
          [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
        `);
        return { ok: true, action: 'chat_message', summary: `Sent your WhatsApp message to ${target}, PB.` };
      }

      if (appName) {
        await this.openApp(appName).catch(() => {});
        await runPowerShell('Start-Sleep -Milliseconds 950');
      }

      const safeContact = psEscape(target?.trim() ?? '');
      const safeText = psEscape(cleanMsg);
      const searchShortcut = appLower === 'discord' || appLower === 'slack' ? '^k' : appLower === 'teams' ? '^e' : '^f';

      await runPowerShell(`
        Add-Type -AssemblyName System.Windows.Forms
        ${safeContact ? `
          Set-Clipboard -Value '${safeContact}'
          [System.Windows.Forms.SendKeys]::SendWait('${searchShortcut}')
          Start-Sleep -Milliseconds 300
          [System.Windows.Forms.SendKeys]::SendWait('^a^v')
          Start-Sleep -Milliseconds 650
          [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
          Start-Sleep -Milliseconds 450
        ` : ''}
        Set-Clipboard -Value '${safeText}'
        Start-Sleep -Milliseconds 120
        [System.Windows.Forms.SendKeys]::SendWait('^v')
        Start-Sleep -Milliseconds 120
        [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
      `, 14000);
    }

    return {
      ok: true,
      action: 'chat_message',
      summary: target
        ? `Sent "${cleanMsg}" to ${target}${appName ? ` on ${appName}` : ''}, PB.`
        : `Sent "${cleanMsg}" in your active chat, PB.`,
    };
  },

  async executeAuthorizedShell(command: string): Promise<WindowsActionResult> {
    const clean = command.trim();
    if (!clean) {
      return { ok: false, action: 'run_shell', summary: 'Please specify a command to run, PB.' };
    }
    try {
      const out = await runPowerShell(clean, 20000);
      return {
        ok: true,
        action: 'run_shell',
        summary: out ? `Executed command. Output: ${out.slice(0, 320)}` : 'Executed command cleanly, PB.',
        data: { stdout: out },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Command failed';
      return { ok: false, action: 'run_shell', summary: `Command error: ${msg.slice(0, 220)}` };
    }
  },

  /** Capture primary screen strictly in RAM as base64 JPEG (never saved to disk). */
  async captureScreenInMemoryB64(): Promise<string> {
    if (!isWindows()) return '';
    const capUrl = process.env.MINNIE_CAPTURE_URL;
    if (capUrl) {
      try {
        const capRes = await fetch(capUrl, {
          headers: { 'x-minnie-token': process.env.MINNIE_CAPTURE_TOKEN || '' },
          signal: AbortSignal.timeout(4500),
        });
        if (capRes.ok) {
          const arrBuf = await capRes.arrayBuffer();
          if (arrBuf.byteLength > 0) {
            return Buffer.from(arrBuf).toString('base64');
          }
        }
      } catch {
        /* fallback to direct stdout stream */
      }
    }

    try {
      const jpgBuf = await runPowerShellBuffer(
        `
        Add-Type -AssemblyName System.Windows.Forms,System.Drawing
        $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
        $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
        $g.Dispose()
        $out = [Console]::OpenStandardOutput()
        $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
        $bmp.Save($out, $codec, $null)
        $bmp.Dispose()
        $out.Flush()
        `,
        12000,
      );
      if (jpgBuf && jpgBuf.length > 100) {
        return jpgBuf.toString('base64');
      }
    } catch {
      /* capture unavailable */
    }
    return '';
  },

  /**
   * Ephemeral in-memory screen capture -> Gemini Vision answer (ZERO disk storage).
   */
  async assistOnScreen(question: string): Promise<WindowsActionResult> {
    if (!isWindows()) {
      return { ok: false, action: 'screen_assist', summary: 'Desktop screen assist is only available on Windows, PB.' };
    }
    const { apiKey } = await getGeminiApiKey();
    if (!apiKey) {
      return { ok: false, action: 'screen_assist', summary: 'Connect your Google Gemini API key so I can assist with what is on your screen, PB.' };
    }

    const b64Jpeg = await this.captureScreenInMemoryB64();

    if (!b64Jpeg) {
      return { ok: false, action: 'screen_assist', summary: 'Could not read the current screen, PB.' };
    }

    const res = await callGeminiGenerateContent({
      apiKey,
      models: GEMINI_CHAT_MODELS,
      systemInstruction:
        'You are Minnie, PB\'s loyal pug assistant looking at PB\'s live screen in memory (not stored anywhere). ' +
        'Answer PB\'s question or guide PB clearly in 1 to 2 concise spoken sentences without markdown symbols.',
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: 'image/jpeg', data: b64Jpeg } },
            { text: question.trim() || 'Explain what is currently on my screen and how I can proceed.' },
          ],
        },
      ],
      temperature: 0.3,
      maxOutputTokens: 320,
      timeoutMs: 18000,
    });

    if ('error' in res || !res.text) {
      return { ok: false, action: 'screen_assist', summary: 'I saw your screen, PB, but could not analyze it right now.' };
    }
    return {
      ok: true,
      action: 'screen_assist',
      summary: res.text,
    };
  },

  /**
   * Overwrite text inside a named UIAutomation field (or currently active input) in any 3rd-party app.
   */
  async overwriteUiField(field: string | undefined, text: string, appName?: string): Promise<WindowsActionResult> {
    if (!isWindows()) {
      return { ok: false, action: 'ui_overwrite', summary: 'UI overwrite is only supported on Windows, PB.' };
    }
    const safeField = psEscape(field?.trim() ?? '');
    const safeText = psEscape(text);
    const safeApp = psEscape(appName?.trim() ?? '');
    const status = await runPowerShell(`
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class UiTargetWin {
          [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr hWnd);
          [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
          [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
          [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
          [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
          [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
          [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
        }
"@
      $targetHwnd = [IntPtr]::Zero
      if ('${safeApp}') {
        $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.ProcessName -like '*${safeApp}*' -or $_.MainWindowTitle -like '*${safeApp}*') } | Select-Object -First 1
        if ($p) { $targetHwnd = $p.MainWindowHandle }
      }
      if ($targetHwnd -eq [IntPtr]::Zero) {
        $cur = [UiTargetWin]::GetTopWindow([IntPtr]::Zero)
        while ($cur -ne [IntPtr]::Zero) {
          if ([UiTargetWin]::IsWindowVisible($cur) -and [UiTargetWin]::GetWindowTextLength($cur) -gt 0) {
            $wpid = 0
            [UiTargetWin]::GetWindowThreadProcessId($cur, [ref]$wpid) | Out-Null
            $proc = Get-Process -Id $wpid -ErrorAction SilentlyContinue
            if ($proc -and $proc.ProcessName.ToLower() -notin @('electron','minnie','shellexperiencehost','searchhost')) {
              $targetHwnd = $cur
              break
            }
          }
          $cur = [UiTargetWin]::GetWindow($cur, 2)
        }
      }
      if ($targetHwnd -eq [IntPtr]::Zero) { 'NO_WINDOW'; exit 0 }
      [UiTargetWin]::ShowWindow($targetHwnd, 9) | Out-Null
      [UiTargetWin]::SetForegroundWindow($targetHwnd) | Out-Null
      Start-Sleep -Milliseconds 120
      if ('${safeField}') {
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($targetHwnd)
        $edits = $root.FindAll(
          [System.Windows.Automation.TreeScope]::Descendants,
          (New-Object System.Windows.Automation.OrCondition(
            (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)),
            (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Document))
          ))
        )
        foreach ($el in $edits) {
          if ($el.Current.Name -like '*${safeField}*') {
            $el.SetFocus()
            Start-Sleep -Milliseconds 80
            break
          }
        }
      }
      Set-Clipboard -Value '${safeText}'
      [System.Windows.Forms.SendKeys]::SendWait('^a')
      Start-Sleep -Milliseconds 60
      [System.Windows.Forms.SendKeys]::SendWait('^v')
      'OK'
    `, 12000);

    if (status !== 'OK') {
      return { ok: false, action: 'ui_overwrite', summary: 'No active 3rd-party window found to overwrite, PB.' };
    }
    return {
      ok: true,
      action: 'ui_overwrite',
      summary: field ? `Overwrote the ${field} field, PB.` : 'Overwrote the text with your words, PB.',
    };
  },

  /**
   * Select an option inside any 3rd-party app Dropdown / ComboBox via Windows UIAutomation.
   */
  async selectUiDropdown(dropdown: string | undefined, option: string, appName?: string): Promise<WindowsActionResult> {
    if (!isWindows()) {
      return { ok: false, action: 'ui_select_dropdown', summary: 'Dropdown control is only supported on Windows, PB.' };
    }
    const safeDrop = psEscape(dropdown?.trim() ?? '');
    const safeOpt = psEscape(option.trim());
    const safeApp = psEscape(appName?.trim() ?? '');
    const res = await runPowerShell(`
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class DropWin {
          [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr hWnd);
          [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
          [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
          [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
          [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
        }
"@
      $targetHwnd = [IntPtr]::Zero
      if ('${safeApp}') {
        $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.ProcessName -like '*${safeApp}*' -or $_.MainWindowTitle -like '*${safeApp}*') } | Select-Object -First 1
        if ($p) { $targetHwnd = $p.MainWindowHandle }
      }
      if ($targetHwnd -eq [IntPtr]::Zero) {
        $cur = [DropWin]::GetTopWindow([IntPtr]::Zero)
        while ($cur -ne [IntPtr]::Zero) {
          if ([DropWin]::IsWindowVisible($cur) -and [DropWin]::GetWindowTextLength($cur) -gt 0) {
            $wpid = 0; [DropWin]::GetWindowThreadProcessId($cur, [ref]$wpid) | Out-Null
            $proc = Get-Process -Id $wpid -ErrorAction SilentlyContinue
            if ($proc -and $proc.ProcessName.ToLower() -notin @('electron','minnie','shellexperiencehost')) {
              $targetHwnd = $cur; break
            }
          }
          $cur = [DropWin]::GetWindow($cur, 2)
        }
      }
      if ($targetHwnd -eq [IntPtr]::Zero) { exit 0 }
      $root = [System.Windows.Automation.AutomationElement]::FromHandle($targetHwnd)
      $combos = $root.FindAll(
        [System.Windows.Automation.TreeScope]::Descendants,
        (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::ComboBox))
      )
      foreach ($cb in $combos) {
        if ('${safeDrop}' -and ($cb.Current.Name -notlike '*${safeDrop}*')) { continue }
        $expPat = $null
        if ($cb.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$expPat)) {
          $expPat.Expand()
          Start-Sleep -Milliseconds 220
        }
        $items = $root.FindAll(
          [System.Windows.Automation.TreeScope]::Descendants,
          (New-Object System.Windows.Automation.OrCondition(
            (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::ListItem)),
            (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::MenuItem))
          ))
        )
        foreach ($it in $items) {
          if ($it.Current.Name -like '*${safeOpt}*') {
            $selPat = $null
            if ($it.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selPat)) {
              $selPat.Select(); 'SELECTED'; exit 0
            }
            $invPat = $null
            if ($it.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invPat)) {
              $invPat.Invoke(); 'SELECTED'; exit 0
            }
          }
        }
      }
    `, 12000);

    if (res === 'SELECTED') {
      return { ok: true, action: 'ui_select_dropdown', summary: `Selected "${option}" from the dropdown, PB.` };
    }
    return { ok: false, action: 'ui_select_dropdown', summary: `Couldn't find dropdown option "${option}", PB.` };
  },

  /**
   * Click Button, select RadioButton, or toggle Switch/CheckBox in any active/target 3rd-party app.
   */
  async interactUiControl(
    label: string,
    kind: 'button' | 'radio' | 'toggle' = 'button',
    desiredState: 'on' | 'off' | 'toggle' = 'toggle',
    appName?: string,
  ): Promise<WindowsActionResult> {
    if (!isWindows()) {
      return { ok: false, action: 'ui_click_button', summary: 'UI control automation is only available on Windows, PB.' };
    }
    const safeLabel = psEscape(label.trim());
    const safeApp = psEscape(appName?.trim() ?? '');
    const res = await runPowerShell(`
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class CtrlWin {
          [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr hWnd);
          [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
          [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
          [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
          [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
          [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
        }
"@
      $targetHwnd = [IntPtr]::Zero
      if ('${safeApp}') {
        $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.ProcessName -like '*${safeApp}*' -or $_.MainWindowTitle -like '*${safeApp}*') } | Select-Object -First 1
        if ($p) { $targetHwnd = $p.MainWindowHandle }
      }
      if ($targetHwnd -eq [IntPtr]::Zero) {
        $cur = [CtrlWin]::GetTopWindow([IntPtr]::Zero)
        while ($cur -ne [IntPtr]::Zero) {
          if ([CtrlWin]::IsWindowVisible($cur) -and [CtrlWin]::GetWindowTextLength($cur) -gt 0) {
            $wpid = 0; [CtrlWin]::GetWindowThreadProcessId($cur, [ref]$wpid) | Out-Null
            $proc = Get-Process -Id $wpid -ErrorAction SilentlyContinue
            if ($proc -and $proc.ProcessName.ToLower() -notin @('electron','minnie','shellexperiencehost')) {
              $targetHwnd = $cur; break
            }
          }
          $cur = [CtrlWin]::GetWindow($cur, 2)
        }
      }
      if ($targetHwnd -eq [IntPtr]::Zero) { exit 0 }
      $root = [System.Windows.Automation.AutomationElement]::FromHandle($targetHwnd)
      $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
      foreach ($el in $all) {
        $name = $el.Current.Name
        if (-not $name -or ($name -notlike '*${safeLabel}*')) { continue }
        $ct = $el.Current.ControlType.ProgrammaticName
        if ('${kind}' -eq 'radio' -and $ct -ne 'ControlType.RadioButton') { continue }
        if ('${kind}' -eq 'toggle') {
          $tog = $null
          if ($el.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$tog)) {
            $curState = $tog.Current.ToggleState.ToString().ToLower()
            if ('${desiredState}' -eq 'toggle' -or ('${desiredState}' -eq 'on' -and $curState -ne 'on') -or ('${desiredState}' -eq 'off' -and $curState -ne 'off')) {
              $tog.Toggle()
            }
            'DONE:' + $name; exit 0
          }
        }
        $sel = $null
        if ($el.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$sel)) {
          $sel.Select(); 'DONE:' + $name; exit 0
        }
        $inv = $null
        if ($el.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$inv)) {
          $inv.Invoke(); 'DONE:' + $name; exit 0
        }
      }
    `, 12000);

    if (res && res.startsWith('DONE:')) {
      const target = res.slice(5);
      const verb = kind === 'radio' ? 'Selected radio' : kind === 'toggle' ? 'Toggled' : 'Clicked';
      return { ok: true, action: 'ui_click_button', summary: `${verb} "${target}", PB.` };
    }
    if (kind === 'button') {
      const visionRes = await this.cursorAction('click', label, undefined, undefined, appName);
      if (visionRes.ok) return visionRes;
    }
    return { ok: false, action: 'ui_click_button', summary: `Couldn't find "${label}" on the active app, PB.` };
  },

  /**
   * Smoothly animates the real Windows OS mouse cursor to a target (via UIAutomation rect or Gemini Vision)
   * and performs move / hover / click / double_click / right_click.
   */
  async cursorAction(
    op: 'move' | 'click' | 'double_click' | 'right_click',
    target?: string,
    x?: number,
    y?: number,
    appName?: string,
  ): Promise<WindowsActionResult> {
    if (!isWindows()) {
      return { ok: false, action: 'cursor_action', summary: 'Desktop cursor control is only available on Windows, PB.' };
    }

    let finalX = typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : -1;
    let finalY = typeof y === 'number' && Number.isFinite(y) ? Math.round(y) : -1;
    let resolvedLabel = target?.trim() || (finalX >= 0 ? `(${finalX}, ${finalY})` : '');

    // 1. Try UIAutomation bounding rectangle lookup for crisp accuracy in native & Electron windows
    if ((finalX < 0 || finalY < 0) && target?.trim()) {
      const safeTarget = psEscape(target.trim());
      const safeApp = psEscape(appName?.trim() ?? '');
      const uiaPt = await runPowerShell(`
        Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
        Add-Type @"
          using System;
          using System.Runtime.InteropServices;
          public class UiaPtWin {
            [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr hWnd);
            [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
            [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
            [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
            [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
          }
"@
        $targetHwnd = [IntPtr]::Zero
        if ('${safeApp}') {
          $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and ($_.ProcessName -like '*${safeApp}*' -or $_.MainWindowTitle -like '*${safeApp}*') } | Select-Object -First 1
          if ($p) { $targetHwnd = $p.MainWindowHandle }
        }
        if ($targetHwnd -eq [IntPtr]::Zero) {
          $cur = [UiaPtWin]::GetTopWindow([IntPtr]::Zero)
          while ($cur -ne [IntPtr]::Zero) {
            if ([UiaPtWin]::IsWindowVisible($cur) -and [UiaPtWin]::GetWindowTextLength($cur) -gt 0) {
              $wpid = 0
              [UiaPtWin]::GetWindowThreadProcessId($cur, [ref]$wpid) | Out-Null
              $proc = Get-Process -Id $wpid -ErrorAction SilentlyContinue
              if ($proc -and $proc.ProcessName.ToLower() -notin @('electron','minnie','shellexperiencehost','searchhost')) {
                $targetHwnd = $cur; break
              }
            }
            $cur = [UiaPtWin]::GetWindow($cur, 2)
          }
        }
        if ($targetHwnd -eq [IntPtr]::Zero) { exit 0 }
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($targetHwnd)
        $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
        foreach ($el in $all) {
          $nm = $el.Current.Name
          if (-not $nm -or ($nm -notlike '*${safeTarget}*')) { continue }
          $r = $el.Current.BoundingRectangle
          if ($r.Width -gt 0 -and $r.Height -gt 0 -and -not [double]::IsInfinity($r.Left)) {
            [int]($r.Left + $r.Width / 2).ToString() + ',' + [int]($r.Top + $r.Height / 2).ToString()
            exit 0
          }
        }
      `, 9000).catch(() => '');

      const m = uiaPt.match(/^(\d+),(\d+)$/);
      if (m) {
        finalX = Number(m[1]);
        finalY = Number(m[2]);
      }
    }

    // 2. Fallback: Gemini Vision coordinate grounding on ephemeral in-memory screen capture
    if ((finalX < 0 || finalY < 0) && target?.trim()) {
      const { apiKey } = await getGeminiApiKey();
      const b64 = await this.captureScreenInMemoryB64();
      if (apiKey && b64) {
        const boundsRaw = await runPowerShell(`
          Add-Type -AssemblyName System.Windows.Forms
          $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
          "$($b.Width),$($b.Height)"
        `, 4000).catch(() => '1920,1080');
        const [sw, sh] = boundsRaw.split(',').map((n) => Number(n) || 0);
        const screenW = sw > 100 ? sw : 1920;
        const screenH = sh > 100 ? sh : 1080;

        const loc = await callGeminiGenerateContent({
          apiKey,
          models: GEMINI_CHAT_MODELS,
          systemInstruction:
            'Locate the exact visual center of the requested UI element, button, icon, text field, link, or word on the screenshot. ' +
            'Return ONLY valid JSON: {"found":true,"x":0..1000,"y":0..1000} using 0-1000 normalized screen coordinates, or {"found":false}.',
          contents: [
            {
              role: 'user',
              parts: [
                { inlineData: { mimeType: 'image/jpeg', data: b64 } },
                { text: `Locate: ${target.trim()}` },
              ],
            },
          ],
          temperature: 0.1,
          maxOutputTokens: 90,
          timeoutMs: 12000,
        });

        if (!('error' in loc) && loc.text) {
          const jsonMatch = loc.text.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            try {
              const parsed = JSON.parse(jsonMatch[0]) as { found?: boolean; x?: number; y?: number };
              if (parsed.found && typeof parsed.x === 'number' && typeof parsed.y === 'number') {
                finalX = Math.round((Math.max(0, Math.min(1000, parsed.x)) / 1000) * screenW);
                finalY = Math.round((Math.max(0, Math.min(1000, parsed.y)) / 1000) * screenH);
              }
            } catch {
              /* ignore invalid JSON */
            }
          }
        }
      }
    }

    if (finalX < 0 || finalY < 0) {
      return { ok: false, action: 'cursor_action', summary: `Couldn't locate "${resolvedLabel || 'target'}" on screen, PB.` };
    }

    // 3. Smooth visible cursor glide (18 eased steps) + mouse click/double/right
    const clickMode = op;
    await runPowerShell(`
      Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public struct Pt { public int X; public int Y; }
        public class SmoothCursor {
          [DllImport("user32.dll")] public static extern bool GetCursorPos(out Pt pt);
          [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
          [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, uint cButtons, UIntPtr dwExtraInfo);
        }
"@
      $p = New-Object Pt
      [SmoothCursor]::GetCursorPos([ref]$p) | Out-Null
      $steps = 18
      for ($i = 1; $i -le $steps; $i++) {
        $t = $i / [double]$steps
        $ease = 1.0 - [Math]::Pow(1.0 - $t, 3.0)
        $nx = [int][Math]::Round($p.X + (${finalX} - $p.X) * $ease)
        $ny = [int][Math]::Round($p.Y + (${finalY} - $p.Y) * $ease)
        [SmoothCursor]::SetCursorPos($nx, $ny) | Out-Null
        Start-Sleep -Milliseconds 12
      }
      if ('${clickMode}' -eq 'click') {
        [SmoothCursor]::mouse_event(0x02, 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 30
        [SmoothCursor]::mouse_event(0x04, 0, 0, 0, [UIntPtr]::Zero)
      } elseif ('${clickMode}' -eq 'double_click') {
        [SmoothCursor]::mouse_event(0x02, 0, 0, 0, [UIntPtr]::Zero); [SmoothCursor]::mouse_event(0x04, 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 60
        [SmoothCursor]::mouse_event(0x02, 0, 0, 0, [UIntPtr]::Zero); [SmoothCursor]::mouse_event(0x04, 0, 0, 0, [UIntPtr]::Zero)
      } elseif ('${clickMode}' -eq 'right_click') {
        [SmoothCursor]::mouse_event(0x08, 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 30
        [SmoothCursor]::mouse_event(0x10, 0, 0, 0, [UIntPtr]::Zero)
      }
    `, 9000);

    const verb =
      op === 'move'
        ? 'Moved cursor to'
        : op === 'double_click'
          ? 'Double-clicked'
          : op === 'right_click'
            ? 'Right-clicked'
            : 'Clicked';
    return {
      ok: true,
      action: 'cursor_action',
      summary: `${verb} ${resolvedLabel || `(${finalX}, ${finalY})`}, PB.`,
      data: { x: finalX, y: finalY, op },
    };
  },

  /**
   * Auto cursor movement & text selection inside any focused editor, browser, Antigravity, or notepad window.
   */
  async editorCursorAction(desc: Extract<WindowsActionDescriptor, { type: 'editor_cursor' }>): Promise<WindowsActionResult> {
    if (!isWindows()) {
      return { ok: false, action: 'editor_cursor', summary: 'Editor cursor control is only available on Windows, PB.' };
    }
    const count = Math.max(1, Math.min(50, desc.count ?? 1));
    const focusFrontScript = `
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type @"
        using System;
        using System.Runtime.InteropServices;
        public class EdFocus {
          [DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr hWnd);
          [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
          [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
          [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
          [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
          [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
          [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
        }
"@
      $cur = [EdFocus]::GetTopWindow([IntPtr]::Zero)
      while ($cur -ne [IntPtr]::Zero) {
        if ([EdFocus]::IsWindowVisible($cur) -and [EdFocus]::GetWindowTextLength($cur) -gt 0) {
          $wpid = 0; [EdFocus]::GetWindowThreadProcessId($cur, [ref]$wpid) | Out-Null
          $proc = Get-Process -Id $wpid -ErrorAction SilentlyContinue
          if ($proc -and $proc.ProcessName.ToLower() -notin @('electron','minnie','shellexperiencehost','searchhost')) {
            [EdFocus]::ShowWindow($cur, 9) | Out-Null
            [EdFocus]::SetForegroundWindow($cur) | Out-Null
            Start-Sleep -Milliseconds 110
            break
          }
        }
        $cur = [EdFocus]::GetWindow($cur, 2)
      }
    `;

    if (desc.op === 'select_all') {
      await runPowerShell(`${focusFrontScript}; [System.Windows.Forms.SendKeys]::SendWait('^a')`);
      return { ok: true, action: 'editor_cursor', summary: 'Selected everything in your active editor, PB.' };
    }
    if (desc.op === 'select_line') {
      await runPowerShell(`${focusFrontScript}; [System.Windows.Forms.SendKeys]::SendWait('{HOME}+{END}')`);
      return { ok: true, action: 'editor_cursor', summary: 'Selected the current line, PB.' };
    }
    if (desc.op === 'select_lines') {
      const downs = '+{DOWN}'.repeat(Math.max(0, count - 1));
      await runPowerShell(`${focusFrontScript}; [System.Windows.Forms.SendKeys]::SendWait('{HOME}${downs}+{END}')`);
      return { ok: true, action: 'editor_cursor', summary: `Selected ${count} lines, PB.` };
    }
    if (desc.op === 'select_word') {
      await runPowerShell(`${focusFrontScript}; [System.Windows.Forms.SendKeys]::SendWait('^{RIGHT}^+{LEFT}')`);
      return { ok: true, action: 'editor_cursor', summary: 'Selected the word under the cursor, PB.' };
    }
    if (desc.op === 'move_line') {
      await runPowerShell(
        `${focusFrontScript}; [System.Windows.Forms.SendKeys]::SendWait('^g'); Start-Sleep -Milliseconds 120; [System.Windows.Forms.SendKeys]::SendWait('${count}{ENTER}')`,
      );
      return { ok: true, action: 'editor_cursor', summary: `Moved cursor to line ${count}, PB.` };
    }
    if (desc.op === 'goto_start') {
      const seq = desc.unit === 'line' ? '{HOME}' : '^{HOME}';
      await runPowerShell(`${focusFrontScript}; [System.Windows.Forms.SendKeys]::SendWait('${seq}')`);
      return { ok: true, action: 'editor_cursor', summary: `Moved cursor to start${desc.unit === 'line' ? ' of line' : ''}, PB.` };
    }
    if (desc.op === 'goto_end') {
      const seq = desc.unit === 'line' ? '{END}' : '^{END}';
      await runPowerShell(`${focusFrontScript}; [System.Windows.Forms.SendKeys]::SendWait('${seq}')`);
      return { ok: true, action: 'editor_cursor', summary: `Moved cursor to end${desc.unit === 'line' ? ' of line' : ''}, PB.` };
    }
    if (desc.op === 'delete_selection') {
      await runPowerShell(`${focusFrontScript}; [System.Windows.Forms.SendKeys]::SendWait('{DEL}')`);
      return { ok: true, action: 'editor_cursor', summary: 'Deleted the selected text, PB.' };
    }
    if (desc.op === 'move_cursor') {
      const dir = desc.direction || 'right';
      const unit = desc.unit || 'line';
      const key =
        dir === 'up'
          ? '{UP}'
          : dir === 'down'
            ? '{DOWN}'
            : dir === 'left'
              ? unit === 'word'
                ? '^{LEFT}'
                : '{LEFT}'
              : unit === 'word'
                ? '^{RIGHT}'
                : '{RIGHT}';
      await runPowerShell(`${focusFrontScript}; [System.Windows.Forms.SendKeys]::SendWait('${key.repeat(count)}')`);
      return { ok: true, action: 'editor_cursor', summary: `Moved cursor ${dir} ${count} ${unit}${count > 1 ? 's' : ''}, PB.` };
    }
    if (desc.op === 'select_text' || desc.op === 'replace_selection') {
      const target = (desc.target || '').trim();
      if (!target) {
        return { ok: false, action: 'editor_cursor', summary: 'Tell me which text to select, PB.' };
      }
      const safeTarget = psEscape(target);
      const safeRep = desc.op === 'replace_selection' ? psEscape(desc.replacement || '') : '';
      await runPowerShell(`
        ${focusFrontScript}
        Set-Clipboard -Value '${safeTarget}'
        [System.Windows.Forms.SendKeys]::SendWait('^f')
        Start-Sleep -Milliseconds 130
        [System.Windows.Forms.SendKeys]::SendWait('^v')
        Start-Sleep -Milliseconds 80
        [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
        Start-Sleep -Milliseconds 100
        [System.Windows.Forms.SendKeys]::SendWait('{ESC}')
        ${
          desc.op === 'replace_selection'
            ? `Start-Sleep -Milliseconds 180; Set-Clipboard -Value '${safeRep}'; [System.Windows.Forms.SendKeys]::SendWait('^v')`
            : ''
        }
      `, 12000);
      return {
        ok: true,
        action: 'editor_cursor',
        summary:
          desc.op === 'replace_selection'
            ? `Selected "${target}" and replaced it with "${desc.replacement}", PB.`
            : `Selected "${target}" on screen, PB.`,
      };
    }

    return { ok: false, action: 'editor_cursor', summary: 'Unsupported cursor command, PB.' };
  },

  async sendEmail(to?: string, subject?: string, body?: string): Promise<WindowsActionResult> {
    const cleanTo = (to ?? '').trim();
    let finalSubject = (subject ?? '').trim() || 'Quick note';
    let finalBody = (body ?? '').trim();

    const brain = await askJarvisBrain([
      {
        role: 'system',
        content:
          'You draft concise, professional emails and fix grammar. Return ONLY valid JSON: {"subject":"...","body":"..."}.',
      },
      {
        role: 'user',
        content: `Recipient: ${cleanTo || 'unspecified'}\nTopic/Draft: ${finalSubject} ${finalBody}`.trim(),
      },
    ]);

    if (brain?.text) {
      const m = brain.text.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          const parsed = JSON.parse(m[0]) as { subject?: string; body?: string };
          if (parsed.subject) finalSubject = parsed.subject;
          if (parsed.body) finalBody = parsed.body;
        } catch {
          /* keep fallback */
        }
      }
    }

    if (!finalBody) {
      finalBody = `Hi,\n\nRegarding: ${finalSubject}.\n\nBest regards,`;
    }

    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(cleanTo)}&su=${encodeURIComponent(finalSubject)}&body=${encodeURIComponent(finalBody)}`;
    const mailtoUrl = `mailto:${encodeURIComponent(cleanTo)}?subject=${encodeURIComponent(finalSubject)}&body=${encodeURIComponent(finalBody)}`;

    if (isWindows()) {
      await openWithShell(gmailUrl);
    }

    return {
      ok: true,
      action: 'send_email',
      summary: cleanTo
        ? `Drafted email "${finalSubject}" to ${cleanTo} and opened compose, PB.`
        : `Drafted email "${finalSubject}" and opened compose, PB.`,
      data: {
        subject: finalSubject,
        body: finalBody,
        clientAction: { type: 'mailto', value: mailtoUrl },
      },
    };
  },

  async proofreadText(rawText?: string, replaceSelection = false): Promise<WindowsActionResult> {
    let sourceText = (rawText ?? '').trim();
    if (!sourceText && isWindows()) {
      sourceText = await runPowerShell(`
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.SendKeys]::SendWait('^c')
        Start-Sleep -Milliseconds 150
        Get-Clipboard -Raw -ErrorAction SilentlyContinue
      `);
      sourceText = (sourceText ?? '').trim();
    }

    if (!sourceText) {
      return {
        ok: false,
        action: 'proofread',
        summary: 'Select or speak a paragraph first so I can proofread and correct it, PB.',
      };
    }

    let corrected = sourceText
      .replace(/\s+/g, ' ')
      .replace(/(^\s*[a-z]|[.!?]\s+[a-z])/g, (m) => m.toUpperCase())
      .trim();
    if (!/[.!?]$/.test(corrected)) corrected += '.';
    let suggestions = ['Checked spacing, capitalization, and sentence-ending punctuation.'];

    const brain = await askJarvisBrain([
      {
        role: 'system',
        content:
          'You are an expert editor. Correct grammar, spelling, punctuation, and clarity in the paragraph, and give 2 short suggestions. Return ONLY JSON: {"corrected":"...","suggestions":["...","..."]}.',
      },
      { role: 'user', content: sourceText },
    ]);

    if (brain?.text) {
      const m = brain.text.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          const parsed = JSON.parse(m[0]) as { corrected?: string; suggestions?: string[] };
          if (parsed.corrected) corrected = parsed.corrected.trim();
          if (Array.isArray(parsed.suggestions) && parsed.suggestions.length > 0) {
            suggestions = parsed.suggestions.slice(0, 3);
          }
        } catch {
          /* keep deterministic correction */
        }
      }
    }

    if (isWindows()) {
      const safe = psEscape(corrected);
      await runPowerShell(
        replaceSelection
          ? `
            Add-Type -AssemblyName System.Windows.Forms
            Set-Clipboard -Value '${safe}'
            Start-Sleep -Milliseconds 80
            [System.Windows.Forms.SendKeys]::SendWait('^v')
          `
          : `Set-Clipboard -Value '${safe}'`,
      );
    }

    return {
      ok: true,
      action: 'proofread',
      summary: `${replaceSelection ? 'Corrected and pasted: ' : 'Corrected (copied to clipboard): '} "${corrected}" Suggestions: ${suggestions.join(' ')}`,
      data: { corrected, suggestions },
    };
  },

  async generateCodeByVoice(prompt?: string, fromComment = false): Promise<WindowsActionResult> {
    let instruction = (prompt ?? '').trim();
    if ((fromComment || !instruction) && isWindows()) {
      const clip = await runPowerShell(`
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.SendKeys]::SendWait('^c')
        Start-Sleep -Milliseconds 140
        $c = Get-Clipboard -Raw -ErrorAction SilentlyContinue
        if (-not $c) {
          [System.Windows.Forms.SendKeys]::SendWait('{HOME}+{END}^c')
          Start-Sleep -Milliseconds 140
          $c = Get-Clipboard -Raw -ErrorAction SilentlyContinue
        }
        $c
      `);
      if (clip && !instruction) instruction = clip.trim();
      else if (clip) instruction = `${instruction}\nContext/comment:\n${clip.trim()}`;
    }

    if (!instruction) {
      return {
        ok: false,
        action: 'generate_code',
        summary: 'Please speak what code to write or select a comment in your editor first, PB.',
      };
    }

    let code = '';
    const brain = await askJarvisBrain([
      {
        role: 'system',
        content:
          'You are a senior software engineer writing code directly inside the user editor. Output ONLY clean, ready-to-run source code matching the instruction or comment. Do not include markdown fences (```) or explanatory prose.',
      },
      { role: 'user', content: instruction },
    ]);

    if (brain?.text) {
      code = brain.text
        .replace(/^```[a-zA-Z]*\n?/gm, '')
        .replace(/```$/gm, '')
        .trim();
    } else {
      // Useful fallback snippet when Ollama is not yet running
      const lower = instruction.toLowerCase();
      if (lower.includes('python')) {
        code = `def main():\n    # TODO: ${instruction.replace(/\r?\n/g, ' ')}\n    print("Minnie generated template ready")\n\nif __name__ == "__main__":\n    main()\n`;
      } else {
        code = `// ${instruction.replace(/\r?\n/g, ' ')}\nexport function runTask() {\n  console.log('Minnie generated template ready');\n}\n`;
      }
    }

    if (isWindows()) {
      const safe = psEscape(code);
      await runPowerShell(`
        Add-Type -AssemblyName System.Windows.Forms
        Set-Clipboard -Value '${safe}'
        [System.Windows.Forms.SendKeys]::SendWait('{END}{ENTER}^v')
      `);
    }

    return {
      ok: true,
      action: 'generate_code',
      summary: brain
        ? `Generated code from your instruction and inserted it into your editor, PB.`
        : `Inserted starter code template into your editor (start Ollama for full AI code generation), PB.`,
      data: { code },
    };
  },

  async drawByVoice(prompt: string): Promise<WindowsActionResult> {
    const cleanPrompt = prompt.trim() || 'glowing arc reactor';
    const port = process.env.PORT || '3002';
    const url = `http://localhost:${port}/sketch?prompt=${encodeURIComponent(cleanPrompt)}`;
    if (isWindows()) {
      await openWithShell(url);
    }
    return {
      ok: true,
      action: 'draw',
      summary: `Opening Minnie Sketchpad to draw "${cleanPrompt}", PB.`,
      data: {
        prompt: cleanPrompt,
        clientAction: { type: 'sketch', value: `/sketch?prompt=${encodeURIComponent(cleanPrompt)}` },
      },
    };
  },

  parseNaturalCommand(utterance: string): WindowsActionDescriptor[] {
    const parts = utterance
      .split(
        /\s+(?:and\s+then|then)\s+|(?:\s*(?:,|and)\s+(?=(?:open|launch|start|play|close|focus|type|write|overwrite|replace|set|turn|search|google|mute|unmute|take|lock|minimize|maximize|switch|create|click|double\s+click|right\s+click|move\s+cursor|hover|select|highlight|go\s+to\s+line|delete\s+selection)))/i,
      )
      .map((p) => p.trim())
      .filter(Boolean);

    const actions: WindowsActionDescriptor[] = [];
    for (const part of parts) {
      const parsed = parseSingleWindowsCommand(part);
      if (parsed) actions.push(parsed);
    }
    return actions;
  },

  async executeDescriptor(desc: WindowsActionDescriptor): Promise<WindowsActionResult> {
    switch (desc.type) {
      case 'play_music':
        return this.playMusic(desc.query, desc.platform);
      case 'open_app':
        return this.openApp(desc.app);
      case 'close_app':
        return this.manageWindow('close', desc.app);
      case 'focus_app':
        return this.manageWindow('focus', desc.app);
      case 'minimize_app':
        return this.manageWindow('minimize', desc.app);
      case 'maximize_app':
        return this.manageWindow('maximize', desc.app);
      case 'close_browser_tab':
        return this.manageBrowserTab('close', desc.tabQuery);
      case 'switch_browser_tab':
        return this.manageBrowserTab('switch', desc.tabQuery);
      case 'open_file':
        return this.openFileOrPath(desc.query);
      case 'create_folder':
        return this.createFolder(desc.name, desc.location);
      case 'open_url':
        return this.openUrl(desc.url);
      case 'web_search':
        return this.webSearch(desc.query, desc.engine);
      case 'media_key':
        return this.mediaControl(desc.key);
      case 'volume':
        return this.volumeControl(desc.mode, desc.level);
      case 'brightness':
        return this.brightnessControl(desc.mode, desc.level);
      case 'type_text':
        return this.typeText(desc.text);
      case 'hotkey':
        return this.pressHotkey(desc.name);
      case 'open_folder':
        return this.openFolder(desc.folder);
      case 'screenshot':
        return this.takeScreenshot();
      case 'lock_screen':
        return this.lockScreen();
      case 'empty_recycle_bin':
        return this.emptyRecycleBin();
      case 'show_desktop':
        return this.pressHotkey('show desktop');
      case 'active_window':
        return this.controlActiveWindow(desc.mode);
      case 'list_open_windows':
        return this.listOpenWindows();
      case 'read_clipboard':
        return this.readClipboard();
      case 'read_file':
        return this.readFileContent(desc.query);
      case 'write_file':
        return this.writeFileContent(desc.target, desc.content, desc.append);
      case 'edit_file':
        return this.editFileContent(desc.target, desc.instruction);
      case 'chat_message':
        return this.sendThirdPartyChat(desc.app, desc.target, desc.message);
      case 'run_shell':
        return this.executeAuthorizedShell(desc.command);
      case 'ui_overwrite':
        return this.overwriteUiField(desc.field, desc.text, desc.app);
      case 'ui_select_dropdown':
        return this.selectUiDropdown(desc.dropdown, desc.option, desc.app);
      case 'ui_click_button':
        return this.interactUiControl(desc.label, desc.kind, desc.state, desc.app);
      case 'screen_assist':
        return this.assistOnScreen(desc.question);
      case 'cursor_action':
        return this.cursorAction(desc.op, desc.target, desc.x, desc.y, desc.app);
      case 'editor_cursor':
        return this.editorCursorAction(desc);
      case 'make_call':
        return this.makeCall(desc.target, desc.platform);
      case 'end_call':
        return this.endCall();
      case 'send_email':
        return this.sendEmail(desc.to, desc.subject, desc.body);
      case 'proofread':
        return this.proofreadText(desc.text, desc.replace);
      case 'generate_code':
        return this.generateCodeByVoice(desc.prompt, desc.fromComment);
      case 'draw':
        return this.drawByVoice(desc.prompt);
      case 'system_status':
        return this.getSystemStatus();
      case 'network_info':
        return this.getNetworkInfo();
    }
  },

  async executeNaturalCommand(utterance: string): Promise<{
    handled: boolean;
    results: WindowsActionResult[];
    summary: string;
  }> {
    const descriptors = this.parseNaturalCommand(utterance);
    if (descriptors.length === 0) {
      return { handled: false, results: [], summary: '' };
    }

    const results: WindowsActionResult[] = [];
    for (const d of descriptors) {
      try {
        const r = await this.executeDescriptor(d);
        results.push(r);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Execution error';
        results.push({ ok: false, action: d.type, summary: msg });
      }
      if (descriptors.length > 1) {
        await new Promise((r) => setTimeout(r, 700));
      }
    }

    return {
      handled: true,
      results,
      summary: results.map((r) => r.summary).join(' '),
    };
  },
};

function parseSingleWindowsCommand(utterance: string): WindowsActionDescriptor | null {
  const raw = utterance.trim().replace(/[.!?]+$/, '').trim();
  const text = raw
    .toLowerCase()
    .replace(/^(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|mimi|miney|meenie|jarvis|jarvus|jarvish)\b[,:\s]*/i, '')
    .replace(/^(?:please|can\s+you|could\s+you|would\s+you)[,:\s]*/i, '')
    .trim();

  if (!text) return null;

  // Browser tab controls:
  // "close youtube tab" / "close the github tab" / "close tab youtube" / "close current tab"
  const closeTabNamed =
    text.match(/^(?:close|shut)\s+(?:the\s+)?(.+?)\s+tab(?:\s+in\s+(?:the\s+)?browser)?$/) ??
    text.match(/^(?:close|shut)\s+(?:the\s+)?tab\s+(.+?)$/);
  if (closeTabNamed) {
    const target = closeTabNamed[1].trim();
    if (/^(?:this|current|active)$/.test(target)) {
      return { type: 'close_browser_tab' };
    }
    return { type: 'close_browser_tab', tabQuery: target };
  }
  if (/^(?:close|shut)\s+(?:the\s+)?tab$/.test(text)) {
    return { type: 'close_browser_tab' };
  }

  const switchTabNamed =
    text.match(/^(?:switch to|go to|open|focus|show)\s+(?:the\s+)?(.+?)\s+tab(?:\s+in\s+(?:the\s+)?browser)?$/) ??
    text.match(/^(?:switch to|go to)\s+(?:the\s+)?tab\s+(.+?)$/);
  if (switchTabNamed) {
    return { type: 'switch_browser_tab', tabQuery: switchTabNamed[1].trim() };
  }

  // Media controls
  if (/^(?:pause|stop)\s*(?:the\s+)?(?:music|song|track|video|media|audio|playback)?$/.test(text)) {
    return { type: 'media_key', key: text.startsWith('stop') ? 'stop' : 'play_pause' };
  }
  if (/^(?:resume|continue|unpause)\s*(?:the\s+)?(?:music|song|track|video|media|audio|playback)?$/.test(text)) {
    return { type: 'media_key', key: 'play_pause' };
  }
  if (/^(?:next|skip)\s*(?:the\s+)?(?:song|track|music|video)?$/.test(text)) {
    return { type: 'media_key', key: 'next' };
  }
  if (/^(?:previous|prev|last|back)\s*(?:the\s+)?(?:song|track|music|video)?$/.test(text)) {
    return { type: 'media_key', key: 'previous' };
  }

  // Play music / song / video in browser
  const playMatch = text.match(
    /^(?:play|put on|listen to|stream)\s+(?:some\s+|the\s+)?(.+?)(?:\s+on\s+(youtube music|youtube|spotify))?$/i,
  );
  if (playMatch) {
    const subject = playMatch[1].trim();
    const platRaw = playMatch[2]?.toLowerCase();
    const platform =
      platRaw === 'spotify'
        ? 'spotify'
        : platRaw === 'youtube music'
          ? 'youtube-music'
          : 'youtube';
    const isGenericMusic = /^(?:music|some music|a song|songs|tracks|audio)$/.test(subject);
    return {
      type: 'play_music',
      query: isGenericMusic ? undefined : subject,
      platform,
    };
  }
  if (/^(?:i want to listen to music|play some music|play music please)$/.test(text)) {
    return { type: 'play_music', platform: 'youtube' };
  }

  // Ephemeral Screen Vision Monitor & On-Screen Assistance (in-memory only, never saved to disk)
  if (
    /\b(?:without saving|don't save|do not save|no save)\b.*\b(?:screen|screenshot|capture)\b/.test(text) ||
    /\b(?:monitor|watch|check|inspect|explain|read|analyze|analyse|see|look at|assist(?: me)?(?: on| with)?|help(?: me)?(?: on| with)?)\s+(?:my\s+|the\s+|this\s+)?screen\b/.test(
      text,
    ) ||
    /\b(?:what(?:'s| is)\s+(?:on\s+)?(?:my\s+|the\s+)?screen|what am i looking at|answer.*(?:on|from)\s+(?:my\s+|the\s+)?screen|read this error|explain this error|what is this error)\b/.test(
      text,
    )
  ) {
    return { type: 'screen_assist', question: raw };
  }

  // Screenshot / Lock / Recycle bin / Show desktop / System status / IP
  if (/\b(?:take a screenshot|take screenshot|screenshot|capture screen)\b/.test(text)) {
    return { type: 'screenshot' };
  }
  if (/\b(?:lock screen|lock computer|lock pc|lock workstation|lock my pc)\b/.test(text)) {
    return { type: 'lock_screen' };
  }
  if (/\b(?:empty recycle bin|clear recycle bin|empty trash)\b/.test(text)) {
    return { type: 'empty_recycle_bin' };
  }
  if (/\b(?:show desktop|minimize all|hide all windows)\b/.test(text)) {
    return { type: 'show_desktop' };
  }
  if (/\b(?:ip address|my ip|what is my ip)\b/.test(text)) {
    return { type: 'network_info' };
  }
  if (/\b(?:battery|system status|pc status|computer status|ram usage|how much ram)\b/.test(text)) {
    return { type: 'system_status' };
  }

  // Create folder
  const mkdirMatch = text.match(/^(?:create|make|new)\s+(?:a\s+)?folder\s+(?:named\s+|called\s+)?(.+?)(?:\s+(?:on|in)\s+(desktop|documents|downloads))?$/);
  if (mkdirMatch) {
    return { type: 'create_folder', name: mkdirMatch[1].trim(), location: mkdirMatch[2] ?? 'desktop' };
  }

  // Read, Write, Append & Edit files
  const readFileMatch = text.match(/^(?:read|show|print)\s+(?:the\s+)?(?:file|document|code|text|contents?\s+of)\s+(.+)$/);
  if (readFileMatch) {
    return { type: 'read_file', query: readFileMatch[1].trim() };
  }
  const writeFileMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:write|create|save)\s+(?:the\s+)?file\s+([^\s]+)\s+(?:with|saying|content)\s+["']?(.+?)["']?$/i,
  ) ?? raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:write|append)\s+["']?(.+?)["']?\s+(?:to|into|in)\s+(?:the\s+)?file\s+([^\s]+)$/i,
  );
  if (writeFileMatch) {
    const isAppendSyntax = /\b(?:to|into|in)\s+(?:the\s+)?file\b/i.test(raw);
    return {
      type: 'write_file',
      target: isAppendSyntax ? writeFileMatch[2].trim() : writeFileMatch[1].trim(),
      content: isAppendSyntax ? writeFileMatch[1].trim() : writeFileMatch[2].trim(),
      append: /\bappend\b/i.test(raw),
    };
  }
  const editFileMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:edit|modify|update)\s+(?:the\s+)?file\s+([^\s]+)\s+(?:to\s+)?(.+)$/i,
  );
  if (editFileMatch) {
    return {
      type: 'edit_file',
      target: editFileMatch[1].trim(),
      instruction: editFileMatch[2].trim(),
    };
  }

  // Run authorized shell / PowerShell command
  const shellMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:run|execute)\s+(?:the\s+)?(?:command|powershell|script|cmd)\s+(.+)$/i,
  );
  if (shellMatch) {
    return { type: 'run_shell', command: shellMatch[1].trim() };
  }

  // Voice chat / messaging inside 3rd-party apps (WhatsApp, Telegram, Discord, Slack, Teams, Instagram, Messenger)
  const chatAppToMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:send|write|chat|message|text|dm)\s+(?:a\s+message\s+)?(?:to\s+)?(.+?)\s+on\s+(whatsapp|telegram|discord|slack|teams|instagram|messenger)\s+(?:saying|that|with|:)?\s*(.+)$/i,
  );
  if (chatAppToMatch) {
    return {
      type: 'chat_message',
      target: chatAppToMatch[1].trim(),
      app: chatAppToMatch[2].trim(),
      message: chatAppToMatch[3].trim(),
    };
  }
  const chatAppActiveMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:chat|message|reply|send|type)\s+on\s+(whatsapp|telegram|discord|slack|teams|instagram|messenger)(?:\s+saying|:)?\s+(.+)$/i,
  );
  if (chatAppActiveMatch) {
    return {
      type: 'chat_message',
      app: chatAppActiveMatch[1].trim(),
      message: chatAppActiveMatch[2].trim(),
    };
  }
  const whatsappDirectMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:whatsapp|message|text|dm)\s+(.+?)\s+(?:saying|that|:)\s+(.+)$/i,
  );
  if (whatsappDirectMatch) {
    return {
      type: 'chat_message',
      app: 'whatsapp',
      target: whatsappDirectMatch[1].trim(),
      message: whatsappDirectMatch[2].trim(),
    };
  }
  const replyActiveMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:reply|send message)(?:\s+saying|:)?\s+(.+)$/i,
  );
  if (replyActiveMatch) {
    return { type: 'chat_message', message: replyActiveMatch[1].trim() };
  }

  // Open / find file
  const fileMatch = text.match(/^(?:open|find|locate|search for)\s+(?:the\s+)?(?:file|document|pdf|photo|image|video|folder)\s+(?:named\s+|called\s+)?(.+)$/);
  if (fileMatch) {
    return { type: 'open_file', query: fileMatch[1].trim() };
  }

  // Volume
  if (/^(?:mute|mute volume|mute audio|mute sound)$/.test(text)) {
    return { type: 'volume', mode: 'mute' };
  }
  if (/^(?:unmute|unmute volume|unmute audio|unmute sound)$/.test(text)) {
    return { type: 'volume', mode: 'unmute' };
  }
  const volSet = text.match(/\b(?:set|change|put)\s+(?:the\s+)?(?:system\s+)?(?:volume|sound|audio)\s+(?:to|at)\s+(\d{1,3})/);
  if (volSet) {
    return { type: 'volume', mode: 'set', level: Number(volSet[1]) };
  }
  if (/\b(?:volume up|turn up(?: the)? volume|increase(?: the)? volume|louder)\b/.test(text)) {
    return { type: 'volume', mode: 'up' };
  }
  if (/\b(?:volume down|turn down(?: the)? volume|decrease(?: the)? volume|quieter|lower(?: the)? volume)\b/.test(text)) {
    return { type: 'volume', mode: 'down' };
  }

  // Brightness
  const brightSet = text.match(/\b(?:set|change)\s+(?:the\s+)?brightness\s+(?:to|at)\s+(\d{1,3})/);
  if (brightSet) {
    return { type: 'brightness', mode: 'set', level: Number(brightSet[1]) };
  }
  if (/\b(?:increase|turn up|raise)\s+(?:the\s+)?brightness\b|\bbrightness up\b/.test(text)) {
    return { type: 'brightness', mode: 'up' };
  }
  if (/\b(?:decrease|turn down|lower)\s+(?:the\s+)?brightness\b|\bbrightness down\b/.test(text)) {
    return { type: 'brightness', mode: 'down' };
  }

  // Web search
  const ytSearch = text.match(/^(?:search youtube for|youtube search|look up on youtube)\s+(.+)$/);
  if (ytSearch) {
    return { type: 'web_search', query: ytSearch[1].trim(), engine: 'youtube' };
  }
  const webSearch = text.match(/^(?:search(?: the web| google)? for|google|look up|search)\s+(.+)$/);
  if (webSearch) {
    return { type: 'web_search', query: webSearch[1].trim(), engine: 'google' };
  }

  // Open Antigravity Scratchpad directly
  if (/^(?:open|show|launch|start)\s+(?:the\s+)?(?:antigravity\s+)?scratchpad$/i.test(text)) {
    const port = process.env.PORT || '3002';
    return { type: 'open_url', url: `http://localhost:${port}/scratchpad` };
  }

  // Open standard folder
  const folderMatch = text.match(/^(?:open|show)\s+(?:my\s+|the\s+)?(downloads|documents|desktop|pictures|screenshots|music|videos)\s*(?:folder)?$/);
  if (folderMatch) {
    return { type: 'open_folder', folder: folderMatch[1] };
  }

  // Editor cursor movement & text selection commands (inside Antigravity, VS Code, Notepad, Scratchpad, etc.)
  const selectReplaceMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:select|highlight|find\s+and\s+select)\s+["']?(.+?)["']?\s+and\s+(?:replace|overwrite)(?:\s+it)?\s+with\s+["']?(.+?)["']?$/i,
  );
  if (selectReplaceMatch) {
    return {
      type: 'editor_cursor',
      op: 'replace_selection',
      target: selectReplaceMatch[1].trim(),
      replacement: selectReplaceMatch[2].trim(),
    };
  }
  if (/^(?:select all|select everything|highlight everything)$/i.test(text)) {
    return { type: 'editor_cursor', op: 'select_all' };
  }
  if (/^(?:select|highlight)\s+(?:this|the|current)\s+line$/i.test(text)) {
    return { type: 'editor_cursor', op: 'select_line' };
  }
  const selectLinesMatch = text.match(/^(?:select|highlight)\s+(?:the\s+)?(?:next\s+)?(\d{1,2})\s+lines?$/i);
  if (selectLinesMatch) {
    return { type: 'editor_cursor', op: 'select_lines', count: Number(selectLinesMatch[1]) };
  }
  if (/^(?:select|highlight)\s+(?:this|the|current)\s+word$/i.test(text)) {
    return { type: 'editor_cursor', op: 'select_word' };
  }
  if (/^(?:delete|remove|clear)\s+(?:the\s+)?(?:selected\s+text|selection|highlighted\s+text)$/i.test(text)) {
    return { type: 'editor_cursor', op: 'delete_selection' };
  }
  const gotoLineMatch = text.match(/^(?:go\s+to|jump\s+to|move\s+cursor\s+to)\s+line\s+(\d{1,6})$/i);
  if (gotoLineMatch) {
    return { type: 'editor_cursor', op: 'move_line', count: Number(gotoLineMatch[1]) };
  }
  const gotoEdgeMatch = text.match(
    /^(?:move\s+cursor|go|jump)\s+(?:to\s+)?(?:the\s+)?(start|beginning|top|end|bottom)(?:\s+of\s+(?:the\s+)?(line|file|document|page))?$/i,
  );
  if (gotoEdgeMatch) {
    const isStart = /^(?:start|beginning|top)$/i.test(gotoEdgeMatch[1]);
    const unit = /^line$/i.test(gotoEdgeMatch[2] || '') ? 'line' : 'doc';
    return { type: 'editor_cursor', op: isStart ? 'goto_start' : 'goto_end', unit };
  }
  const moveCursorDirMatch = text.match(
    /^(?:move\s+cursor|cursor)\s+(up|down|left|right)(?:\s+(\d{1,3}))?(?:\s+(chars?|characters?|words?|lines?))?$/i,
  );
  if (moveCursorDirMatch) {
    const dir = moveCursorDirMatch[1].toLowerCase() as 'up' | 'down' | 'left' | 'right';
    const count = moveCursorDirMatch[2] ? Number(moveCursorDirMatch[2]) : 1;
    const rawUnit = (moveCursorDirMatch[3] || '').toLowerCase();
    const unit = rawUnit.startsWith('word') ? 'word' : rawUnit.startsWith('char') ? 'char' : 'line';
    return { type: 'editor_cursor', op: 'move_cursor', direction: dir, unit, count };
  }
  const selectTextMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:highlight|select\s+text|select\s+word|find\s+and\s+select)\s+["']?(.+?)["']?$/i,
  );
  if (selectTextMatch) {
    return { type: 'editor_cursor', op: 'select_text', target: selectTextMatch[1].trim() };
  }

  // Smooth OS Mouse Cursor Move / Hover / Double-Click / Right-Click
  const mouseCoordMatch = text.match(
    /^(?:(move\s+cursor|hover|double\s+click|right\s+click|click)\s+(?:at|to|on)\s+)?(\d{1,4})\s*,\s*(\d{1,4})$/i,
  );
  if (mouseCoordMatch) {
    const v = (mouseCoordMatch[1] || 'click').toLowerCase();
    const op = v.includes('double')
      ? 'double_click'
      : v.includes('right')
        ? 'right_click'
        : v.includes('move') || v.includes('hover')
          ? 'move'
          : 'click';
    return { type: 'cursor_action', op, x: Number(mouseCoordMatch[2]), y: Number(mouseCoordMatch[3]) };
  }
  const moveMouseTargetMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:move\s+(?:the\s+)?cursor\s+(?:to|over|on)|hover\s+(?:over|on)|point\s+(?:at|to))\s+(?:the\s+)?["']?(.+?)["']?$/i,
  );
  if (moveMouseTargetMatch) {
    return { type: 'cursor_action', op: 'move', target: moveMouseTargetMatch[1].trim() };
  }
  const dblRightMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(double\s+click|right\s+click)\s+(?:on\s+)?(?:the\s+)?["']?(.+?)["']?$/i,
  );
  if (dblRightMatch) {
    const op = dblRightMatch[1].toLowerCase().includes('double') ? 'double_click' : 'right_click';
    return { type: 'cursor_action', op, target: dblRightMatch[2].trim() };
  }

  // Overwrite text field inside 3rd-party app via UIAutomation (case-preserving)
  const overwriteFieldMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:overwrite|replace)\s+(?:(?:my\s+|the\s+)?(.+?)\s+(?:field|box|input|text|words)\s+|(?:my\s+|the\s+)?(?:words|text|this)\s+(?:in|on)\s+(?:the\s+)?(.+?)\s+)(?:with|to|by)\s+["']?(.+?)["']?$/i,
  );
  if (overwriteFieldMatch) {
    const field = (overwriteFieldMatch[1] || overwriteFieldMatch[2] || '').trim();
    return { type: 'ui_overwrite', field: field || undefined, text: overwriteFieldMatch[3].trim() };
  }
  const overwriteSimpleMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:overwrite|replace)\s+(?:(?:my\s+)?(?:words|text|this|field|it)\s+)?(?:with|to)\s+["']?(.+?)["']?$/i,
  );
  if (overwriteSimpleMatch) {
    return { type: 'ui_overwrite', text: overwriteSimpleMatch[1].trim() };
  }

  // Select dropdown option in 3rd-party app
  const dropdownMatch1 = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:select|choose|pick|set)\s+["']?(.+?)["']?\s+(?:in|from)\s+(?:the\s+)?(?:(.+?)\s+)?dropdown(?:\s+list|\s+menu|\s+box)?$/i,
  );
  if (dropdownMatch1) {
    return {
      type: 'ui_select_dropdown',
      option: dropdownMatch1[1].trim(),
      dropdown: dropdownMatch1[2]?.trim() || undefined,
    };
  }
  const dropdownMatch2 = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:change|set)\s+(?:the\s+)?(?:(.+?)\s+)?dropdown(?:\s+to)?\s+["']?(.+?)["']?$/i,
  );
  if (dropdownMatch2) {
    return {
      type: 'ui_select_dropdown',
      dropdown: dropdownMatch2[1]?.trim() || undefined,
      option: dropdownMatch2[2].trim(),
    };
  }

  // Radio button selection in 3rd-party app
  const radioMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:choose|select|pick|click)\s+(?:the\s+)?["']?(.+?)["']?\s+radio(?:\s+button)?$/i,
  );
  if (radioMatch) {
    return { type: 'ui_click_button', label: radioMatch[1].trim(), kind: 'radio' };
  }

  // Toggle switch / Checkbox in 3rd-party app
  const toggleExplicitMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(turn\s+on|turn\s+off|switch\s+on|switch\s+off|toggle|check|uncheck|enable|disable)\s+(?:the\s+)?["']?(.+?)["']?\s*(?:toggle(?:\s+button)?|switch|checkbox|check\s*box)$/i,
  );
  if (toggleExplicitMatch) {
    const verb = toggleExplicitMatch[1].toLowerCase();
    const state = /\b(on|enable)\b|^check$/.test(verb)
      ? 'on'
      : /\b(off|disable)\b|^uncheck$/.test(verb)
        ? 'off'
        : 'toggle';
    return { type: 'ui_click_button', label: toggleExplicitMatch[2].trim(), kind: 'toggle', state };
  }
  const toggleVerbMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:toggle|check|uncheck)\s+(?:the\s+)?["']?(.+?)["']?$/i,
  );
  if (toggleVerbMatch) {
    const verb = raw.trim().toLowerCase();
    const state = /\buncheck\b/.test(verb) ? 'off' : /\bcheck\b/.test(verb) ? 'on' : 'toggle';
    return { type: 'ui_click_button', label: toggleVerbMatch[1].trim(), kind: 'toggle', state };
  }

  // Click UI button in 3rd-party app (skipping hotkey names checked below)
  const clickBtnMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:click|press|tap|hit)\s+(?:the\s+)?["']?(.+?)["']?\s+(?:button|tab|link|option|menu)$/i,
  );
  if (clickBtnMatch) {
    return { type: 'ui_click_button', label: clickBtnMatch[1].trim(), kind: 'button' };
  }
  const clickPlainMatch = raw.match(
    /^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?click\s+(?:on\s+)?(?:the\s+)?["']?(.+?)["']?$/i,
  );
  if (clickPlainMatch) {
    return { type: 'ui_click_button', label: clickPlainMatch[1].trim(), kind: 'button' };
  }

  // Type text
  const typeMatch = raw.match(/^(?:(?:hey|hi|ok|okay)?[,\s]*(?:minnie|mini|minny|jarvis)[,:\s]*)?(?:type|write|dictate)\s+["']?(.+?)["']?$/i);
  if (typeMatch) {
    return { type: 'type_text', text: typeMatch[1].trim() };
  }

  // Calls: "call 9876543210", "make a call to Mom on whatsapp", "cut the call", "end call", "hang up"
  if (/^(?:cut|end|hang\s*up|disconnect|drop)\s*(?:the\s+)?(?:active\s+)?(?:call|phone)?$/.test(text)) {
    return { type: 'end_call' };
  }
  const callMatch = text.match(/^(?:make\s+a\s+)?(?:voice\s+|video\s+)?(?:call|dial|phone|ring)(?:\s+to)?\s+(.+?)(?:\s+on\s+(whatsapp|teams|phone))?$/);
  if (callMatch) {
    return {
      type: 'make_call',
      target: callMatch[1].trim(),
      platform: (callMatch[2] as 'whatsapp' | 'teams' | 'phone' | undefined) ?? 'phone',
    };
  }

  // Send Email: "send email to a@b.com about meeting", "draft an email ..."
  const emailMatch = text.match(
    /^(?:send|write|compose|draft)\s+(?:an?\s+)?email(?:\s+to\s+([^\s]+@[^\s]+|[a-z0-9._-]+))?(?:\s+(?:about|regarding|subject|saying)\s+(.+))?$/,
  );
  if (emailMatch) {
    return {
      type: 'send_email',
      to: emailMatch[1]?.includes('@') ? emailMatch[1] : undefined,
      subject: emailMatch[2]?.trim() || (!emailMatch[1]?.includes('@') ? emailMatch[1] : undefined),
    };
  }

  // Proofread / Correct paragraph + suggestions
  if (
    /^(?:correct|fix|proofread|improve|check|rewrite)\s+(?:this|the|my)?\s*(?:paragraph|text|writing|typing|grammar|spelling|sentence|selection)(?:\s+and\s+(?:paste|replace))?$/.test(
      text,
    ) ||
    /^(?:suggest|give)\s+(?:corrections|improvements)\s+(?:for|on)\s+(?:this|the|my)?\s*(?:paragraph|text|writing|typing|grammar)$/.test(
      text,
    )
  ) {
    return { type: 'proofread', replace: /paste|replace|fix/.test(text) };
  }
  const proofInline = text.match(/^(?:correct|fix grammar|proofread|improve)\s*[:\-]?\s+(.+)$/);
  if (proofInline && proofInline[1].split(/\s+/).length >= 3) {
    return { type: 'proofread', text: proofInline[1].trim(), replace: false };
  }

  // Code by voice (following comment or spoken instruction)
  if (
    /\b(?:follow(?:ing)? my comment|from my comment|implement (?:this |my )?comment|code this comment|write code from comment)\b/.test(
      text,
    )
  ) {
    return { type: 'generate_code', fromComment: true };
  }
  const codeMatch = text.match(
    /^(?:write|generate|create|do)\s+(?:a\s+|some\s+)?(?:([a-z+#]+)\s+)?code\s+(?:for|to|that)\s+(.+)$/,
  );
  if (codeMatch) {
    const lang = codeMatch[1] ? `${codeMatch[1]} ` : '';
    return { type: 'generate_code', prompt: `${lang}${codeMatch[2].trim()}`, fromComment: false };
  }

  // Draw by voice
  const drawMatch = text.match(/^(?:draw|sketch|paint)\s+(?:a\s+|an\s+|me\s+a\s+)?(.+)$/);
  if (drawMatch) {
    return { type: 'draw', prompt: drawMatch[1].trim() };
  }
  if (/^(?:open sketchpad|open drawing|open canvas)$/.test(text)) {
    return { type: 'draw', prompt: 'glowing arc reactor' };
  }

  // Active window / open windows / clipboard
  if (/^(?:close this|close this window|close active window|close current window|close it)$/.test(text)) {
    return { type: 'active_window', mode: 'close' };
  }
  if (/^(?:minimize this|minimize this window|minimize active window|minimize it)$/.test(text)) {
    return { type: 'active_window', mode: 'minimize' };
  }
  if (/^(?:maximize this|maximize this window|maximize active window|maximize it)$/.test(text)) {
    return { type: 'active_window', mode: 'maximize' };
  }
  if (/\b(?:what apps are open|what windows are open|list open windows|running apps)\b/.test(text)) {
    return { type: 'list_open_windows' };
  }
  if (/\b(?:read clipboard|what is in my clipboard|what did i copy|read what i copied)\b/.test(text)) {
    return { type: 'read_clipboard' };
  }

  // Hotkeys & natural shortcuts
  const hotkeyAliases: Record<string, string> = {
    'copy that': 'copy',
    'paste that': 'paste',
    'cut that': 'cut',
    'undo that': 'undo',
    'redo that': 'redo',
    'save this': 'save',
    'save file': 'save',
    'refresh page': 'refresh',
    'reload page': 'refresh',
    'scroll down a bit': 'scroll down',
    'scroll up a bit': 'scroll up',
  };
  if (hotkeyAliases[text]) {
    return { type: 'hotkey', name: hotkeyAliases[text] };
  }
  const hotkeyNames = [
    'copy',
    'paste',
    'cut',
    'undo',
    'redo',
    'save',
    'find',
    'print',
    'select all',
    'new tab',
    'close tab',
    'reopen tab',
    'reopen closed tab',
    'next tab',
    'previous tab',
    'go back',
    'go forward',
    'zoom in',
    'zoom out',
    'reset zoom',
    'fullscreen',
    'refresh',
    'switch window',
    'alt tab',
    'enter',
    'escape',
    'backspace',
    'space',
    'scroll down',
    'scroll up',
    'page down',
    'page up',
    'top of page',
    'bottom of page',
  ];
  for (const hk of hotkeyNames) {
    if (text === hk || text === `press ${hk}`) {
      return { type: 'hotkey', name: hk };
    }
  }

  // Open URL directly
  const urlMatch = text.match(/^(?:open|go to|visit|browse)\s+(https?:\/\/\S+|[a-z0-9-]+\.(?:com|org|net|io|dev|ai|in|co)(?:\/\S*)?)$/);
  if (urlMatch) {
    return { type: 'open_url', url: urlMatch[1] };
  }

  // Window management: close / focus / minimize / maximize
  const closeMatch = text.match(/^(?:close|quit|exit|kill|terminate|shut down)\s+(?:the\s+)?(.+?)(?:\s+app(?:lication)?|\s+window)?$/);
  if (closeMatch) {
    return { type: 'close_app', app: closeMatch[1].trim() };
  }
  const focusMatch = text.match(/^(?:focus|switch to|bring up|activate)\s+(?:the\s+)?(.+?)(?:\s+app(?:lication)?|\s+window)?$/);
  if (focusMatch) {
    return { type: 'focus_app', app: focusMatch[1].trim() };
  }
  const minMatch = text.match(/^(?:minimize)\s+(?:the\s+)?(.+?)(?:\s+app(?:lication)?|\s+window)?$/);
  if (minMatch) {
    return { type: 'minimize_app', app: minMatch[1].trim() };
  }
  const maxMatch = text.match(/^(?:maximize|fullscreen)\s+(?:the\s+)?(.+?)(?:\s+app(?:lication)?|\s+window)?$/);
  if (maxMatch) {
    return { type: 'maximize_app', app: maxMatch[1].trim() };
  }

  // Open any Windows application, drive, folder, or file
  const openMatch = text.match(/^(?:open|launch|start|run|boot)\s+(?:the\s+)?(.+?)(?:\s+app(?:lication)?)?$/);
  if (openMatch) {
    const target = openMatch[1].trim();
    const internalTabs = new Set(['dashboard', 'assistant', 'systems', 'devices', 'logs', 'settings', 'home', 'overview', 'history', 'preferences']);
    if (!internalTabs.has(target)) {
      return { type: 'open_app', app: target };
    }
  }

  return null;
}
