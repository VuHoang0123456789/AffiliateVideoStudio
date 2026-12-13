from __future__ import annotations

import json
import re
from typing import Any, Dict, List

import httpx

from app.config import StudioSettings
from app.models import ProductItem, ScriptScene, VideoScript

HOOK_STYLE_LABELS = {
    "pain_solution": "Đánh vào nỗi đau 3 giây đầu -> Giải pháp bất ngờ",
    "top_3_reasons": "Top 3 điểm ăn tiền khiến sản phẩm cháy hàng",
    "flash_sale": "Săn Deal hời / So sánh giá gốc vs giá Flash Sale",
    "honest_review": "Review trải nghiệm thực tế chân thật, không tâng bốc ảo",
}


def _build_compact_prompt(
    product: ProductItem,
    hook_style: str,
    target_duration_sec: int,
    custom_angle: str,
) -> str:
    """Compact text-only prompt (~600-900 tokens total) to minimize LLM token cost."""
    img_count = max(1, len(product.images))
    scene_count = 4 if target_duration_sec <= 20 else 5
    style_desc = HOOK_STYLE_LABELS.get(hook_style, HOOK_STYLE_LABELS["pain_solution"])

    highlights_txt = "; ".join(product.highlights[:4]) if product.highlights else ""
    reviews_txt = "; ".join(product.reviews[:2]) if product.reviews else ""

    return f"""Bạn là đạo diễn kịch bản TikTok Affiliate Việt Nam chuyển đổi cao.
Hãy viết kịch bản video ngắn ({target_duration_sec} giây, gồm {scene_count} phân cảnh) cho sản phẩm sau:
- Tên: {product.title}
- Giá bán: {product.price or 'Giá ưu đãi'} (Giá gốc: {product.original_price or 'cao hơn'})
- Đã bán: {product.sold_count or 'nhiều lượt mua'}
- Mô tả: {product.description[:350]}
- Điểm mạnh: {highlights_txt}
- Review khách: {reviews_txt}
- Phong cách kịch bản: {style_desc}
- Góc nhấn thêm: {custom_angle or 'Tự nhiên, cuốn hút, thúc đẩy bấm giỏ hàng góc trái'}
- Số lượng ảnh sản phẩm hiện có: {img_count} (chỉ số image_index từ 0 đến {img_count - 1})

Trả về ĐÚNG JSON hợp lệ (không bọc giải thích ngoài JSON) theo cấu trúc:
{{
  "title_hook": "Tiêu đề ngắn 4-8 chữ gây tò mò ngay cảnh đầu",
  "scenes": [
    {{
      "scene_id": 1,
      "role": "hook | problem | feature | proof | cta",
      "narration": "Câu thoại đọc tự nhiên tiếng Việt (15-28 từ)",
      "on_screen_text": "Chữ ngắn 4-8 từ đóng khung nổi bật trên màn hình",
      "badge_text": "Tag ngắn 2-4 từ (VD: GIẢM SÂU / CỰC ÊM / ĐÁNH GIÁ 5⭐)",
      "image_index": 0,
      "motion_effect": "zoom_in | pan_up | float_spring | split_card",
      "duration_sec": 4.5
    }}
  ],
  "caption": "Caption đăng TikTok ngắn gọn kèm lời kêu gọi",
  "hashtags": ["#tiktokshop", "#review", "#xuhuong"]
}}"""


def _extract_json(raw_text: str) -> Dict[str, Any]:
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    m = re.search(r"\{[\s\S]*\}", cleaned)
    if m:
        cleaned = m.group(0)
    return json.loads(cleaned)


async def _call_gemini(prompt: str, settings: StudioSettings) -> tuple[Dict[str, Any], int]:
    model = settings.gemini_model.strip() or "gemini-2.5-flash"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.7,
            "responseMimeType": "application/json",
        },
    }
    async with httpx.AsyncClient(timeout=35.0) as client:
        resp = await client.post(
            url,
            params={"key": settings.gemini_api_key.strip()},
            json=payload,
        )
        resp.raise_for_status()
        body = resp.json()

    text = body["candidates"][0]["content"]["parts"][0]["text"]
    tokens = body.get("usageMetadata", {}).get("totalTokenCount", 950)
    return _extract_json(text), int(tokens)


async def _call_openai_compatible(
    prompt: str, settings: StudioSettings
) -> tuple[Dict[str, Any], int]:
    base = settings.openai_base_url.strip().rstrip("/") or "https://api.openai.com/v1"
    url = f"{base}/chat/completions"
    payload = {
        "model": settings.openai_model.strip() or "gpt-4o-mini",
        "temperature": 0.7,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "system",
                "content": "Bạn là chuyên gia kịch bản TikTok Affiliate. Chỉ trả về JSON hợp lệ.",
            },
            {"role": "user", "content": prompt},
        ],
    }
    async with httpx.AsyncClient(timeout=35.0) as client:
        resp = await client.post(
            url,
            headers={
                "Authorization": f"Bearer {settings.openai_api_key.strip()}",
                "Content-Type": "application/json",
            },
            json=payload,
        )
        resp.raise_for_status()
        body = resp.json()

    text = body["choices"][0]["message"]["content"]
    tokens = body.get("usage", {}).get("total_tokens", 950)
    return _extract_json(text), int(tokens)


def _generate_smart_fallback_script(
    product: ProductItem,
    hook_style: str,
    target_duration_sec: int,
) -> VideoScript:
    """Zero-token instant Vietnamese Affiliate script builder when no API key is configured yet."""
    img_n = max(1, len(product.images))
    short_name = " ".join(product.title.split()[:7])
    usp1 = (
        product.highlights[0]
        if len(product.highlights) > 0
        else (product.description[:95] or f"Thiết kế tối ưu, tiện lợi hàng ngày của {short_name}")
    )
    usp2 = (
        product.highlights[1]
        if len(product.highlights) > 1
        else "Độ hoàn thiện cực tốt trong tầm giá, dùng bền bỉ mỗi ngày"
    )
    review_line = (
        product.reviews[0]
        if product.reviews
        else f"Hàng ngàn người mua đánh giá 5 sao về chất lượng thực tế"
    )
    price_phrase = f"chỉ còn {product.price}" if product.price else "đang có voucher giảm sâu"

    if hook_style == "flash_sale":
        hook_narration = f"Khoan lướt! Ai đang định mua {short_name} giá gốc thì dừng lại ngay kẻo tiếc hùi hụi nha."
        title_hook = f"SĂN DEAL {product.discount_badge or 'GIÁ HỜI'}"
    elif hook_style == "top_3_reasons":
        hook_narration = f"Ba lý do khiến mẫu {short_name} này liên tục cháy hàng trên TikTok Shop tuần qua."
        title_hook = "3 ĐIỂM ĐÁNG TIỀN NHẤT"
    else:
        hook_narration = f"Thật sự bất ngờ luôn mọi người ơi, tầm giá này mà tìm được mẫu {short_name} xịn cỡ này."
        title_hook = "ĐỪNG MUA NẾU CHƯA XEM!"

    scenes: List[ScriptScene] = [
        ScriptScene(
            scene_id=1,
            role="hook",
            narration=hook_narration,
            on_screen_text=title_hook,
            badge_text=product.discount_badge or "HOT TREND",
            image_index=0,
            motion_effect="zoom_in",
            duration_sec=4.5,
        ),
        ScriptScene(
            scene_id=2,
            role="feature",
            narration=f"Điểm ăn tiền đầu tiên: {usp1}.",
            on_screen_text="Tính năng vượt trội",
            badge_text="ĐIỂM CỘNG #1",
            image_index=1 % img_n,
            motion_effect="float_spring",
            duration_sec=5.5,
        ),
        ScriptScene(
            scene_id=3,
            role="feature",
            narration=f"Chưa hết đâu, {usp2}.",
            on_screen_text="Trải nghiệm thực tế mượt mà",
            badge_text="ĐIỂM CỘNG #2",
            image_index=2 % img_n,
            motion_effect="pan_up",
            duration_sec=5.0,
        ),
        ScriptScene(
            scene_id=4,
            role="proof",
            narration=f"Khách nhận hàng đều khen: {review_line}.",
            on_screen_text=product.sold_count or "Đánh giá 5⭐ thực tế",
            badge_text="KHÁCH HÀNG KIỂM CHỨNG",
            image_index=0,
            motion_effect="split_card",
            duration_sec=5.0,
        ),
        ScriptScene(
            scene_id=5,
            role="cta",
            narration=f"Hôm nay {price_phrase}, mình gắn sẵn ở giỏ hàng góc trái, bấm kiểm tra voucher ngay trước khi về giá cũ nhé!",
            on_screen_text=f"Săn ngay {product.price or 'ưu đãi'} tại Giỏ Hàng!",
            badge_text="MUA NGAY KẺO HẾT",
            image_index=(img_n - 1) % img_n,
            motion_effect="zoom_in",
            duration_sec=5.0,
        ),
    ]

    return VideoScript(
        hook_style=hook_style,
        target_duration_sec=target_duration_sec,
        title_hook=title_hook,
        scenes=scenes,
        caption=f"Trải nghiệm thực tế {short_name} — {price_phrase}! Bấm giỏ hàng góc trái săn mã giảm giá nha.",
        hashtags=["#tiktokshop", "#reviewchat", "#sansale", "#xuhuong"],
        token_usage_estimate=0,
        used_provider="template_offline (Chưa điền API Key -> dùng kịch bản mẫu 0 token)",
    )


async def generate_affiliate_script(
    product: ProductItem,
    hook_style: str,
    target_duration_sec: int,
    custom_angle: str,
    settings: StudioSettings,
) -> VideoScript:
    prompt = _build_compact_prompt(product, hook_style, target_duration_sec, custom_angle)

    provider = settings.llm_provider
    raw_json: Dict[str, Any] | None = None
    tokens = 0
    used_provider = "template"

    if provider == "gemini" and settings.gemini_api_key.strip():
        raw_json, tokens = await _call_gemini(prompt, settings)
        used_provider = f"gemini ({settings.gemini_model})"
    elif provider == "openai" and settings.openai_api_key.strip():
        raw_json, tokens = await _call_openai_compatible(prompt, settings)
        used_provider = f"openai ({settings.openai_model})"
    elif settings.gemini_api_key.strip():
        raw_json, tokens = await _call_gemini(prompt, settings)
        used_provider = f"gemini ({settings.gemini_model})"
    elif settings.openai_api_key.strip():
        raw_json, tokens = await _call_openai_compatible(prompt, settings)
        used_provider = f"openai ({settings.openai_model})"
    else:
        return _generate_smart_fallback_script(product, hook_style, target_duration_sec)

    img_n = max(1, len(product.images))
    scenes_raw = raw_json.get("scenes") or []
    scenes: List[ScriptScene] = []
    for idx, s in enumerate(scenes_raw):
        scenes.append(
            ScriptScene(
                scene_id=idx + 1,
                role=str(s.get("role") or ("hook" if idx == 0 else "feature")),
                narration=str(s.get("narration") or "").strip(),
                on_screen_text=str(s.get("on_screen_text") or "").strip(),
                badge_text=str(s.get("badge_text") or "").strip(),
                image_index=int(s.get("image_index", idx)) % img_n,
                motion_effect=str(s.get("motion_effect") or "zoom_in"),
                duration_sec=max(2.0, float(s.get("duration_sec") or 4.5)),
            )
        )

    return VideoScript(
        hook_style=hook_style,
        target_duration_sec=target_duration_sec,
        title_hook=str(raw_json.get("title_hook") or product.title[:30]),
        scenes=scenes,
        caption=str(raw_json.get("caption") or ""),
        hashtags=[str(h) for h in (raw_json.get("hashtags") or ["#tiktokshop", "#review"])],
        token_usage_estimate=tokens,
        used_provider=used_provider,
    )
