import React, { useEffect, useState } from 'react';
import {
  Captions,
  Download,
  Loader2,
  Plus,
  Save,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { DouyinItem, studioApi, SubtitleSegment } from '../api/client';

interface DouyinStudioScreenProps {
  initialItem?: DouyinItem | null;
  onOpenInBrowser?: (url: string) => void;
}

export const DouyinStudioScreen: React.FC<DouyinStudioScreenProps> = ({
  initialItem,
  onOpenInBrowser,
}) => {
  const [items, setItems] = useState<DouyinItem[]>([]);
  const [selected, setSelected] = useState<DouyinItem | null>(initialItem || null);
  const [urlInput, setUrlInput] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editorTab, setEditorTab] = useState<'vietsub' | 'transform'>('vietsub');

  // Clip range & FFmpeg Anti-Duplicate transform parameters
  const [trimStart, setTrimStart] = useState(0.0);
  const [trimEnd, setTrimEnd] = useState(0.0);
  const [maxDuration, setMaxDuration] = useState(0);
  const [mirror, setMirror] = useState(false);
  const [zoomPct, setZoomPct] = useState(104);
  const [speedFactor, setSpeedFactor] = useState(1.0);
  const [canvasBlur, setCanvasBlur] = useState(true);
  const [bottomMaskPct, setBottomMaskPct] = useState(0);
  const [colorBoost, setColorBoost] = useState(true);
  const [muteOriginal, setMuteOriginal] = useState(false);
  const [voiceoverText, setVoiceoverText] = useState('');
  const [voiceoverVoice, setVoiceoverVoice] = useState('vi-VN-HoaiMyNeural');

  // Vietsub & Synced Dubbing state
  const [segments, setSegments] = useState<SubtitleSegment[]>([]);
  const [srtUrl, setSrtUrl] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [savingSubs, setSavingSubs] = useState(false);
  const [whisperModel, setWhisperModel] = useState<'base' | 'small'>('base');
  const [sourceLang, setSourceLang] = useState<'zh' | 'auto' | 'en'>('zh');

  const [burnVietsub, setBurnVietsub] = useState(true);
  const [vietsubStyle, setVietsubStyle] = useState<'box' | 'outline'>('box');
  const [vietsubColor, setVietsubColor] = useState<'yellow' | 'white'>('yellow');
  const [vietsubFontSize, setVietsubFontSize] = useState(46);
  const [vietsubMarginV, setVietsubMarginV] = useState(250);
  const [dubWithVietsub, setDubWithVietsub] = useState(false);
  const [origBgmVol, setOrigBgmVol] = useState(0.16);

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

  // Load saved subtitles whenever selected video changes
  useEffect(() => {
    if (!selected) {
      setSegments([]);
      setSrtUrl(null);
      return;
    }
    studioApi
      .getDouyinSubtitles(selected.video_id)
      .then((res) => {
        setSegments(res.segments || []);
        setSrtUrl(res.srt_url || null);
      })
      .catch(() => {
        setSegments([]);
        setSrtUrl(null);
      });
  }, [selected?.video_id]);

  const handleDownloadUrl = async () => {
    const raw = urlInput.trim();
    if (!raw) return;
    const match = raw.match(/https?:\/\/[^\s]+/);
    const cleanUrl = match ? match[0] : raw;

    setDownloading(true);
    setError(null);
    try {
      const cookies = (await window.electronAPI?.getDouyinCookies?.()) || '';
      const item = await studioApi.downloadDouyin(cleanUrl, '', cookies);
      setSelected(item);
      setUrlInput('');
      await refreshList();
    } catch (err: any) {
      setError(
        (err?.message || 'Không tải trực tiếp được link này.') +
          (onOpenInBrowser
            ? ' Bấm nút [Mở link trong Trình duyệt Douyin] bên dưới để bắt trực tiếp luồng video!'
            : '')
      );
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

  const handleAutoTranscribeVietsub = async () => {
    if (!selected) return;
    setTranscribing(true);
    setError(null);
    try {
      const res = await studioApi.transcribeDouyin({
        video_id: selected.video_id,
        trim_start_sec: trimStart,
        max_duration_sec: maxDuration,
        model_size: whisperModel,
        source_lang: sourceLang,
      });
      setSegments(res.segments || []);
      setSrtUrl(res.srt_url || null);
      setBurnVietsub(true);
      await refreshList();
    } catch (err: any) {
      setError(err?.message || 'Lỗi tách lời & dịch Vietsub');
    } finally {
      setTranscribing(false);
    }
  };

  const handleSaveSubtitles = async () => {
    if (!selected) return;
    setSavingSubs(true);
    setError(null);
    try {
      const res = await studioApi.saveDouyinSubtitles(selected.video_id, segments);
      setSegments(res.segments);
      setSrtUrl(res.srt_url || null);
    } catch (err: any) {
      setError(err?.message || 'Lỗi lưu phụ đề');
    } finally {
      setSavingSubs(false);
    }
  };

  const updateSegment = (idx: number, patch: Partial<SubtitleSegment>) => {
    setSegments((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const addSegment = () => {
    const lastEnd = segments.length > 0 ? segments[segments.length - 1].end_sec : trimStart;
    setSegments((prev) => [
      ...prev,
      {
        id: prev.length + 1,
        start_sec: Number(lastEnd.toFixed(2)),
        end_sec: Number((lastEnd + 2.5).toFixed(2)),
        text_origin: '',
        text_vi: 'Nhập lời phụ đề tiếng Việt...',
      },
    ]);
  };

  const removeSegment = (idx: number) => {
    setSegments((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleTransform = async () => {
    if (!selected) return;
    setProcessing(true);
    setError(null);
    try {
      // Persist latest subtitle edits before burning hardsub / dubbing
      if (segments.length > 0 && (burnVietsub || dubWithVietsub)) {
        await studioApi.saveDouyinSubtitles(selected.video_id, segments);
      }

      const updated = await studioApi.transformDouyin({
        video_id: selected.video_id,
        trim_start_sec: trimStart,
        trim_end_sec: trimEnd,
        max_duration_sec: maxDuration,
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
        burn_vietsub: burnVietsub && segments.length > 0,
        vietsub_style: vietsubStyle,
        vietsub_color: vietsubColor,
        vietsub_font_size: vietsubFontSize,
        vietsub_margin_v: vietsubMarginV,
        dub_with_vietsub: dubWithVietsub && segments.length > 0,
        original_bgm_volume: origBgmVol,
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
      <div className="w-72 shrink-0 border-r border-slate-800 p-4 flex flex-col gap-3 bg-slate-900/50">
        <h3 className="text-sm font-extrabold text-slate-100 flex items-center gap-2">
          <Video className="w-4 h-4 text-rose-400" />
          Kho Video Douyin
        </h3>

        <div className="space-y-2">
          <div className="flex gap-1.5">
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleDownloadUrl()}
              placeholder="Dán link v.douyin.com / mp4..."
              className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none"
            />
            <button
              onClick={handleDownloadUrl}
              disabled={downloading || !urlInput.trim()}
              className="bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs px-3 rounded-xl disabled:opacity-40"
            >
              {downloading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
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
          <div className="bg-red-500/10 border border-red-500/40 text-red-300 text-[11px] p-2.5 rounded-xl leading-relaxed space-y-2">
            <div>{error}</div>
            {onOpenInBrowser && urlInput.trim() && (
              <button
                onClick={() => {
                  const m = urlInput.trim().match(/https?:\/\/[^\s]+/);
                  onOpenInBrowser(m ? m[0] : urlInput.trim());
                }}
                className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold py-1.5 px-2.5 rounded-lg text-[11px]"
              >
                🌐 Mở link này trong Trình duyệt Douyin
              </button>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-2 pt-1">
          {items.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">
              Chưa có video nào. Hãy chọn từ tab <b>Khám phá → Douyin</b> hoặc nhập file .mp4.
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
                  <div className="flex items-center gap-1.5">
                    {it.has_vietsub && (
                      <span className="bg-amber-500/20 text-amber-300 text-[10px] font-bold px-1.5 py-0.5 rounded">
                        Vietsub
                      </span>
                    )}
                    <span>{it.edited_video_url ? '✅ Đã xuất' : 'Gốc'}</span>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Center Workspace: Clip Range + Vietsub Studio / Anti-Duplicate Controls */}
      <div className="w-[460px] shrink-0 border-r border-slate-800 flex flex-col min-h-0 bg-slate-950">
        {/* Shared Clip Time Range Bar */}
        <div className="p-3.5 border-b border-slate-800 bg-slate-900/60 space-y-2 text-xs">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">
                Bắt đầu từ (giây)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                value={trimStart}
                onChange={(e) => setTrimStart(Math.max(0, Number(e.target.value)))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-100"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">
                Độ dài cắt (0 = hết)
              </label>
              <input
                type="number"
                step="5"
                min="0"
                value={maxDuration}
                onChange={(e) => setMaxDuration(Math.max(0, Number(e.target.value)))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-amber-300 font-bold"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">
                Cắt bỏ cuối (giây)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={trimEnd}
                onChange={(e) => setTrimEnd(Math.max(0, Number(e.target.value)))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-100"
              />
            </div>
          </div>

          {selected && selected.duration_sec > 180 && maxDuration === 0 && (
            <p className="text-[11px] text-amber-400">
              💡 Video gốc dài {Math.round(selected.duration_sec / 60)} phút. Nên nhập{' '}
              <b>Độ dài cắt</b> (VD: <b>60</b> hoặc <b>120</b> giây) để tách Vietsub & xuất từng tập siêu nhanh!
            </p>
          )}

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 pt-1">
            <button
              onClick={() => setEditorTab('vietsub')}
              className={`py-1.5 px-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                editorTab === 'vietsub'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Captions className="w-3.5 h-3.5" />
              1. Vietsub & Thuyết minh ({segments.length})
            </button>
            <button
              onClick={() => setEditorTab('transform')}
              className={`py-1.5 px-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                editorTab === 'transform'
                  ? 'bg-rose-500 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              2. Lật / Zoom / Làm mới
            </button>
          </div>
        </div>

        {/* Tab Content Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5 text-xs">
          {editorTab === 'vietsub' ? (
            <>
              {/* Auto STT + Translate Card */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      Ngôn ngữ gốc video
                    </label>
                    <select
                      value={sourceLang}
                      onChange={(e) => setSourceLang(e.target.value as any)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-slate-200"
                    >
                      <option value="zh">Tiếng Trung (Douyin)</option>
                      <option value="auto">Tự động nhận diện</option>
                      <option value="en">Tiếng Anh</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      Model nghe (Local 0đ)
                    </label>
                    <select
                      value={whisperModel}
                      onChange={(e) => setWhisperModel(e.target.value as any)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-slate-200"
                    >
                      <option value="base">Whisper Base (Nhanh)</option>
                      <option value="small">Whisper Small (Chuẩn hơn)</option>
                    </select>
                  </div>
                </div>

                <button
                  onClick={handleAutoTranscribeVietsub}
                  disabled={!selected || transcribing}
                  className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 transition disabled:opacity-40"
                >
                  {transcribing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Đang nghe lời thoại & dịch sang Tiếng Việt...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      Tự động Tách lời & Dịch Vietsub
                    </>
                  )}
                </button>
              </div>

              {/* Vietsub Visual Style + Dubbing Options */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
                <label className="flex items-center justify-between cursor-pointer font-bold text-slate-100">
                  <span>Đốt phụ đề Vietsub lên video (Hardsub)</span>
                  <input
                    type="checkbox"
                    checked={burnVietsub}
                    onChange={(e) => setBurnVietsub(e.target.checked)}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>

                {burnVietsub && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">
                          Kiểu khung chữ
                        </label>
                        <select
                          value={vietsubStyle}
                          onChange={(e) => setVietsubStyle(e.target.value as any)}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-slate-200"
                        >
                          <option value="box">Hộp đen mờ (Đè chữ Trung)</option>
                          <option value="outline">Viền đen nổi (Phim)</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">
                          Màu chữ Vietsub
                        </label>
                        <select
                          value={vietsubColor}
                          onChange={(e) => setVietsubColor(e.target.value as any)}
                          className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-slate-200"
                        >
                          <option value="yellow">Vàng nổi bật</option>
                          <option value="white">Trắng chuẩn</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-400 mb-0.5">
                          <span>Cỡ chữ</span>
                          <b className="text-amber-400">{vietsubFontSize}px</b>
                        </div>
                        <input
                          type="range"
                          min={34}
                          max={68}
                          value={vietsubFontSize}
                          onChange={(e) => setVietsubFontSize(Number(e.target.value))}
                          className="w-full accent-amber-500"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-400 mb-0.5">
                          <span>Vị trí cách đáy</span>
                          <b className="text-amber-400">{vietsubMarginV}px</b>
                        </div>
                        <input
                          type="range"
                          min={90}
                          max={620}
                          step={10}
                          value={vietsubMarginV}
                          onChange={(e) => setVietsubMarginV(Number(e.target.value))}
                          className="w-full accent-amber-500"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="pt-2 border-t border-slate-800 space-y-2">
                  <label className="flex items-center justify-between cursor-pointer font-bold text-sky-300">
                    <span>Thuyết minh giọng Việt khớp theo từng câu Sub</span>
                    <input
                      type="checkbox"
                      checked={dubWithVietsub}
                      onChange={(e) => setDubWithVietsub(e.target.checked)}
                      className="accent-sky-500 w-4 h-4"
                    />
                  </label>

                  {dubWithVietsub && (
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={voiceoverVoice}
                        onChange={(e) => setVoiceoverVoice(e.target.value)}
                        className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-slate-200"
                      >
                        <option value="vi-VN-HoaiMyNeural">Giọng Hoài My (Nữ)</option>
                        <option value="vi-VN-NamMinhNeural">Giọng Nam Minh (Nam)</option>
                      </select>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-400 shrink-0">Âm gốc:</span>
                        <input
                          type="range"
                          min={0}
                          max={0.4}
                          step={0.02}
                          value={muteOriginal ? 0 : origBgmVol}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setOrigBgmVol(v);
                            setMuteOriginal(v <= 0.01);
                          }}
                          className="w-full accent-sky-500"
                        />
                        <span className="text-[10px] text-sky-300 font-bold w-8">
                          {muteOriginal ? '0%' : `${Math.round(origBgmVol * 100)}%`}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Editable Subtitle Lines */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                    Danh sách câu phụ đề ({segments.length} câu)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={addSegment}
                      className="bg-slate-800 hover:bg-slate-700 text-slate-200 px-2 py-1 rounded-lg flex items-center gap-1 text-[11px] font-bold"
                    >
                      <Plus className="w-3 h-3" /> Thêm câu
                    </button>
                    {segments.length > 0 && (
                      <button
                        onClick={handleSaveSubtitles}
                        disabled={savingSubs}
                        className="bg-slate-800 hover:bg-slate-700 text-amber-300 px-2 py-1 rounded-lg flex items-center gap-1 text-[11px] font-bold"
                      >
                        <Save className="w-3 h-3" />
                        {savingSubs ? 'Lưu...' : 'Lưu Sub'}
                      </button>
                    )}
                    {srtUrl && (
                      <a
                        href={srtUrl}
                        download
                        target="_blank"
                        rel="noreferrer"
                        className="bg-slate-800 hover:bg-slate-700 text-emerald-400 px-2 py-1 rounded-lg text-[11px] font-bold"
                      >
                        .SRT
                      </a>
                    )}
                  </div>
                </div>

                {segments.length === 0 ? (
                  <div className="bg-slate-900/50 border border-dashed border-slate-800 rounded-xl p-5 text-center text-slate-500">
                    Bấm <b>[Tự động Tách lời & Dịch Vietsub]</b> ở trên để AI nghe lời thoại tiếng Trung và dịch sang tiếng Việt theo từng giây!
                  </div>
                ) : (
                  <div className="space-y-2">
                    {segments.map((seg, idx) => (
                      <div
                        key={`${seg.id}-${idx}`}
                        className="bg-slate-900 border border-slate-800 rounded-xl p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1 text-[11px] text-amber-400 font-mono">
                            <span>#{idx + 1}</span>
                            <input
                              type="number"
                              step="0.1"
                              value={seg.start_sec}
                              onChange={(e) =>
                                updateSegment(idx, { start_sec: Number(e.target.value) })
                              }
                              className="w-14 bg-slate-950 border border-slate-800 rounded px-1 py-0.5 text-center"
                            />
                            <span>→</span>
                            <input
                              type="number"
                              step="0.1"
                              value={seg.end_sec}
                              onChange={(e) =>
                                updateSegment(idx, { end_sec: Number(e.target.value) })
                              }
                              className="w-14 bg-slate-950 border border-slate-800 rounded px-1 py-0.5 text-center"
                            />
                            <span>s</span>
                          </div>
                          {seg.text_origin && (
                            <span className="text-[11px] text-slate-500 truncate flex-1 text-right">
                              {seg.text_origin}
                            </span>
                          )}
                          <button
                            onClick={() => removeSegment(idx)}
                            className="text-slate-500 hover:text-red-400"
                            title="Xóa dòng này"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <input
                          type="text"
                          value={seg.text_vi}
                          onChange={(e) => updateSegment(idx, { text_vi: e.target.value })}
                          className="w-full bg-slate-950 border border-slate-800 focus:border-amber-500/60 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 outline-none"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Tab 2: Anti-Duplicate & Visual Transforms */
            <div className="space-y-3">
              <div className="space-y-3 bg-slate-900 border border-slate-800 rounded-2xl p-4">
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
                    <span>Tốc độ phát (Speed — Vietsub tự co giãn khớp theo!)</span>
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
                    <span>Dải băng đen che cố định vùng sub Trung gốc</span>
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
                  <span className="text-slate-200">
                    Lật ngang khung hình (Lưu ý: tắt nếu video gốc có nhiều chữ trong cảnh)
                  </span>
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
                  <span className="text-slate-200">Tắt hẳn âm thanh gốc</span>
                  <input
                    type="checkbox"
                    checked={muteOriginal}
                    onChange={(e) => setMuteOriginal(e.target.checked)}
                    className="accent-amber-500 w-4 h-4"
                  />
                </label>
              </div>

              {!dubWithVietsub && (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
                  <span className="font-bold text-slate-200 block">
                    Hoặc lồng 1 đoạn lời bình tự do (khi không dùng Thuyết minh theo Sub):
                  </span>
                  <textarea
                    rows={2}
                    value={voiceoverText}
                    onChange={(e) => setVoiceoverText(e.target.value)}
                    placeholder="Nhập lời bình tự do nếu muốn..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-100 outline-none"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Bottom Render Action */}
        <div className="p-3.5 border-t border-slate-800 bg-slate-900/70">
          <button
            onClick={handleTransform}
            disabled={!selected || processing}
            className="w-full bg-rose-500 hover:bg-rose-400 text-white font-extrabold text-xs py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-rose-500/20 disabled:opacity-40"
          >
            {processing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Đang Render Video + Đốt Vietsub (GPU FFmpeg)...
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                Xuất Video Mới {burnVietsub && segments.length > 0 ? '(Kèm Vietsub)' : ''}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Right: Before vs After Video Comparison */}
      <div className="flex-1 p-5 overflow-y-auto flex items-center justify-center">
        {!selected ? (
          <p className="text-sm text-slate-500">
            Chọn hoặc tải 1 video Douyin bên trái để làm Vietsub & chỉnh sửa.
          </p>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 w-full max-w-3xl">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col items-center gap-2">
              <span className="text-xs font-bold text-slate-400">
                Bản gốc ({selected.duration_sec}s)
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
                Thành phẩm (Vietsub & Đã xử lý FFmpeg)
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
                    ⬇️ Tải file MP4 thành phẩm
                  </a>
                </>
              ) : (
                <div className="w-60 h-[426px] bg-slate-950 rounded-xl border border-dashed border-slate-800 flex items-center justify-center text-center p-4 text-xs text-slate-500">
                  Bấm [Tự động Tách lời & Dịch Vietsub] rồi bấm [Xuất Video Mới] để xem thành phẩm tại đây.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
