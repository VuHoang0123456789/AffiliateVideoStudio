import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Code2,
  Download,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { DouyinItem, ProjectData, studioApi } from '../api/client';
import { ProductInfo } from '../remotion/types';

interface DiscoveryScreenProps {
  onProjectCreated: (project: ProjectData, targetTab: 'ai' | 'code') => void;
  onDouyinCaptured: (item: DouyinItem) => void;
  pendingDouyinUrl?: string | null;
  onClearPendingDouyinUrl?: () => void;
}

type PlatformKey = 'tiktok' | 'shopee' | 'tiki' | 'douyin';
type AccountMode = 'no_account' | 'with_account';
type NoAccountView = 'browser' | 'catalog';
type TikTokPortal = 'affiliate_center' | 'google_product' | 'tiktok_video';

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CREATOR_URL_STORAGE_KEY = 'tiktokShopStartUrl';
const DEFAULT_CREATOR_URL = 'https://shop.tiktok.com/vn/c';

function getCreatorAffiliateUrl(): string {
  try {
    return localStorage.getItem(CREATOR_URL_STORAGE_KEY) || DEFAULT_CREATOR_URL;
  } catch {
    return DEFAULT_CREATOR_URL;
  }
}

function buildPlatformSearchUrl(
  platform: PlatformKey,
  kw: string,
  tiktokPortal: TikTokPortal = 'affiliate_center'
): string {
  const trimmed = kw.trim();
  const encoded = encodeURIComponent(trimmed);

  if (platform === 'shopee') {
    return encoded
      ? `https://shopee.vn/search?keyword=${encoded}`
      : 'https://shopee.vn/';
  }
  if (platform === 'tiki') {
    return encoded
      ? `https://tiki.vn/search?q=${encoded}`
      : 'https://tiki.vn/';
  }
  if (platform === 'douyin') {
    return encoded
      ? `https://www.douyin.com/search/${encoded}`
      : 'https://www.douyin.com/';
  }

  // TikTok Shop on PC Vietnam:
  // Note: tiktok.com/search on PC VN only shows user videos, NOT TikTok Shop product cards!
  // affiliate.tiktok.com is the SELLER-side affiliate portal, so creators get bounced to Seller login.
  // Open the public TikTok Shop VN storefront by default (or the page the user saved).
  if (tiktokPortal === 'affiliate_center') {
    return getCreatorAffiliateUrl();
  }
  if (tiktokPortal === 'google_product') {
    const q = encodeURIComponent(`${trimmed || 'áo khoác'} TikTok Shop giá`);
    return `https://www.google.com/search?tbm=shop&q=${q}`;
  }
  return encoded
    ? `https://www.tiktok.com/search?q=${encoded}`
    : 'https://www.tiktok.com/explore';
}

/**
 * Runs inside the Douyin <webview> main world to extract real muxed MP4 CDN URLs
 * even when xgplayer uses MSE (blob:https://www.douyin.com/...).
 */
function extractDouyinStreamInPage() {
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  const visibleArea = (el: Element) => {
    const r = el.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    return w * h;
  };

  const videos = Array.from(document.querySelectorAll('video'));
  const scored = videos
    .map((v) => ({
      v,
      area: visibleArea(v),
      playing: !v.paused && !v.ended && v.readyState >= 2,
    }))
    .filter((x) => x.area > 0)
    .sort((a, b) => Number(b.playing) - Number(a.playing) || b.area - a.area);

  const vid = scored[0]?.v || videos[0] || null;

  const cleanUrl = (raw: unknown): string => {
    if (!raw || typeof raw !== 'string') return '';
    let s = raw
      .replace(/\\u0026/g, '&')
      .replace(/\\u002F/gi, '/')
      .replace(/\\\//g, '/')
      .replace(/&amp;/g, '&')
      .trim();
    if (s.startsWith('//')) s = 'https:' + s;
    if (s.startsWith('http://')) s = 'https://' + s.slice(7);
    if (!/^https:\/\//i.test(s)) return '';
    if (/\.m3u8(\?|$)|media-audio|mime_type=audio|\.jpg|\.webp|\.png|\.svg/i.test(s)) {
      return '';
    }
    return s.replace('/playwm/', '/play/');
  };

  const h264Urls: string[] = [];
  const otherUrls: string[] = [];
  const addUrl = (raw: unknown, prefer = true) => {
    const u = cleanUrl(raw);
    if (!u) return;
    const bucket = prefer ? h264Urls : otherUrls;
    if (!h264Urls.includes(u) && !otherUrls.includes(u)) {
      bucket.push(u);
    }
  };

  const addUrlList = (list: unknown, prefer = true) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (typeof item === 'string') addUrl(item, prefer);
      else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        addUrl(obj.src || obj.url || obj.main_url, prefer);
      }
    }
  };

  const url = location.href;
  const idMatch =
    url.match(/[?&](?:modal_id|vid)=(\d{8,})/) ||
    url.match(/\/(?:video|note)\/(\d{8,})/);
  let videoId = idMatch ? idMatch[1] : '';
  let title = '';

  // Helper to extract playAddr / bitRateList from a video info object
  const harvestVideoObject = (vObj: Record<string, unknown>) => {
    const brList = vObj.bit_rate || vObj.bitRateList;
    if (Array.isArray(brList)) {
      for (const br of brList) {
        if (!br || typeof br !== 'object') continue;
        const b = br as Record<string, unknown>;
        const isHevc = Number(b.is_h265 || b.is_bytevc1 || b.isH265 || 0) === 1;
        const pa = b.play_addr || b.playAddr;
        if (Array.isArray(pa)) addUrlList(pa, !isHevc);
        else if (pa && typeof pa === 'object') {
          const pao = pa as Record<string, unknown>;
          addUrlList(pao.url_list || pao.urlList, !isHevc);
        }
      }
    }

    for (const key of ['play_addr_h264', 'play_addr', 'playAddr', 'playApi']) {
      const pa = vObj[key];
      if (typeof pa === 'string') addUrl(pa, true);
      else if (Array.isArray(pa)) addUrlList(pa, true);
      else if (pa && typeof pa === 'object') {
        const pao = pa as Record<string, unknown>;
        addUrlList(pao.url_list || pao.urlList || pao.src, true);
      }
    }

    const dl = vObj.download_addr || vObj.downloadAddr;
    if (dl && typeof dl === 'object') {
      const dlo = dl as Record<string, unknown>;
      addUrlList(dlo.url_list || dlo.urlList, false);
    }
  };

  // 1) Direct non-blob <video> / <source> attributes
  if (vid) {
    for (const s of [
      vid.currentSrc,
      vid.src,
      ...Array.from(vid.querySelectorAll('source')).map(
        (x) => x.getAttribute('src') || x.src
      ),
    ]) {
      if (s && !String(s).startsWith('blob:')) addUrl(s, true);
    }
  }

  // 2) Walk active <video> ancestor DOM nodes -> xgplayer instances & React Fiber props!
  const visitedObjs = new WeakSet<object>();
  const scanPropsTree = (obj: unknown, depth: number) => {
    if (!obj || typeof obj !== 'object' || depth > 7) return;
    if (visitedObjs.has(obj as object)) return;
    visitedObjs.add(obj as object);

    if (Array.isArray(obj)) {
      for (let i = 0; i < Math.min(obj.length, 25); i++) {
        scanPropsTree(obj[i], depth + 1);
      }
      return;
    }

    const rec = obj as Record<string, unknown>;
    // Skip DOM nodes & Window references
    if (rec.nodeType || rec.window === rec) return;

    const candId = String(rec.awemeId || rec.aweme_id || rec.vid || '');
    if (!videoId && /^\d{8,}$/.test(candId)) {
      videoId = candId;
    }
    if (!title && typeof rec.desc === 'string' && rec.desc.trim().length > 2) {
      title = rec.desc.trim();
    }

    if (rec.playAddr || rec.play_addr || rec.bitRateList || rec.bit_rate) {
      harvestVideoObject(rec);
    }
    if (rec.video && typeof rec.video === 'object') {
      harvestVideoObject(rec.video as Record<string, unknown>);
    }
    if (rec.url && (typeof rec.url === 'string' || Array.isArray(rec.url))) {
      if (typeof rec.url === 'string' && /douyinvod|aweme\/v1\/play|zjcdn/i.test(rec.url)) {
        addUrl(rec.url, true);
      } else if (Array.isArray(rec.url)) {
        addUrlList(rec.url, true);
      }
    }

    for (const k of Object.keys(rec)) {
      if (
        k.startsWith('_') ||
        k === 'children' ||
        k === 'return' ||
        k === 'sibling' ||
        k === 'stateNode' ||
        k === 'alternate'
      ) {
        continue;
      }
      const child = rec[k];
      if (child && typeof child === 'object') {
        scanPropsTree(child, depth + 1);
      }
    }
  };

  let domNode: HTMLElement | null = vid as HTMLElement | null;
  for (let lvl = 0; domNode && lvl < 18; lvl++) {
    if (!videoId) {
      const attrVid =
        domNode.getAttribute?.('data-e2e-vid') ||
        domNode.getAttribute?.('data-aweme-id') ||
        '';
      if (/^\d{8,}$/.test(attrVid)) videoId = attrVid;
    }

    const keys = Object.keys(domNode);
    for (const k of keys) {
      const anyNode = domNode as unknown as Record<string, unknown>;
      if (k === 'player' || k === '_player' || k === '__player') {
        const pl = anyNode[k] as Record<string, unknown> | undefined;
        if (pl?.config) scanPropsTree(pl.config, 0);
        if (pl?.src) addUrl(pl.src, true);
      } else if (k.startsWith('__reactProps$')) {
        scanPropsTree(anyNode[k], 0);
      } else if (k.startsWith('__reactFiber$')) {
        let fiber = anyNode[k] as Record<string, unknown> | undefined;
        for (let fStep = 0; fiber && fStep < 32; fStep++) {
          if (fiber.memoizedProps) scanPropsTree(fiber.memoizedProps, 0);
          fiber = fiber.return as Record<string, unknown> | undefined;
        }
      }
    }
    domNode = domNode.parentElement;
  }

  // 3) Check preload XHR/fetch cache (window.__AFF_DOUYIN_MAP__)
  const wAny = window as unknown as Record<string, any>;
  if (wAny.__AFF_DOUYIN_MAP__) {
    if (videoId && wAny.__AFF_DOUYIN_MAP__[videoId]) {
      const entry = wAny.__AFF_DOUYIN_MAP__[videoId];
      addUrlList(entry.urls, true);
      if (!title && entry.desc) title = entry.desc;
    } else if (!videoId && Array.isArray(wAny.__AFF_DOUYIN_LIST__) && wAny.__AFF_DOUYIN_LIST__[0]) {
      const latest = wAny.__AFF_DOUYIN_LIST__[0];
      addUrlList(latest.urls, false);
    }
  }

  // 4) Scan SSR RENDER_DATA / __pace_f scripts for signed CDN MP4 URLs
  if (h264Urls.length === 0) {
    const scripts = Array.from(document.querySelectorAll('script'));
    for (const sc of scripts) {
      let rawTxt = sc.textContent || '';
      if (!rawTxt || rawTxt.length < 80) continue;
      if (sc.id === 'RENDER_DATA' || rawTxt.includes('%22play_addr%22') || rawTxt.includes('%22playAddr%22')) {
        try {
          rawTxt = decodeURIComponent(rawTxt);
        } catch {
          // keep raw
        }
      }
      if (!/douyinvod|play_addr|playAddr|aweme\/v1\/play/i.test(rawTxt)) continue;
      if (videoId && rawTxt.includes(videoId)) {
        const idx = rawTxt.indexOf(videoId);
        const windowSlice = rawTxt.slice(Math.max(0, idx - 4000), idx + 25000);
        const unescaped = windowSlice
          .replace(/\\u0026/g, '&')
          .replace(/\\u002F/gi, '/')
          .replace(/\\\//g, '/');
        const matches =
          unescaped.match(
            /https?:\/\/[^"'\s\\<>]+(?:douyinvod\.com|zjcdn\.com|bytevcloudcdn\.com|amemv\.com|\/aweme\/v1\/play\/)[^"'\s\\<>]+/gi
          ) || [];
        for (const m of matches) addUrl(m, true);
      }
    }
  }

  // 5) Check performance resource entries loaded by the browser
  try {
    const perfEntries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    for (let i = perfEntries.length - 1; i >= 0; i--) {
      const pUrl = perfEntries[i].name || '';
      if (/douyinvod\.com|zjcdn\.com|bytevcloudcdn\.com|\/video\/tos\//i.test(pUrl)) {
        const hasRange = /[?&](?:range|bytestart)=/i.test(pUrl);
        addUrl(pUrl, !hasRange);
      }
    }
  } catch {
    // ignore
  }

  // Caption fallback from visible DOM
  if (!title) {
    let node: HTMLElement | null = vid as HTMLElement | null;
    for (let i = 0; node && i < 10 && !title; i++) {
      node = node.parentElement;
      const cap = node?.querySelector(
        '[data-e2e="video-desc"], [data-e2e="detail-video-info"] h1, h1'
      ) as HTMLElement | null;
      const t = cap?.innerText?.trim();
      if (t && t.length > 2) title = t;
    }
  }
  title = (title || document.title || 'Video Douyin').replace(/\s+/g, ' ').trim();

  return {
    sources: [...h264Urls, ...otherUrls],
    pageUrl: url,
    videoId,
    title,
    hasVideo: Boolean(vid) || h264Urls.length > 0 || otherUrls.length > 0,
  };
}

export const DiscoveryScreen: React.FC<DiscoveryScreenProps> = ({
  onProjectCreated,
  onDouyinCaptured,
  pendingDouyinUrl,
  onClearPendingDouyinUrl,
}) => {
  const isElectron = Boolean(window.electronAPI?.isElectron);
  const [platform, setPlatform] = useState<PlatformKey>('tiktok');
  const [tiktokPortal, setTiktokPortal] = useState<TikTokPortal>('affiliate_center');
  const [accountMode, setAccountMode] = useState<AccountMode>('no_account');
  const [noAccountView, setNoAccountView] = useState<NoAccountView>(
    isElectron ? 'browser' : 'catalog'
  );

  const [keyword, setKeyword] = useState('');
  const [browserUrl, setBrowserUrl] = useState(
    buildPlatformSearchUrl('tiktok', '', 'affiliate_center')
  );
  const [addressInput, setAddressInput] = useState(browserUrl);

  const [products, setProducts] = useState<ProductInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Draft modal before creating project so user can verify/clean images & title!
  const [draftProduct, setDraftProduct] = useState<ProductInfo | null>(null);
  const [draftTargetTab, setDraftTargetTab] = useState<'ai' | 'code'>('ai');
  const [newImgInput, setNewImgInput] = useState('');

  const webviewRef = useRef<any>(null);

  const loadProducts = async (plat: PlatformKey, kw: string, mode: AccountMode) => {
    if (plat === 'douyin') return;
    setLoading(true);
    setError(null);
    try {
      const apiPlat = plat === 'tiki' ? 'shopee' : plat;
      const items = await studioApi.searchProducts(apiPlat, kw, mode);
      setProducts(items);
    } catch (err: any) {
      setError(err?.message || 'Lỗi tải danh sách sản phẩm');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const nextUrl = buildPlatformSearchUrl(platform, keyword, tiktokPortal);
    setBrowserUrl(nextUrl);
    setAddressInput(nextUrl);
    if (
      platform !== 'douyin' &&
      (accountMode === 'with_account' || noAccountView === 'catalog')
    ) {
      loadProducts(platform, keyword, accountMode);
    }
  }, [platform, tiktokPortal, accountMode, noAccountView]);

  useEffect(() => {
    if (pendingDouyinUrl) {
      setPlatform('douyin');
      setBrowserUrl(pendingDouyinUrl);
      setAddressInput(pendingDouyinUrl);
      setTimeout(() => {
        webviewRef.current?.loadURL?.(pendingDouyinUrl);
      }, 150);
      onClearPendingDouyinUrl?.();
    }
  }, [pendingDouyinUrl]);

  // Listen to <webview> URL navigation changes so address bar always shows current page
  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv) return;
    const handleNav = (e: any) => {
      if (e?.url) setAddressInput(e.url);
    };
    wv.addEventListener?.('did-navigate', handleNav);
    wv.addEventListener?.('did-navigate-in-page', handleNav);
    return () => {
      wv.removeEventListener?.('did-navigate', handleNav);
      wv.removeEventListener?.('did-navigate-in-page', handleNav);
    };
  });

  const handleSearchSubmit = () => {
    if (
      platform === 'douyin' ||
      (accountMode === 'no_account' && noAccountView === 'browser')
    ) {
      const nextUrl = buildPlatformSearchUrl(platform, keyword, tiktokPortal);
      setBrowserUrl(nextUrl);
      setAddressInput(nextUrl);
      webviewRef.current?.loadURL?.(nextUrl);
    } else {
      loadProducts(platform, keyword, accountMode);
    }
  };

  const handleNavigateAddress = () => {
    let target = addressInput.trim();
    if (!target) return;
    if (!target.startsWith('http://') && !target.startsWith('https://')) {
      target = 'https://' + target;
    }
    setBrowserUrl(target);
    webviewRef.current?.loadURL?.(target);
  };

  const handleSelectProduct = async (prod: ProductInfo, targetTab: 'ai' | 'code') => {
    setCapturing(true);
    setError(null);
    try {
      const proj = await studioApi.createProject(prod);
      onProjectCreated(proj, targetTab);
    } catch (err: any) {
      setError(err?.message || 'Không thể khởi tạo project từ sản phẩm này');
    } finally {
      setCapturing(false);
    }
  };

  const openManualDraft = () => {
    setDraftTargetTab('ai');
    setDraftProduct({
      id: `manual_${Date.now()}`,
      platform: platform === 'douyin' ? 'tiktok' : platform,
      title: keyword || '',
      price: '',
      original_price: '',
      discount_badge: 'HOT',
      sold_count: '',
      commission_rate: '',
      affiliate_url: '',
      source_url: '',
      description: '',
      highlights: [],
      reviews: [],
      images: [],
    });
  };

  /**
   * Smart DOM extraction from the live embedded Electron <webview>.
   * Filters out user avatars/icons/stickers, upgrades thumbnails to HD,
   * and opens a quick review modal so user always gets clean product data!
   */
  const handleCaptureFromEmbeddedBrowser = async (
    targetTab: 'ai' | 'code' | 'douyin'
  ) => {
    const wv = webviewRef.current;
    if (!wv || typeof wv.executeJavaScript !== 'function') {
      setError('Trình duyệt nhúng chỉ hoạt động trong cửa sổ Electron Desktop.');
      return;
    }

    setCapturing(true);
    setError(null);
    try {
      if (targetTab === 'douyin' || platform === 'douyin') {
        const dyData = await wv.executeJavaScript(
          `(${extractDouyinStreamInPage.toString()})()`
        );

        if (!dyData?.hasVideo) {
          throw new Error(
            'Chưa thấy video nào đang hiển thị. Hãy mở/bấm phát một video Douyin rồi thử lại.'
          );
        }

        const title = (dyData.title || 'Video Douyin').slice(0, 100);
        const api = window.electronAPI;
        let item: DouyinItem | null = null;
        const errors: string[] = [];

        // 1) Preferred: Main Process session stream downloader (combines React Fiber/XHR muxed URLs + webRequest sniffer)
        if (api?.saveDouyinStream) {
          try {
            item = await api.saveDouyinStream({
              urls: dyData.sources || [],
              pageUrl: dyData.pageUrl || '',
              title,
              videoId: dyData.videoId || '',
            });
          } catch (e: any) {
            errors.push(e?.message || String(e));
          }
        } else if (api?.fetchVideo && Array.isArray(dyData.sources)) {
          // Legacy fallback if Electron main process wasn't restarted yet
          for (const src of dyData.sources as string[]) {
            try {
              const bytes = await api.fetchVideo(src);
              const safeName =
                title.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'douyin_video';
              const file = new File([new Uint8Array(bytes)], `${safeName}.mp4`, {
                type: 'video/mp4',
              });
              item = await studioApi.uploadDouyinFile(file, dyData.pageUrl);
              break;
            } catch (e: any) {
              errors.push(e?.message || String(e));
            }
          }
        }

        // 2) Secondary fallback: backend downloader with exported session cookies
        if (!item) {
          const pageUrl = dyData.videoId
            ? `https://www.douyin.com/video/${dyData.videoId}`
            : dyData.pageUrl;
          const cookies = (await api?.getDouyinCookies?.()) || '';
          try {
            item = await studioApi.downloadDouyin(pageUrl, title, cookies);
          } catch (e: any) {
            errors.push(e?.message || String(e));
            throw new Error(
              'Không bắt được luồng video đang phát. Hãy cho video chạy 1-2 giây (hoặc tắt rồi bật lại start_studio.ps1 để nạp bộ bắt luồng mới) rồi bấm lại! Chi tiết: ' +
                errors.join(' | ')
            );
          }
        }
        onDouyinCaptured(item);
      } else {
        const prodData = await wv.executeJavaScript(`
          (() => {
            const url = location.href;
            // Detect if user is accidentally still on tiktok.com video feed instead of a product page
            const isTikTokVideoPage = /tiktok\\.com\\/(search|@[^/]+\\/video)/i.test(url);

            const getMeta = (k) => document.querySelector('meta[property="' + k + '"], meta[name="' + k + '"]')?.content || '';

            // Product title selectors across Shopee, Tiki, TikTok Shop Affiliate, Lazada
            const titleSelectors = [
              '[data-sqe="name"]',
              'h1[data-view-id="pdp_details_title"]',
              '.pdp-mod-product-badge-title',
              '[class*="product-title"]',
              '[class*="ProductTitle"]',
              '[class*="pdp-title"]',
              'h1'
            ];
            let title = '';
            for (const sel of titleSelectors) {
              const el = document.querySelector(sel);
              const txt = el?.innerText?.trim();
              if (txt && txt.length > 4) {
                title = txt;
                break;
              }
            }
            title = title || getMeta('og:title') || document.title || 'Sản phẩm đã chọn';

            // Extract visible price
            let price = '';
            const priceEls = Array.from(document.querySelectorAll('[class*="price"], [class*="Price"], span, div')).slice(0, 800);
            for (const el of priceEls) {
              if (el.children.length > 1) continue;
              const t = (el.innerText || '').trim();
              if (t.length >= 4 && t.length <= 20 && /[0-9][0-9.,]{2,}\\s*(₫|đ|VND)/i.test(t)) {
                price = t;
                break;
              }
            }

            // Extract description / highlights
            let desc = getMeta('og:description') || getMeta('description') || '';
            const descEl = document.querySelector('[class*="product-detail"], [class*="description"], [data-view-id*="description"]');
            if (descEl && descEl.innerText) {
              const cleanDesc = descEl.innerText.replace(/\\s+/g, ' ').trim();
              if (cleanDesc.length > 30) desc = cleanDesc.slice(0, 700);
            }

            // Extract clean product photos (excluding avatars, live gifts, icons, logos)
            const badPattern = /avatar|avt-|tos-alisg-avt|webcast|logo|icon|badge|emoji|sprite|svg|1x1|play-store|app-store/i;
            const imgs = [];
            for (const img of Array.from(document.querySelectorAll('img'))) {
              let s = img.currentSrc || img.src || img.getAttribute('data-src') || '';
              if (!s.startsWith('http') || badPattern.test(s)) continue;
              const rect = img.getBoundingClientRect();
              const w = Math.max(img.naturalWidth || 0, rect.width || 0);
              const h = Math.max(img.naturalHeight || 0, rect.height || 0);
              if (w < 180 || h < 180) continue;

              // Upgrade Shopee _tn thumbnail to HD original
              s = s.replace(/_tn(?=\\.|$)/, '');
              if (!imgs.includes(s)) imgs.push(s);
              if (imgs.length >= 10) break;
            }

            const ogImg = getMeta('og:image');
            if (ogImg && ogImg.startsWith('http') && !badPattern.test(ogImg) && !imgs.includes(ogImg)) {
              imgs.unshift(ogImg);
            }

            return { title, desc, price, imgs: imgs.slice(0, 8), url, isTikTokVideoPage };
          })();
        `);

        if (prodData?.isTikTokVideoPage) {
          setError(
            'Lưu ý: Trang tiktok.com trên máy tính Việt Nam chỉ hiển thị VIDEO chứ không có danh sách Sản phẩm TikTok Shop! Để chọn sản phẩm thật (đủ ảnh HD + giá), hãy dùng nút [1. TikTok Shop VN] hoặc chuyển sang tab [Tiki / Shopee] để lấy sản phẩm cùng loại.'
          );
        }

        setDraftTargetTab(targetTab === 'code' ? 'code' : 'ai');
        setDraftProduct({
          id: `web_${Date.now()}`,
          platform,
          title: prodData.title || '',
          price: prodData.price || '',
          original_price: '',
          discount_badge: 'HOT',
          sold_count: '',
          commission_rate: '',
          affiliate_url: '',
          source_url: prodData.url || '',
          description: prodData.desc || '',
          highlights: [],
          reviews: [],
          images: prodData.imgs || [],
        });
      }
    } catch (err: any) {
      setError(err?.message || 'Không bóc tách được trang hiện tại.');
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-950">
      {/* Top Control Header */}
      <div className="border-b border-slate-800 bg-slate-900/70 px-6 py-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Platform Switcher */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'tiktok', label: 'TikTok Shop', badge: 'Affiliate' },
                { id: 'shopee', label: 'Shopee', badge: 'Affiliate' },
                { id: 'tiki', label: 'Tiki (Tìm SP khỏi cần Login)', badge: 'Nhanh' },
                { id: 'douyin', label: 'Douyin (Tải & Sửa riêng)', badge: 'Độc lập' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                onClick={() => setPlatform(p.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                  platform === p.id
                    ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <span>{p.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full font-extrabold ${
                    platform === p.id
                      ? 'bg-slate-950/20 text-slate-950'
                      : 'bg-slate-950/60 text-slate-400'
                  }`}
                >
                  {p.badge}
                </span>
              </button>
            ))}
          </div>

          {/* Dual Account Mode + Manual Create */}
          <div className="flex items-center gap-2">
            {platform !== 'douyin' && (
              <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                <button
                  onClick={() => setAccountMode('no_account')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                    accountMode === 'no_account'
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  Không cần API
                </button>
                <button
                  onClick={() => setAccountMode('with_account')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                    accountMode === 'with_account'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Có Affiliate API
                </button>
              </div>
            )}

            {platform !== 'douyin' && (
              <button
                onClick={openManualDraft}
                className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold px-3 py-2 rounded-xl flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5 text-amber-400" />
                Tạo SP thủ công
              </button>
            )}
          </div>
        </div>

        {/* TikTok Shop PC Portal Selector — explains why tiktok.com only shows videos! */}
        {platform === 'tiktok' && accountMode === 'no_account' && noAccountView === 'browser' && (
          <div className="flex flex-wrap items-center gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 text-xs">
            <span className="text-amber-300 font-bold">
              Nguồn tìm SP TikTok trên PC:
            </span>
            <button
              onClick={() => setTiktokPortal('affiliate_center')}
              className={`px-2.5 py-1 rounded-lg font-bold transition ${
                tiktokPortal === 'affiliate_center'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              1. TikTok Shop VN (xem SP trực tiếp)
            </button>
            {tiktokPortal === 'affiliate_center' && (
              <>
                <button
                  onClick={() => {
                    const current = addressInput.trim();
                    if (!current.startsWith('http')) return;
                    localStorage.setItem(CREATOR_URL_STORAGE_KEY, current);
                    setError(null);
                    alert('Đã lưu. Lần sau bấm nút 1 sẽ mở thẳng trang này:\n' + current);
                  }}
                  className="px-2.5 py-1 rounded-lg font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/30"
                  title="Mở đúng trang chợ sản phẩm Affiliate rồi bấm nút này để lần sau ứng dụng mở thẳng trang đó"
                >
                  💾 Lưu trang này làm trang mặc định
                </button>
                <button
                  onClick={() => {
                    localStorage.removeItem(CREATOR_URL_STORAGE_KEY);
                    setBrowserUrl(DEFAULT_CREATOR_URL);
                    setAddressInput(DEFAULT_CREATOR_URL);
                    webviewRef.current?.loadURL?.(DEFAULT_CREATOR_URL);
                  }}
                  className="px-2.5 py-1 rounded-lg font-bold bg-slate-900 text-slate-400 hover:bg-slate-800"
                  title="Bỏ trang đã lưu, quay về shop.tiktok.com/vn/c"
                >
                  Về mặc định
                </button>
              </>
            )}
            <button
              onClick={() => setTiktokPortal('google_product')}
              className={`px-2.5 py-1 rounded-lg font-bold transition ${
                tiktokPortal === 'google_product'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              2. Google Shopping (Không cần login)
            </button>
            <button
              onClick={() => setPlatform('tiki')}
              className="px-2.5 py-1 rounded-lg font-bold bg-sky-500/20 text-sky-300 border border-sky-500/30 hover:bg-sky-500/30"
            >
              💡 Mẹo: Lấy ảnh & thông số SP trên Tiki/Shopee (khỏi cần login) để làm video TikTok!
            </button>
          </div>
        )}

        {/* Keyword Search Bar + View Toggle */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex-1 min-w-[260px] flex items-center bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 gap-2 focus-within:border-amber-500/60">
            <Search className="w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearchSubmit()}
              placeholder={
                platform === 'douyin'
                  ? 'Gõ từ khóa tìm video xu hướng trên Douyin...'
                  : platform === 'tiktok' && tiktokPortal === 'affiliate_center'
                  ? 'Chọn danh mục / tìm trực tiếp trên trang TikTok Shop bên dưới...'
                  : 'Nhập tên sản phẩm (VD: áo khoác, tai nghe bluetooth, máy xay)...'
              }
              className="flex-1 bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
            />
            <button
              onClick={handleSearchSubmit}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold px-3.5 py-1.5 rounded-lg transition"
            >
              Tìm kiếm
            </button>
          </div>

          {platform !== 'douyin' && accountMode === 'no_account' && (
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button
                onClick={() => setNoAccountView('browser')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  noAccountView === 'browser'
                    ? 'bg-slate-800 text-amber-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Trình duyệt sàn trực tiếp
              </button>
              <button
                onClick={() => setNoAccountView('catalog')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  noAccountView === 'catalog'
                    ? 'bg-slate-800 text-amber-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Kệ SP mẫu có sẵn
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs px-3.5 py-2 rounded-xl flex items-center justify-between gap-2">
            <span>{error}</span>
            <button onClick={() => setError(null)} className="text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Main Content Body */}
      {platform === 'douyin' ||
      (accountMode === 'no_account' && noAccountView === 'browser') ? (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Embedded Browser Navigation + Live URL Bar + Capture Action */}
          <div className="bg-slate-900 border-b border-slate-800 px-4 py-2 flex items-center gap-2">
            <button
              onClick={() => webviewRef.current?.goBack?.()}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              title="Quay lại"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => webviewRef.current?.goForward?.()}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              title="Tiến tới"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={() => webviewRef.current?.reload?.()}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              title="Tải lại"
            >
              <RefreshCw className="w-4 h-4" />
            </button>

            {/* Editable Address Bar */}
            <input
              type="text"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleNavigateAddress()}
              className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-300 outline-none focus:border-amber-500/50"
              placeholder="Nhập hoặc dán URL sản phẩm bất kỳ vào đây rồi nhấn Enter..."
            />

            <div className="flex items-center gap-2 shrink-0">
              {platform === 'douyin' ? (
                <button
                  onClick={() => handleCaptureFromEmbeddedBrowser('douyin')}
                  disabled={capturing}
                  className="bg-rose-500 hover:bg-rose-400 text-white text-xs font-extrabold px-4 py-2 rounded-xl flex items-center gap-1.5 shadow-lg shadow-rose-500/20 disabled:opacity-50"
                >
                  {capturing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  Tải & Sửa Video Douyin đang mở
                </button>
              ) : (
                <>
                  <button
                    onClick={() => handleCaptureFromEmbeddedBrowser('ai')}
                    disabled={capturing}
                    className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold px-4 py-2 rounded-xl flex items-center gap-1.5 shadow-lg shadow-amber-500/20 disabled:opacity-50"
                  >
                    {capturing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    Chọn SP đang mở → Tạo Video AI
                  </button>
                  <button
                    onClick={() => handleCaptureFromEmbeddedBrowser('code')}
                    disabled={capturing}
                    className="bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold px-3.5 py-2 rounded-xl flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Code2 className="w-4 h-4" />
                    Code Video
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex-1 bg-slate-950 relative">
            {isElectron ? (
              React.createElement('webview', {
                ref: webviewRef,
                src: browserUrl,
                useragent: CHROME_UA,
                partition: 'persist:marketplace_session',
                style: { width: '100%', height: '100%' },
              })
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center p-8 max-w-lg mx-auto space-y-3">
                <ExternalLink className="w-10 h-10 text-amber-400" />
                <h3 className="text-base font-bold text-slate-100">
                  Khung trình duyệt sàn trực tiếp chạy trong cửa sổ Electron
                </h3>
                <button
                  onClick={() => setNoAccountView('catalog')}
                  className="bg-amber-500 text-slate-950 font-bold text-xs px-4 py-2.5 rounded-xl"
                >
                  Mở Kệ SP mẫu có sẵn
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Product Grid */
        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <div className="h-64 flex items-center justify-center gap-2 text-slate-400 text-sm">
              <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
              Đang tìm sản phẩm...
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
              {products.map((item) => (
                <div
                  key={item.id}
                  className="bg-slate-900 border border-slate-800 hover:border-amber-500/50 rounded-2xl overflow-hidden flex flex-col transition group"
                >
                  <div className="aspect-square bg-slate-800 relative overflow-hidden">
                    {item.images[0] ? (
                      <img
                        src={item.images[0]}
                        alt={item.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                      />
                    ) : null}
                    {item.commission_rate && (
                      <span className="absolute top-2.5 left-2.5 bg-emerald-500 text-slate-950 text-[11px] font-extrabold px-2.5 py-1 rounded-full">
                        Hoa hồng {item.commission_rate}
                      </span>
                    )}
                    {item.discount_badge && (
                      <span className="absolute top-2.5 right-2.5 bg-rose-500 text-white text-[11px] font-extrabold px-2 py-1 rounded-full">
                        {item.discount_badge}
                      </span>
                    )}
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-bold text-slate-100 line-clamp-2 leading-snug">
                        {item.title}
                      </h4>
                      <div className="flex items-baseline gap-2 mt-2">
                        <span className="text-base font-extrabold text-amber-400">
                          {item.price || 'Ưu đãi'}
                        </span>
                        {item.original_price && (
                          <span className="text-xs text-slate-500 line-through">
                            {item.original_price}
                          </span>
                        )}
                      </div>
                      {item.sold_count && (
                        <p className="text-[11px] text-slate-400 mt-1">{item.sold_count}</p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800">
                      <button
                        onClick={() => handleSelectProduct(item, 'ai')}
                        disabled={capturing}
                        className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold py-2 px-2.5 rounded-xl flex items-center justify-center gap-1 transition"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Video AI
                      </button>
                      <button
                        onClick={() => handleSelectProduct(item, 'code')}
                        disabled={capturing}
                        className="bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs font-bold py-2 px-2.5 rounded-xl flex items-center justify-center gap-1 transition border border-slate-700"
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        Code Video
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Product Confirmation & Cleanup Modal before creating Project */}
      {draftProduct && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-100">
                Kiểm tra & Chỉnh nhanh thông tin sản phẩm vừa bắt
              </h3>
              <button
                onClick={() => setDraftProduct(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-400 block mb-1">Tên sản phẩm *</label>
                <input
                  type="text"
                  value={draftProduct.title}
                  onChange={(e) =>
                    setDraftProduct({ ...draftProduct, title: e.target.value })
                  }
                  placeholder="VD: Áo khoác gió 2 lớp chống nước trượt mưa Unisex..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 font-semibold outline-none focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-slate-400 block mb-1">Giá bán ưu đãi</label>
                  <input
                    type="text"
                    value={draftProduct.price}
                    onChange={(e) =>
                      setDraftProduct({ ...draftProduct, price: e.target.value })
                    }
                    placeholder="VD: 199.000đ"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100 outline-none"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Giá gốc gạch chéo</label>
                  <input
                    type="text"
                    value={draftProduct.original_price}
                    onChange={(e) =>
                      setDraftProduct({
                        ...draftProduct,
                        original_price: e.target.value,
                      })
                    }
                    placeholder="VD: 350.000đ"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100 outline-none"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Nhãn giảm giá</label>
                  <input
                    type="text"
                    value={draftProduct.discount_badge}
                    onChange={(e) =>
                      setDraftProduct({
                        ...draftProduct,
                        discount_badge: e.target.value,
                      })
                    }
                    placeholder="VD: -45%"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-400 block mb-1">
                  Mô tả / Điểm nổi bật (AI sẽ dựa vào đây để viết kịch bản):
                </label>
                <textarea
                  rows={3}
                  value={draftProduct.description}
                  onChange={(e) =>
                    setDraftProduct({ ...draftProduct, description: e.target.value })
                  }
                  placeholder="Nhập vài điểm mạnh của sản phẩm (chất liệu, công dụng, ưu đãi)..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100 outline-none"
                />
              </div>

              {/* Image Gallery Picker */}
              <div>
                <label className="text-slate-400 block mb-1.5">
                  Ảnh sản phẩm đã bắt ({draftProduct.images.length} ảnh — bấm thùng rác để bỏ ảnh thừa):
                </label>
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 mb-2">
                  {draftProduct.images.map((imgUrl, idx) => (
                    <div
                      key={`${imgUrl}-${idx}`}
                      className="relative aspect-square rounded-xl overflow-hidden border border-slate-700 group"
                    >
                      <img
                        src={imgUrl}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                      <button
                        onClick={() =>
                          setDraftProduct({
                            ...draftProduct,
                            images: draftProduct.images.filter((_, i) => i !== idx),
                          })
                        }
                        className="absolute top-1 right-1 bg-red-600/90 text-white p-1 rounded-lg opacity-0 group-hover:opacity-100 transition"
                        title="Xóa ảnh này"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newImgInput}
                    onChange={(e) => setNewImgInput(e.target.value)}
                    placeholder="Dán thêm link ảnh sản phẩm (https://...) nếu muốn..."
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-slate-200 outline-none"
                  />
                  <button
                    onClick={() => {
                      if (newImgInput.trim()) {
                        setDraftProduct({
                          ...draftProduct,
                          images: [...draftProduct.images, newImgInput.trim()],
                        });
                        setNewImgInput('');
                      }
                    }}
                    className="bg-slate-800 hover:bg-slate-700 text-amber-400 font-bold px-3 py-1.5 rounded-xl"
                  >
                    + Thêm ảnh
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-800">
              <button
                onClick={() => setDraftProduct(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-400 hover:text-white"
              >
                Hủy
              </button>
              <button
                onClick={async () => {
                  const target = draftTargetTab;
                  const item = draftProduct;
                  setDraftProduct(null);
                  await handleSelectProduct(item, target);
                }}
                disabled={!draftProduct.title.trim() || capturing}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs px-5 py-2.5 rounded-xl flex items-center gap-1.5 disabled:opacity-40"
              >
                <Check className="w-4 h-4" />
                Xác nhận & Tạo Project ({draftTargetTab === 'code' ? 'Code Video' : 'AI Kịch bản'})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
