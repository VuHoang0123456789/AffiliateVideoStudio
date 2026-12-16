from __future__ import annotations

import asyncio
import logging
from typing import List

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import StudioSettings, WORKSPACE_DIR, load_settings, save_settings
from app.discovery import (
    get_starter_products,
    parse_product_from_url,
    search_accesstrade_api,
    search_shopee_affiliate_api,
)
from app.douyin_service import (
    download_douyin_video,
    list_douyin_items,
    save_uploaded_douyin_file,
    transform_douyin_video,
)
from app.llm_service import generate_affiliate_script
from app.models import (
    DouyinDownloadRequest,
    DouyinEditRequest,
    DouyinItem,
    DouyinSubtitlesPayload,
    DouyinTranscribeRequest,
    GenerateScriptRequest,
    GenerateVoiceRequest,
    ParseProductUrlRequest,
    ProductItem,
    ProjectData,
    SaveCodeRequest,
    SearchProductsRequest,
    VideoScript,
)
from app.project_service import (
    BACKEND_BASE,
    _project_dir,
    align_scenes_to_voice_duration,
    create_project_from_product,
    generate_default_tsx_code,
    get_project,
    get_project_code,
    list_projects,
    render_project_mp4,
    save_project,
    update_project_code,
)
from app.tts_service import synthesize_voice_with_timings
from app.vietsub_service import (
    detect_chinese_subtitle_zone,
    load_saved_sub_zone,
    load_subtitles,
    save_subtitles,
    transcribe_and_translate_douyin,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("affiliate-video-studio")

app = FastAPI(title="AffiliateVideoStudio Backend", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/workspace", StaticFiles(directory=str(WORKSPACE_DIR)), name="workspace")

VOICES = [
    {"id": "vi-VN-HoaiMyNeural", "name": "Hoài My (Nữ - Review tự nhiên)"},
    {"id": "vi-VN-NamMinhNeural", "name": "Nam Minh (Nam - Review công nghệ/đồ gia dụng)"},
]


@app.get("/api/health")
async def health():
    return {"status": "ok", "service": "AffiliateVideoStudio Backend"}


@app.get("/api/voices")
async def api_voices():
    return VOICES


@app.get("/api/settings", response_model=StudioSettings)
async def api_get_settings():
    return load_settings()


@app.put("/api/settings", response_model=StudioSettings)
async def api_put_settings(payload: StudioSettings):
    return save_settings(payload)


# ------------------------------------------------------------------
# SCREEN 1: DISCOVERY HUB (Dual-mode: No Account & With Account)
# ------------------------------------------------------------------
@app.post("/api/discovery/search", response_model=List[ProductItem])
async def api_search_products(req: SearchProductsRequest):
    settings = load_settings()
    try:
        if req.mode == "with_account":
            if req.platform == "shopee":
                return await search_shopee_affiliate_api(req.keyword, req.limit, settings)
            return await search_accesstrade_api(req.platform, req.keyword, req.limit, settings)
        return get_starter_products(req.platform, req.keyword)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.exception("Search failed")
        raise HTTPException(status_code=502, detail=f"Lỗi tìm kiếm sản phẩm: {exc}")


@app.post("/api/discovery/parse-url", response_model=ProductItem)
async def api_parse_product_url(req: ParseProductUrlRequest):
    try:
        return await parse_product_from_url(req.url, req.platform)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Không đọc được URL sản phẩm: {exc}")


# ------------------------------------------------------------------
# SCREEN 2 & 3: PROJECTS, AI SCRIPT, EDGE TTS, & REMOTION CODE STUDIO
# ------------------------------------------------------------------
@app.get("/api/projects", response_model=List[ProjectData])
async def api_list_projects():
    return list_projects()


@app.post("/api/projects", response_model=ProjectData)
async def api_create_project(product: ProductItem):
    return await create_project_from_product(product)


@app.get("/api/projects/{project_id}", response_model=ProjectData)
async def api_get_project(project_id: str):
    proj = get_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Không tìm thấy project")
    return proj


@app.post("/api/projects/generate-script", response_model=ProjectData)
async def api_generate_script(req: GenerateScriptRequest):
    proj = get_project(req.project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Không tìm thấy project")
    settings = load_settings()
    try:
        script = await generate_affiliate_script(
            product=proj.product,
            hook_style=req.hook_style,
            target_duration_sec=req.target_duration_sec,
            custom_angle=req.custom_angle,
            settings=settings,
            previous_script=proj.script,
        )
        proj.script = script
        save_project(proj)
        # Refresh generated TSX template if user hasn't customized or to sync new scenes
        code = generate_default_tsx_code(proj)
        update_project_code(proj.project_id, code)
        return proj
    except Exception as exc:
        logger.exception("Script generation failed")
        raise HTTPException(status_code=500, detail=f"Lỗi AI viết kịch bản: {exc}")


@app.put("/api/projects/{project_id}/script", response_model=ProjectData)
async def api_update_script(project_id: str, script: VideoScript):
    proj = get_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Không tìm thấy project")
    proj.script = script
    return save_project(proj)


@app.post("/api/projects/generate-voice", response_model=ProjectData)
async def api_generate_voice(req: GenerateVoiceRequest):
    proj = get_project(req.project_id)
    if not proj or not proj.script:
        raise HTTPException(status_code=400, detail="Hãy tạo kịch bản trước khi sinh giọng đọc.")

    full_narration = " ".join(s.narration.strip() for s in proj.script.scenes if s.narration.strip())
    out_mp3 = _project_dir(proj.project_id) / "assets" / "voice.mp3"

    try:
        dur_sec, timings = await synthesize_voice_with_timings(
            text=full_narration,
            output_mp3=out_mp3,
            voice=req.voice,
            rate=req.rate,
        )
        ts = int(asyncio.get_event_loop().time() * 1000)
        proj.voice_url = f"{BACKEND_BASE}/workspace/projects/{proj.project_id}/assets/voice.mp3?t={ts}"
        proj.voice_duration_sec = dur_sec
        proj.words_timing = timings
        align_scenes_to_voice_duration(proj)
        return save_project(proj)
    except Exception as exc:
        logger.exception("Voice synthesis failed")
        raise HTTPException(status_code=500, detail=f"Lỗi tạo giọng đọc Edge TTS: {exc}")


@app.get("/api/projects/{project_id}/code")
async def api_get_code(project_id: str):
    try:
        code = get_project_code(project_id)
        code_path = str(_project_dir(project_id) / "CustomVideo.tsx")
        return {"project_id": project_id, "code": code, "file_path": code_path}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.put("/api/projects/{project_id}/code")
async def api_put_code(project_id: str, req: SaveCodeRequest):
    code = update_project_code(project_id, req.code)
    return {"project_id": project_id, "saved": True, "length": len(code)}


@app.post("/api/projects/{project_id}/render")
async def api_render_project(project_id: str):
    try:
        video_url = await asyncio.to_thread(render_project_mp4, project_id)
        return {"project_id": project_id, "video_url": video_url}
    except Exception as exc:
        logger.exception("Render failed")
        raise HTTPException(status_code=500, detail=str(exc))


# ------------------------------------------------------------------
# SCREEN 4: DOUYIN DOWNLOADER & ANTI-DUPLICATE FFMPEG EDITOR
# ------------------------------------------------------------------
@app.get("/api/douyin", response_model=List[DouyinItem])
async def api_list_douyin():
    return list_douyin_items()


@app.post("/api/douyin/download", response_model=DouyinItem)
async def api_download_douyin(req: DouyinDownloadRequest):
    try:
        return await download_douyin_video(req.url, req.title_hint, req.cookies)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        logger.exception("Douyin download error")
        raise HTTPException(status_code=500, detail=f"Lỗi tải video Douyin: {exc}")


@app.post("/api/douyin/upload", response_model=DouyinItem)
async def api_upload_douyin(file: UploadFile = File(...), source_url: str = Form("")):
    content = await file.read()
    if len(content) < 1000:
        raise HTTPException(status_code=400, detail="File video không hợp lệ hoặc rỗng.")
    return save_uploaded_douyin_file(file.filename or "douyin_video.mp4", content, source_url)


@app.post("/api/douyin/transform", response_model=DouyinItem)
async def api_transform_douyin(req: DouyinEditRequest):
    try:
        return await transform_douyin_video(req)
    except Exception as exc:
        logger.exception("Douyin FFmpeg transform failed")
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/api/douyin/{video_id}/subtitles")
async def api_get_douyin_subtitles(video_id: str):
    segs = load_subtitles(video_id)
    srt_url = (
        f"{BACKEND_BASE}/workspace/douyin/{video_id}/vietsub.srt"
        if segs
        else None
    )
    return {
        "video_id": video_id,
        "segments": segs,
        "srt_url": srt_url,
        "sub_zone": load_saved_sub_zone(video_id),
    }


@app.post("/api/douyin/{video_id}/detect-sub-zone")
async def api_detect_douyin_sub_zone(video_id: str, trim_start_sec: float = 0.0, max_duration_sec: float = 0.0):
    try:
        zone = await detect_chinese_subtitle_zone(
            video_id=video_id,
            trim_start_sec=trim_start_sec,
            max_duration_sec=max_duration_sec,
        )
        return {"video_id": video_id, "sub_zone": zone}
    except Exception as exc:
        logger.exception("Detect Chinese subtitle zone failed")
        raise HTTPException(status_code=500, detail=f"Lỗi tự dò vùng chữ Trung: {exc}")


@app.put("/api/douyin/{video_id}/subtitles")
async def api_put_douyin_subtitles(video_id: str, payload: DouyinSubtitlesPayload):
    saved = save_subtitles(video_id, payload.segments)
    return {
        "video_id": video_id,
        "segments": saved,
        "srt_url": f"{BACKEND_BASE}/workspace/douyin/{video_id}/vietsub.srt",
        "sub_zone": load_saved_sub_zone(video_id),
    }


@app.post("/api/douyin/transcribe")
async def api_transcribe_douyin(req: DouyinTranscribeRequest):
    try:
        segs = await transcribe_and_translate_douyin(
            video_id=req.video_id,
            trim_start_sec=req.trim_start_sec,
            max_duration_sec=req.max_duration_sec,
            model_size=req.model_size,
            source_lang=req.source_lang,
        )
        return {
            "video_id": req.video_id,
            "segments": segs,
            "srt_url": f"{BACKEND_BASE}/workspace/douyin/{req.video_id}/vietsub.srt",
            "sub_zone": load_saved_sub_zone(req.video_id),
        }
    except Exception as exc:
        logger.exception("Douyin Vietsub transcription failed")
        raise HTTPException(status_code=500, detail=f"Lỗi tách lời & dịch Vietsub: {exc}")
