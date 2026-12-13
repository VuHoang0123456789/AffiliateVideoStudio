import React from 'react';
import { useCurrentFrame } from 'remotion';

interface CartArrowCTAProps {
  text?: string;
}

export const CartArrowCTA: React.FC<CartArrowCTAProps> = ({
  text = 'Bấm giỏ hàng góc trái mua ngay!',
}) => {
  const frame = useCurrentFrame();
  const bounce = Math.sin(frame / 4.5) * 12;

  return (
    <div
      style={{
        position: 'absolute',
        bottom: 120,
        left: 46,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        transform: `translateY(${bounce}px)`,
      }}
    >
      <div
        style={{
          background: 'linear-gradient(90deg, #F59E0B 0%, #FBBF24 100%)',
          color: '#090D16',
          padding: '16px 28px',
          borderRadius: 22,
          fontWeight: 900,
          fontSize: 32,
          boxShadow: '0 14px 34px rgba(245, 158, 11, 0.55)',
          border: '3px solid #FFFBEB',
        }}
      >
        🛒 {text}
      </div>
      <div
        style={{
          fontSize: 56,
          marginLeft: 24,
          marginTop: 4,
          filter: 'drop-shadow(0 6px 10px rgba(0,0,0,0.7))',
        }}
      >
        ↙️
      </div>
    </div>
  );
};
