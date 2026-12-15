from __future__ import annotations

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
            out.append(DouyinItem(**json.loads(mpath.read_text(encoding="utf-8"))))
        except Exception:
            pass
    return out


def get_douyin_item(video_id: str) -> Optional[DouyinItem]:
    mpath = DOUYIN_DIR / video_id / "meta.json"
    if not mpath.exists():
        return None
    return DouyinItem(**json.loads(mpath.read_text(encoding="utf-8")))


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


async def transform_douyin_video(req: DouyinEditRequest) -> DouyinItem:
    """
    FFmpeg Anti-Duplicate & Remix Pipeline:
    - Trims head/tail
    - Horizontal mirror, zoom-crop, color boost, speed adjustment
    - Optional 9:16 blurred background canvas + bottom Chinese-subtitle mask bar
    - Optional mute original audio + overlay fresh Vietnamese Edge TTS voiceover
    - Strips all source metadata (-map_metadata -1)
    """
    item = get_douyin_item(req.video_id)
    if not item:
        raise ValueError("Không tìm thấy video Douyin trong kho.")

    vdir = DOUYIN_DIR / item.video_id
    raw_mp4 = vdir / "raw.mp4"
    if not raw_mp4.exists():
        raise ValueError("File video gốc không tồn tại trên ổ cứng.")

    dur, _, _, has_orig_audio = _probe_video(raw_mp4)
    start_s = max(0.0, min(req.trim_start_sec, max(0.0, dur - 1.0)))
    keep_dur = max(1.0, dur - start_s - max(0.0, req.trim_end_sec)) if dur > 1.5 else max(1.0, dur)

    # Prepare optional Vietnamese voiceover via Edge TTS
    tts_mp3: Optional[Path] = None
    if req.voiceover_text.strip():
        tts_mp3 = vdir / "voiceover_vi.mp3"
        await synthesize_voice_with_timings(
            text=req.voiceover_text.strip(),
            output_mp3=tts_mp3,
            voice=req.voiceover_voice or "vi-VN-HoaiMyNeural",
            rate="+5%",
        )

    speed = max(0.85, min(1.30, req.speed_factor))
    zoom = max(100.0, min(130.0, req.zoom_percent)) / 100.0

    fg_filters: List[str] = []
    if req.mirror_horizontal:
        fg_filters.append("hflip")
    if zoom > 1.001:
        fg_filters.append(f"scale=trunc(iw*{zoom:.3f}/2)*2:trunc(ih*{zoom:.3f}/2)*2,crop=trunc(iw/{zoom:.3f}/2)*2:trunc(ih/{zoom:.3f}/2)*2")
    if req.color_boost:
        fg_filters.append("eq=contrast=1.05:saturation=1.08:brightness=0.01")
    if abs(speed - 1.0) > 0.005:
        fg_filters.append(f"setpts=PTS/{speed:.4f}")

    # Optional bottom subtitle cover bar (to mask hardcoded Chinese subs cleanly)
    mask_pct = max(0.0, min(28.0, req.bottom_Mask_height_pct))
    if mask_pct > 0.5:
        frac = round(mask_pct / 100.0, 3)
        fg_filters.append(
            f"drawbox=x=0:y=ih*(1-{frac}-0.05):w=iw:h=ih*{frac}:color=black@0.78:t=fill"
        )

    fg_chain = ",".join(fg_filters) if fg_filters else "null"

    if req.canvas_blur_9_16:
        # Build crisp 1080x1920 9:16 layout with blurred ambient backdrop + sharp centered video
        v_complex = (
            f"[0:v]{fg_chain},split=2[fg_raw][bg_raw];"
            f"[bg_raw]scale=1080:1920:force_original_aspect_ratio=increase,"
            f"crop=1080:1920,boxblur=24:4,eq=brightness=-0.12[bg];"
            f"[fg_raw]scale=1020:1760:force_original_aspect_ratio=decrease[fg];"
            f"[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p[vout]"
        )
    else:
        v_complex = (
            f"[0:v]{fg_chain},scale=1080:1920:force_original_aspect_ratio=decrease,"
            f"pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,format=yuv420p[vout]"
        )

    edited_mp4 = vdir / "edited.mp4"
    cmd: List[str] = ["ffmpeg", "-y", "-ss", f"{start_s:.2f}", "-t", f"{keep_dur:.2f}", "-i", str(raw_mp4)]

    if tts_mp3 and tts_mp3.exists():
        cmd.extend(["-i", str(tts_mp3)])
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
        a_filter = f"[0:a]atempo={speed:.4f}[aout]" if abs(speed - 1.0) > 0.005 else "[0:a]anull[aout]"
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

    cmd.extend([
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-c:a",
        "aac",
        "-movflags",
        "+faststart",
        str(edited_mp4),
    ])

    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    if proc.returncode != 0 or not edited_mp4.exists():
        err_tail = (proc.stderr or "FFmpeg failed")[-600:]
        raise RuntimeError(f"Lỗi xử lý FFmpeg: {err_tail}")

    ts = int(dt.datetime.now().timestamp())
    item.edited_video_url = f"{BACKEND_BASE}/workspace/douyin/{item.video_id}/edited.mp4?t={ts}"
    return _save_douyin_meta(item)
