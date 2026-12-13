from __future__ import annotations

import re
import subprocess
from pathlib import Path
from typing import List, Tuple

import edge_tts

from app.models import WordTiming


def _probe_audio_duration(audio_path: Path) -> float:
    """Use ffprobe (installed alongside ffmpeg) to get exact audio duration in seconds."""
    try:
        res = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(audio_path),
            ],
            capture_output=True,
            text=True,
            timeout=10,
        )
        if res.returncode == 0 and res.stdout.strip():
            return round(float(res.stdout.strip()), 3)
    except Exception:
        pass
    return 0.0


def _split_sentence_into_word_timings(
    sentence_text: str, start_ms: int, duration_ms: int
) -> List[WordTiming]:
    words = [w for w in re.split(r"\s+", sentence_text.strip()) if w]
    if not words:
        return []
    total_chars = max(1, sum(len(w) for w in words))
    out: List[WordTiming] = []
    cursor = start_ms
    for idx, w in enumerate(words):
        if idx == len(words) - 1:
            w_end = max(cursor + 40, start_ms + duration_ms)
        else:
            share = int(round(duration_ms * (len(w) / total_chars)))
            w_end = cursor + max(40, share)
        out.append(WordTiming(word=w, start_ms=cursor, end_ms=w_end))
        cursor = w_end
    return out


async def synthesize_voice_with_timings(
    text: str,
    output_mp3: Path,
    voice: str = "vi-VN-HoaiMyNeural",
    rate: str = "+5%",
) -> Tuple[float, List[WordTiming]]:
    """
    Generate voice.mp3 via Edge TTS and return (duration_sec, word_timings).
    Supports edge-tts v7+ WordBoundary events with automatic SentenceBoundary subdivision fallback.
    """
    clean_text = re.sub(r"\s+", " ", text).strip()
    if not clean_text:
        raise ValueError("Kịch bản trống, chưa có lời thoại để tạo giọng đọc.")

    output_mp3.parent.mkdir(parents=True, exist_ok=True)
    word_timings: List[WordTiming] = []
    sentence_events: List[tuple[str, int, int]] = []

    last_err: Exception | None = None
    for attempt in range(2):
        word_timings.clear()
        sentence_events.clear()
        try:
            # Use default SentenceBoundary for maximum compatibility with vi-VN neural voices on Edge ReadAloud v7+
            comm = edge_tts.Communicate(
                text=clean_text,
                voice=voice,
                rate=rate,
            )
            with open(output_mp3, "wb") as audio_file:
                async for chunk in comm.stream():
                    ctype = chunk.get("type")
                    if ctype == "audio":
                        audio_file.write(chunk["data"])
                    elif ctype == "WordBoundary":
                        start_ms = int(round(chunk["offset"] / 10_000))
                        dur_ms = max(50, int(round(chunk["duration"] / 10_000)))
                        w_txt = str(chunk.get("text", "")).strip()
                        if w_txt:
                            word_timings.append(
                                WordTiming(
                                    word=w_txt,
                                    start_ms=start_ms,
                                    end_ms=start_ms + dur_ms,
                                )
                            )
                    elif ctype == "SentenceBoundary":
                        start_ms = int(round(chunk["offset"] / 10_000))
                        dur_ms = max(100, int(round(chunk["duration"] / 10_000)))
                        s_txt = str(chunk.get("text", "")).strip()
                        if s_txt:
                            sentence_events.append((s_txt, start_ms, dur_ms))
            if output_mp3.exists() and output_mp3.stat().st_size > 500:
                last_err = None
                break
        except Exception as exc:
            last_err = exc
            # Fallback to alternate Vietnamese neural voice on second attempt if primary had transient 1000 close
            if attempt == 0 and voice == "vi-VN-HoaiMyNeural":
                voice = "vi-VN-NamMinhNeural"

    if last_err is not None:
        raise last_err

    duration_sec = _probe_audio_duration(output_mp3)

    if not word_timings and sentence_events:
        for s_txt, s_start, s_dur in sentence_events:
            word_timings.extend(_split_sentence_into_word_timings(s_txt, s_start, s_dur))

    if not word_timings:
        total_ms = int(max(duration_sec, 3.0) * 1000)
        word_timings = _split_sentence_into_word_timings(clean_text, 0, total_ms)

    if duration_sec <= 0 and word_timings:
        duration_sec = round(word_timings[-1].end_ms / 1000.0 + 0.35, 3)

    return duration_sec, word_timings
