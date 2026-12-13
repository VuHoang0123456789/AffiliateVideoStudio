import React from 'react';
import { Img, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

interface FloatingProductProps {
  imageUrl: string;
  effect?: string;
  headline?: string;
  badgeText?: string;
}

export const FloatingProduct: React.FC<FloatingProductProps> = ({
  imageUrl,
  effect = 'zoom_in',
  headline = '',
  badgeText = '',
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const entrance = spring({
    frame,
    fps,
    config: { damping: 14, stiffness: 120 },
  });

  let scale = 1;
  let translateY = 0;

  if (effect === 'zoom_in') {
    scale = interpolate(frame, [0, 150], [0.96, 1.12], { extrapolateRight: 'clamp' });
  } else if (effect === 'pan_up') {
    scale = 1.05;
    translateY = interpolate(frame, [0, 150], [28, -28], { extrapolateRight: 'clamp' });
  } else if (effect === 'float_spring') {
    scale = interpolate(entrance, [0, 1], [0.75, 1.04]);
    translateY = Math.sin(frame / 10) * 12;
  } else {
    scale = interpolate(entrance, [0, 1], [0.88, 1.0]);
  }

  const textOpacity = interpolate(frame, [0, 14], [0, 1], { extrapolateRight: 'clamp' });
  const textY = interpolate(frame, [0, 14], [24, 0], { extrapolateRight: 'clamp' });

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '150px 54px 360px 54px',
      }}
    >
      {/* Badge Pill */}
      {badgeText ? (
        <div
          style={{
            background: 'linear-gradient(90deg, #EF4444 0%, #F59E0B 100%)',
            color: '#FFFFFF',
            fontWeight: 900,
            fontSize: 28,
            letterSpacing: 1.2,
            padding: '12px 30px',
            borderRadius: 999,
            marginBottom: 28,
            boxShadow: '0 12px 32px rgba(239, 68, 68, 0.45)',
            transform: `scale(${entrance})`,
          }}
        >
          {badgeText.toUpperCase()}
        </div>
      ) : null}

      {/* Product Visual Frame */}
      <div
        style={{
          width: 820,
          height: 820,
          borderRadius: 48,
          overflow: 'hidden',
          border: '4px solid rgba(255, 255, 255, 0.16)',
          boxShadow: '0 32px 80px rgba(0, 0, 0, 0.65)',
          background: '#1E293B',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: `translateY(${translateY}px)`,
        }}
      >
        {imageUrl ? (
          <Img
            src={imageUrl}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              transform: `scale(${scale})`,
            }}
          />
        ) : null}
      </div>

      {/* Scene Headline Banner */}
      {headline ? (
        <div
          style={{
            marginTop: 36,
            opacity: textOpacity,
            transform: `translateY(${textY}px)`,
            background: 'rgba(15, 23, 42, 0.88)',
            border: '2px solid rgba(56, 189, 248, 0.45)',
            borderRadius: 28,
            padding: '20px 36px',
            maxWidth: 920,
            textAlign: 'center',
            boxShadow: '0 16px 40px rgba(0,0,0,0.45)',
          }}
        >
          <span
            style={{
              color: '#F8FAFC',
              fontSize: 42,
              fontWeight: 800,
              lineHeight: 1.28,
            }}
          >
            {headline}
          </span>
        </div>
      ) : null}
    </div>
  );
};
