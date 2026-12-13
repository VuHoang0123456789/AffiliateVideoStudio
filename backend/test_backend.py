import subprocess
from pathlib import Path
from fastapi.testclient import TestClient

from app.main import app


def main():
    client = TestClient(app)

    # 1. Health & Discovery
    r = client.get("/api/health")
    assert r.status_code == 200, r.text

    r = client.post("/api/discovery/search", json={"platform": "tiktok", "keyword": "", "mode": "no_account"})
    assert r.status_code == 200, r.text
    products = r.json()
    assert len(products) >= 2, "Expected starter products"
    print(f"[OK] Discovery returned {len(products)} products")

    # 2. Create Project -> Generate Script -> Generate Edge TTS Voice + Word Timings -> Get TSX Code
    r = client.post("/api/projects", json=products[0])
    assert r.status_code == 200, r.text
    proj = r.json()
    pid = proj["project_id"]

    r = client.post(
        "/api/projects/generate-script",
        json={"project_id": pid, "hook_style": "pain_solution", "target_duration_sec": 20},
    )
    assert r.status_code == 200, r.text
    proj = r.json()
    assert len(proj["script"]["scenes"]) >= 4

    r = client.post(
        "/api/projects/generate-voice",
        json={"project_id": pid, "voice": "vi-VN-HoaiMyNeural", "rate": "+5%"},
    )
    assert r.status_code == 200, r.text
    proj = r.json()
    assert proj["voice_duration_sec"] > 3.0, f"Unexpected voice duration: {proj['voice_duration_sec']}"
    assert len(proj["words_timing"]) >= 15, f"Expected word timings, got {len(proj['words_timing'])}"
    print(
        f"[OK] Project {pid}: script={len(proj['script']['scenes'])} scenes, "
        f"voice={proj['voice_duration_sec']}s, word_timings={len(proj['words_timing'])} words"
    )

    r = client.get(f"/api/projects/{pid}/code")
    assert r.status_code == 200 and "DynamicUserComposition" in r.json()["code"]
    print("[OK] Generated Remotion TSX code verified")

    # 3. Verify Douyin FFmpeg Anti-Duplicate Transform Pipeline on a real synthetic MP4
    tmp_mp4 = Path(__file__).parent / "_smoke_input.mp4"
    try:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=duration=2.5:size=720x1280:rate=25",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:duration=2.5",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                str(tmp_mp4),
            ],
            check=True,
            capture_output=True,
        )
        with open(tmp_mp4, "rb") as f:
            r = client.post("/api/douyin/upload", files={"file": ("sample_douyin.mp4", f, "video/mp4")})
        assert r.status_code == 200, r.text
        dy = r.json()

        r = client.post(
            "/api/douyin/transform",
            json={
                "video_id": dy["video_id"],
                "trim_start_sec": 0.2,
                "trim_end_sec": 0.2,
                "mirror_horizontal": True,
                "zoom_percent": 106.0,
                "speed_factor": 1.05,
                "canvas_blur_9_16": True,
                "bottom_Mask_height_pct": 12.0,
                "color_boost": True,
                "mute_original_audio": True,
                "voiceover_text": "Video tham khảo đã được xử lý chống trùng lặp hoàn tất.",
                "strip_metadata": True,
            },
        )
        assert r.status_code == 200, r.text
        dy_edited = r.json()
        assert dy_edited["edited_video_url"], "Missing edited_video_url"
        print(f"[OK] Douyin FFmpeg anti-duplicate pipeline succeeded: {dy_edited['edited_video_url']}")
    finally:
        tmp_mp4.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
