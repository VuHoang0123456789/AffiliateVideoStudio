from __future__ import annotations

import hashlib
import json
import re
import time
from pathlib import Path
from typing import List
from urllib.parse import urljoin

import httpx
from bs4 import BeautifulSoup
from PIL import Image, ImageDraw

from app.config import StudioSettings, WORKSPACE_DIR
from app.models import ProductItem

DEMO_ASSETS_DIR = WORKSPACE_DIR / "demo_assets"
DEMO_ASSETS_DIR.mkdir(parents=True, exist_ok=True)

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8",
}


def _ensure_demo_images(slug: str, palette: List[tuple[int, int, int]]) -> List[str]:
    """Generate clean high-res product showcase placeholder cards locally if not cached."""
    urls: List[str] = []
    for idx, rgb in enumerate(palette):
        fname = f"{slug}_{idx + 1}.png"
        fpath = DEMO_ASSETS_DIR / fname
        if not fpath.exists():
            img = Image.new("RGB", (900, 900), rgb)
            draw = ImageDraw.Draw(img)
            # Decorative concentric product spotlight rings
            cx, cy = 450, 450
            for r in (360, 270, 180):
                lighter = tuple(min(255, c + 28) for c in rgb)
                draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=lighter, width=6)
            box_color = tuple(min(255, c + 48) for c in rgb)
            draw.rounded_rectangle((220, 220, 680, 680), radius=48, fill=box_color)
            img.save(fpath, "PNG")
        urls.append(f"http://127.0.0.1:8765/workspace/demo_assets/{fname}")
    return urls


def get_starter_products(platform: str, keyword: str = "") -> List[ProductItem]:
    items = [
        ProductItem(
            id="sp_tainghe_anc_01",
            platform="tiktok",
            title="Tai nghe Bluetooth Chống Ồn Chủ Động ANC Pin 48H Bass Cực Căng",
            price="289.000đ",
            original_price="590.000đ",
            discount_badge="-51%",
            sold_count="14.2k đã bán",
            commission_rate="12%",
            source_url="https://shop.tiktok.com/",
            description="Tai nghe không dây Bluetooth 5.4 chống ồn ANC, đàm thoại 4 mic lọc gió, pin nghe liên tục 48 giờ kèm hộp sạc nhanh Type-C, chống nước IPX5.",
            highlights=[
                "Chống ồn chủ động ANC giảm 90% tạp âm quán cà phê, xe cộ",
                "Pin trâu 48 tiếng, sạc 10 phút nghe ngay 3 giờ",
                "Bluetooth 5.4 độ trễ cực thấp, chiến game xem phim không trễ tiếng",
            ],
            reviews=[
                "Đeo êm tai lắm, bật ANC lên là yên tĩnh hẳn, bass đập chắc nịch luôn!",
                "Tầm giá dưới 300k mà hoàn thiện xịn không kém hàng tiền triệu.",
            ],
            images=_ensure_demo_images(
                "earbuds", [(24, 36, 68), (48, 28, 78), (18, 62, 72)]
            ),
        ),
        ProductItem(
            id="sp_mayxay_mini_02",
            platform="shopee",
            title="Máy Xay Sinh Tố Cầm Tay Mini Sạc Pin 6 Lưỡi Dao Inox 304 Xay Đá Nhuyễn",
            price="179.000đ",
            original_price="350.000đ",
            discount_badge="-49%",
            sold_count="28.5k đã bán",
            commission_rate="15%",
            source_url="https://shopee.vn/",
            description="Máy xay sinh tố mini tích điện không dây 450ml, động cơ đồng 18.000 vòng/phút, 6 lưỡi dao Inox 304 xay mịn sinh tố và đá viên nhỏ chỉ trong 30 giây.",
            highlights=[
                "6 lưỡi dao Inox 304 sắc bén xay nhuyễn trái cây & đá nhỏ trong 30s",
                "Sạc Type-C tiện lợi, 1 lần sạc xay được 15 cốc mang đi làm, đi tập",
                "Tự động vệ sinh chỉ cần đổ nước và bấm nút 5 giây",
            ],
            reviews=[
                "Mang lên văn phòng xay bơ chuối tiện dã man, máy khỏe mà rửa cực nhanh.",
                "Nhỏ gọn bỏ vừa túi xách, xay mịn không bị lợn cợn.",
            ],
            images=_ensure_demo_images(
                "blender", [(22, 82, 64), (36, 98, 72), (18, 64, 88)]
            ),
        ),
        ProductItem(
            id="sp_denban_hoc_03",
            platform="shopee",
            title="Đèn Bàn Học Chống Cận LED Bảo Vệ Mắt 3 Chế Độ Ánh Sáng Cảm Ứng",
            price="155.000đ",
            original_price="299.000đ",
            discount_badge="-48%",
            sold_count="9.8k đã bán",
            commission_rate="14%",
            source_url="https://shopee.vn/",
            description="Đèn LED chống cận thị CRI > 95 ánh sáng tự nhiên không nhấp nháy, điều khiển cảm ứng chạm tăng giảm độ sáng vô cấp, tích hợp pin sạc 4000mAh.",
            highlights=[
                "Ánh sáng chuẩn RG0 không ánh sáng xanh, ngồi code & đọc sách lâu không mỏi mắt",
                "3 nhiệt màu Vàng ấm - Trung tính - Trắng sáng chạm cảm ứng mượt",
                "Cổ gập linh hoạt 180 độ, có khe đỡ điện thoại tiện lợi",
            ],
            reviews=[
                "Ánh sáng dịu mắt thật sự, quay điện thoại vào không hề thấy sọc nhấp nháy.",
            ],
            images=_ensure_demo_images(
                "desklamp", [(78, 56, 26), (92, 68, 30), (54, 42, 28)]
            ),
        ),
        ProductItem(
            id="sp_quat_camtay_04",
            platform="tiktok",
            title="Quạt Cầm Tay Phản Lực Mini Turbo 100 Cấp Gió Sò Lạnh Mát Lạnh Tức Thì",
            price="235.000đ",
            original_price="450.000đ",
            discount_badge="-48%",
            sold_count="41.0k đã bán",
            commission_rate="10%",
            source_url="https://shop.tiktok.com/",
            description="Quạt cầm tay động cơ phản lực không chổi than 100 cấp độ gió hiển thị màn hình LED kỹ thuật số, mặt chườm lạnh bán dẫn hạ nhiệt nhanh.",
            highlights=[
                "Gió phản lực 100 cấp độ thổi bay nóng bức ngoài trời ngay lập tức",
                "Màn hình LED báo % pin và tốc độ gió sang xịn",
                "Pin 5000mAh dùng cả ngày đi du lịch, concert không lo hết pin",
            ],
            reviews=[
                "Gió mạnh bất ngờ luôn, đi ngoài nắng bật mức 60 là mát rượi!",
            ],
            images=_ensure_demo_images(
                "turbofan", [(24, 68, 108), (32, 86, 128), (20, 52, 92)]
            ),
        ),
    ]

    filtered = [
        p
        for p in items
        if (platform in ("all", "") or p.platform == platform)
        and (not keyword.strip() or keyword.strip().lower() in (p.title + " " + p.description).lower())
    ]
    return filtered or items


async def search_shopee_affiliate_api(
    keyword: str, limit: int, settings: StudioSettings
) -> List[ProductItem]:
    """Official Shopee Affiliate Open API GraphQL productOfferV2."""
    app_id = settings.shopee_app_id.strip()
    secret = settings.shopee_app_secret.strip()
    if not app_id or not secret:
        raise ValueError(
            "Chưa nhập Shopee Affiliate App ID / Secret trong mục Cài đặt. "
            "Bạn có thể chuyển sang chế độ 'Không cần tài khoản (Trình duyệt nhúng)' hoặc điền API key."
        )

    query = """
    query ($keyword: String, $limit: Int) {
      productOfferV2(keyword: $keyword, listType: 0, sortType: 2, page: 1, limit: $limit) {
        nodes {
          itemId
          productName
          priceMin
          priceMax
          sales
          commissionRate
          imageUrl
          productLink
          offerLink
        }
      }
    }
    """
    payload_str = json.dumps(
        {"query": query, "variables": {"keyword": keyword or "hot", "limit": limit}},
        separators=(",", ":"),
        ensure_ascii=False,
    )
    ts = int(time.time())
    raw_sig = f"{app_id}{ts}{payload_str}{secret}"
    signature = hashlib.sha256(raw_sig.encode("utf-8")).hexdigest()
    auth_header = f"SHA256 Credential={app_id}, Timestamp={ts}, Signature={signature}"

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            "https://open-api.affiliate.shopee.vn/graphql",
            content=payload_str.encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": auth_header,
            },
        )
        resp.raise_for_status()
        body = resp.json()

    if body.get("errors"):
        raise ValueError(f"Shopee Affiliate API trả lỗi: {body['errors'][0].get('message')}")

    nodes = body.get("data", {}).get("productOfferV2", {}).get("nodes", [])
    results: List[ProductItem] = []
    for n in nodes:
        comm = n.get("commissionRate")
        comm_pct = f"{round(float(comm) * 100, 1)}%" if comm else ""
        price_val = n.get("priceMin") or ""
        price_fmt = f"{int(float(price_val)):,}đ".replace(",", ".") if str(price_val).replace(".", "").isdigit() else str(price_val)
        img = n.get("imageUrl")
        results.append(
            ProductItem(
                id=f"shopee_{n.get('itemId')}",
                platform="shopee",
                title=n.get("productName") or "Sản phẩm Shopee",
                price=price_fmt,
                sold_count=f"{n.get('sales', 0)} đã bán",
                commission_rate=comm_pct,
                affiliate_url=n.get("offerLink") or "",
                source_url=n.get("productLink") or "",
                images=[img] if img else [],
            )
        )
    return results


async def search_accesstrade_api(
    platform: str, keyword: str, limit: int, settings: StudioSettings
) -> List[ProductItem]:
    token = settings.accesstrade_token.strip()
    if not token:
        raise ValueError(
            "Chưa nhập AccessTrade / TikTok Shop API Token trong mục Cài đặt. "
            "Hãy dùng chế độ 'Không cần tài khoản (Trình duyệt nhúng)' hoặc nhập Token."
        )
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(
            "https://api.accesstrade.vn/v1/datafeeds",
            params={"keyword": keyword, "limit": limit, "domain": f"{platform}.vn"},
            headers={"Authorization": f"Token {token}"},
        )
        resp.raise_for_status()
        body = resp.json()

    items: List[ProductItem] = []
    for row in body.get("data", [])[:limit]:
        img = row.get("image")
        price_num = row.get("discount") or row.get("price") or 0
        orig_num = row.get("price") or 0
        items.append(
            ProductItem(
                id=f"at_{row.get('id') or hashlib.md5(str(row.get('url')).encode()).hexdigest()[:10]}",
                platform=platform,
                title=row.get("name") or "Sản phẩm Affiliate",
                price=f"{int(float(price_num)):,}đ".replace(",", ".") if price_num else "",
                original_price=f"{int(float(orig_num)):,}đ".replace(",", ".") if orig_num else "",
                affiliate_url=row.get("aff_link") or "",
                source_url=row.get("url") or "",
                description=row.get("desc") or "",
                images=[img] if img else [],
            )
        )
    return items


async def parse_product_from_url(url: str, platform: str = "auto") -> ProductItem:
    """Extract product metadata & images from a public product URL (JSON-LD + OpenGraph + img tags)."""
    target = url.strip()
    if not target.startswith(("http://", "https://")):
        target = "https://" + target

    detected_platform = platform
    if detected_platform == "auto":
        low = target.lower()
        if "shopee" in low:
            detected_platform = "shopee"
        elif "tiktok" in low:
            detected_platform = "tiktok"
        else:
            detected_platform = "manual"

    async with httpx.AsyncClient(
        headers=HEADERS, follow_redirects=True, timeout=18.0, verify=False
    ) as client:
        resp = await client.get(target)
        resp.raise_for_status()
        final_url = str(resp.url)
        html = resp.text

    soup = BeautifulSoup(html, "lxml")

    title = ""
    description = ""
    price = ""
    images: List[str] = []

    # 1. Inspect JSON-LD Product schema if present
    for script in soup.find_all("script", type="application/ld+json"):
        try:
            raw = json.loads(script.string or "{}")
            candidates = raw if isinstance(raw, list) else [raw]
            for obj in candidates:
                if isinstance(obj, dict) and "Product" in str(obj.get("@type", "")):
                    title = title or str(obj.get("name", "")).strip()
                    description = description or str(obj.get("description", "")).strip()
                    img_field = obj.get("image")
                    if isinstance(img_field, list):
                        images.extend(str(x) for x in img_field if x)
                    elif isinstance(img_field, str):
                        images.append(img_field)
                    offers = obj.get("offers")
                    if isinstance(offers, dict):
                        p = offers.get("price") or offers.get("lowPrice")
                        curr = offers.get("priceCurrency", "đ")
                        if p:
                            price = f"{p} {curr}".strip()
        except Exception:
            pass

    # 2. OpenGraph / meta fallback
    def _meta(key: str) -> str:
        el = soup.find("meta", attrs={"property": key}) or soup.find("meta", attrs={"name": key})
        return str(el["content"]).strip() if el and el.get("content") else ""

    title = title or _meta("og:title") or (soup.title.string.strip() if soup.title and soup.title.string else "")
    description = description or _meta("og:description") or _meta("description")
    og_img = _meta("og:image")
    if og_img:
        images.append(urljoin(final_url, og_img))

    for img in soup.find_all("img"):
        src = img.get("data-src") or img.get("src")
        if not src:
            continue
        full = urljoin(final_url, str(src))
        if full.startswith("http") and not any(x in full.lower() for x in ("avatar", "icon", "logo", "svg", "1x1")):
            if full not in images:
                images.append(full)
        if len(images) >= 8:
            break

    pid = f"prod_{hashlib.md5(final_url.encode('utf-8')).hexdigest()[:10]}"
    return ProductItem(
        id=pid,
        platform=detected_platform,
        title=title or "Sản phẩm từ URL",
        price=price,
        source_url=final_url,
        description=re.sub(r"\s+", " ", description)[:800],
        images=images[:8],
    )
