import React, { useMemo, useState } from 'react';
import { Player } from '@remotion/player';
import {
  Code2,
  Film,
  Loader2,
  Mic,
  Save,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { ProjectData, studioApi, VideoScript } from '../api/client';
import { DynamicUserComposition } from '../remotion/DynamicUserComposition';
import { SceneItem } from '../remotion/types';

interface AiBuilderScreenProps {
  project: ProjectData | null;
  projects: ProjectData[];
  onSelectProject: (p: ProjectData) => void;
  onProjectUpdated: (p: ProjectData) => void;
  onOpenCodeStudio: () => void;
  onGoDiscovery: () => void;
}

const HOOK_STYLES = [
  { id: 'pain_solution', label: 'Nỗi đau 3s đầu → Giải pháp' },
  { id: 'top_3_reasons', label: 'Top 3 điểm đáng tiền nhất' },
  { id: 'flash_sale', label: 'Săn Deal giảm sâu / Flash Sale' },
  { id: 'honest_review', label: 'Review thực tế chân thật' },
  { id: 'storytelling', label: 'Kể chuyện đời thường' },
  { id: 'unboxing', label: 'Đập hộp / Mở hàng' },
  { id: 'comparison', label: 'So sánh trước – sau' },
  { id: 'gift_idea', label: 'Gợi ý quà tặng' },
];

const MOTION_EFFECTS = [
  { id: 'zoom_in', label: 'Zoom chậm điện ảnh' },
  { id: 'float_spring', label: 'Bay nổi lò xo (Spring)' },
  { id: 'pan_up', label: 'Trượt dọc Parallax' },
  { id: 'split_card', label: 'Khung thẻ nổi bật' },
];

export const AiBuilderScreen: React.FC<AiBuilderScreenProps> = ({
  project,
  projects,
  onSelectProject,
  onProjectUpdated,
  onOpenCodeStudio,
  onGoDiscovery,
}) => {
  const [hookStyle, setHookStyle] = useState('pain_solution');
  const [targetDuration, setTargetDuration] = useState(25);
  const [customAngle, setCustomAngle] = useState('');
  const [voice, setVoice] = useState('vi-VN-HoaiMyNeural');

  const [genLoading, setGenLoading] = useState(false);
  const [voiceLoading, setVoiceLoading] = useState(false);
  const [savingScript, setSavingScript] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const scenes: SceneItem[] = project?.script?.scenes || [];
  const totalFrames = useMemo(() => {
    if (!scenes.length) return 150;
    const sec = scenes.reduce((acc, s) => acc + (s.duration_sec || 4), 0);
    return Math.max(90, Math.round(sec * 30));
  }, [scenes]);

  if (!project) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-4">
        <Sparkles className="w-12 h-12 text-amber-400" />
        <h2 className="text-xl font-extrabold text-slate-100">
          Chưa chọn sản phẩm để làm video
        </h2>
        <p className="text-sm text-slate-400 max-w-md">
          Hãy qua màn hình <b>1. Khám phá SP</b>, tìm sản phẩm trên TikTok Shop hoặc
          Shopee rồi bấm nút <b>Video AI</b> để bắt đầu.
        </p>
        <button
          onClick={onGoDiscovery}
          className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm px-5 py-2.5 rounded-xl"
        >
          Đi tới Khám phá Sản phẩm
        </button>
      </div>
    );
  }

  const handleGenerateScript = async () => {
    setGenLoading(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await studioApi.generateScript({
        project_id: project.project_id,
        hook_style: hookStyle,
        target_duration_sec: targetDuration,
        custom_angle: customAngle,
      });
      onProjectUpdated(updated);
      const time = new Date().toLocaleTimeString('vi-VN');
      const isTemplate = (updated.script?.used_provider || '').startsWith('template');
      let msg = isTemplate
        ? `Đã viết kịch bản mới lúc ${time} (kịch bản mẫu — nhập Gemini API Key trong Cài đặt để AI viết riêng cho từng sản phẩm).`
        : `Đã viết kịch bản mới lúc ${time} bằng ${updated.script?.used_provider}.`;
      if (updated.voice_url) {
        msg += ' Lưu ý: giọng đọc cũ không còn khớp, hãy tạo lại giọng đọc ở Bước 2.';
      }
      setNotice(msg);
    } catch (err: any) {
      setError(err?.message || 'Lỗi tạo kịch bản AI');
    } finally {
      setGenLoading(false);
    }
  };

  const handleSceneChange = (idx: number, patch: Partial<SceneItem>) => {
    if (!project.script) return;
    const nextScenes = project.script.scenes.map((s, i) =>
      i === idx ? { ...s, ...patch } : s
    );
    const nextScript: VideoScript = { ...project.script, scenes: nextScenes };
    onProjectUpdated({ ...project, script: nextScript });
  };

  const handleSaveEditedScript = async () => {
    if (!project.script) return;
    setSavingScript(true);
    setError(null);
    try {
      const updated = await studioApi.updateScript(project.project_id, project.script);
      onProjectUpdated(updated);
    } catch (err: any) {
      setError(err?.message || 'Lỗi lưu kịch bản');
    } finally {
      setSavingScript(false);
    }
  };

  const handleGenerateVoice = async () => {
    setVoiceLoading(true);
    setError(null);
    try {
      if (project.script) {
        await studioApi.updateScript(project.project_id, project.script);
      }
      const updated = await studioApi.generateVoice(project.project_id, voice, '+5%');
      onProjectUpdated(updated);
    } catch (err: any) {
      setError(err?.message || 'Lỗi sinh giọng đọc Edge TTS');
    } finally {
      setVoiceLoading(false);
    }
  };

  const handleRenderMp4 = async () => {
    setRendering(true);
    setError(null);
    try {
      const res = await studioApi.renderProjectMp4(project.project_id);
      onProjectUpdated({ ...project, exported_video_url: res.video_url });
    } catch (err: any) {
      setError(err?.message || 'Lỗi xuất video MP4');
    } finally {
      setRendering(false);
    }
  };

  const gallery = project.local_images.length ? project.local_images : project.product.images;

  return (
    <div className="h-full flex min-h-0 bg-slate-950">
      {/* Left Workspace: Product, AI Script Controls & Scene Table */}
      <div className="flex-1 overflow-y-auto p-6 space-y-5 border-r border-slate-800">
        {/* Project Switcher & Product Summary */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                Dự án đang mở:
              </span>
              <select
                value={project.project_id}
                onChange={(e) => {
                  const found = projects.find((x) => x.project_id === e.target.value);
                  if (found) onSelectProject(found);
                }}
                className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-slate-200 outline-none"
              >
                {projects.map((p) => (
                  <option key={p.project_id} value={p.project_id}>
                    {p.product.title.slice(0, 52)} ({p.project_id.slice(-6)})
                  </option>
                ))}
              </select>
            </div>
            <span className="text-xs font-bold text-emerald-400">
              {project.product.price} {project.product.discount_badge}
            </span>
          </div>

          <h3 className="text-base font-extrabold text-slate-100">
            {project.product.title}
          </h3>

          {/* Downloaded Product Images */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {gallery.map((img, i) => (
              <div
                key={img}
                className="relative w-16 h-16 rounded-xl overflow-hidden border border-slate-700 shrink-0"
              >
                <img src={img} alt="" className="w-full h-full object-cover" />
                <span className="absolute bottom-0.5 right-1 bg-slate-950/80 text-[10px] font-bold px-1 rounded text-amber-300">
                  #{i}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Step 1: Low-Token AI Script Generator */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-extrabold text-slate-100 flex items-center gap-2">
              <Wand2 className="w-4 h-4 text-amber-400" />
              Bước 1: AI Viết Kịch Bản Phân Cảnh (Chỉ gửi Text ~1.000 token)
            </h4>
            {project.script && (
              <span className="text-[11px] text-slate-400 bg-slate-950 px-2.5 py-1 rounded-full border border-slate-800">
                Nguồn: {project.script.used_provider} • ~{project.script.token_usage_estimate} tokens
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Công thức Hook</label>
              <select
                value={hookStyle}
                onChange={(e) => setHookStyle(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none"
              >
                {HOOK_STYLES.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Thời lượng mục tiêu</label>
              <select
                value={targetDuration}
                onChange={(e) => setTargetDuration(Number(e.target.value))}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none"
              >
                <option value={18}>Ngắn gọn (~18 giây)</option>
                <option value={25}>Chuẩn Affiliate (~25 giây)</option>
                <option value={35}>Chi tiết (~35 giây)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Góc nhấn thêm (tùy chọn)</label>
              <input
                type="text"
                value={customAngle}
                onChange={(e) => setCustomAngle(e.target.value)}
                placeholder="VD: Nhấn mạnh pin trâu cho dân văn phòng..."
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={handleGenerateScript}
              disabled={genLoading}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs px-4 py-2.5 rounded-xl flex items-center gap-2 transition disabled:opacity-50"
            >
              {genLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {project.script ? 'Viết lại kịch bản AI' : 'AI Viết kịch bản ngay'}
            </button>

            {project.script && (
              <button
                onClick={handleSaveEditedScript}
                disabled={savingScript}
                className="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs px-3.5 py-2.5 rounded-xl flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                {savingScript ? 'Đang lưu...' : 'Lưu chỉnh sửa câu chữ'}
              </button>
            )}
          </div>
        </div>

        {/* Step 2: Edge TTS Voiceover + Word Timing */}
        {project.script && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <h4 className="text-sm font-extrabold text-slate-100 flex items-center gap-2">
                <Mic className="w-4 h-4 text-sky-400" />
                Bước 2: Tạo Giọng Đọc & Căn Phụ Đề Nhảy Chữ (0 token)
              </h4>
              <p className="text-xs text-slate-400">
                {project.voice_url
                  ? `Đã tạo audio (${project.voice_duration_sec}s • ${project.words_timing.length} từ đã căn mốc thời gian)`
                  : 'Chưa tạo giọng đọc cho kịch bản này'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={voice}
                onChange={(e) => setVoice(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none"
              >
                <option value="vi-VN-HoaiMyNeural">Hoài My (Nữ - Miền Bắc)</option>
                <option value="vi-VN-NamMinhNeural">Nam Minh (Nam - Miền Bắc)</option>
              </select>

              <button
                onClick={handleGenerateVoice}
                disabled={voiceLoading}
                className="bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs px-4 py-2.5 rounded-xl flex items-center gap-1.5 disabled:opacity-50"
              >
                {voiceLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
                Tạo Voice & Phụ đề
              </button>
            </div>
          </div>
        )}

        {notice && !error && (
          <div className="bg-emerald-500/10 border border-emerald-500/40 text-emerald-300 text-xs p-3 rounded-xl">
            {notice}
          </div>
        )}

        {error && (
          <div className="bg-red-500/10 border border-red-500/40 text-red-300 text-xs p-3 rounded-xl">
            {error}
          </div>
        )}

        {/* Editable Scenes List */}
        {project.script && (
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
              Bảng phân cảnh chi tiết ({scenes.length} cảnh)
            </h4>
            {scenes.map((sc, idx) => (
              <div
                key={sc.scene_id || idx}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-amber-400">
                    Cảnh #{idx + 1} • {sc.role.toUpperCase()} ({sc.duration_sec}s)
                  </span>
                  <div className="flex items-center gap-2">
                    <label className="text-[11px] text-slate-400">Ảnh:</label>
                    <select
                      value={sc.image_index}
                      onChange={(e) =>
                        handleSceneChange(idx, { image_index: Number(e.target.value) })
                      }
                      className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-200"
                    >
                      {gallery.map((_, imgIdx) => (
                        <option key={imgIdx} value={imgIdx}>
                          Ảnh #{imgIdx}
                        </option>
                      ))}
                    </select>

                    <select
                      value={sc.motion_effect}
                      onChange={(e) =>
                        handleSceneChange(idx, { motion_effect: e.target.value })
                      }
                      className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-200"
                    >
                      {MOTION_EFFECTS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">
                    Lời thoại đọc (TTS):
                  </label>
                  <textarea
                    rows={2}
                    value={sc.narration}
                    onChange={(e) => handleSceneChange(idx, { narration: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none focus:border-amber-500/50"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      Chữ nổi bật trên màn hình:
                    </label>
                    <input
                      type="text"
                      value={sc.on_screen_text}
                      onChange={(e) =>
                        handleSceneChange(idx, { on_screen_text: e.target.value })
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100 outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      Nhãn Badge góc trên:
                    </label>
                    <input
                      type="text"
                      value={sc.badge_text}
                      onChange={(e) =>
                        handleSceneChange(idx, { badge_text: e.target.value })
                      }
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100 outline-none"
                    />
                  </div>
                </div>
              </div>
            ))}

            {/* Suggested Caption & Hashtags */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-1.5">
              <span className="text-xs font-bold text-slate-400">
                Caption & Hashtag gợi ý đăng TikTok:
              </span>
              <p className="text-xs text-slate-200">{project.script.caption}</p>
              <p className="text-xs text-amber-400 font-semibold">
                {project.script.hashtags.join(' ')}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Right Pane: Real-time 9:16 Remotion Preview + Export / Code Studio Actions */}
      <div className="w-[390px] shrink-0 bg-slate-900/60 p-5 flex flex-col items-center justify-between">
        <div className="w-full flex items-center justify-between mb-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
            Remotion Live Preview (9:16)
          </span>
          <span className="text-[11px] text-amber-400 font-bold">
            {(totalFrames / 30).toFixed(1)}s • 30fps
          </span>
        </div>

        <div className="rounded-2xl overflow-hidden border-2 border-slate-800 shadow-2xl bg-black">
          <Player
            component={DynamicUserComposition as unknown as React.FC<Record<string, unknown>>}
            inputProps={{
              product: project.product,
              images: gallery,
              scenes:
                scenes.length > 0
                  ? scenes
                  : [
                      {
                        scene_id: 1,
                        role: 'hook',
                        narration: '',
                        on_screen_text: project.product.title.slice(0, 36),
                        badge_text: project.product.discount_badge || 'HOT',
                        image_index: 0,
                        motion_effect: 'zoom_in',
                        duration_sec: 5,
                      },
                    ],
              voiceUrl: project.voice_url || '',
              wordsTiming: project.words_timing || [],
            }}
            durationInFrames={totalFrames}
            fps={30}
            compositionWidth={1080}
            compositionHeight={1920}
            style={{ width: 295, height: 524 }}
            controls
            loop
          />
        </div>

        <div className="w-full space-y-2.5 mt-3">
          <button
            onClick={onOpenCodeStudio}
            className="w-full bg-slate-800 hover:bg-slate-700 border border-sky-500/40 text-sky-300 font-extrabold text-xs py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 transition"
          >
            <Code2 className="w-4 h-4" />
            Mở sang Code Video Studio (.tsx)
          </button>

          <button
            onClick={handleRenderMp4}
            disabled={rendering}
            className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 transition disabled:opacity-50"
          >
            {rendering ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Đang Render MP4 (1080×1920)...
              </>
            ) : (
              <>
                <Film className="w-4 h-4" />
                Xuất Video MP4 Chuẩn TikTok
              </>
            )}
          </button>

          {project.exported_video_url && (
            <a
              href={project.exported_video_url}
              target="_blank"
              rel="noreferrer"
              className="block text-center text-xs text-emerald-400 hover:underline font-bold"
            >
              ✅ Đã xuất MP4 — Bấm để xem / tải file
            </a>
          )}
        </div>
      </div>
    </div>
  );
};
