from __future__ import annotations

import asyncio
import datetime as dt
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import List, Optional

import httpx

from app.config import DOUYIN_DIR
from app.models import DouyinEditRequest, DouyinItem
from app.tts_service import synthesize_voice_with_timings
from app.vietsub_service import (
    build_synced_vietsub_dub_wav,
    get_sub_zone_path,
    get_subtitles_path,
    load_subtitles,
    write_vietsub_ass_for_render,
)

BACKEND_BASE = "http://127.0.0.1:8765"

MOBILE_UA = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
)


def _now_iso() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def _probe_video(path: Path) -> tuple[float, int, int, bool]:
    """Return (duration_sec, width, height, has_audio)."""
    try:
        res = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "stream=codec_type,width,height:format=duration",
                "-of",
                "json",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=12,
        )
        if res.returncode == 0:
            data = json.loads(res.stdout)
            dur = float(data.get("format", {}).get("duration") or 0.0)
            w, h = 0, 0
            has_audio = False
            for st in data.get("streams", []):
                if st.get("codec_type") == "video" and w == 0:
                    w = int(st.get("width") or 0)
                    h = int(st.get("height") or 0)
                elif st.get("codec_type") == "audio":
                    has_audio = True
            return round(dur, 2), w, h, has_audio
    except Exception:
        pass
    return 0.0, 0, 0, False


def _save_douyin_meta(item: DouyinItem) -> DouyinItem:
    vdir = DOUYIN_DIR / item.video_id
    vdir.mkdir(parents=True, exist_ok=True)
    (vdir / "meta.json").write_text(
        json.dumps(item.model_dump(), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return item


def list_douyin_items() -> List[DouyinItem]:
    out: List[DouyinItem] = []
    for mpath in sorted(DOUYIN_DIR.glob("*/meta.json"), reverse=True):
        try:
            it = DouyinItem(**json.loads(mpath.read_text(encoding="utf-8")))
            it.has_vietsub = get_subtitles_path(it.video_id).exists()
            out.append(it)
        except Exception:
            pass
    return out


def get_douyin_item(video_id: str) -> Optional[DouyinItem]:
    mpath = DOUYIN_DIR / video_id / "meta.json"
    if not mpath.exists():
        return None
    it = DouyinItem(**json.loads(mpath.read_text(encoding="utf-8")))
    it.has_vietsub = get_subtitles_path(video_id).exists()
    return it


async def _try_direct_douyin_share_extract(url: str, out_mp4: Path) -> tuple[bool, str, str]:
    """
    Attempt lightweight share-page extraction for v.douyin.com / iesdouyin links
    or direct .mp4 stream URLs captured from Electron embedded Douyin webview.
    """
    headers = {"User-Agent": MOBILE_UA, "Referer": "https://www.douyin.com/"}
    async with httpx.AsyncClient(headers=headers, follow_redirects=True, timeout=25.0, verify=False) as client:
        resp = await client.get(url)
        ctype = resp.headers.get("content-type", "").lower()

        # Direct video stream URL (e.g. captured from Electron webview <video> element)
        if "video/" in ctype or url.lower().split("?")[0].endswith(".mp4"):
            if len(resp.content) > 10_000:
                out_mp4.write_bytes(resp.content)
                return True, "Video Douyin đã tải", ""

        html = resp.text
        # Look for _ROUTER_DATA or playwm URL inside mobile share HTML
        m_play = re.search(r'"play_addr"\s*:\s*\{[^}]*"url_list"\s*:\s*\[\s*"([^"]+)"', html)
        video_url = ""
        if m_play:
            video_url = m_play.group(1).encode("utf-8").decode("unicode_escape").replace("playwm", "play")
        else:
            m_wm = re.search(r'https?://[^\s"\'<>]+playwm[^\s"\'<>]*', html)
            if m_wm:
                video_url = m_wm.group(0).encode("utf-8").decode("unicode_escape").replace("playwm", "play")

        title_m = re.search(r'"desc"\s*:\s*"([^"]+)"', html)
        title = title_m.group(1) if title_m else "Video Douyin tham khảo"

        if video_url:
            v_resp = await client.get(video_url)
            if v_resp.status_code == 200 and len(v_resp.content) > 10_000:
                out_mp4.write_bytes(v_resp.content)
                return True, title, ""

    return False, "", ""


def _normalize_douyin_url(url: str) -> str:
    """douyin.com/...?modal_id=123 (video opened as popup on feed/search) -> douyin.com/video/123."""
    m = re.search(r"[?&](?:modal_id|vid)=(\d{8,})", url)
    if m and "douyin.com" in url and "/video/" not in url:
        return f"https://www.douyin.com/video/{m.group(1)}"
    return url


async def download_douyin_video(url: str, title_hint: str = "", cookies: str = "") -> DouyinItem:
    clean_url = re.search(r"https?://[^\s]+", url.strip())
    target_url = clean_url.group(0) if clean_url else url.strip()
    target_url = _normalize_douyin_url(target_url)
    if not target_url:
        raise ValueError("Vui lòng nhập link video Douyin hoặc chọn từ tab trình duyệt Douyin.")

    vid = f"dy_{dt.datetime.now().strftime('%Y%m%d_%H%M%S')}_{hashlib.md5(target_url.encode()).hexdigest()[:6]}"
    vdir = DOUYIN_DIR / vid
    vdir.mkdir(parents=True, exist_ok=True)
    raw_mp4 = vdir / "raw.mp4"

    title = title_hint.strip() or "Video Douyin tham khảo"
    author = "Douyin"

    # 1. Try direct stream / mobile share parser
    ok = False
    try:
        ok, extracted_title, extracted_author = await _try_direct_douyin_share_extract(target_url, raw_mp4)
        if ok and not title_hint and extracted_title:
            title = extracted_title
        if extracted_author:
            author = extracted_author
    except Exception:
        ok = False

    # 2. Try yt-dlp fallback
    if not ok or not raw_mp4.exists():
        # Use the backend's own interpreter (.venv), not whatever `python` is on PATH.
        cmd = [
            sys.executable,
            "-m",
            "yt_dlp",
            "--no-playlist",
            "--no-warnings",
            "-f",
            "mp4/best",
            "-o",
            str(raw_mp4),
        ]
        cookie_file = vdir / "cookies.txt"
        if cookies.strip():
            cookie_file.write_text(cookies, encoding="utf-8")
            cmd += ["--cookies", str(cookie_file)]
        cmd.append(target_url)
        try:
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
        finally:
            cookie_file.unlink(missing_ok=True)
        if proc.returncode != 0 or not raw_mp4.exists():
            # Clean empty dir
            if not raw_mp4.exists():
                try:
                    vdir.rmdir()
                except OSError:
                    pass
            raise ValueError(
                "Không tự tải trực tiếp được link này (Douyin yêu cầu phiên trình duyệt). "
                "Mẹo: Mở tab Khám phá -> Douyin ngay trong App rồi bấm nút [⬇️ Tải & Sửa] để bắt trực tiếp luồng video đang phát, hoặc tải file .mp4 có sẵn lên để chỉnh sửa!"
            )

    dur, w, h, _ = _probe_video(raw_mp4)
    item = DouyinItem(
        video_id=vid,
        title=title[:120],
        author=author,
        source_url=target_url,
        raw_video_url=f"{BACKEND_BASE}/workspace/douyin/{vid}/raw.mp4",
        duration_sec=dur,
        width=w,
        height=h,
        created_at=_now_iso(),
    )
    return _save_douyin_meta(item)


def save_uploaded_douyin_file(filename: str, content: bytes, source_url: str = "") -> DouyinItem:
    vid = f"dy_{dt.datetime.now().strftime('%Y%m%d_%H%M%S')}_{hashlib.md5(filename.encode()).hexdigest()[:6]}"
    vdir = DOUYIN_DIR / vid
    vdir.mkdir(parents=True, exist_ok=True)
    raw_mp4 = vdir / "raw.mp4"
    raw_mp4.write_bytes(content)

    dur, w, h, _ = _probe_video(raw_mp4)
    item = DouyinItem(
        video_id=vid,
        title=re.sub(r"\.mp4$", "", filename, flags=re.I)[:120],
        author="Douyin" if source_url else "Local / Douyin",
        source_url=source_url or "local_upload",
        raw_video_url=f"{BACKEND_BASE}/workspace/douyin/{vid}/raw.mp4",
        duration_sec=dur,
        width=w,
        height=h,
        created_at=_now_iso(),
    )
    return _save_douyin_meta(item)


_CACHED_VIDEO_ENCODER: Optional[List[str]] = None


def _get_fast_h264_encoder_args() -> List[str]:
    """Auto-detect hardware GPU H.264 encoder (NVENC / AMD AMF / Intel QSV) with CPU fallback."""
    global _CACHED_VIDEO_ENCODER
    if _CACHED_VIDEO_ENCODER is not None:
        return list(_CACHED_VIDEO_ENCODER)

    candidates = [
        ("h264_nvenc", ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "23"]),
        ("h264_amf", ["-c:v", "h264_amf", "-quality", "speed", "-rc", "cqp", "-qp_i", "23", "-qp_p", "23"]),
        ("h264_qsv", ["-c:v", "h264_qsv", "-global_quality", "23"]),
    ]
    for name, args in candidates:
        try:
            probe = subprocess.run(
                [
                    "ffmpeg",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "color=black:s=256x256:d=0.1",
                    "-c:v",
                    name,
                    "-f",
                    "null",
                    "-",
                ],
                capture_output=True,
                timeout=6,
            )
            if probe.returncode == 0:
                _CACHED_VIDEO_ENCODER = args
                return list(args)
        except Exception:
            pass

    _CACHED_VIDEO_ENCODER = ["-c:v", "libx264", "-preset", "superfast", "-crf", "23"]
    return list(_CACHED_VIDEO_ENCODER)


async def transform_douyin_video(req: DouyinEditRequest) -> DouyinItem:
    """
    High-speed FFmpeg Anti-Duplicate & Remix Pipeline:
    - Downscales huge 2K/4K 60fps sources early & normalizes to 30fps
    - Uses 144x-faster downsampled bicubic blur backdrop for 9:16 canvas
    - Uses GPU hardware H.264 encoder (AMD AMF / NVENC / QSV) with automatic CPU fallback
    - Runs in background thread without 180s timeout bottleneck on 30-60 min compilations
    """
    item = get_douyin_item(req.video_id)
    if not item:
        raise ValueError("Không tìm thấy video Douyin trong kho.")

    vdir = DOUYIN_DIR / item.video_id
    raw_mp4 = vdir / "raw.mp4"
    if not raw_mp4.exists():
        raise ValueError("File video gốc không tồn tại trên ổ cứng.")

    dur, orig_w, orig_h, has_orig_audio = _probe_video(raw_mp4)
    if orig_w <= 0 or orig_h <= 0:
        orig_w = item.width if item.width > 0 else 720
        orig_h = item.height if item.height > 0 else 1280

    # Deterministic even working resolution (max width 1080) so pixel-accurate delogo/blur matches raw preview 1:1
    scale_r = min(1.0, 1080.0 / max(2, orig_w))
    fw = max(64, (int(round(orig_w * scale_r)) // 2) * 2)
    fh = max(64, (int(round(orig_h * scale_r)) // 2) * 2)

    start_s = max(0.0, min(req.trim_start_sec, max(0.0, dur - 1.0)))
    keep_dur = max(1.0, dur - start_s - max(0.0, req.trim_end_sec)) if dur > 1.5 else max(1.0, dur)
    if req.max_duration_sec and req.max_duration_sec > 0.5:
        keep_dur = min(keep_dur, req.max_duration_sec)

    speed = max(0.85, min(1.30, req.speed_factor))
    zoom = max(100.0, min(130.0, req.zoom_percent)) / 100.0

    # Persist user's chosen Chinese subtitle erase zones for this video
    try:
        get_sub_zone_path(item.video_id).write_text(
            json.dumps(
                {
                    "y_pct": round(req.cn_zone_y_pct, 1),
                    "h_pct": round(req.cn_zone_h_pct, 1),
                    "w_pct": round(req.cn_zone_w_pct, 1),
                    "erase_cn_sub": req.erase_cn_sub,
                    "erase_mode": req.erase_mode,
                    "vietsub_lock_to_cn_zone": req.vietsub_lock_to_cn_zone,
                    "erase_top_cn_zone": req.erase_top_cn_zone,
                    "top_zone_y_pct": round(req.top_zone_y_pct, 1),
                    "top_zone_h_pct": round(req.top_zone_h_pct, 1),
                    "top_zone_w_pct": round(req.top_zone_w_pct, 1),
                    "detected": True,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )
    except Exception:
        pass

    # Load saved Vietsub segments if burning hardsub or generating synced Vietnamese dubbing
    segments = load_subtitles(item.video_id) if (req.burn_vietsub or req.dub_with_vietsub) else []

    # Prepare optional audio replacement: either synced Vietsub multi-line dubbing OR single voiceover_text
    tts_audio_path: Optional[Path] = None
    if req.dub_with_vietsub and segments:
        tts_audio_path = await build_synced_vietsub_dub_wav(
            video_id=item.video_id,
            segments=segments,
            trim_start_sec=start_s,
            keep_dur_sec=keep_dur,
            speed_factor=speed,
            voice=req.voiceover_voice or "vi-VN-HoaiMyNeural",
        )
    elif req.voiceover_text.strip():
        tts_mp3 = vdir / "voiceover_vi.mp3"
        await synthesize_voice_with_timings(
            text=req.voiceover_text.strip(),
            output_mp3=tts_mp3,
            voice=req.voiceover_voice or "vi-VN-HoaiMyNeural",
            rate="+5%",
        )
        tts_audio_path = tts_mp3

    # Compute exact Y center on the final 1080x1920 canvas corresponding to the erased Chinese subtitle zone
    target_center_y_px: Optional[int] = None
    if req.vietsub_lock_to_cn_zone:
        cy_norm = (req.cn_zone_y_pct + req.cn_zone_h_pct * 0.5) / 100.0
        cy_after_zoom = max(0.04, min(0.96, 0.5 + (cy_norm - 0.5) * zoom))
        box_max_w = 1020.0 if req.canvas_blur_9_16 else 1080.0
        box_max_h = 1760.0 if req.canvas_blur_9_16 else 1920.0
        fit_scale = min(box_max_w / fw, box_max_h / fh)
        fg_h_on_canvas = fh * fit_scale
        fg_top_on_canvas = (1920.0 - fg_h_on_canvas) * 0.5
        target_center_y_px = int(round(fg_top_on_canvas + cy_after_zoom * fg_h_on_canvas))

    # Prepare .ass hardsub file inside vdir (relative filename avoids Windows drive-colon FFmpeg escaping issues!)
    ass_filename = "_render_vietsub.ass"
    ass_path = vdir / ass_filename
    has_ass = False
    if req.burn_vietsub and segments:
        has_ass = write_vietsub_ass_for_render(
            segments=segments,
            out_ass_path=ass_path,
            trim_start_sec=start_s,
            keep_dur_sec=keep_dur,
            speed_factor=speed,
            style_mode=req.vietsub_style,
            color_mode=req.vietsub_color,
            font_size=req.vietsub_font_size,
            margin_v=req.vietsub_margin_v,
            target_center_y_px=target_center_y_px,
        )

    def _make_clamped_rect(y_pct: float, h_pct: float, w_pct: float) -> tuple[int, int, int, int]:
        wp = max(20.0, min(98.0, w_pct)) / 100.0
        hp = max(3.5, min(42.0, h_pct)) / 100.0
        yp = max(0.5, min(96.0, y_pct)) / 100.0
        rw = int(round(fw * wp))
        rx = int(round((fw - rw) * 0.5))
        ry = int(round(fh * yp))
        rh = int(round(fh * hp))
        # Keep >= 4px margin from frame borders and even integers for FFmpeg delogo + yuv420p crop/overlay
        rx = max(4, min(fw - 20, (rx // 2) * 2))
        ry = max(4, min(fh - 20, (ry // 2) * 2))
        rw = max(16, min(fw - rx - 4, (rw // 2) * 2))
        rh = max(12, min(fh - ry - 4, (rh // 2) * 2))
        return rx, ry, rw, rh

    erase_rects: List[tuple[int, int, int, int]] = []
    if req.erase_cn_sub:
        erase_rects.append(_make_clamped_rect(req.cn_zone_y_pct, req.cn_zone_h_pct, req.cn_zone_w_pct))
    if req.erase_top_cn_zone:
        erase_rects.append(_make_clamped_rect(req.top_zone_y_pct, req.top_zone_h_pct, req.top_zone_w_pct))

    post_filters: List[str] = []
    if req.mirror_horizontal:
        post_filters.append("hflip")
    if zoom > 1.001:
        post_filters.append(
            f"scale=trunc(iw*{zoom:.3f}/2)*2:trunc(ih*{zoom:.3f}/2)*2,"
            f"crop=trunc(iw/{zoom:.3f}/2)*2:trunc(ih/{zoom:.3f}/2)*2"
        )
    if req.color_boost:
        post_filters.append("eq=contrast=1.05:saturation=1.08:brightness=0.01")
    if abs(speed - 1.0) > 0.005:
        post_filters.append(f"setpts=PTS/{speed:.4f}")

    # Legacy optional bottom cover bar
    mask_pct = max(0.0, min(28.0, req.bottom_Mask_height_pct))
    if mask_pct > 0.5:
        frac = round(mask_pct / 100.0, 3)
        post_filters.append(
            f"drawbox=x=0:y=ih*(1-{frac}-0.05):w=iw:h=ih*{frac}:color=black@0.78:t=fill"
        )

    # Build source + Chinese subtitle erase chain BEFORE hflip/zoom/canvas so zone % matches raw video 1:1
    if erase_rects and req.erase_mode == "inpaint_blur":
        delogo_part = ",".join(f"delogo=x={rx}:y={ry}:w={rw}:h={rh}" for rx, ry, rw, rh in erase_rects)
        stages = [f"[0:v]fps=30,scale={fw}:{fh},{delogo_part}[er0]"]
        for idx, (rx, ry, rw, rh) in enumerate(erase_rects):
            stages.append(f"[er{idx}]split=2[eb{idx}][ep{idx}]")
            stages.append(
                f"[ep{idx}]crop={rw}:{rh}:{rx}:{ry},gblur=sigma=10,eq=brightness=-0.05[eg{idx}]"
            )
            stages.append(f"[eb{idx}][eg{idx}]overlay={rx}:{ry}[er{idx + 1}]")
        post_chain = ",".join(post_filters) if post_filters else "null"
        fg_prefix = ";".join(stages) + f";[er{len(erase_rects)}]{post_chain}"
    else:
        lead_filters: List[str] = ["fps=30", f"scale={fw}:{fh}"]
        if erase_rects:
            if req.erase_mode == "solid_box":
                for rx, ry, rw, rh in erase_rects:
                    lead_filters.append(f"drawbox=x={rx}:y={ry}:w={rw}:h={rh}:color=black@0.90:t=fill")
            else:
                for rx, ry, rw, rh in erase_rects:
                    lead_filters.append(f"delogo=x={rx}:y={ry}:w={rw}:h={rh}")
        lead_filters.extend(post_filters)
        fg_prefix = f"[0:v]{','.join(lead_filters)}"

    ass_tail = f",ass={ass_filename}" if has_ass else ""

    if req.canvas_blur_9_16:
        # Fast-blur technique: blur at 90x160 then bicubic-upscale to 1080x1920 (~100x faster than 1080x1920 boxblur!)
        v_complex = (
            f"{fg_prefix},split=2[fg_raw][bg_raw];"
            f"[bg_raw]scale=90:160:force_original_aspect_ratio=increase,"
            f"crop=90:160,boxblur=5:2,eq=brightness=-0.12,scale=1080:1920:flags=bicubic[bg];"
            f"[fg_raw]scale=1020:1760:force_original_aspect_ratio=decrease[fg];"
            f"[bg][fg]overlay=(W-w)/2:(H-h)/2{ass_tail},format=yuv420p[vout]"
        )
    else:
        v_complex = (
            f"{fg_prefix},scale=1080:1920:force_original_aspect_ratio=decrease,"
            f"pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black{ass_tail},format=yuv420p[vout]"
        )

    edited_mp4 = vdir / "edited.mp4"

    def _build_cmd(v_enc_args: List[str]) -> List[str]:
        cmd: List[str] = [
            "ffmpeg",
            "-y",
            "-ss",
            f"{start_s:.2f}",
            "-t",
            f"{keep_dur:.2f}",
            "-i",
            str(raw_mp4),
        ]
        if tts_audio_path and tts_audio_path.exists():
            cmd.extend(["-i", str(tts_audio_path)])
            # If user unchecked mute_original_audio, mix soft original BGM/SFX beneath Vietnamese dubbing!
            bgm_vol = max(0.0, min(0.6, req.original_bgm_volume))
            if not req.mute_original_audio and has_orig_audio and bgm_vol > 0.01:
                orig_tempo = f"atempo={speed:.4f}," if abs(speed - 1.0) > 0.005 else ""
                a_mix = (
                    f"[0:a]{orig_tempo}volume={bgm_vol:.2f}[bg_a];"
                    f"[1:a]volume=1.15[dub_a];"
                    f"[bg_a][dub_a]amix=inputs=2:duration=first:dropout_transition=0[aout]"
                )
                cmd.extend([
                    "-filter_complex",
                    f"{v_complex};{a_mix}",
                    "-map",
                    "[vout]",
                    "-map",
                    "[aout]",
                ])
            else:
                cmd.extend([
                    "-filter_complex",
                    v_complex,
                    "-map",
                    "[vout]",
                    "-map",
                    "1:a:0",
                    "-shortest",
                ])
        elif not req.mute_original_audio and has_orig_audio:
            a_filter = (
                f"[0:a]atempo={speed:.4f}[aout]"
                if abs(speed - 1.0) > 0.005
                else "[0:a]anull[aout]"
            )
            cmd.extend([
                "-filter_complex",
                f"{v_complex};{a_filter}",
                "-map",
                "[vout]",
                "-map",
                "[aout]",
            ])
        else:
            cmd.extend(["-filter_complex", v_complex, "-map", "[vout]", "-an"])

        if req.strip_metadata:
            cmd.extend(["-map_metadata", "-1"])

        cmd.extend(v_enc_args)
        cmd.extend([
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
            str(edited_mp4),
        ])
        return cmd

    primary_enc = _get_fast_h264_encoder_args()
    proc = await asyncio.to_thread(
        subprocess.run,
        _build_cmd(primary_enc),
        cwd=str(vdir),
        capture_output=True,
        text=True,
        timeout=3600,
    )

    # Fallback to CPU libx264 if GPU encoder failed for any driver reason
    if proc.returncode != 0 and primary_enc[1] != "libx264":
        cpu_enc = ["-c:v", "libx264", "-preset", "superfast", "-crf", "23"]
        proc = await asyncio.to_thread(
            subprocess.run,
            _build_cmd(cpu_enc),
            cwd=str(vdir),
            capture_output=True,
            text=True,
            timeout=3600,
        )

    if proc.returncode != 0 or not edited_mp4.exists():
        err_tail = (proc.stderr or "FFmpeg failed")[-600:]
        raise RuntimeError(f"Lỗi xử lý FFmpeg: {err_tail}")

    ts = int(dt.datetime.now().timestamp())
    item.edited_video_url = f"{BACKEND_BASE}/workspace/douyin/{item.video_id}/edited.mp4?t={ts}"
    return _save_douyin_meta(item)
