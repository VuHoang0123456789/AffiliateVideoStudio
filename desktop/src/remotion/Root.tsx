import React from 'react';
import { Composition } from 'remotion';
import { DynamicUserComposition } from './DynamicUserComposition';
import { AffiliateVideoProps } from './types';

const DEFAULT_PROPS: AffiliateVideoProps = {
  product: {
    id: 'demo',
    platform: 'tiktok',
    title: 'Sản phẩm mẫu Affiliate Studio',
    price: '199.000đ',
    original_price: '399.000đ',
    discount_badge: '-50%',
    sold_count: '10k+ đã bán',
    commission_rate: '12%',
    affiliate_url: '',
    source_url: '',
    description: '',
    highlights: [],
    reviews: [],
    images: [],
  },
  images: [],
  scenes: [
    {
      scene_id: 1,
      role: 'hook',
      narration: 'Chọn sản phẩm để bắt đầu tạo video.',
      on_screen_text: 'Sẵn sàng dựng video Affiliate',
      badge_text: 'HOT DEAL',
      image_index: 0,
      motion_effect: 'zoom_in',
      duration_sec: 4,
    },
  ],
  voiceUrl: '',
  wordsTiming: [],
  durationInFrames: 150,
};

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="DynamicUserVideo"
      component={DynamicUserComposition as unknown as React.FC<Record<string, unknown>>}
      durationInFrames={300}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={DEFAULT_PROPS as unknown as Record<string, unknown>}
      calculateMetadata={({ props }) => {
        const typed = props as unknown as AffiliateVideoProps;
        const frames = typed.durationInFrames && typed.durationInFrames > 60
          ? typed.durationInFrames
          : 300;
        return {
          durationInFrames: frames,
          fps: 30,
          width: 1080,
          height: 1920,
        };
      }}
    />
  );
};
