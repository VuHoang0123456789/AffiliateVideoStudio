import React from 'react';
import { AbsoluteFill, Audio, Sequence, useVideoConfig } from 'remotion';
import { AffiliateVideoProps } from './types';
import { FloatingProduct } from './components/FloatingProduct';
import { KaraokeSubtitles } from './components/KaraokeSubtitles';
import { PriceDropBadge } from './components/PriceDropBadge';
import { CartArrowCTA } from './components/CartArrowCTA';

/**
 * CODE VIDEO STUDIO — Chỉnh sửa trực tiếp code React/Remotion cho sản phẩm:
 * Sản phẩm: Tai nghe Bluetooth Chống Ồn Chủ Động ANC Pin 48H Bass Cực Căng
 * Mẹo: Sửa bất kỳ layout, màu sắc, hiệu ứng spring/zoom bên dưới rồi bấm Lưu (Ctrl+S)
 * để khung Remotion Player bên phải cập nhật ngay lập tức!
 */
export const DynamicUserComposition: React.FC<AffiliateVideoProps> = ({
  product,
  images,
  scenes,
  voiceUrl,
  wordsTiming,
}) => {
  const { fps } = useVideoConfig();

  const activeImages = images.length > 0 ? images : product.images;
  let frameCursor = 0;

  return (
    <AbsoluteFill
      style={{
        background: 'radial-gradient(circle at 50% 25%, #1e293b 0%, #090d16 85%)',
        fontFamily: 'Inter, system-ui, sans-serif',
        overflow: 'hidden',
      }}
    >
      {/* 1. Giọng đọc AI (Edge TTS) */}
      {voiceUrl ? <Audio src={voiceUrl} /> : null}

      {/* 2. Dàn dựng từng phân cảnh theo kịch bản */}
      {scenes.map((scene, idx) => {
        const durationInFrames = Math.max(45, Math.round(scene.duration_sec * fps));
        const fromFrame = frameCursor;
        frameCursor += durationInFrames;
        const imgSrc = activeImages[scene.image_index % Math.max(1, activeImages.length)] || '';

        return (
          <Sequence
            key={scene.scene_id || idx}
            from={fromFrame}
            durationInFrames={durationInFrames}
          >
            <FloatingProduct
              imageUrl={imgSrc}
              effect={scene.motion_effect}
              headline={scene.on_screen_text}
              badgeText={scene.badge_text || "-51%"}
            />

            {/* Cảnh cuối hoặc cảnh Flash Sale: Hiện bảng giá gạch gốc + Mũi tên chỉ giỏ hàng */}
            {(scene.role === 'cta' || idx === scenes.length - 1) && (
              <>
                <PriceDropBadge
                  price={product.price || "289.000đ"}
                  originalPrice={product.original_price || "590.000đ"}
                  discountBadge={product.discount_badge || "-51%"}
                />
                <CartArrowCTA text="Bấm giỏ hàng góc trái săn ngay!" />
              </>
            )}
          </Sequence>
        );
      })}

      {/* 3. Phụ đề Karaoke nhảy từng chữ theo WordBoundary */}
      <KaraokeSubtitles words={wordsTiming} />

      {/* 4. Header thương hiệu / Tên sản phẩm rút gọn */}
      <div
        style={{
          position: 'absolute',
          top: 56,
          left: 44,
          right: 44,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <div
          style={{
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
          }}
        >
          {product.title || "Tai nghe Bluetooth Chống Ồn Chủ Động ANC Pin 48H Bass Cực Căng"}
        </div>
        {product.sold_count ? (
          <div
            style={{
              background: '#F59E0B',
              color: '#0B1120',
              padding: '10px 18px',
              borderRadius: 999,
              fontSize: 22,
              fontWeight: 800,
            }}
          >
            {product.sold_count}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
