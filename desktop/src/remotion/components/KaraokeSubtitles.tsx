import React, { useMemo } from 'react';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { WordTimingItem } from '../types';

interface KaraokeSubtitlesProps {
  words: WordTimingItem[];
  wordsPerChunk?: number;
}

export const KaraokeSubtitles: React.FC<KaraokeSubtitlesProps> = ({
  words,
  wordsPerChunk = 6,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentMs = (frame / fps) * 1000;

  const chunks = useMemo(() => {
    const groups: Array<{ start: number; end: number; items: WordTimingItem[] }> = [];
    for (let i = 0; i < words.length; i += wordsPerChunk) {
      const slice = words.slice(i, i + wordsPerChunk);
      if (slice.length > 0) {
        groups.push({
          start: slice[0].start_ms,
          end: slice[slice.length - 1].end_ms + 220,
          items: slice,
        });
      }
    }
    return groups;
  }, [words, wordsPerChunk]);

  if (!words.length) return null;

  const activeChunk = chunks.find(
    (c) => currentMs >= c.start - 60 && currentMs <= c.end
  );
  if (!activeChunk) return null;

  return (
    <div
      style={{
        position: 'absolute',
        bottom: 330,
        left: 48,
        right: 48,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: '10px 14px',
          background: 'rgba(9, 13, 22, 0.78)',
          padding: '18px 30px',
          borderRadius: 26,
          border: '2px solid rgba(255,255,255,0.12)',
          maxWidth: 960,
        }}
      >
        {activeChunk.items.map((w, idx) => {
          const isSpoken = currentMs >= w.start_ms - 40 && currentMs <= w.end_ms + 80;
          const isPast = currentMs > w.end_ms + 80;
          return (
            <span
              key={`${w.start_ms}-${idx}`}
              style={{
                fontSize: 48,
                fontWeight: 900,
                color: isSpoken ? '#FBBF24' : isPast ? '#F8FAFC' : '#CBD5E1',
                transform: isSpoken ? 'scale(1.12)' : 'scale(1)',
                textShadow: '0 4px 14px rgba(0, 0, 0, 0.92)',
                display: 'inline-block',
              }}
            >
              {w.word}
            </span>
          );
        })}
      </div>
    </div>
  );
};
