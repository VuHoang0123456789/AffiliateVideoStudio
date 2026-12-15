const { app, BrowserWindow, ipcMain, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const WEBVIEW_PARTITION = 'persist:marketplace_session';
const BACKEND_BASE = 'http://127.0.0.1:8765';

let mainWindow = null;

// Ring buffer of recent real MP4 media URLs seen by Chromium network stack in the Douyin session
const recentSniffedVideoUrls = [];

function rememberVideoUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return;
  if (!/^https?:\/\//i.test(rawUrl)) return;
  // Skip audio-only DASH streams, HLS playlists, or small image sprites
  if (/media-audio|mime_type=audio|\.m3u8(\?|$)|\.jpg|\.webp|\.png/i.test(rawUrl)) return;
  const idx = recentSniffedVideoUrls.indexOf(rawUrl);
  if (idx !== -1) recentSniffedVideoUrls.splice(idx, 1);
  recentSniffedVideoUrls.unshift(rawUrl);
  if (recentSniffedVideoUrls.length > 35) recentSniffedVideoUrls.length = 35;
}

function setupMarketplaceSession() {
  const ses = session.fromPartition(WEBVIEW_PARTITION);
  const preloadPath = path.join(__dirname, 'webview-preload.cjs');

  if (typeof ses.registerPreloadScript === 'function') {
    try {
      ses.registerPreloadScript({
        type: 'frame',
        filePath: preloadPath,
      });
    } catch {
      // Fallback below if signature differs
    }
  } else if (typeof ses.setPreloads === 'function') {
    ses.setPreloads([preloadPath]);
  }

  // Passively sniff actual video/mp4 CDN URLs requested by Douyin's xgplayer
  ses.webRequest.onHeadersReceived((details, callback) => {
    try {
      const url = details.url || '';
      const headers = details.responseHeaders || {};
      const ctKey = Object.keys(headers).find((k) => k.toLowerCase() === 'content-type');
      const ct = ctKey ? String(headers[ctKey][0] || '').toLowerCase() : '';
      const isDouyinCdn = /douyinvod\.com|zjcdn\.com|bytevcloudcdn\.com|amemv\.com|douyin\.com\/aweme\/v1\/play/i.test(url);

      if (isDouyinCdn && (ct.startsWith('video/') || ct.includes('octet-stream') || /\/video\/tos\//i.test(url))) {
        rememberVideoUrl(url);
      }
    } catch {
      // never block response
    }
    callback({ cancel: false });
  });
}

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

// Force target="_blank" links inside <webview> to navigate in the SAME webview
// and ensure Douyin XHR hook is injected on dom-ready as well.
app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    contents.setUserAgent(CHROME_UA);
    contents.setWindowOpenHandler(({ url }) => {
      if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
        contents.loadURL(url);
      }
      return { action: 'deny' };
    });

    contents.on('dom-ready', () => {
      const currentUrl = contents.getURL() || '';
      if (/douyin\.com/i.test(currentUrl)) {
        try {
          const preloadSrc = fs.readFileSync(path.join(__dirname, 'webview-preload.cjs'), 'utf-8');
          const match = preloadSrc.match(/const INJECTED_HOOK = `([\s\S]*?)`;/);
          if (match && match[1]) {
            contents.executeJavaScript(match[1]).catch(() => {});
          }
        } catch {
          // ignore
        }
      }
    });
  }
});

function isValidMp4Buffer(buf) {
  if (!buf || buf.byteLength < 25000) return false;
  // ISO Base Media / MP4 box header at bytes 4..8 is typically 'ftyp', 'moov', 'styp', 'free', or 'mdat'
  const tag = Buffer.from(buf.slice(4, 8)).toString('ascii');
  return ['ftyp', 'moov', 'styp', 'free', 'mdat', 'wide'].includes(tag);
}

function normalizeCandidateUrl(u) {
  if (!u || typeof u !== 'string') return '';
  let s = u.replace(/\\u0026/g, '&').replace(/&amp;/g, '&').trim();
  if (s.startsWith('//')) s = 'https:' + s;
  return /^https?:\/\//i.test(s) ? s : '';
}

async function fetchMp4ViaSession(ses, rawUrl) {
  const url = normalizeCandidateUrl(rawUrl);
  if (!url) throw new Error('URL rỗng');

  // If a sniffed MSE URL contains range/bytestart query params, also try clean full-file variant first
  const variants = [];
  if (/[?&](?:range|bytestart|byteend)=/i.test(url)) {
    const stripped = url
      .replace(/([?&])(range|bytestart|byteend)=[^&]*(&|$)/gi, '$1')
      .replace(/[?&]+$/, '')
      .replace(/\?&/, '?');
    variants.push(stripped);
  }
  variants.push(url);

  let lastErr = null;
  for (const target of variants) {
    try {
      const res = await ses.fetch(target, {
        headers: {
          Referer: 'https://www.douyin.com/',
          Origin: 'https://www.douyin.com',
          'User-Agent': CHROME_UA,
          Accept: '*/*',
        },
      });
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}`);
        continue;
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html') || ct.includes('application/json')) {
        lastErr = new Error(`Phản hồi không phải video (${ct})`);
        continue;
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      if (!isValidMp4Buffer(buf)) {
        lastErr = new Error(`Dữ liệu tải về không phải MP4 hoàn chỉnh (${buf.byteLength} bytes)`);
        continue;
      }
      return buf;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Không tải được luồng video');
}

ipcMain.handle('studio:fetch-video', async (_event, url) => {
  const ses = session.fromPartition(WEBVIEW_PARTITION);
  return await fetchMp4ViaSession(ses, url);
});

/**
 * Download Douyin video stream directly inside Electron Main Process using the webview's
 * authenticated/cookie session and upload straight to the local FastAPI backend.
 */
ipcMain.handle('studio:save-douyin-stream', async (_event, payload) => {
  const ses = session.fromPartition(WEBVIEW_PARTITION);
  const domUrls = Array.isArray(payload?.urls) ? payload.urls : [];
  const title = String(payload?.title || 'Video Douyin').slice(0, 100);
  const pageUrl = String(payload?.pageUrl || '');

  // Combine DOM/React-Fiber/XHR extracted URLs first, followed by network-sniffed video/mp4 URLs
  const nonRangeSniffed = recentSniffedVideoUrls.filter(
    (u) => !/[?&](?:range|bytestart)=/i.test(u)
  );
  const rangeSniffed = recentSniffedVideoUrls.filter((u) =>
    /[?&](?:range|bytestart)=/i.test(u)
  );

  const candidates = [];
  for (const u of [...domUrls, ...nonRangeSniffed, ...rangeSniffed]) {
    const norm = normalizeCandidateUrl(u);
    if (norm && !candidates.includes(norm)) candidates.push(norm);
  }

  const errors = [];
  for (const candidate of candidates.slice(0, 14)) {
    try {
      const mp4Bytes = await fetchMp4ViaSession(ses, candidate);
      const safeName =
        title.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim() ||
        'douyin_video';

      const form = new FormData();
      const blob = new Blob([mp4Bytes], { type: 'video/mp4' });
      form.append('file', blob, `${safeName}.mp4`);
      if (pageUrl) form.append('source_url', pageUrl);

      const upRes = await fetch(`${BACKEND_BASE}/api/douyin/upload`, {
        method: 'POST',
        body: form,
      });
      if (!upRes.ok) {
        const errTxt = await upRes.text();
        throw new Error(`Upload backend lỗi ${upRes.status}: ${errTxt}`);
      }
      return await upRes.json();
    } catch (err) {
      errors.push(err?.message || String(err));
    }
  }

  throw new Error(
    candidates.length === 0
      ? 'Chưa bắt được luồng MP4 nào từ trang Douyin. Hãy bấm Play cho video chạy 1-2 giây rồi bấm Tải lại.'
      : `Đã thử ${Math.min(candidates.length, 14)} luồng CDN nhưng bị từ chối (${errors.slice(0, 3).join('; ')})`
  );
});

ipcMain.handle('studio:get-douyin-cookies', async () => {
  const ses = session.fromPartition(WEBVIEW_PARTITION);
  const cookies = await ses.cookies.get({ domain: 'douyin.com' });
  const lines = ['# Netscape HTTP Cookie File'];
  for (const c of cookies) {
    const domain = c.domain || '.douyin.com';
    lines.push([
      domain,
      domain.startsWith('.') ? 'TRUE' : 'FALSE',
      c.path || '/',
      c.secure ? 'TRUE' : 'FALSE',
      Math.floor(c.expirationDate || 0),
      c.name,
      c.value,
    ].join('\t'));
  }
  return lines.join('\n') + '\n';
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
  setupMarketplaceSession();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
