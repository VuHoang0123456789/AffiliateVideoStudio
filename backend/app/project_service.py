from __future__ import annotations

import datetime as dt
import hashlib
import json
import subprocess
from pathlib import Path
from typing import List, Optional

import httpx
from PIL import Image, ImageDraw

from app.config import EXPORTS_DIR, PROJECTS_DIR, ROOT_DIR
from app.models import ProductItem, ProjectData, VideoScript, WordTiming

BACKEND_BASE = "http://127.0.0.1:8765"
DYNAMIC_TSX_PATH = ROOT_DIR / "desktop" / "src" / "remotion" / "DynamicUserComposition.tsx"


def _now_iso() -> str:
    return dt.datetime.now().isoformat(timespec="seconds")


def _project_dir(project_id: str) -> Path:
    return PROJECTS_DIR / project_id


def _project_json_path(project_id: str) -> Path:
    return _project_dir(project_id) / "project.json"


def _project_code_path(project_id: str) -> Path:
    return _project_dir(project_id) / "CustomVideo.tsx"


async def _localize_product_images(project_id: str, image_urls: List[str]) -> List[str]:
    """Download remote images to local workspace so Remotion never hits CDN 403/CORS."""
    assets_dir = _project_dir(project_id) / "assets"
    assets_dir.mkdir(parents=True, exist_ok=True)
    local_urls: List[str] = []

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/129.0.0.0 Safari/537.36",
    }

    async with httpx.AsyncClient(timeout=15.0, follow_redirects=True, verify=False, headers=headers) as client:
        for idx, url in enumerate(image_urls[:8]):
            if url.startswith(f"{BACKEND_BASE}/workspace/"):
                local_urls.append(url)
                continue
            ext = ".png" if ".png" in url.lower() else ".jpg"
            fname = f"product_{idx + 1}{ext}"
            fpath = assets_dir / fname
            if not fpath.exists():
                try:
                    r = await client.get(url)
                    if r.status_code == 200 and len(r.content) > 500:
                        fpath.write_bytes(r.content)
                except Exception:
                    pass
            if fpath.exists():
                local_urls.append(f"{BACKEND_BASE}/workspace/projects/{project_id}/assets/{fname}")

    # Guarantee at least 2 visual cards even if URL had no downloadable images
    if not local_urls:
        for i, rgb in enumerate([(30, 41, 59), (49, 46, 129)]):
            fname = f"fallback_{i + 1}.png"
            fpath = assets_dir / fname
            if not fpath.exists():
                im = Image.new("RGB", (900, 900), rgb)
                dr = ImageDraw.Draw(im)
                dr.rounded_rectangle((180, 180, 720, 720), radius=48, fill=(71, 85, 105))
                im.save(fpath, "PNG")
            local_urls.append(f"{BACKEND_BASE}/workspace/projects/{project_id}/assets/{fname}")

    return local_urls


def generate_default_tsx_code(project: ProjectData) -> str:
    """Generate clean, readable, 100% real React/Remotion TSX code from the project's script."""
    title_escaped = json.dumps(project.product.title, ensure_ascii=False)
    price_escaped = json.dumps(project.product.price or "Ưu đãi hôm nay", ensure_ascii=False)
    orig_escaped = json.dumps(project.product.original_price or "", ensure_ascii=False)
    badge_escaped = json.dumps(project.product.discount_badge or "HOT DEAL", ensure_ascii=False)

    return f"""import React from 'react';
import {{ AbsoluteFill, Audio, Sequence, useVideoConfig }} from 'remotion';
import {{ AffiliateVideoProps }} from './types';
import {{ FloatingProduct }} from './components/FloatingProduct';
import {{ KaraokeSubtitles }} from './components/KaraokeSubtitles';
import {{ PriceDropBadge }} from './components/PriceDropBadge';
import {{ CartArrowCTA }} from './components/CartArrowCTA';

/**
 * CODE VIDEO STUDIO — Chỉnh sửa trực tiếp code React/Remotion cho sản phẩm:
 * Sản phẩm: {project.product.title[:70]}
 * Mẹo: Sửa bất kỳ layout, màu sắc, hiệu ứng spring/zoom bên dưới rồi bấm Lưu (Ctrl+S)
 * để khung Remotion Player bên phải cập nhật ngay lập tức!
 */
export const DynamicUserComposition: React.FC<AffiliateVideoProps> = ({{
  product,
  images,
  scenes,
  voiceUrl,
  wordsTiming,
}}) => {{
  const {{ fps }} = useVideoConfig();

  const activeImages = images.length > 0 ? images : product.images;
  let frameCursor = 0;

  return (
    <AbsoluteFill
      style={{{{
        background: 'radial-gradient(circle at 50% 25%, #1e293b 0%, #090d16 85%)',
        fontFamily: 'Inter, system-ui, sans-serif',
        overflow: 'hidden',
      }}}}
    >
      {{/* 1. Giọng đọc AI (Edge TTS) */}}
      {{voiceUrl ? <Audio src={{voiceUrl}} /> : null}}

      {{/* 2. Dàn dựng từng phân cảnh theo kịch bản */}}
      {{scenes.map((scene, idx) => {{
        const durationInFrames = Math.max(45, Math.round(scene.duration_sec * fps));
        const fromFrame = frameCursor;
        frameCursor += durationInFrames;
        const imgSrc = activeImages[scene.image_index % Math.max(1, activeImages.length)] || '';

        return (
          <Sequence
            key={{scene.scene_id || idx}}
            from={{fromFrame}}
            durationInFrames={{durationInFrames}}
          >
            <FloatingProduct
              imageUrl={{imgSrc}}
              effect={{scene.motion_effect}}
              headline={{scene.on_screen_text}}
              badgeText={{scene.badge_text || {badge_escaped}}}
            />

            {{/* Cảnh cuối hoặc cảnh Flash Sale: Hiện bảng giá gạch gốc + Mũi tên chỉ giỏ hàng */}}
            {{(scene.role === 'cta' || idx === scenes.length - 1) && (
              <>
                <PriceDropBadge
                  price={{product.price || {price_escaped}}}
                  originalPrice={{product.original_price || {orig_escaped}}}
                  discountBadge={{product.discount_badge || {badge_escaped}}}
                />
                <CartArrowCTA text="Bấm giỏ hàng góc trái săn ngay!" />
              </>
            )}}
          </Sequence>
        );
      }})}}

      {{/* 3. Phụ đề Karaoke nhảy từng chữ theo WordBoundary */}}
      <KaraokeSubtitles words={{wordsTiming}} />

      {{/* 4. Header thương hiệu / Tên sản phẩm rút gọn */}}
      <div
        style={{{{
          position: 'absolute',
          top: 56,
          left: 44,
          right: 44,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}}}
      >
        <div
          style={{{{
            background: 'rgba(15, 23, 42, 0.78)',
            border: '1px solid rgba(251, 191, 36, 0.45)',
            padding: '10px 20px',
            borderRadius: 999,
            color: '#F8FAFC',
            fontSize: 24,
            fontWeight: 700,
            maxWidth: '78%',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}}}
        >
          {{product.title || {title_escaped}}}
        </div>
        {{product.sold_count ? (
          <div
            style={{{{
              background: '#F59E0B',
              color: '#0B1120',
              padding: '10px 18px',
              borderRadius: 999,
              fontSize: 22,
              fontWeight: 800,
            }}}}
          >
            {{product.sold_count}}
          </div>
        ) : null}}
      </div>
    </AbsoluteFill>
  );
}};
"""


def sync_code_to_live_remotion(code_str: str) -> None:
    if DYNAMIC_TSX_PATH.parent.exists():
        DYNAMIC_TSX_PATH.write_text(code_str, encoding="utf-8")


def save_project(project: ProjectData) -> ProjectData:
    project.updated_at = _now_iso()
    pdir = _project_dir(project.project_id)
    pdir.mkdir(parents=True, exist_ok=True)
    _project_json_path(project.project_id).write_text(
        json.dumps(project.model_dump(), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    # Also write separated JSON files for transparent developer access
    (pdir / "product.json").write_text(
        json.dumps(project.product.model_dump(), ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    if project.script:
        (pdir / "script.json").write_text(
            json.dumps(project.script.model_dump(), ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    if project.words_timing:
        (pdir / "words_timing.json").write_text(
            json.dumps([w.model_dump() for w in project.words_timing], ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    return project


async def create_project_from_product(product: ProductItem) -> ProjectData:
    ts = dt.datetime.now().strftime("%Y%m%d_%H%M%S")
    short_hash = hashlib.md5((product.id + ts).encode("utf-8")).hexdigest()[:6]
    project_id = f"proj_{ts}_{short_hash}"
    now = _now_iso()

    local_imgs = await _localize_product_images(project_id, product.images)
    project = ProjectData(
        project_id=project_id,
        created_at=now,
        updated_at=now,
        product=product,
        local_images=local_imgs,
    )
    save_project(project)

    code = generate_default_tsx_code(project)
    _project_code_path(project_id).write_text(code, encoding="utf-8")
    sync_code_to_live_remotion(code)
    return project


def list_projects() -> List[ProjectData]:
    items: List[ProjectData] = []
    for pjson in sorted(PROJECTS_DIR.glob("*/project.json"), reverse=True):
        try:
            items.append(ProjectData(**json.loads(pjson.read_text(encoding="utf-8"))))
        except Exception:
            pass
    return items


def get_project(project_id: str) -> Optional[ProjectData]:
    path = _project_json_path(project_id)
    if not path.exists():
        return None
    return ProjectData(**json.loads(path.read_text(encoding="utf-8")))


def get_project_code(project_id: str) -> str:
    project = get_project(project_id)
    if not project:
        raise ValueError("Project không tồn tại")
    cpath = _project_code_path(project_id)
    if not cpath.exists():
        code = generate_default_tsx_code(project)
        cpath.write_text(code, encoding="utf-8")
    else:
        code = cpath.read_text(encoding="utf-8")
    sync_code_to_live_remotion(code)
    return code


def update_project_code(project_id: str, code: str) -> str:
    cpath = _project_code_path(project_id)
    cpath.parent.mkdir(parents=True, exist_ok=True)
    cpath.write_text(code, encoding="utf-8")
    sync_code_to_live_remotion(code)
    return code


def align_scenes_to_voice_duration(project: ProjectData) -> None:
    """Scale scene durations so total video duration matches voice duration + 0.8s tail."""
    if not project.script or not project.script.scenes or project.voice_duration_sec <= 0:
        return
    scenes = project.script.scenes
    word_counts = [max(3, len(s.narration.split())) for s in scenes]
    total_words = sum(word_counts)
    target_total = round(project.voice_duration_sec + 0.8, 2)

    for s, wc in zip(scenes, word_counts):
        s.duration_sec = round(max(2.2, target_total * (wc / total_words)), 2)


def render_project_mp4(project_id: str) -> str:
    """Invoke Remotion CLI renderer in desktop/ to export final 1080x1920 MP4."""
    project = get_project(project_id)
    if not project:
        raise ValueError("Không tìm thấy project để render.")

    # Ensure latest project code is synced into DynamicUserComposition.tsx
    get_project_code(project_id)

    desktop_dir = ROOT_DIR / "desktop"
    props_path = _project_dir(project_id) / "render_props.json"
    scenes = project.script.scenes if project.script else []
    total_sec = sum(s.duration_sec for s in scenes) if scenes else 15.0
    duration_in_frames = max(90, int(round(total_sec * 30)))

    props = {
        "product": project.product.model_dump(),
        "images": project.local_images or project.product.images,
        "scenes": [s.model_dump() for s in scenes],
        "voiceUrl": project.voice_url or "",
        "wordsTiming": [w.model_dump() for w in project.words_timing],
        "durationInFrames": duration_in_frames,
    }
    props_path.write_text(json.dumps(props, ensure_ascii=False, indent=2), encoding="utf-8")

    out_name = f"{project_id}.mp4"
    out_path = EXPORTS_DIR / out_name

    cmd = [
        "node",
        str(desktop_dir / "scripts" / "render-video.mjs"),
        str(props_path),
        str(out_path),
    ]
    proc = subprocess.run(
        cmd,
        cwd=str(desktop_dir),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
    )
    if proc.returncode != 0 or not out_path.exists():
        err_tail = (proc.stderr or proc.stdout or "Unknown render error")[-800:]
        raise RuntimeError(f"Remotion render thất bại: {err_tail}")

    export_url = f"{BACKEND_BASE}/workspace/exports/{out_name}?t={int(dt.datetime.now().timestamp())}"
    project.exported_video_url = export_url
    save_project(project)
    return export_url
