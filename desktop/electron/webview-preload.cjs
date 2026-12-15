const { webFrame } = require('electron');

// Inject early XHR & fetch observer into Douyin's main world BEFORE xgplayer loads
// so every /aweme/v1/web/* JSON response caches muxed watermark-free MP4 URLs by aweme_id.
const INJECTED_HOOK = `
(() => {
  if (window.__AFF_DOUYIN_HOOKED__) return;
  window.__AFF_DOUYIN_HOOKED__ = true;
  window.__AFF_DOUYIN_MAP__ = window.__AFF_DOUYIN_MAP__ || {};
  window.__AFF_DOUYIN_LIST__ = window.__AFF_DOUYIN_LIST__ || [];

  const cleanUrl = (u) => {
    if (!u || typeof u !== 'string') return '';
    let s = u.replace(/\\\\u0026/g, '&').replace(/&amp;/g, '&').trim();
    if (s.startsWith('//')) s = 'https:' + s;
    if (s.startsWith('http://')) s = 'https://' + s.slice(7);
    return s.startsWith('https://') ? s : '';
  };

  const extractUrlsFromVideoObj = (vidObj) => {
    if (!vidObj || typeof vidObj !== 'object') return [];
    const h264 = [];
    const other = [];

    const pushList = (arr, target) => {
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        const raw = typeof item === 'string' ? item : (item?.src || item?.url || '');
        const u = cleanUrl(raw);
        if (u && !/\\.m3u8(\\?|$)/i.test(u)) {
          const noWm = u.replace('/playwm/', '/play/');
          if (!target.includes(noWm)) target.push(noWm);
        }
      }
    };

    // Prefer H.264 (is_h265 === 0 / is_bytevc1 === 0) from bit_rate / bitRateList
    const brList = vidObj.bit_rate || vidObj.bitRateList;
    if (Array.isArray(brList)) {
      for (const br of brList) {
        const isHevc = Number(br?.is_h265 || br?.is_bytevc1 || br?.isH265 || 0) === 1;
        const pa = br?.play_addr || br?.playAddr;
        const list = Array.isArray(pa) ? pa : (pa?.url_list || pa?.urlList || []);
        pushList(list, isHevc ? other : h264);
      }
    }

    // Standard muxed play_addr / playAddr
    const paMain = vidObj.play_addr_h264 || vidObj.play_addr || vidObj.playAddr;
    if (Array.isArray(paMain)) {
      pushList(paMain, h264);
    } else if (paMain && typeof paMain === 'object') {
      pushList(paMain.url_list || paMain.urlList || [], h264);
    }

    const dl = vidObj.download_addr || vidObj.downloadAddr;
    if (dl && typeof dl === 'object') {
      pushList(dl.url_list || dl.urlList || [], other);
    }

    return [...h264, ...other.filter((x) => !h264.includes(x))];
  };

  const scanAwemeTree = (node, depth = 0, seen = new WeakSet()) => {
    if (!node || typeof node !== 'object' || depth > 8) return;
    if (seen.has(node)) return;
    seen.add(node);

    if (Array.isArray(node)) {
      for (let i = 0; i < Math.min(node.length, 60); i++) {
        scanAwemeTree(node[i], depth + 1, seen);
      }
      return;
    }

    const id = String(node.aweme_id || node.awemeId || '');
    const vidObj = node.video || (node.play_addr || node.playAddr ? node : null);
    if (/^\\d{8,}$/.test(id) && vidObj) {
      const urls = extractUrlsFromVideoObj(vidObj);
      if (urls.length > 0) {
        const desc = String(node.desc || node.title || '').trim();
        const entry = { id, desc, urls, ts: Date.now() };
        window.__AFF_DOUYIN_MAP__[id] = entry;
        window.__AFF_DOUYIN_LIST__.unshift(entry);
        if (window.__AFF_DOUYIN_LIST__.length > 80) window.__AFF_DOUYIN_LIST__.length = 80;
      }
    }

    for (const k of Object.keys(node)) {
      if (k === 'lynx_raw_data' || k === 'raw_ad_data') continue;
      const val = node[k];
      if (val && typeof val === 'object') {
        scanAwemeTree(val, depth + 1, seen);
      }
    }
  };

  window.__AFF_SCAN_AWEME__ = scanAwemeTree;
  window.__AFF_EXTRACT_VIDEO_URLS__ = extractUrlsFromVideoObj;

  // Hook fetch
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function (...args) {
      const res = await origFetch.apply(this, args);
      try {
        const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
        if (/aweme\\/v\\d|search|feed|detail|post|mix/i.test(reqUrl)) {
          res.clone().json().then((data) => scanAwemeTree(data)).catch(() => {});
        }
      } catch {}
      return res;
    };
  }

  // Hook XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__aff_url = String(url || '');
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (this.__aff_url && /aweme\\/v\\d|search|feed|detail|post|mix/i.test(this.__aff_url)) {
      this.addEventListener('load', function () {
        try {
          if (!this.responseType || this.responseType === 'text') {
            if (this.responseText && this.responseText[0] === '{') {
              scanAwemeTree(JSON.parse(this.responseText));
            }
          } else if (this.responseType === 'json' && this.response) {
            scanAwemeTree(this.response);
          }
        } catch {}
      });
    }
    return origSend.apply(this, args);
  };
})();
`;

try {
  if (typeof location !== 'undefined' && /douyin\.com/i.test(location.hostname)) {
    webFrame.executeJavaScript(INJECTED_HOOK).catch(() => {});
  }
} catch {
  // ignore outside browser frame
}
