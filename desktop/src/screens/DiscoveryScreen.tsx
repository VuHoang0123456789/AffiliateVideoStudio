import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Code2,
  Download,
  ExternalLink,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import { DouyinItem, ProjectData, studioApi } from '../api/client';
import { ProductInfo } from '../remotion/types';

interface DiscoveryScreenProps {
  onProjectCreated: (project: ProjectData, targetTab: 'ai' | 'code') => void;
  onDouyinCaptured: (item: DouyinItem) => void;
}

type PlatformKey = 'tiktok' | 'shopee' | 'douyin';
type AccountMode = 'no_account' | 'with_account';
type NoAccountView = 'browser' | 'catalog';

const PLATFORM_HOME: Record<PlatformKey, string> = {
  tiktok: 'https://www.tiktok.com/search?q=review%20san%20pham',
  shopee: 'https://shopee.vn/',
  douyin: 'https://www.douyin.com/',
};

function buildPlatformSearchUrl(platform: PlatformKey, kw: string): string {
  const encoded = encodeURIComponent(kw.trim());
  if (!encoded) return PLATFORM_HOME[platform];
  if (platform === 'shopee') return `https://shopee.vn/search?keyword=${encoded}`;
  if (platform === 'tiktok') return `https://www.tiktok.com/search?q=${encoded}`;
  return `https://www.douyin.com/search/${encoded}`;
}

export const DiscoveryScreen: React.FC<DiscoveryScreenProps> = ({
  onProjectCreated,
  onDouyinCaptured,
}) => {
  const isElectron = Boolean(window.electronAPI?.isElectron);
  const [platform, setPlatform] = useState<PlatformKey>('tiktok');
  const [accountMode, setAccountMode] = useState<AccountMode>('no_account');
  const [noAccountView, setNoAccountView] = useState<NoAccountView>(
    isElectron ? 'browser' : 'catalog'
  );

  const [keyword, setKeyword] = useState('');
  const [browserUrl, setBrowserUrl] = useState(PLATFORM_HOME.tiktok);
  const [quickUrl, setQuickUrl] = useState('');
  const [products, setProducts] = useState<ProductInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const webviewRef = useRef<any>(null);

  const loadProducts = async (plat: PlatformKey, kw: string, mode: AccountMode) => {
    if (plat === 'douyin') return;
    setLoading(true);
    setError(null);
    try {
      const items = await studioApi.searchProducts(plat, kw, mode);
      setProducts(items);
    } catch (err: any) {
      setError(err?.message || 'Lỗi tải danh sách sản phẩm');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setBrowserUrl(buildPlatformSearchUrl(platform, keyword));
    if (platform !== 'douyin' && (accountMode === 'with_account' || noAccountView === 'catalog')) {
      loadProducts(platform, keyword, accountMode);
    }
  }, [platform, accountMode, noAccountView]);

  const handleSearchSubmit = () => {
    if (platform === 'douyin' || (accountMode === 'no_account' && noAccountView === 'browser')) {
      setBrowserUrl(buildPlatformSearchUrl(platform, keyword));
    } else {
      loadProducts(platform, keyword, accountMode);
    }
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

  const handleQuickUrlAction = async () => {
    if (!quickUrl.trim()) return;
    setCapturing(true);
    setError(null);
    try {
      if (platform === 'douyin') {
        const dy = await studioApi.downloadDouyin(quickUrl.trim());
        onDouyinCaptured(dy);
      } else {
        const prod = await studioApi.parseProductUrl(quickUrl.trim(), platform);
        const proj = await studioApi.createProject(prod);
        onProjectCreated(proj, 'ai');
      }
      setQuickUrl('');
    } catch (err: any) {
      setError(err?.message || 'Không xử lý được đường dẫn này');
    } finally {
      setCapturing(false);
    }
  };

  /**
   * Safe user-triggered DOM extraction from the live embedded Electron <webview>.
   * Reads standard visible product title, price, and images on the currently viewed page.
   */
  const handleCaptureFromEmbeddedBrowser = async (targetTab: 'ai' | 'code' | 'douyin') => {
    const wv = webviewRef.current;
    if (!wv || typeof wv.executeJavaScript !== 'function') {
      setError('Trình duyệt nhúng chỉ hoạt động khi chạy qua cửa sổ Electron Desktop.');
      return;
    }

    setCapturing(true);
    setError(null);
    try {
      if (targetTab === 'douyin' || platform === 'douyin') {
        const dyData = await wv.executeJavaScript(`
          (() => {
            const vid = document.querySelector('video');
            const src = vid ? (vid.currentSrc || vid.src || (vid.querySelector('source')?.src ?? '')) : '';
            const title = document.querySelector('h1')?.innerText || document.title || 'Video Douyin';
            return { videoSrc: src, pageUrl: location.href, title: title.trim() };
          })();
        `);
        const candidateUrl =
          dyData?.videoSrc && dyData.videoSrc.startsWith('http')
            ? dyData.videoSrc
            : dyData?.pageUrl;
        const item = await studioApi.downloadDouyin(candidateUrl, dyData?.title || '');
        onDouyinCaptured(item);
      } else {
        const prodData = await wv.executeJavaScript(`
          (() => {
            const getMeta = (k) => document.querySelector('meta[property="' + k + '"], meta[name="' + k + '"]')?.content || '';
            const h1 = document.querySelector('h1')?.innerText?.trim() || '';
            const title = h1 || getMeta('og:title') || document.title || 'Sản phẩm đã chọn';
            const desc = getMeta('og:description') || getMeta('description') || '';

            // Find visible price text pattern (₫ or đ)
            let price = '';
            const priceEls = Array.from(document.querySelectorAll('div, span')).slice(0, 600);
            for (const el of priceEls) {
              const t = (el.innerText || '').trim();
              if (t.length >= 4 && t.length <= 18 && /[0-9][0-9.,]*\\s*(₫|đ|VND)/i.test(t) && el.children.length === 0) {
                price = t;
                break;
              }
            }

            const imgs = [];
            const ogImg = getMeta('og:image');
            if (ogImg && ogImg.startsWith('http')) imgs.push(ogImg);
            for (const img of Array.from(document.querySelectorAll('img'))) {
              const s = img.currentSrc || img.src || '';
              if (s.startsWith('http') && img.naturalWidth >= 220 && !/avatar|logo|icon|svg/i.test(s)) {
                if (!imgs.includes(s)) imgs.push(s);
              }
              if (imgs.length >= 8) break;
            }
            return { title, desc, price, imgs, url: location.href };
          })();
        `);

        const product: ProductInfo = {
          id: `web_${Date.now()}`,
          platform,
          title: prodData.title || 'Sản phẩm từ sàn',
          price: prodData.price || '',
          original_price: '',
          discount_badge: 'HOT',
          sold_count: '',
          commission_rate: '',
          affiliate_url: '',
          source_url: prodData.url || '',
          description: prodData.desc || prodData.title || '',
          highlights: [],
          reviews: [],
          images: prodData.imgs || [],
        };
        const proj = await studioApi.createProject(product);
        onProjectCreated(proj, targetTab === 'code' ? 'code' : 'ai');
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
      <div className="border-b border-slate-800 bg-slate-900/70 px-6 py-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Platform Switcher */}
          <div className="flex items-center gap-2">
            {(
              [
                { id: 'tiktok', label: 'TikTok Shop', badge: 'Affiliate' },
                { id: 'shopee', label: 'Shopee', badge: 'Affiliate' },
                { id: 'douyin', label: 'Douyin (Tham khảo & Sửa riêng)', badge: 'Độc lập' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                onClick={() => setPlatform(p.id)}
                className={`px-4 py-2 rounded-xl text-sm font-bold transition flex items-center gap-2 ${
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

          {/* Dual Account Mode Toggle (for Shopee & TikTok Shop) */}
          {platform !== 'douyin' && (
            <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button
                onClick={() => setAccountMode('no_account')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                  accountMode === 'no_account'
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                1. Không cần tài khoản API
              </button>
              <button
                onClick={() => setAccountMode('with_account')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                  accountMode === 'with_account'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                2. Có tài khoản (Affiliate API)
              </button>
            </div>
          )}
        </div>

        {/* Search Bar + Quick Sub-mode Controls */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[260px] flex items-center bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 gap-2 focus-within:border-amber-500/60">
            <Search className="w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearchSubmit()}
              placeholder={
                platform === 'douyin'
                  ? 'Gõ từ khóa tìm video xu hướng trên Douyin (VD: 蓝牙耳机, 迷你榨汁机)...'
                  : `Tìm trực tiếp sản phẩm trên ${platform === 'shopee' ? 'Shopee' : 'TikTok Shop'}...`
              }
              className="flex-1 bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500"
            />
            <button
              onClick={handleSearchSubmit}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold px-3.5 py-1.5 rounded-lg transition"
            >
              Tìm ngay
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
                Kệ SP mẫu test nhanh
              </button>
            </div>
          )}

          {/* Optional Direct Link Quick Capture */}
          <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 gap-2 w-80">
            <Link2 className="w-4 h-4 text-slate-500 shrink-0" />
            <input
              type="text"
              value={quickUrl}
              onChange={(e) => setQuickUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleQuickUrlAction()}
              placeholder={
                platform === 'douyin' ? 'Hoặc dán nhanh link Douyin...' : 'Hoặc dán nhanh URL SP...'
              }
              className="flex-1 bg-transparent text-xs text-slate-200 outline-none placeholder:text-slate-500"
            />
            <button
              onClick={handleQuickUrlAction}
              disabled={capturing || !quickUrl.trim()}
              className="text-xs font-bold text-amber-400 hover:text-amber-300 disabled:opacity-40 px-2 py-1"
            >
              Lấy
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-red-500/10 border border-red-500/40 text-red-300 text-xs px-3.5 py-2.5 rounded-xl">
            {error}
          </div>
        )}
      </div>

      {/* Main Content Body: either Embedded Electron Browser OR Product Grid */}
      {platform === 'douyin' || (accountMode === 'no_account' && noAccountView === 'browser') ? (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Embedded Browser Action Bar */}
          <div className="bg-slate-900 border-b border-slate-800 px-4 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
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
              <span className="text-xs text-slate-400 ml-2 truncate max-w-md">
                {platform === 'douyin'
                  ? 'Mở video Douyin bất kỳ bên dưới rồi bấm [Tải & Chỉnh sửa Video đang mở]'
                  : 'Mở chi tiết 1 sản phẩm bên dưới rồi bấm [Chọn Sản phẩm đang mở → Làm Video]'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {platform === 'douyin' ? (
                <button
                  onClick={() => handleCaptureFromEmbeddedBrowser('douyin')}
                  disabled={capturing}
                  className="bg-rose-500 hover:bg-rose-400 text-white text-xs font-extrabold px-4 py-2 rounded-xl flex items-center gap-2 shadow-lg shadow-rose-500/20 disabled:opacity-50"
                >
                  {capturing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  Tải & Chỉnh sửa Video Douyin đang mở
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
                    Code Video từ SP này
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Electron Webview or Web Fallback Notice */}
          <div className="flex-1 bg-slate-950 relative">
            {isElectron ? (
              React.createElement('webview', {
                ref: webviewRef,
                src: browserUrl,
                partition: 'persist:marketplace_session',
                allowpopups: 'true',
                style: { width: '100%', height: '100%' },
              })
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center p-8 max-w-lg mx-auto space-y-3">
                <ExternalLink className="w-10 h-10 text-amber-400" />
                <h3 className="text-base font-bold text-slate-100">
                  Khung trình duyệt sàn trực tiếp chạy trong vỏ Electron Desktop
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Bạn đang mở giao diện trên trình duyệt thường nên thẻ{' '}
                  <code>&lt;webview&gt;</code> bị ẩn. Hãy chạy bằng lệnh{' '}
                  <code>start_studio.ps1</code> (Electron) để duyệt trực tiếp Shopee /
                  TikTok / Douyin ngay tại đây, hoặc chuyển sang tab{' '}
                  <b>Kệ SP mẫu test nhanh</b> ở góc trên để tạo video ngay!
                </p>
                {platform !== 'douyin' && (
                  <button
                    onClick={() => setNoAccountView('catalog')}
                    className="bg-amber-500 text-slate-950 font-bold text-xs px-4 py-2.5 rounded-xl"
                  >
                    Mở Kệ SP mẫu để test luồng tạo Video ngay
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Product Card Grid (Official Affiliate API Mode OR Starter Catalog Mode) */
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
    </div>
  );
};
