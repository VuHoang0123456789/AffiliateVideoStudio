import React, { useEffect, useState } from 'react';
import {
  Download,
  Loader2,
  ShieldCheck,
  Sliders,
  Upload,
  Video,
} from 'lucide-react';
import { DouyinItem, studioApi } from '../api/client';

interface DouyinStudioScreenProps {
  initialItem?: DouyinItem | null;
}

export const DouyinStudioScreen: React.FC<DouyinStudioScreenProps> = ({
  initialItem,
}) => {
  const [items, setItems] = useState<DouyinItem[]>([]);
  const [selected, setSelected] = useState<DouyinItem | null>(initialItem || null);
  const [urlInput, setUrlInput] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // FFmpeg Anti-Duplicate transform parameters
  const [trimStart, setTrimStart] = useState(0.3);
  const [trimEnd, setTrimEnd] = useState(0.3);
  const [mirror, setMirror] = useState(true);
  const [zoomPct, setZoomPct] = useState(106);
  const [speedFactor, setSpeedFactor] = useState(1.05);
  const [canvasBlur, setCanvasBlur] = useState(true);
  const [bottomMaskPct, setBottomMaskPct] = useState(0);
  const [colorBoost, setColorBoost] = useState(true);
  const [muteOriginal, setMuteOriginal] = useState(true);
  const [voiceoverText, setVoiceoverText] = useState('');
  const [voiceoverVoice, setVoiceoverVoice] = useState('vi-VN-HoaiMyNeural');

  const refreshList = async () => {
    try {
      const list = await studioApi.listDouyin();
      setItems(list);
      if (!selected && list.length > 0) {
        setSelected(list[0]);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    refreshList();
  }, []);

  useEffect(() => {
    if (initialItem) {
      setSelected(initialItem);
      refreshList();
    }
  }, [initialItem?.video_id]);

  const handleDownloadUrl = async () => {
    if (!urlInput.trim()) return;
    setDownloading(true);
    setError(null);
    try {
      const item = await studioApi.downloadDouyin(urlInput.trim());
      setSelected(item);
      setUrlInput('');
      await refreshList();
    } catch (err: any) {
      setError(err?.message || 'Không tải được link Douyin này');
    } finally {
      setDownloading(false);
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDownloading(true);
    setError(null);
    try {
      const item = await studioApi.uploadDouyinFile(file);
      setSelected(item);
      await refreshList();
    } catch (err: any) {
      setError(err?.message || 'Lỗi tải file video lên');
    } finally {
      setDownloading(false);
    }
  };

  const handleTransform = async () => {
    if (!selected) return;
    setProcessing(true);
    setError(null);
    try {
      const updated = await studioApi.transformDouyin({
        video_id: selected.video_id,
        trim_start_sec: trimStart,
        trim_end_sec: trimEnd,
        mirror_horizontal: mirror,
        zoom_percent: zoomPct,
        speed_factor: speedFactor,
        canvas_blur_9_16: canvasBlur,
        top_banner_text: '',
        bottom_Mask_height_pct: bottomMaskPct,
        color_boost: colorBoost,
        mute_original_audio: muteOriginal,
        voiceover_text: voiceoverText,
        voiceover_voice: voiceoverVoice,
        strip_metadata: true,
      });
      setSelected(updated);
      await refreshList();
    } catch (err: any) {
      setError(err?.message || 'Lỗi xử lý biến đổi video FFmpeg');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="h-full flex min-h-0 bg-slate-950">
      {/* Left Sidebar: Douyin Fetcher & Reference Library */}
      <div className="w-80 shrink-0 border-r border-slate-800 p-4 flex flex-col gap-3 bg-slate-900/50">
        <h3 className="text-sm font-extrabold text-slate-100 flex items-center gap-2">
          <Video className="w-4 h-4 text-rose-400" />
          Kho Video Douyin Tham Khảo
        </h3>

        <div className="space-y-2">
          <div className="flex gap-1.5">
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleDownloadUrl()}
              placeholder="Dán link v.douyin.com / link mp4..."
              className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none"
            />
            <button
              onClick={handleDownloadUrl}
              disabled={downloading || !urlInput.trim()}
              className="bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs px-3 rounded-xl disabled:opacity-40"
            >
              {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            </button>
          </div>

          <label className="w-full bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold py-2 px-3 rounded-xl flex items-center justify-center gap-2 cursor-pointer transition">
            <Upload className="w-3.5 h-3.5 text-amber-400" />
            Hoặc nhập file .mp4 từ máy
            <input
              type="file"
              accept="video/mp4,video/*"
              onChange={handleUploadFile}
              className="hidden"
            />
          </label>
        </div>

        {error && (
          <div className="bg-red-500/10 border border-red-500/40 text-red-300 text-[11px] p-2.5 rounded-xl leading-relaxed">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-2 pt-1">
          {items.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">
              Chưa có video nào. Bạn có thể chọn video từ tab <b>Khám phá → Douyin</b> hoặc nhập file .mp4 ở trên.
            </p>
          ) : (
            items.map((it) => (
              <button
                key={it.video_id}
                onClick={() => setSelected(it)}
                className={`w-full text-left p-3 rounded-xl border transition ${
                  selected?.video_id === it.video_id
                    ? 'bg-rose-500/15 border-rose-500/50 text-slate-100'
                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                <p className="text-xs font-bold truncate">{it.title}</p>
                <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1">
                  <span>{it.duration_sec}s</span>
                  <span>
                    {it.edited_video_url ? '✅ Đã sửa' : 'Bản gốc'}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Center: FFmpeg Anti-Duplicate Controls */}
      <div className="w-96 shrink-0 border-r border-slate-800 p-5 overflow-y-auto space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-amber-400" />
          <h4 className="text-sm font-extrabold text-slate-100">
            Bộ Chỉnh Sửa Làm Mới Video (FFmpeg)
          </h4>
        </div>

        <div className="space-y-3 bg-slate-900 border border-slate-800 rounded-2xl p-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-slate-400 block mb-1">Cắt bỏ đầu (giây)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                value={trimStart}
                onChange={(e) => setTrimStart(Number(e.target.value))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-100"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Cắt bỏ cuối (giây)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                value={trimEnd}
                onChange={(e) => setTrimEnd(Number(e.target.value))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-100"
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-slate-300 mb-1">
              <span>Phóng nhẹ chống quét khung (Zoom)</span>
              <b className="text-amber-400">{zoomPct}%</b>
            </div>
            <input
              type="range"
              min={100}
              max={122}
              value={zoomPct}
              onChange={(e) => setZoomPct(Number(e.target.value))}
              className="w-full accent-amber-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-slate-300 mb-1">
              <span>Tốc độ phát (Speed)</span>
              <b className="text-amber-400">{speedFactor}x</b>
            </div>
            <input
              type="range"
              min={0.95}
              max={1.18}
              step={0.01}
              value={speedFactor}
              onChange={(e) => setSpeedFactor(Number(e.target.value))}
              className="w-full accent-amber-500"
            />
          </div>

          <div>
            <div className="flex justify-between text-slate-300 mb-1">
              <span>Che vùng phụ đề cứng tiếng Trung bên dưới</span>
              <b className="text-amber-400">{bottomMaskPct}%</b>
            </div>
            <input
              type="range"
              min={0}
              max={24}
              value={bottomMaskPct}
              onChange={(e) => setBottomMaskPct(Number(e.target.value))}
              className="w-full accent-amber-500"
            />
          </div>

          <label className="flex items-center justify-between pt-1 cursor-pointer">
            <span className="text-slate-200">Lật ngang khung hình (Mirror Flip)</span>
            <input
              type="checkbox"
              checked={mirror}
              onChange={(e) => setMirror(e.target.checked)}
              className="accent-amber-500 w-4 h-4"
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-200">Đóng khung nền mờ chuẩn 9:16 (1080×1920)</span>
            <input
              type="checkbox"
              checked={canvasBlur}
              onChange={(e) => setCanvasBlur(e.target.checked)}
              className="accent-amber-500 w-4 h-4"
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-200">Chỉnh tươi màu & tương phản nhẹ</span>
            <input
              type="checkbox"
              checked={colorBoost}
              onChange={(e) => setColorBoost(e.target.checked)}
              className="accent-amber-500 w-4 h-4"
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-200">Tắt âm gốc (tránh bản quyền nhạc Douyin)</span>
            <input
              type="checkbox"
              checked={muteOriginal}
              onChange={(e) => setMuteOriginal(e.target.checked)}
              className="accent-amber-500 w-4 h-4"
            />
          </label>
        </div>

        {/* Optional Vietnamese Voiceover Replacement */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5 text-xs">
          <span className="font-bold text-slate-200 block">
            Lồng giọng đọc tiếng Việt mới đè lên (tùy chọn):
          </span>
          <select
            value={voiceoverVoice}
            onChange={(e) => setVoiceoverVoice(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-200"
          >
            <option value="vi-VN-HoaiMyNeural">Hoài My (Nữ)</option>
            <option value="vi-VN-NamMinhNeural">Nam Minh (Nam)</option>
          </select>
          <textarea
            rows={3}
            value={voiceoverText}
            onChange={(e) => setVoiceoverText(e.target.value)}
            placeholder="Nhập lời bình tiếng Việt nếu muốn thay thế âm thanh gốc bằng giọng AI..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100 outline-none"
          />
        </div>

        <button
          onClick={handleTransform}
          disabled={!selected || processing}
          className="w-full bg-rose-500 hover:bg-rose-400 text-white font-extrabold text-xs py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-rose-500/20 disabled:opacity-40"
        >
          {processing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Đang xử lý FFmpeg & Xóa Metadata...
            </>
          ) : (
            <>
              <ShieldCheck className="w-4 h-4" />
              Xuất Video Đã Chỉnh Sửa & Làm Sạch Metadata
            </>
          )}
        </button>
      </div>

      {/* Right: Before vs After Video Comparison */}
      <div className="flex-1 p-6 overflow-y-auto flex items-center justify-center">
        {!selected ? (
          <p className="text-sm text-slate-500">
            Chọn hoặc tải 1 video Douyin bên trái để xem và chỉnh sửa.
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 w-full max-w-3xl">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col items-center gap-2">
              <span className="text-xs font-bold text-slate-400">
                Bản gốc (Tham khảo)
              </span>
              <video
                key={selected.raw_video_url}
                src={selected.raw_video_url}
                controls
                className="w-60 h-[426px] bg-black rounded-xl object-contain"
              />
            </div>

            <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-4 flex flex-col items-center gap-2">
              <span className="text-xs font-extrabold text-emerald-400">
                Bản đã biến đổi FFmpeg (Sạch Metadata)
              </span>
              {selected.edited_video_url ? (
                <>
                  <video
                    key={selected.edited_video_url}
                    src={selected.edited_video_url}
                    controls
                    className="w-60 h-[426px] bg-black rounded-xl object-contain"
                  />
                  <a
                    href={selected.edited_video_url}
                    download
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-bold text-amber-400 hover:underline mt-1"
                  >
                    ⬇️ Tải file MP4 đã sửa
                  </a>
                </>
              ) : (
                <div className="w-60 h-[426px] bg-slate-950 rounded-xl border border-dashed border-slate-800 flex items-center justify-center text-center p-4 text-xs text-slate-500">
                  Bấm nút [Xuất Video Đã Chỉnh Sửa] ở cột giữa để tạo bản mới.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
