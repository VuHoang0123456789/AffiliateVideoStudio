# Affiliate Video Studio

Phần mềm Desktop (**Electron + React + Remotion + Python FastAPI + FFmpeg**) tích hợp trọn bộ 3 luồng làm video:

1. **Khám phá Sản phẩm & Video trực tiếp theo từng sàn (`TikTok Shop`, `Shopee`, `Douyin`):**
   - **Chế độ 1 (Không cần tài khoản API):** Nhúng trực tiếp trình duyệt Chromium thật ngay trong giao diện Electron (`<webview>`), tìm kiếm sản phẩm/video và bấm **1 nút chọn làm video** mà không cần copy-paste link ra ngoài (kèm kệ SP mẫu để test tức thì).
   - **Chế độ 2 (Có tài khoản Affiliate Open API):** Kết nối trực tiếp Shopee Affiliate GraphQL API / AccessTrade API để xem `% hoa hồng` và tạo link Affiliate.
2. **Tạo Video Affiliate TikTok có hỗ trợ AI (Siêu tiết kiệm token):**
   - Tự tải bộ ảnh sản phẩm về local workspace -> AI chỉ xử lý text (~1.000 token qua **Gemini API** hoặc **OpenAI/DeepSeek/Groq**, có sẵn kịch bản mẫu 0 token khi chưa nhập key) -> **Edge TTS** miễn phí đọc thoại tiếng Việt kèm mốc thời gian từng chữ -> Xem trực tiếp trên **Remotion Player** và xuất `.mp4` chuẩn `1080×1920`.
3. **Code Video Studio (Làm video thủ công bằng Code React/Remotion theo kịch bản):**
   - Tự động sinh file `CustomVideo.tsx` riêng cho từng sản phẩm với bộ component dựng sẵn (`<FloatingProduct />`, `<KaraokeSubtitles />`, `<PriceDropBadge />`, `<CartArrowCTA />`).
   - Sửa code trực tiếp ngay trong App (hoặc bấm **Mở bằng VS Code**) -> bấm `Ctrl+S` là khung Preview bên phải **Hot-Reload tức thì**, ưng ý bấm **Render MP4**.
4. **Douyin Tham Khảo & Chỉnh Sửa Chống Vi Phạm (Độc lập):**
   - Bắt luồng video Douyin từ trình duyệt nhúng / dán link / nhập file `.mp4` -> dùng pipeline **FFmpeg** cắt đầu/cuối, lật ngang, zoom chống quét khung, đóng khung nền mờ 9:16, che vùng phụ đề cứng tiếng Trung, đổi tốc độ, tắt nhạc gốc/lồng giọng tiếng Việt mới và xóa sạch EXIF/Metadata (`-map_metadata -1`).

## Cách chạy phần mềm (1 lệnh duy nhất)

```powershell
cd e:\Code\AffiliateVideoStudio
.\start_studio.ps1
```
