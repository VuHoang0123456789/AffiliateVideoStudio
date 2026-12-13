const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');
const { spawn } = require('node:child_process');

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1180,
    minHeight: 760,
    title: 'Affiliate Video Studio — AI + Remotion Code + Douyin Remix',
    backgroundColor: '#020617',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });

  mainWindow.webContents.setUserAgent(CHROME_UA);

  const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5175';
  mainWindow.loadURL(devUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Force target="_blank" product cards inside <webview> to navigate in the SAME webview
// instead of spawning an external popup window without Studio action buttons!
app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    contents.setUserAgent(CHROME_UA);
    contents.setWindowOpenHandler(({ url }) => {
      if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
        contents.loadURL(url);
      }
      return { action: 'deny' };
    });
  }
});

ipcMain.handle('studio:open-explorer', async (_event, targetPath) => {
  if (targetPath) {
    shell.showItemInFolder(targetPath);
  }
  return true;
});

ipcMain.handle('studio:open-vscode', async (_event, targetPath) => {
  if (targetPath) {
    spawn('code', [targetPath], { shell: true, detached: true });
  }
  return true;
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
