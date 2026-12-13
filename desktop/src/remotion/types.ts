export interface ProductInfo {
  id: string;
  platform: string;
  title: string;
  price: string;
  original_price: string;
  discount_badge: string;
  sold_count: string;
  commission_rate: string;
  affiliate_url: string;
  source_url: string;
  description: string;
  highlights: string[];
  reviews: string[];
  images: string[];
  video_url?: string | null;
}

export interface WordTimingItem {
  word: string;
  start_ms: number;
  end_ms: number;
}

export interface SceneItem {
  scene_id: number;
  role: string;
  narration: string;
  on_screen_text: string;
  badge_text: string;
  image_index: number;
  motion_effect: string;
  duration_sec: number;
}

export interface AffiliateVideoProps {
  product: ProductInfo;
  images: string[];
  scenes: SceneItem[];
  voiceUrl?: string;
  wordsTiming: WordTimingItem[];
  durationInFrames?: number;
}
