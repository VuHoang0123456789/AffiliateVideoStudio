from __future__ import annotations

from typing import List, Optional
from pydantic import BaseModel, Field


class ProductItem(BaseModel):
    id: str
    platform: str  # "shopee" | "tiktok" | "manual"
    title: str
    price: str = ""
    original_price: str = ""
    discount_badge: str = ""
    sold_count: str = ""
    commission_rate: str = ""
    affiliate_url: str = ""
    source_url: str = ""
    description: str = ""
    highlights: List[str] = Field(default_factory=list)
    reviews: List[str] = Field(default_factory=list)
    images: List[str] = Field(default_factory=list)
    video_url: Optional[str] = None


class WordTiming(BaseModel):
    word: str
    start_ms: int
    end_ms: int


class ScriptScene(BaseModel):
    scene_id: int
    role: str  # "hook" | "problem" | "feature" | "proof" | "cta"
    narration: str
    on_screen_text: str
    badge_text: str = ""
    image_index: int = 0
    motion_effect: str = "zoom_in"  # "zoom_in" | "pan_up" | "float_spring" | "split_card"
    duration_sec: float = 4.0


class VideoScript(BaseModel):
    hook_style: str = "pain_solution"
    target_duration_sec: int = 25
    title_hook: str
    scenes: List[ScriptScene]
    caption: str = ""
    hashtags: List[str] = Field(default_factory=list)
    token_usage_estimate: int = 0
    used_provider: str = "template"


class ProjectData(BaseModel):
    project_id: str
    created_at: str
    updated_at: str
    product: ProductItem
    local_images: List[str] = Field(default_factory=list)
    script: Optional[VideoScript] = None
    voice_url: Optional[str] = None
    voice_duration_sec: float = 0.0
    words_timing: List[WordTiming] = Field(default_factory=list)
    exported_video_url: Optional[str] = None


class SearchProductsRequest(BaseModel):
    platform: str = "shopee"  # "shopee" | "tiktok"
    keyword: str = ""
    mode: str = "no_account"  # "no_account" | "with_account"
    limit: int = 12


class ParseProductUrlRequest(BaseModel):
    url: str
    platform: str = "auto"


class GenerateScriptRequest(BaseModel):
    project_id: str
    hook_style: str = "pain_solution"  # "pain_solution" | "top_3_reasons" | "flash_sale" | "honest_review"
    target_duration_sec: int = 25
    custom_angle: str = ""


class GenerateVoiceRequest(BaseModel):
    project_id: str
    voice: str = "vi-VN-HoaiMyNeural"
    rate: str = "+5%"


class SaveCodeRequest(BaseModel):
    code: str


class DouyinDownloadRequest(BaseModel):
    url: str
    title_hint: str = ""
    cookies: str = ""  # Netscape cookie file text from the embedded browser session


class SubtitleSegment(BaseModel):
    id: int
    start_sec: float
    end_sec: float
    text_origin: str = ""
    text_vi: str = ""


class DouyinTranscribeRequest(BaseModel):
    video_id: str
    trim_start_sec: float = 0.0
    max_duration_sec: float = 0.0  # 0 = full video
    model_size: str = "base"       # "base" (nhanh ~145MB) | "small" (chuẩn hơn ~460MB)
    source_lang: str = "zh"        # "zh" | "auto" | "en"


class DouyinSubtitlesPayload(BaseModel):
    segments: List[SubtitleSegment] = Field(default_factory=list)


class DouyinItem(BaseModel):
    video_id: str
    title: str
    author: str = ""
    source_url: str = ""
    raw_video_url: str
    edited_video_url: Optional[str] = None
    duration_sec: float = 0.0
    width: int = 0
    height: int = 0
    has_vietsub: bool = False
    created_at: str


class DouyinEditRequest(BaseModel):
    video_id: str
    trim_start_sec: float = 0.3
    trim_end_sec: float = 0.3
    max_duration_sec: float = 0.0  # 0 = full video, >0 = export clip of N seconds from trim_start_sec
    mirror_horizontal: bool = True
    zoom_percent: float = 105.0  # 100 - 125
    speed_factor: float = 1.04   # 0.9 - 1.25
    canvas_blur_9_16: bool = True
    top_banner_text: str = ""
    bottom_Mask_height_pct: float = 0.0  # Blur/cover hardcoded Chinese subtitle zone (0 - 25%)
    color_boost: bool = True
    mute_original_audio: bool = True
    voiceover_text: str = ""
    voiceover_voice: str = "vi-VN-HoaiMyNeural"
    strip_metadata: bool = True
    # Vietsub & Synced Dubbing options
    burn_vietsub: bool = False
    vietsub_style: str = "box"      # "box" (hộp đen mờ đè sub Trung) | "outline" (viền đen nổi)
    vietsub_color: str = "yellow"   # "yellow" | "white"
    vietsub_font_size: int = 46     # 34 - 68 (on 1080x1920)
    vietsub_margin_v: int = 250     # 100 - 650 (px from bottom on 1920h)
    dub_with_vietsub: bool = False  # Thuyết minh giọng Việt khớp theo từng câu Vietsub
    original_bgm_volume: float = 0.16  # Âm lượng tiếng nền gốc giữ lại khi thuyết minh (0.0 - 0.5)
