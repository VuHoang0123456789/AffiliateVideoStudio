from __future__ import annotations

import json
import random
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
    "storytelling": "Kể một câu chuyện đời thường ngắn, sản phẩm xuất hiện như lời giải",
    "unboxing": "Đập hộp: cảm giác lần đầu mở hàng, soi chi tiết từng phần",
    "comparison": "So sánh trước/sau hoặc so với loại thường, nêu rõ khác biệt",
    "gift_idea": "Gợi ý quà tặng: hợp tặng ai, dịp nào, vì sao người nhận sẽ thích",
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
    custom_angle: str = "",
    avoid_first_narration: str = "",
) -> VideoScript:
    """Zero-token Vietnamese Affiliate script builder when no API key is configured yet.

    Each call picks random phrasings, scene order and motion effects, so pressing
    "Viết lại kịch bản" gives a visibly different script every time.
    """
    for _ in range(6):
        script = _build_random_template_script(product, hook_style, target_duration_sec, custom_angle)
        if not avoid_first_narration or script.scenes[0].narration != avoid_first_narration:
            return script
    return script


def _build_random_template_script(
    product: ProductItem,
    hook_style: str,
    target_duration_sec: int,
    custom_angle: str,
) -> VideoScript:
    rnd = random.Random()
    img_n = max(1, len(product.images))
    short_name = " ".join(product.title.split()[:7])
    price = product.price
    price_phrase = f"chỉ còn {price}" if price else "đang có voucher giảm sâu"

    highlights = [h.strip().rstrip(".") for h in product.highlights if h.strip()]
    if not highlights and product.description:
        parts = [x.strip() for x in re.split(r"[.,;\n]", product.description) if len(x.strip()) > 12]
        highlights = parts[:3]
    defaults = [
        f"thiết kế gọn gàng, dùng tiện mỗi ngày",
        "độ hoàn thiện rất ổn so với tầm giá",
        "dùng lâu vẫn bền, không lo hỏng vặt",
    ]
    while len(highlights) < 2:
        highlights.append(defaults[len(highlights)])
    rnd.shuffle(highlights)
    usp1, usp2 = highlights[0], highlights[1]

    review_line = (
        rnd.choice(product.reviews).strip().rstrip(".")
        if product.reviews
        else rnd.choice([
            "hàng giống hình, dùng thích hơn mong đợi",
            "giao nhanh, đóng gói kỹ, chất lượng đúng như mô tả",
            "mua lần hai rồi vẫn thấy đáng tiền",
        ])
    )

    hooks = {
        "flash_sale": [
            (f"Khoan lướt! Ai đang định mua {short_name} giá gốc thì dừng lại ngay kẻo tiếc nha.", f"SĂN DEAL {product.discount_badge or 'GIÁ HỜI'}"),
            (f"Deal này mà bỏ lỡ là tiếc lắm: {short_name} đang giảm sâu chưa từng thấy.", "GIÁ ĐANG RẺ BẤT NGỜ"),
            (f"Mình vừa săn được {short_name} rẻ hơn hẳn ngày thường, chia sẻ liền cho mọi người.", "DEAL HỜI HÔM NAY"),
        ],
        "top_3_reasons": [
            (f"Ba lý do khiến mẫu {short_name} này bán chạy trên TikTok Shop dạo gần đây.", "3 ĐIỂM ĐÁNG TIỀN NHẤT"),
            (f"Nếu đang phân vân {short_name}, nghe mình nói ba điểm này trước đã.", "3 LÝ DO NÊN MUA"),
            (f"Dùng {short_name} một thời gian, đây là ba thứ làm mình ưng nhất.", "TOP 3 ĐIỂM CỘNG"),
        ],
        "honest_review": [
            (f"Review thật lòng {short_name} sau một tuần dùng, có cả điểm cộng lẫn điểm cần biết.", "REVIEW THẬT LÒNG"),
            (f"Không quảng cáo quá lời, mình nói thẳng {short_name} dùng ra sao.", "NÓI THẬT, KHÔNG TÂNG BỐC"),
            (f"Mua {short_name} bằng tiền túi, đây là cảm nhận thật của mình.", "TRẢI NGHIỆM THỰC TẾ"),
        ],
        "pain_solution": [
            (f"Thật sự bất ngờ luôn mọi người ơi, tầm giá này mà tìm được mẫu {short_name} xịn cỡ này.", "ĐỪNG MUA NẾU CHƯA XEM!"),
            (f"Bạn từng khó chịu vì đồ dùng nhanh hỏng, khó dùng? Mình đã đổi sang {short_name}.", "HẾT LO CHUYỆN NÀY"),
            (f"Trước đây mình loay hoay mãi, cho tới khi thử {short_name}.", "GIẢI PHÁP MÌNH TÌM ĐƯỢC"),
            (f"Ai cũng từng gặp cảnh này, và {short_name} là thứ giúp mình xử lý gọn gàng.", "VẤN ĐỀ AI CŨNG GẶP"),
            (f"Đừng chịu khổ thêm nữa, thử {short_name} đi rồi sẽ hiểu vì sao mình mê.", "THỬ LÀ MÊ"),
        ],
        "storytelling": [
            (f"Hôm trước đứa bạn qua nhà, thấy {short_name} là hỏi mua ở đâu liền.", "BẠN MÌNH HỎI MUA LIỀN"),
            (f"Chuyện là sáng nào mình cũng vội, cho tới khi có {short_name}.", "CHUYỆN BUỔI SÁNG CỦA MÌNH"),
            (f"Mẹ mình vốn khó tính, vậy mà dùng {short_name} xong lại khen nức nở.", "MẸ MÌNH CŨNG KHEN"),
        ],
        "unboxing": [
            (f"Cùng mình đập hộp {short_name} vừa về nè, mở ra là thấy khác liền.", "ĐẬP HỘP CÙNG MÌNH"),
            (f"Hàng về rồi! Mở hộp {short_name} xem có giống hình không nha.", "HÀNG VỀ RỒI!"),
            (f"Lần đầu cầm {short_name} trên tay, cảm giác đầu tiên là chắc chắn hơn mình nghĩ.", "CẢM NHẬN ĐẦU TIÊN"),
        ],
        "comparison": [
            (f"Cùng tầm tiền, nhưng {short_name} khác loại thường ở mấy điểm này.", "KHÁC BIỆT RÕ RÀNG"),
            (f"Trước và sau khi dùng {short_name}, nhìn là thấy khác liền.", "TRƯỚC VS SAU"),
            (f"Mình đã thử loại rẻ hơn rồi, và đây là lý do mình quay lại với {short_name}.", "SO SÁNH THẬT"),
        ],
        "gift_idea": [
            (f"Đang bí quà tặng? {short_name} là lựa chọn vừa xinh vừa dùng được thật.", "BÍ QUÀ? XEM NGAY"),
            (f"Tặng {short_name} cho người thương, đảm bảo được khen tinh tế.", "QUÀ TẶNG TINH TẾ"),
            (f"Sinh nhật, lễ tết hay tặng sếp, {short_name} đều hợp cả.", "GỢI Ý QUÀ TẶNG"),
        ],
    }
    hook_narration, title_hook = rnd.choice(hooks.get(hook_style, hooks["pain_solution"]))

    feature_intros_1 = ["Điểm ăn tiền đầu tiên:", "Đầu tiên phải kể tới", "Cái mình thích nhất là", "Điểm cộng lớn nhất:", "Nói ngắn gọn thì", "Dùng thử mới thấy", "Ấn tượng đầu tiên là"]
    feature_intros_2 = ["Chưa hết đâu,", "Thêm một điểm nữa,", "Ngoài ra,", "Điểm mình cũng rất ưng là", "Một cái hay nữa là", "Đặc biệt,", "Bonus thêm,"]
    feature_texts_1 = ["Tính năng vượt trội", "Điểm cộng số 1", "Ưng nhất ở đây", "Đáng tiền thật sự"]
    feature_texts_2 = ["Trải nghiệm mượt mà", "Dùng là thấy khác", "Điểm cộng số 2", "Tiện hơn mong đợi"]
    proof_intros = ["Khách nhận hàng đều khen:", "Đọc đánh giá thì thấy nhiều người nói", "Người mua trước để lại nhận xét:", "Không chỉ mình mình thấy vậy, khách khác cũng bảo", "Lướt phần đánh giá là gặp ngay câu", "Có bạn mua rồi còn nhắn mình là"]
    proof_texts = [product.sold_count or "Đánh giá 5⭐ thực tế", "Khách thật nói gì?", "Đánh giá thật từ người mua"]
    ctas = [
        f"Hôm nay {price_phrase}, mình gắn sẵn ở giỏ hàng góc trái, bấm kiểm tra voucher ngay trước khi về giá cũ nhé!",
        f"Link mình để ở giỏ hàng góc trái, {price_phrase}, ai cần thì lấy sớm kẻo hết mã giảm giá.",
        f"Muốn thử thì bấm giỏ hàng góc trái nha, {price_phrase}, nhớ áp thêm voucher cho rẻ hơn.",
        f"Mình để link ngay giỏ hàng góc trái rồi đó, {price_phrase}, đặt sớm để nhận hàng sớm nha.",
        f"Thấy hợp thì đừng chần chừ, {price_phrase}, bấm giỏ hàng góc trái là xong.",
        f"Giá này không biết giữ được bao lâu đâu, {price_phrase}, giỏ hàng góc trái nhé mọi người.",
    ]
    cta_texts = [f"Săn ngay {price or 'ưu đãi'} tại Giỏ Hàng!", "Bấm giỏ hàng góc trái 👈", f"Chỉ {price}" if price else "Ưu đãi có hạn"]

    motions = ["zoom_in", "float_spring", "pan_up", "split_card"]
    rnd.shuffle(motions)

    feature1 = ScriptScene(
        scene_id=0, role="feature",
        narration=f"{rnd.choice(feature_intros_1)} {usp1}.",
        on_screen_text=rnd.choice(feature_texts_1),
        badge_text=rnd.choice(["ĐIỂM CỘNG #1", "ĐÁNG TIỀN", "ƯNG NHẤT"]),
        image_index=1 % img_n, motion_effect=motions[0], duration_sec=round(rnd.uniform(4.8, 5.8), 1),
    )
    feature2 = ScriptScene(
        scene_id=0, role="feature",
        narration=f"{rnd.choice(feature_intros_2)} {usp2}.",
        on_screen_text=rnd.choice(feature_texts_2),
        badge_text=rnd.choice(["ĐIỂM CỘNG #2", "TIỆN LỢI", "SIÊU ỔN"]),
        image_index=2 % img_n, motion_effect=motions[1], duration_sec=round(rnd.uniform(4.5, 5.5), 1),
    )
    proof = ScriptScene(
        scene_id=0, role="proof",
        narration=f"{rnd.choice(proof_intros)} {review_line}.",
        on_screen_text=rnd.choice(proof_texts),
        badge_text=rnd.choice(["KHÁCH HÀNG KIỂM CHỨNG", "ĐÁNH GIÁ THẬT", "5⭐ THỰC TẾ"]),
        image_index=rnd.randrange(img_n), motion_effect=motions[2], duration_sec=round(rnd.uniform(4.5, 5.5), 1),
    )
    middle = [feature1, feature2, proof]
    if rnd.random() < 0.4:
        middle = [proof, feature1, feature2]

    scenes: List[ScriptScene] = [
        ScriptScene(
            scene_id=0, role="hook", narration=hook_narration, on_screen_text=title_hook,
            badge_text=product.discount_badge or rnd.choice(["HOT TREND", "ĐANG HOT", "MỚI"]),
            image_index=0, motion_effect=rnd.choice(["zoom_in", "float_spring"]), duration_sec=4.5,
        ),
        *middle,
        ScriptScene(
            scene_id=0, role="cta", narration=rnd.choice(ctas), on_screen_text=rnd.choice(cta_texts),
            badge_text=rnd.choice(["MUA NGAY KẺO HẾT", "SỐ LƯỢNG CÓ HẠN", "CHỐT ĐƠN NGAY"]),
            image_index=(img_n - 1) % img_n, motion_effect=motions[3], duration_sec=5.0,
        ),
    ]
    for i, sc in enumerate(scenes, start=1):
        sc.scene_id = i

    captions = [
        f"Trải nghiệm thực tế {short_name} — {price_phrase}! Bấm giỏ hàng góc trái săn mã giảm giá nha.",
        f"{short_name}: dùng rồi mới thấy đáng tiền. Link ở giỏ hàng góc trái 👈",
        f"Review nhanh {short_name}, {price_phrase}. Ai cần thì ghé giỏ hàng nha!",
    ]
    tag_pool = ["#tiktokshop", "#reviewchat", "#sansale", "#xuhuong", "#review", "#dealhot", "#muasamonline", "#goiy"]
    hashtags = ["#tiktokshop"] + rnd.sample(tag_pool[1:], 3)

    return VideoScript(
        hook_style=hook_style,
        target_duration_sec=target_duration_sec,
        title_hook=title_hook,
        scenes=scenes,
        caption=rnd.choice(captions),
        hashtags=hashtags,
        token_usage_estimate=0,
        used_provider="template_offline (Chưa điền API Key -> dùng kịch bản mẫu 0 token)",
    )


async def generate_affiliate_script(
    product: ProductItem,
    hook_style: str,
    target_duration_sec: int,
    custom_angle: str,
    settings: StudioSettings,
    previous_script: VideoScript | None = None,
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
        prev_first = (
            previous_script.scenes[0].narration
            if previous_script and previous_script.scenes
            else ""
        )
        return _generate_smart_fallback_script(
            product, hook_style, target_duration_sec, custom_angle, prev_first
        )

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
