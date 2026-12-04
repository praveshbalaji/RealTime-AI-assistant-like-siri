const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jarvisDesktop', {
  isElectron: true,
  setIgnoreMouseEvents: (ignore, forward = true) => {
    ipcRenderer.send('jarvis:ignore-mouse', Boolean(ignore), Boolean(forward));
  },
  openMainWindow: (subPath) => {
    ipcRenderer.send('jarvis:open-main', subPath || '');
  },
  hideOverlay: () => {
    ipcRenderer.send('jarvis:hide-overlay');
  },
  showOverlay: () => {
    ipcRenderer.send('jarvis:show-overlay');
  },
  quitApp: () => {
    ipcRenderer.send('jarvis:quit-app');
  },
  moveOverlayBy: (dx, dy) => {
    ipcRenderer.send('jarvis:move-overlay', dx, dy);
  },
  onActivateVoice: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('jarvis:activate-voice', listener);
    return () => ipcRenderer.removeListener('jarvis:activate-voice', listener);
  },
});
