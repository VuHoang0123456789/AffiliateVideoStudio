import React, { Component, useEffect, useMemo, useState } from 'react';
import { Player } from '@remotion/player';
import {
  Code2,
  ExternalLink,
  Film,
  FolderOpen,
  Loader2,
  Save,
} from 'lucide-react';
import { ProjectData, studioApi } from '../api/client';
import { DynamicUserComposition } from '../remotion/DynamicUserComposition';

interface CodeStudioScreenProps {
  project: ProjectData | null;
  onProjectUpdated: (p: ProjectData) => void;
  onGoDiscovery: () => void;
}

class PlayerErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Lỗi cú pháp TSX' };
  }
  componentDidUpdate(prevProps: { children: React.ReactNode }) {
    if (prevProps.children !== this.props.children && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="w-[295px] h-[524px] bg-red-950/50 border border-red-500/50 rounded-2xl p-4 flex flex-col justify-center text-xs text-red-200">
          <b className="mb-2 text-red-400">Lỗi Runtime trong Component Video:</b>
          <pre className="whitespace-pre-wrap break-words text-[11px]">
            {this.state.message}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

const SNIPPETS = [
  {
    label: '+ Badge Flash Sale',
    code: `\n{/* Badge tự code thêm */}\n<div style={{ position: 'absolute', top: 240, left: 48, background: '#EF4444', color: '#fff', padding: '12px 24px', borderRadius: 16, fontSize: 30, fontWeight: 900 }}>FREESHIP HÔM NAY</div>\n`,
  },
  {
    label: '+ Hiệu ứng Spring',
    code: `\n// const scale = spring({ frame: useCurrentFrame(), fps: 30, config: { damping: 12 } });\n`,
  },
  {
    label: '+ Mũi tên Giỏ hàng',
    code: `\n<CartArrowCTA text="Chốt đơn ngay tại giỏ hàng vàng!" />\n`,
  },
];

export const CodeStudioScreen: React.FC<CodeStudioScreenProps> = ({
  project,
  onProjectUpdated,
  onGoDiscovery,
}) => {
  const [code, setCode] = useState('');
  const [filePath, setFilePath] = useState('');
  const [saving, setSaving] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [statusText, setStatusText] = useState('');

  useEffect(() => {
    if (!project) return;
    studioApi
      .getProjectCode(project.project_id)
      .then((res) => {
        setCode(res.code);
        setFilePath(res.file_path);
      })
      .catch((err) => setStatusText(err?.message || 'Không tải được code'));
  }, [project?.project_id]);

  const scenes = project?.script?.scenes || [];
  const totalFrames = useMemo(() => {
    if (!scenes.length) return 180;
    const sec = scenes.reduce((acc, s) => acc + (s.duration_sec || 4), 0);
    return Math.max(90, Math.round(sec * 30));
  }, [scenes]);

  if (!project) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-4">
        <Code2 className="w-12 h-12 text-sky-400" />
        <h2 className="text-xl font-extrabold text-slate-100">
          Chưa có Project nào được mở trong Code Studio
        </h2>
        <p className="text-sm text-slate-400 max-w-md">
          Chọn một sản phẩm ở màn hình <b>1. Khám phá SP</b> rồi bấm <b>Code Video</b>{' '}
          (hoặc chuyển sang từ màn hình kịch bản AI) để code trực tiếp bằng React/Remotion.
        </p>
        <button
          onClick={onGoDiscovery}
          className="bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-sm px-5 py-2.5 rounded-xl"
        >
          Chọn Sản phẩm ngay
        </button>
      </div>
    );
  }

  const handleSaveCode = async () => {
    setSaving(true);
    setStatusText('');
    try {
      await studioApi.saveProjectCode(project.project_id, code);
      setStatusText('Đã lưu & kích hoạt Vite Hot-Reload!');
    } catch (err: any) {
      setStatusText(err?.message || 'Lỗi lưu code');
    } finally {
      setSaving(false);
    }
  };

  const handleRender = async () => {
    setRendering(true);
    setStatusText('Đang bundle & render MP4 1080×1920 bằng Remotion...');
    try {
      await studioApi.saveProjectCode(project.project_id, code);
      const res = await studioApi.renderProjectMp4(project.project_id);
      onProjectUpdated({ ...project, exported_video_url: res.video_url });
      setStatusText('Render hoàn tất!');
    } catch (err: any) {
      setStatusText(err?.message || 'Render thất bại');
    } finally {
      setRendering(false);
    }
  };

  const gallery = project.local_images.length ? project.local_images : project.product.images;

  return (
    <div className="h-full flex min-h-0 bg-slate-950">
      {/* Left Pane: Full React/Remotion TSX Code Editor */}
      <div className="flex-1 flex flex-col min-w-0 border-r border-slate-800">
        {/* Editor Toolbar */}
        <div className="bg-slate-900 border-b border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Code2 className="w-4 h-4 text-sky-400 shrink-0" />
            <span className="text-xs font-bold text-slate-200 truncate">
              {filePath || `${project.project_id}/CustomVideo.tsx`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {window.electronAPI?.isElectron && filePath && (
              <>
                <button
                  onClick={() => window.electronAPI?.openInVSCode(filePath)}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1.5 border border-slate-700"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Mở bằng VS Code
                </button>
                <button
                  onClick={() => window.electronAPI?.openInExplorer(filePath)}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs px-2.5 py-1.5 rounded-lg border border-slate-700"
                  title="Mở thư mục chứa project"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            <button
              onClick={handleSaveCode}
              disabled={saving}
              className="bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold px-3.5 py-1.5 rounded-lg flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Đang lưu...' : 'Lưu & Hot-Reload (Ctrl+S)'}
            </button>
          </div>
        </div>

        {/* Quick Snippet Helper Bar */}
        <div className="bg-slate-900/50 border-b border-slate-800 px-4 py-1.5 flex items-center gap-2 overflow-x-auto">
          <span className="text-[11px] text-slate-500 font-semibold">Chèn nhanh:</span>
          {SNIPPETS.map((sn) => (
            <button
              key={sn.label}
              onClick={() => setCode((prev) => prev + sn.code)}
              className="text-[11px] bg-slate-800 hover:bg-slate-700 text-sky-300 px-2.5 py-1 rounded-md font-medium shrink-0"
            >
              {sn.label}
            </button>
          ))}
          {statusText && (
            <span className="ml-auto text-[11px] text-amber-400 font-semibold truncate">
              {statusText}
            </span>
          )}
        </div>

        {/* Monospace TSX Code Area */}
        <textarea
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
              e.preventDefault();
              handleSaveCode();
            }
          }}
          spellCheck={false}
          className="flex-1 w-full bg-[#070b14] text-sky-100 font-mono text-[13px] leading-relaxed p-4 outline-none resize-none"
        />
      </div>

      {/* Right Pane: Live HMR Remotion Player + MP4 Render */}
      <div className="w-[390px] shrink-0 bg-slate-900/60 p-5 flex flex-col items-center justify-between">
        <div className="w-full flex items-center justify-between">
          <span className="text-xs font-extrabold uppercase tracking-wider text-sky-400">
            Live Code Preview (1080×1920)
          </span>
          <span className="text-[11px] text-slate-400">{totalFrames} frames @ 30fps</span>
        </div>

        <div className="rounded-2xl overflow-hidden border-2 border-slate-800 shadow-2xl bg-black">
          <PlayerErrorBoundary>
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
                          badge_text: 'CODE STUDIO',
                          image_index: 0,
                          motion_effect: 'float_spring',
                          duration_sec: 6,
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
          </PlayerErrorBoundary>
        </div>

        <div className="w-full space-y-2">
          <button
            onClick={handleRender}
            disabled={rendering}
            className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 disabled:opacity-50"
          >
            {rendering ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Đang Render từ Code TSX...
              </>
            ) : (
              <>
                <Film className="w-4 h-4" />
                Render Video MP4 từ Code này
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
              ✅ Mở file MP4 đã xuất
            </a>
          )}
        </div>
      </div>
    </div>
  );
};
