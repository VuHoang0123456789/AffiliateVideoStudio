from __future__ import annotations

import array
import asyncio
import hashlib
import json
import re
import subprocess
import wave
from pathlib import Path
from typing import Dict, List, Optional

import httpx

from app.config import DOUYIN_DIR, StudioSettings, load_settings
from app.models import SubtitleSegment
from app.tts_service import synthesize_voice_with_timings

_WHISPER_CACHE: Dict[str, object] = {}


def get_subtitles_path(video_id: str) -> Path:
    return DOUYIN_DIR / video_id / "subtitles.json"


def load_subtitles(video_id: str) -> List[SubtitleSegment]:
    path = get_subtitles_path(video_id)
    if not path.exists():
        return []
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        return [SubtitleSegment(**item) for item in raw]
    except Exception:
        return []


def save_subtitles(video_id: str, segments: List[SubtitleSegment]) -> List[SubtitleSegment]:
    vdir = DOUYIN_DIR / video_id
    vdir.mkdir(parents=True, exist_ok=True)
    normalized: List[SubtitleSegment] = []
    for idx, seg in enumerate(segments):
        normalized.append(
            SubtitleSegment(
                id=idx + 1,
                start_sec=round(max(0.0, float(seg.start_sec)), 2),
                end_sec=round(max(float(seg.start_sec) + 0.25, float(seg.end_sec)), 2),
                text_origin=seg.text_origin.strip(),
                text_vi=seg.text_vi.strip(),
            )
        )
    get_subtitles_path(video_id).write_text(
        json.dumps([s.model_dump() for s in normalized], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    # Also export standard .srt file alongside subtitles.json for external use
    srt_path = vdir / "vietsub.srt"
    srt_path.write_text(export_srt_string(normalized), encoding="utf-8")
    return normalized


def _format_srt_time(seconds: float) -> str:
    ms_total = max(0, int(round(seconds * 1000)))
    hrs = ms_total // 3_600_000
    ms_total %= 3_600_000
    mins = ms_total // 60_000
    ms_total %= 60_000
    secs = ms_total // 1000
    ms = ms_total % 1000
    return f"{hrs:02d}:{mins:02d}:{secs:02d},{ms:03d}"


def _format_ass_time(seconds: float) -> str:
    cs_total = max(0, int(round(seconds * 100)))
    hrs = cs_total // 360_000
    cs_total %= 360_000
    mins = cs_total // 6_000
    cs_total %= 6_000
    secs = cs_total // 100
    cs = cs_total % 100
    return f"{hrs}:{mins:02d}:{secs:02d}.{cs:02d}"


def export_srt_string(segments: List[SubtitleSegment]) -> str:
    blocks: List[str] = []
    for idx, seg in enumerate(segments, start=1):
        txt = seg.text_vi.strip() or seg.text_origin.strip()
        if not txt:
            continue
        blocks.append(
            f"{idx}\n{_format_srt_time(seg.start_sec)} --> {_format_srt_time(seg.end_sec)}\n{txt}\n"
        )
    return "\n".join(blocks)


def _get_whisper_model(model_size: str):
    from faster_whisper import WhisperModel

    size = model_size if model_size in ("tiny", "base", "small", "medium") else "base"
    if size not in _WHISPER_CACHE:
        _WHISPER_CACHE[size] = WhisperModel(size, device="cpu", compute_type="int8")
    return _WHISPER_CACHE[size]


def _run_whisper_sync(
    wav_path: Path, model_size: str, source_lang: str, offset_sec: float
) -> List[SubtitleSegment]:
    model = _get_whisper_model(model_size)
    lang_arg = None if source_lang in ("", "auto") else source_lang

    segments_iter, _ = model.transcribe(
        str(wav_path),
        language=lang_arg,
        vad_filter=True,
        vad_parameters=dict(min_silence_duration_ms=300),
        beam_size=3,
    )

    results: List[SubtitleSegment] = []
    for seg in segments_iter:
        raw_txt = (seg.text or "").strip()
        if not raw_txt:
            continue
        s_start = round(offset_sec + float(seg.start), 2)
        s_end = round(offset_sec + float(seg.end), 2)

        # Split long sentences (>32 chars) on Chinese/Latin clause punctuation so TikTok lines stay concise
        parts = [
            p.strip()
            for p in re.split(r"(?<=[，。！？；,.!?;])\s*", raw_txt)
            if p.strip()
        ]
        if len(raw_txt) > 30 and len(parts) >= 2:
            total_len = max(1, sum(len(p) for p in parts))
            dur = max(0.4, s_end - s_start)
            cur = s_start
            for p_idx, part in enumerate(parts):
                cleaned_p = part.rstrip("，,；;")
                if not cleaned_p:
                    continue
                p_end = (
                    s_end
                    if p_idx == len(parts) - 1
                    else round(cur + dur * (len(part) / total_len), 2)
                )
                results.append(
                    SubtitleSegment(
                        id=len(results) + 1,
                        start_sec=cur,
                        end_sec=max(cur + 0.3, p_end),
                        text_origin=cleaned_p,
                    )
                )
                cur = p_end
        else:
            results.append(
                SubtitleSegment(
                    id=len(results) + 1,
                    start_sec=s_start,
                    end_sec=max(s_start + 0.3, s_end),
                    text_origin=raw_txt,
                )
            )
    return results


async def _translate_batch_llm(
    lines: List[str], settings: StudioSettings
) -> Optional[List[str]]:
    """Use configured Gemini / OpenAI API for natural drama/review Vietnamese phrasing (~400 tokens)."""
    if not lines:
        return []

    numbered = "\n".join(f"{i + 1}. {line}" for i, line in enumerate(lines))
    prompt = (
        "Bạn là biên dịch viên Vietsub chuyên nghiệp cho video ngắn / phim ngắn Douyin sang tiếng Việt.\n"
        "Hãy dịch từng câu dưới đây sang tiếng Việt tự nhiên, ngắn gọn, đúng ngữ cảnh đối thoại đời thường hoặc review.\n"
        f" BẮT BUỘC trả về ĐÚNG JSON có dạng {{\"translations\": [\"câu 1\", \"câu 2\", ...]}} với ĐÚNG {len(lines)} phần tử theo thứ tự:\n\n"
        f"{numbered}"
    )

    try:
        async with httpx.AsyncClient(timeout=35.0) as client:
            if settings.llm_provider == "gemini" and settings.gemini_api_key.strip():
                model = settings.gemini_model.strip() or "gemini-2.5-flash"
                resp = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                    params={"key": settings.gemini_api_key.strip()},
                    json={
                        "contents": [{"parts": [{"text": prompt}]}],
                        "generationConfig": {
                            "temperature": 0.3,
                            "responseMimeType": "application/json",
                        },
                    },
                )
                resp.raise_for_status()
                txt = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
            elif settings.openai_api_key.strip():
                base = settings.openai_base_url.strip().rstrip("/") or "https://api.openai.com/v1"
                resp = await client.post(
                    f"{base}/chat/completions",
                    headers={"Authorization": f"Bearer {settings.openai_api_key.strip()}"},
                    json={
                        "model": settings.openai_model.strip() or "gpt-4o-mini",
                        "temperature": 0.3,
                        "response_format": {"type": "json_object"},
                        "messages": [{"role": "user", "content": prompt}],
                    },
                )
                resp.raise_for_status()
                txt = resp.json()["choices"][0]["message"]["content"]
            else:
                return None

        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", txt.strip())
        arr = json.loads(cleaned).get("translations")
        if isinstance(arr, list) and len(arr) == len(lines):
            return [str(x).strip() for x in arr]
    except Exception:
        pass
    return None


async def _translate_batch_google_free(lines: List[str]) -> List[str]:
    """Zero-key free translation fallback via Chrome dictionary translate endpoint (multi-q exact array)."""
    if not lines:
        return []
    out: List[str] = []
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        )
    }
    async with httpx.AsyncClient(timeout=20.0, headers=headers) as client:
        for i in range(0, len(lines), 25):
            chunk = lines[i : i + 25]
            try:
                params = [
                    ("client", "dict-chrome-ex"),
                    ("sl", "auto"),
                    ("tl", "vi"),
                ] + [("q", line) for line in chunk]
                resp = await client.post(
                    "https://clients5.google.com/translate_a/t",
                    data=params,
                )
                resp.raise_for_status()
                data = resp.json()
                # Response for N items is either [["vi", "lang"], ...] or ["vi", ...]
                if isinstance(data, list) and len(data) == len(chunk):
                    for item, orig in zip(data, chunk):
                        if isinstance(item, list) and item:
                            out.append(str(item[0]).strip() or orig)
                        elif isinstance(item, str):
                            out.append(item.strip() or orig)
                        else:
                            out.append(orig)
                    continue
            except Exception:
                pass

            # Per-line fallback if batch shape differed
            for single in chunk:
                try:
                    r1 = await client.get(
                        "https://clients5.google.com/translate_a/t",
                        params={"client": "dict-chrome-ex", "sl": "auto", "tl": "vi", "q": single},
                    )
                    r1.raise_for_status()
                    d1 = r1.json()
                    val = d1[0][0] if isinstance(d1[0], list) else d1[0]
                    out.append(str(val).strip() or single)
                except Exception:
                    out.append(single)
    return out


async def transcribe_and_translate_douyin(
    video_id: str,
    trim_start_sec: float = 0.0,
    max_duration_sec: float = 0.0,
    model_size: str = "base",
    source_lang: str = "zh",
) -> List[SubtitleSegment]:
    vdir = DOUYIN_DIR / video_id
    raw_mp4 = vdir / "raw.mp4"
    if not raw_mp4.exists():
        raise ValueError("Không tìm thấy file video gốc để tách lời thoại.")

    wav_path = vdir / "_stt_16k.wav"
    cmd = ["ffmpeg", "-y"]
    if trim_start_sec > 0.05:
        cmd += ["-ss", f"{trim_start_sec:.2f}"]
    if max_duration_sec > 0.5:
        cmd += ["-t", f"{max_duration_sec:.2f}"]
    cmd += [
        "-i",
        str(raw_mp4),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        str(wav_path),
    ]

    proc = await asyncio.to_thread(
        subprocess.run, cmd, capture_output=True, text=True, timeout=300
    )
    if proc.returncode != 0 or not wav_path.exists():
        raise RuntimeError("Video này không có luồng âm thanh hoặc lỗi tách audio FFmpeg.")

    try:
        segments = await asyncio.to_thread(
            _run_whisper_sync, wav_path, model_size, source_lang, trim_start_sec
        )
    finally:
        wav_path.unlink(missing_ok=True)

    if not segments:
        return save_subtitles(video_id, [])

    # Translate origin lines -> Vietnamese in batches of 30
    settings = load_settings()
    origin_lines = [s.text_origin for s in segments]
    vi_lines: List[str] = []

    for i in range(0, len(origin_lines), 30):
        batch = origin_lines[i : i + 30]
        llm_res = await _translate_batch_llm(batch, settings)
        if llm_res is not None:
            vi_lines.extend(llm_res)
        else:
            vi_lines.extend(await _translate_batch_google_free(batch))

    for seg, vi in zip(segments, vi_lines):
        seg.text_vi = vi or seg.text_origin

    return save_subtitles(video_id, segments)


def write_vietsub_ass_for_render(
    segments: List[SubtitleSegment],
    out_ass_path: Path,
    trim_start_sec: float,
    keep_dur_sec: float,
    speed_factor: float,
    style_mode: str = "box",
    color_mode: str = "yellow",
    font_size: int = 46,
    margin_v: int = 250,
) -> bool:
    """
    Build a 1080x1920 .ass subtitle file shifted by trim_start_sec and scaled by speed_factor.
    Returns True if at least 1 dialogue line was written.
    """
    end_limit = trim_start_sec + keep_dur_sec
    speed = max(0.85, min(1.30, speed_factor))

    # ASS color format: &HAABBGGRR
    primary_color = "&H0035E1FF" if color_mode == "yellow" else "&H00FFFFFF"
    fsize = max(28, min(76, int(font_size)))
    mv = max(60, min(800, int(margin_v)))

    if style_mode == "box":
        # BorderStyle=3 draws a clean semi-transparent dark box behind text (covers hardcoded Chinese subs!)
        border_style = 3
        outline_color = "&H30000000"  # ~81% opaque black box
        back_color = "&H30000000"
        outline_w = 16
        shadow_w = 0
    else:
        # BorderStyle=1 draws bold black stroke + soft drop shadow
        border_style = 1
        outline_color = "&H00000000"
        back_color = "&H70000000"
        outline_w = 4
        shadow_w = 2

    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,{fsize},{primary_color},&H000000FF,{outline_color},{back_color},-1,0,0,0,100,100,0,0,{border_style},{outline_w},{shadow_w},2,64,64,{mv},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""

    events: List[str] = []
    for seg in segments:
        txt = (seg.text_vi or seg.text_origin).strip()
        if not txt:
            continue
        if seg.end_sec <= trim_start_sec or seg.start_sec >= end_limit:
            continue
        rel_start = max(0.0, (seg.start_sec - trim_start_sec) / speed)
        rel_end = max(rel_start + 0.25, (min(seg.end_sec, end_limit) - trim_start_sec) / speed)
        safe_txt = txt.replace("\\", "").replace("{", "(").replace("}", ")").replace("\n", "\\N")
        events.append(
            f"Dialogue: 0,{_format_ass_time(rel_start)},{_format_ass_time(rel_end)},Default,,0,0,0,,{safe_txt}"
        )

    if not events:
        return False

    # Write UTF-8 with BOM so libass on Windows always detects UTF-8 Vietnamese diacritics
    out_ass_path.write_text(header + "\n".join(events) + "\n", encoding="utf-8-sig")
    return True


async def build_synced_vietsub_dub_wav(
    video_id: str,
    segments: List[SubtitleSegment],
    trim_start_sec: float,
    keep_dur_sec: float,
    speed_factor: float,
    voice: str = "vi-VN-HoaiMyNeural",
) -> Optional[Path]:
    """
    Synthesize Vietnamese TTS per subtitle line and assemble a single 24kHz 16-bit mono WAV
    aligned to each subtitle's timestamp (auto-accelerating slightly if needed to avoid overlap).
    """
    vdir = DOUYIN_DIR / video_id
    cache_dir = vdir / "tts_segments"
    cache_dir.mkdir(parents=True, exist_ok=True)

    end_limit = trim_start_sec + keep_dur_sec
    speed = max(0.85, min(1.30, speed_factor))
    out_total_dur = keep_dur_sec / speed

    active: List[tuple[float, float, str]] = []
    for seg in segments:
        txt = seg.text_vi.strip()
        if not txt or seg.end_sec <= trim_start_sec or seg.start_sec >= end_limit:
            continue
        rel_s = max(0.0, (seg.start_sec - trim_start_sec) / speed)
        rel_e = max(rel_s + 0.4, (min(seg.end_sec, end_limit) - trim_start_sec) / speed)
        active.append((rel_s, rel_e, txt))

    if not active:
        return None

    sem = asyncio.Semaphore(3)

    async def _prep_mp3(text: str) -> Optional[Path]:
        # Skip lines that contain no Latin/Vietnamese letters so vi-VN voice never throws NoAudioReceived
        if not re.search(r"[a-zA-ZÀ-ỹ0-9]", text):
            return None
        key = hashlib.md5(f"{voice}|{text}".encode("utf-8")).hexdigest()[:16]
        mp3_p = cache_dir / f"{key}.mp3"
        if not mp3_p.exists() or mp3_p.stat().st_size < 300:
            async with sem:
                try:
                    await synthesize_voice_with_timings(text=text, output_mp3=mp3_p, voice=voice, rate="+8%")
                except Exception:
                    return None
        return mp3_p if mp3_p.exists() else None

    mp3_paths = await asyncio.gather(*(_prep_mp3(t) for _, _, t in active))

    sample_rate = 24000
    total_samples = int((out_total_dur + 2.0) * sample_rate)
    timeline_pcm = array.array("h", [0]) * total_samples

    def _assemble_sync() -> Path:
        cursor_sample = 0
        for idx, ((rel_s, _rel_e, _txt), mp3_p) in enumerate(zip(active, mp3_paths)):
            if mp3_p is None or not mp3_p.exists():
                continue
            next_start = active[idx + 1][0] if idx + 1 < len(active) else (out_total_dur + 1.0)
            slot_dur = max(0.45, next_start - rel_s)

            # Decode mp3 to raw s16le 24kHz mono in memory
            dec = subprocess.run(
                [
                    "ffmpeg",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-i",
                    str(mp3_p),
                    "-f",
                    "s16le",
                    "-ac",
                    "1",
                    "-ar",
                    str(sample_rate),
                    "pipe:1",
                ],
                capture_output=True,
                timeout=20,
            )
            raw_bytes = dec.stdout
            if len(raw_bytes) < 4:
                continue

            clip_dur = (len(raw_bytes) // 2) / sample_rate
            # If spoken Vietnamese is longer than available slot before next line, speed up up to 1.45x
            if clip_dur > slot_dur * 1.04:
                needed_tempo = min(1.45, clip_dur / max(0.35, slot_dur * 0.96))
                dec2 = subprocess.run(
                    [
                        "ffmpeg",
                        "-hide_banner",
                        "-loglevel",
                        "error",
                        "-i",
                        str(mp3_p),
                        "-filter:a",
                        f"atempo={needed_tempo:.3f}",
                        "-f",
                        "s16le",
                        "-ac",
                        "1",
                        "-ar",
                        str(sample_rate),
                        "pipe:1",
                    ],
                    capture_output=True,
                    timeout=20,
                )
                if len(dec2.stdout) >= 4:
                    raw_bytes = dec2.stdout

            samples = array.array("h")
            samples.frombytes(raw_bytes[: len(raw_bytes) - (len(raw_bytes) % 2)])

            start_idx = max(cursor_sample, int(rel_s * sample_rate))
            end_idx = min(total_samples, start_idx + len(samples))
            copy_len = end_idx - start_idx
            if copy_len > 0:
                timeline_pcm[start_idx:end_idx] = samples[:copy_len]
                cursor_sample = end_idx

        dub_wav = vdir / "_dub_vietsub.wav"
        with wave.open(str(dub_wav), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sample_rate)
            wf.writeframes(timeline_pcm.tobytes())
        return dub_wav

    return await asyncio.to_thread(_assemble_sync)
