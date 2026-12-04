export interface JarvisDesktopBridge {
  isElectron: boolean;
  setIgnoreMouseEvents: (ignore: boolean, forward?: boolean) => void;
  openMainWindow: (subPath?: string) => void;
  hideOverlay: () => void;
  showOverlay?: () => void;
  quitApp: () => void;
  moveOverlayBy: (dx: number, dy: number) => void;
  onActivateVoice: (cb: () => void) => () => void;
}

declare global {
  interface Window {
    jarvisDesktop?: JarvisDesktopBridge;
  }
}
