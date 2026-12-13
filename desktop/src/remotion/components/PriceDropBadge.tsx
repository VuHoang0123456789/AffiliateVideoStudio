import React from 'react';
import { spring, useCurrentFrame, useVideoConfig } from 'remotion';

interface PriceDropBadgeProps {
  price: string;
  originalPrice?: string;
  discountBadge?: string;
}

export const PriceDropBadge: React.FC<PriceDropBadgeProps> = ({
  price,
  originalPrice,
  discountBadge,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const pop = spring({
    frame,
    fps,
    config: { damping: 11, stiffness: 140 },
  });

  if (!price) return null;

  return (
    <div
      style={{
        position: 'absolute',
        top: 145,
        right: 48,
        transform: `scale(${pop}) rotate(3deg)`,
        background: 'linear-gradient(135deg, #DC2626 0%, #EA580C 100%)',
        borderRadius: 28,
        padding: '18px 28px',
        border: '3px solid #FDE047',
        boxShadow: '0 18px 44px rgba(220, 38, 38, 0.55)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
      }}
    >
      {discountBadge ? (
        <span
          style={{
            background: '#FDE047',
            color: '#7F1D1D',
            fontWeight: 900,
            fontSize: 22,
            padding: '4px 12px',
            borderRadius: 999,
            marginBottom: 6,
          }}
        >
          FLASH SALE {discountBadge}
        </span>
      ) : null}

      {originalPrice ? (
        <span
          style={{
            color: 'rgba(255,255,255,0.78)',
            fontSize: 26,
            textDecoration: 'line-through',
            fontWeight: 600,
          }}
        >
          {originalPrice}
        </span>
      ) : null}

      <span
        style={{
          color: '#FFFFFF',
          fontSize: 48,
          fontWeight: 900,
          lineHeight: 1.1,
        }}
      >
        {price}
      </span>
    </div>
  );
};
