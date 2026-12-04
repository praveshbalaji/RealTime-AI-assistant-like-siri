const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  globalShortcut,
  ipcMain,
  screen,
  desktopCapturer,
  session,
  nativeImage,
  shell,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const RESOURCE_ROOT = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..');
const ROOT_DIR = RESOURCE_ROOT;
const USER_DATA_DIR = app.isPackaged ? app.getPath('userData') : __dirname;
const LOG_FILE = path.join(USER_DATA_DIR, 'desktop.log');
const PREFERRED_PORT = Number(process.env.JARVIS_PORT || 34567);

// Allow AudioContext and voice wake-word capture immediately on launch without requiring a mouse click
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling');

let overlayWindow = null;
let mainWindow = null;
let tray = null;
let serverProc = null;
let captureBridgeServer = null;
let captureBridgeUrl = '';
const captureBridgeToken = crypto.randomBytes(24).toString('hex');
let activeBaseUrl = `http://127.0.0.1:${PREFERRED_PORT}`;

function startScreenCaptureBridge() {
  if (captureBridgeServer) return Promise.resolve(captureBridgeUrl);
  return new Promise((resolve) => {
    captureBridgeServer = http.createServer(async (req, res) => {
      if (req.url !== '/capture-jpeg' || req.headers['x-minnie-token'] !== captureBridgeToken) {
        res.writeHead(403);
        res.end();
        return;
      }
      try {
        const primary = screen.getPrimaryDisplay();
        const scale = primary?.scaleFactor || 1;
        const w = Math.min(1440, Math.round((primary?.size?.width || 1280) * Math.min(scale, 1.25)));
        const h = Math.min(900, Math.round((primary?.size?.height || 720) * Math.min(scale, 1.25)));
        const sources = await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: w, height: h },
        });
        const src = sources[0];
        if (!src || src.thumbnail.isEmpty()) {
          res.writeHead(500);
          res.end();
          return;
        }
        const jpgBuf = src.thumbnail.toJPEG(74);
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
        res.end(jpgBuf);
      } catch {
        res.writeHead(500);
        res.end();
      }
    });
    captureBridgeServer.listen(0, '127.0.0.1', () => {
      const addr = captureBridgeServer.address();
      captureBridgeUrl = addr && typeof addr === 'object' ? `http://127.0.0.1:${addr.port}/capture-jpeg` : '';
      resolve(captureBridgeUrl);
    });
  });
}
let isQuitting = false;

function log(msg) {
  try {
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`);
  } catch {
    /* ignore */
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function createArcReactorTrayIcon() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // BGRA format for Electron nativeImage.createFromBitmap on Windows
      if (dist <= 3.1) {
        buf[idx] = 255;     // B
        buf[idx + 1] = 238; // G
        buf[idx + 2] = 100; // R
        buf[idx + 3] = 255; // A
      } else if (dist >= 4.7 && dist <= 7.2) {
        buf[idx] = 238;     // B
        buf[idx + 1] = 211; // G
        buf[idx + 2] = 34;  // R
        buf[idx + 3] = 255; // A
      } else if (dist <= 7.6) {
        buf[idx] = 35;      // B
        buf[idx + 1] = 20;  // G
        buf[idx + 2] = 10;  // R
        buf[idx + 3] = 230; // A
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function checkJarvisHealthy(port, timeoutMs = 250) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/api/health`, { timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        resolve(false);
        return;
      }
      const ct = String(res.headers['content-type'] || '');
      if (!ct.includes('application/json')) {
        res.resume();
        resolve(false);
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        if (body.length < 4096) body += chunk;
      });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          resolve(parsed.ok === true && parsed.app === 'jarvis');
        } catch {
          resolve(false);
        }
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function checkHostPortFree(host, port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, host);
  });
}

async function isPortOpen(port) {
  const v4 = await checkHostPortFree('127.0.0.1', port);
  if (!v4) return false;
  const v6 = await checkHostPortFree('::1', port).catch(() => true);
  return v6;
}

async function findFreePort(startPort) {
  for (let p = startPort; p < startPort + 20; p++) {
    if (await isPortOpen(p)) return p;
  }
  return startPort;
}

function findNodeBinary() {
  const candidates = [
    'C:\\Program Files\\nodejs\\node.exe',
    'C:\\Program Files (x86)\\nodejs\\node.exe',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return { exe: c, asElectronNode: false };
  }
  return { exe: process.execPath, asElectronNode: true };
}

function warmOllamaModel(model) {
  try {
    const payload = JSON.stringify({ model, prompt: '', keep_alive: '15m' });
    const req = http.request(
      'http://127.0.0.1:11434/api/generate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      },
      (res) => res.resume(),
    );
    req.on('error', () => { });
    req.write(payload);
    req.end();
  } catch {
    /* ignore */
  }
}

function ensureOllamaRunning() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const ollamaExe = path.join(localAppData, 'Programs', 'Ollama', 'ollama.exe');
  if (!fs.existsSync(ollamaExe)) return;
  const model = process.env.OLLAMA_MODEL || 'qwen2.5:3b';

  const req = http.get('http://127.0.0.1:11434/api/tags', { timeout: 400 }, (res) => {
    res.resume();
    warmOllamaModel(model);
  });
  req.on('error', () => {
    try {
      const p = spawn(ollamaExe, ['serve'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      p.unref();
      log('Started Ollama local AI daemon in background');
      setTimeout(() => warmOllamaModel(model), 1800);
    } catch {
      /* ignore */
    }
  });
  req.on('timeout', () => req.destroy());
}

async function ensureBackendRunning() {
  ensureOllamaRunning();
  const capUrl = await startScreenCaptureBridge().catch(() => '');
  // 1. Fast check on preferred port only (250ms) so startup is near-instant
  if (await checkJarvisHealthy(PREFERRED_PORT, 250)) {
    activeBaseUrl = `http://127.0.0.1:${PREFERRED_PORT}`;
    log(`Attached to running Minnie server at ${activeBaseUrl}`);
    return;
  }

  // 2. Otherwise start Next.js production standalone server (or dev fallback) immediately
  const port = await findFreePort(PREFERRED_PORT);
  activeBaseUrl = `http://127.0.0.1:${port}`;
  const packagedStandalone = path.join(ROOT_DIR, 'standalone', 'server.js');
  const devStandalone = path.join(ROOT_DIR, '.next', 'standalone', 'server.js');
  const standaloneServer = fs.existsSync(packagedStandalone) ? packagedStandalone : devStandalone;
  const nextBin = path.join(ROOT_DIR, 'node_modules', 'next', 'dist', 'bin', 'next');
  const useProd = fs.existsSync(standaloneServer);
  const nodeBin = findNodeBinary();

  let dbFilePath = path.join(ROOT_DIR, 'db', 'custom.db');
  if (app.isPackaged) {
    const userDbDir = path.join(app.getPath('userData'), 'db');
    fs.mkdirSync(userDbDir, { recursive: true });
    dbFilePath = path.join(userDbDir, 'custom.db');
    const seedDb = path.join(ROOT_DIR, 'db', 'custom.db');
    if (!fs.existsSync(dbFilePath) && fs.existsSync(seedDb)) {
      fs.copyFileSync(seedDb, dbFilePath);
    }
  }

  const dotEnvVars = {};
  try {
    const envFile = path.join(ROOT_DIR, '.env');
    if (fs.existsSync(envFile)) {
      for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*["']?([^"'\r\n#]+)["']?/);
        if (m) dotEnvVars[m[1]] = m[2].trim();
      }
    }
  } catch {
    /* ignore .env read errors */
  }

  const childEnv = {
    ...process.env,
    PORT: String(port),
    HOSTNAME: '127.0.0.1',
    DATABASE_URL: `file:${dbFilePath.replace(/\\/g, '/')}`,
    MINNIE_CAPTURE_URL: capUrl || captureBridgeUrl,
    MINNIE_CAPTURE_TOKEN: captureBridgeToken,
    OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL || dotEnvVars.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
    OLLAMA_MODEL: process.env.OLLAMA_MODEL || dotEnvVars.OLLAMA_MODEL || 'qwen2.5:3b',
    ...(process.env.GEMINI_API_KEY || dotEnvVars.GEMINI_API_KEY
      ? { GEMINI_API_KEY: process.env.GEMINI_API_KEY || dotEnvVars.GEMINI_API_KEY }
      : {}),
    ...(process.env.GEMINI_MODEL || dotEnvVars.GEMINI_MODEL
      ? { GEMINI_MODEL: process.env.GEMINI_MODEL || dotEnvVars.GEMINI_MODEL }
      : {}),
  };
  if (useProd) {
    childEnv.NODE_ENV = 'production';
  }
  if (nodeBin.asElectronNode) {
    childEnv.ELECTRON_RUN_AS_NODE = '1';
  } else {
    delete childEnv.ELECTRON_RUN_AS_NODE;
  }

  log(`Starting Next.js ${useProd ? 'production' : 'dev'} backend on port ${port} via ${nodeBin.exe}`);
  fs.mkdirSync(USER_DATA_DIR, { recursive: true });
  const serverLog = fs.openSync(path.join(USER_DATA_DIR, 'server.log'), 'a');
  const args = useProd ? [standaloneServer] : [nextBin, 'dev', '-p', String(port)];
  serverProc = spawn(nodeBin.exe, args, {
    cwd: app.isPackaged ? path.dirname(standaloneServer) : ROOT_DIR,
    env: childEnv,
    stdio: ['ignore', serverLog, serverLog],
    windowsHide: true,
  });

  // Poll every 100ms (up to 30s) for sub-second startup
  for (let i = 0; i < 300; i++) {
    if (await checkJarvisHealthy(port, 250)) {
      log(`Next.js backend ready at ${activeBaseUrl}`);
      // Pre-warm Whisper STT model in background so "Hey Minnie" is ready immediately
      http.get(`http://127.0.0.1:${port}/api/jarvis/stt`).on('error', () => { });
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  log('Timed out waiting for Next.js backend to become healthy');
}

const BOOT_SPLASH_HTML = `<!doctype html>
<html>
<head><meta charset="utf-8"><style>
  html,body{margin:0;padding:0;background:transparent;overflow:hidden}
  .wrap{position:fixed;right:12px;bottom:12px;display:flex;align-items:center}
  .orb{width:96px;height:96px;border-radius:999px;border:1.5px solid rgba(34,211,238,.6);background:radial-gradient(circle,rgba(34,211,238,.48) 0%,rgba(8,51,68,.75) 65%,rgba(2,6,23,.88) 100%);box-shadow:0 0 26px rgba(34,211,238,.4);animation:pulse 1.2s ease-in-out infinite}
  @keyframes pulse{0%,100%{transform:scale(1);opacity:.88}50%{transform:scale(1.06);opacity:1}}
</style></head>
<body><div class="wrap"><div class="orb"></div></div></body>
</html>`;

function createOverlayWindow(loadUrlNow = false) {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.show();
    if (loadUrlNow && !overlayWindow.webContents.getURL().startsWith(activeBaseUrl)) {
      overlayWindow.loadURL(`${activeBaseUrl}/overlay`);
    }
    return;
  }

  const { workArea } = screen.getPrimaryDisplay();
  const width = 440;
  const height = 500;
  const x = workArea.x + workArea.width - width - 12;
  const y = workArea.y + workArea.height - height - 12;

  overlayWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (loadUrlNow) {
    overlayWindow.loadURL(`${activeBaseUrl}/overlay`);
  } else {
    overlayWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(BOOT_SPLASH_HTML)}`);
  }

  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });
}

function createMainWindow(subPath = '') {
  const targetUrl = subPath ? `${activeBaseUrl}${subPath}` : activeBaseUrl;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (subPath) mainWindow.loadURL(targetUrl);
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'Minnie // Windows AI Assistant',
    backgroundColor: '#060b14',
    autoHideMenuBar: true,
    icon: createArcReactorTrayIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.loadURL(targetUrl);
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  if (tray) return;
  tray = new Tray(createArcReactorTrayIcon());
  tray.setToolTip('Minnie Windows Assistant (Ctrl+Shift+J)');

  const menu = Menu.buildFromTemplate([
    {
      label: 'Ask Minnie (Ctrl+Shift+J)',
      click: () => {
        createOverlayWindow(true);
        overlayWindow?.focus();
        overlayWindow?.webContents.send('jarvis:activate-voice');
      },
    },
    {
      label: 'Show / Hide Floating Bot',
      click: () => {
        if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) {
          overlayWindow.hide();
        } else {
          createOverlayWindow(true);
        }
      },
    },
    {
      label: 'Open Antigravity Scratchpad',
      click: () => createMainWindow('/scratchpad'),
    },
    {
      label: 'Open Full Command Center',
      click: () => createMainWindow(),
    },
    { type: 'separator' },
    {
      label: 'Quit Minnie',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('click', () => {
    createOverlayWindow(true);
    overlayWindow?.focus();
    overlayWindow?.webContents.send('jarvis:activate-voice');
  });
  tray.on('double-click', () => createMainWindow());
}

function registerHotkeys() {
  const trigger = () => {
    createOverlayWindow(true);
    overlayWindow?.focus();
    overlayWindow?.webContents.send('jarvis:activate-voice');
  };
  globalShortcut.register('CommandOrControl+Shift+J', trigger);
  globalShortcut.register('Alt+J', trigger);
}

app.on('second-instance', () => {
  createOverlayWindow(true);
  overlayWindow?.show();
  overlayWindow?.focus();
  overlayWindow?.webContents.send('jarvis:activate-voice');
});

app.whenReady().then(async () => {
  log('Electron ready');
  session.defaultSession.setPermissionCheckHandler(() => true);
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(true);
  });

  ipcMain.on('jarvis:ignore-mouse', (event, ignore, forward) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) {
      win.setIgnoreMouseEvents(Boolean(ignore), { forward: Boolean(forward) });
    }
  });

  ipcMain.on('jarvis:open-main', (_event, subPath) => {
    createMainWindow(typeof subPath === 'string' ? subPath : '');
  });

  ipcMain.on('jarvis:hide-overlay', () => {
    overlayWindow?.hide();
  });

  ipcMain.on('jarvis:show-overlay', () => {
    createOverlayWindow(true);
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setAlwaysOnTop(true, 'screen-saver');
      overlayWindow.showInactive();
    }
  });

  ipcMain.on('jarvis:quit-app', () => {
    isQuitting = true;
    app.quit();
  });

  ipcMain.on('jarvis:move-overlay', (_event, dx, dy) => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    const b = overlayWindow.getBounds();
    overlayWindow.setBounds({
      x: Math.round(b.x + dx),
      y: Math.round(b.y + dy),
      width: 440,
      height: 500,
    });
  });

  // Show the short Siri-like floating bot on screen immediately
  createTray();
  createOverlayWindow(false);

  await ensureBackendRunning();

  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.loadURL(`${activeBaseUrl}/overlay`);
  }
  registerHotkeys();
});

app.on('window-all-closed', (e) => {
  if (!isQuitting) e.preventDefault();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (serverProc && !serverProc.killed) {
    try {
      serverProc.kill();
    } catch {
      /* ignore */
    }
  }
});
