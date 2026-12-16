import { ProductInfo, SceneItem, WordTimingItem } from '../remotion/types';

export const API_BASE = 'http://127.0.0.1:8765';

export interface StudioSettings {
  llm_provider: string;
  gemini_api_key: string;
  gemini_model: string;
  openai_base_url: string;
  openai_api_key: string;
  openai_model: string;
  default_voice: string;
  default_voice_rate: string;
  shopee_app_id: string;
  shopee_app_secret: string;
  accesstrade_token: string;
  tiktok_shop_token: string;
}

export interface VideoScript {
  hook_style: string;
  target_duration_sec: number;
  title_hook: string;
  scenes: SceneItem[];
  caption: string;
  hashtags: string[];
  token_usage_estimate: number;
  used_provider: string;
}

export interface ProjectData {
  project_id: string;
  created_at: string;
  updated_at: string;
  product: ProductInfo;
  local_images: string[];
  script?: VideoScript | null;
  voice_url?: string | null;
  voice_duration_sec: number;
  words_timing: WordTimingItem[];
  exported_video_url?: string | null;
}

export interface SubtitleSegment {
  id: number;
  start_sec: number;
  end_sec: number;
  text_origin: string;
  text_vi: string;
}

export interface ChineseSubZone {
  y_pct: number;
  h_pct: number;
  w_pct: number;
  detected?: boolean;
  erase_cn_sub?: boolean;
  erase_mode?: 'inpaint_blur' | 'delogo' | 'solid_box';
  vietsub_lock_to_cn_zone?: boolean;
  erase_top_cn_zone?: boolean;
  top_zone_y_pct?: number;
  top_zone_h_pct?: number;
  top_zone_w_pct?: number;
}

export interface DouyinSubtitlesResponse {
  video_id: string;
  segments: SubtitleSegment[];
  srt_url?: string | null;
  sub_zone?: ChineseSubZone | null;
}

export interface DouyinItem {
  video_id: string;
  title: string;
  author: string;
  source_url: string;
  raw_video_url: string;
  edited_video_url?: string | null;
  duration_sec: number;
  width: number;
  height: number;
  has_vietsub?: boolean;
  created_at: string;
}

export interface DouyinEditRequest {
  video_id: string;
  trim_start_sec: number;
  trim_end_sec: number;
  max_duration_sec?: number;
  mirror_horizontal: boolean;
  zoom_percent: number;
  speed_factor: number;
  canvas_blur_9_16: boolean;
  top_banner_text: string;
  bottom_Mask_height_pct: number;
  color_boost: boolean;
  mute_original_audio: boolean;
  voiceover_text: string;
  voiceover_voice: string;
  strip_metadata: boolean;
  burn_vietsub?: boolean;
  vietsub_style?: string;
  vietsub_color?: string;
  vietsub_font_size?: number;
  vietsub_margin_v?: number;
  erase_cn_sub?: boolean;
  erase_mode?: 'inpaint_blur' | 'delogo' | 'solid_box';
  cn_zone_y_pct?: number;
  cn_zone_h_pct?: number;
  cn_zone_w_pct?: number;
  vietsub_lock_to_cn_zone?: boolean;
  erase_top_cn_zone?: boolean;
  top_zone_y_pct?: number;
  top_zone_h_pct?: number;
  top_zone_w_pct?: number;
  dub_with_vietsub?: boolean;
  original_bgm_volume?: number;
}

declare global {
  interface Window {
    electronAPI?: {
      isElectron: boolean;
      openInExplorer: (path: string) => Promise<boolean>;
      openInVSCode: (path: string) => Promise<boolean>;
      fetchVideo?: (url: string) => Promise<Uint8Array>;
      saveDouyinStream?: (payload: {
        urls: string[];
        pageUrl: string;
        title: string;
        videoId?: string;
      }) => Promise<DouyinItem>;
      getDouyinCookies?: () => Promise<string>;
    };
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `Lỗi HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data?.detail) msg = String(data.detail);
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const studioApi = {
  getHealth: () => apiFetch<{ status: string }>('/api/health'),
  getSettings: () => apiFetch<StudioSettings>('/api/settings'),
  saveSettings: (s: StudioSettings) =>
    apiFetch<StudioSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(s),
    }),

  searchProducts: (platform: string, keyword: string, mode: string) =>
    apiFetch<ProductInfo[]>('/api/discovery/search', {
      method: 'POST',
      body: JSON.stringify({ platform, keyword, mode, limit: 12 }),
    }),
  parseProductUrl: (url: string, platform = 'auto') =>
    apiFetch<ProductInfo>('/api/discovery/parse-url', {
      method: 'POST',
      body: JSON.stringify({ url, platform }),
    }),

  listProjects: () => apiFetch<ProjectData[]>('/api/projects'),
  createProject: (product: ProductInfo) =>
    apiFetch<ProjectData>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(product),
    }),
  generateScript: (params: {
    project_id: string;
    hook_style: string;
    target_duration_sec: number;
    custom_angle: string;
  }) =>
    apiFetch<ProjectData>('/api/projects/generate-script', {
      method: 'POST',
      body: JSON.stringify(params),
    }),
  updateScript: (projectId: string, script: VideoScript) =>
    apiFetch<ProjectData>(`/api/projects/${projectId}/script`, {
      method: 'PUT',
      body: JSON.stringify(script),
    }),
  generateVoice: (project_id: string, voice: string, rate = '+5%') =>
    apiFetch<ProjectData>('/api/projects/generate-voice', {
      method: 'POST',
      body: JSON.stringify({ project_id, voice, rate }),
    }),
  getProjectCode: (projectId: string) =>
    apiFetch<{ project_id: string; code: string; file_path: string }>(
      `/api/projects/${projectId}/code`
    ),
  saveProjectCode: (projectId: string, code: string) =>
    apiFetch<{ saved: boolean }>(`/api/projects/${projectId}/code`, {
      method: 'PUT',
      body: JSON.stringify({ code }),
    }),
  renderProjectMp4: (projectId: string) =>
    apiFetch<{ project_id: string; video_url: string }>(
      `/api/projects/${projectId}/render`,
      { method: 'POST' }
    ),

  listDouyin: () => apiFetch<DouyinItem[]>('/api/douyin'),
  downloadDouyin: (url: string, title_hint = '', cookies = '') =>
    apiFetch<DouyinItem>('/api/douyin/download', {
      method: 'POST',
      body: JSON.stringify({ url, title_hint, cookies }),
    }),
  uploadDouyinFile: (file: File, sourceUrl = '') => {
    const fd = new FormData();
    fd.append('file', file);
    if (sourceUrl) fd.append('source_url', sourceUrl);
    return apiFetch<DouyinItem>('/api/douyin/upload', {
      method: 'POST',
      body: fd,
    });
  },
  transformDouyin: (payload: DouyinEditRequest) =>
    apiFetch<DouyinItem>('/api/douyin/transform', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getDouyinSubtitles: (videoId: string) =>
    apiFetch<DouyinSubtitlesResponse>(`/api/douyin/${videoId}/subtitles`),
  saveDouyinSubtitles: (videoId: string, segments: SubtitleSegment[]) =>
    apiFetch<DouyinSubtitlesResponse>(`/api/douyin/${videoId}/subtitles`, {
      method: 'PUT',
      body: JSON.stringify({ segments }),
    }),
  transcribeDouyin: (params: {
    video_id: string;
    trim_start_sec: number;
    max_duration_sec: number;
    model_size: string;
    source_lang: string;
  }) =>
    apiFetch<DouyinSubtitlesResponse>('/api/douyin/transcribe', {
      method: 'POST',
      body: JSON.stringify(params),
    }),
  detectDouyinSubZone: (
    videoId: string,
    trimStartSec = 0,
    maxDurationSec = 0
  ) =>
    apiFetch<{ video_id: string; sub_zone: ChineseSubZone }>(
      `/api/douyin/${videoId}/detect-sub-zone?trim_start_sec=${trimStartSec}&max_duration_sec=${maxDurationSec}`,
      { method: 'POST' }
    ),
};
