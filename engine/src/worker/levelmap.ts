// Level map for the tone guide: a small grid of level indices plus the numbers behind each
// level. Same tones and thresholds as the render; no DOM, no GPU.

import { grayToLstar } from '../core/color';
import type { Scale } from '../core/histogram';
import { levelOf, levelStats } from '../core/values';
import type { LevelMap } from '../types';

/**
 * lab8 = analysis buffer of the working copy (w×h), hist = the histogram of `scale`.
 * The grid samples the pixel at the centre of each cell, so every cell is a real level.
 */
export function buildLevelMap(lab8: Uint8Array, w: number, h: number, hist: ArrayLike<number>, thresholds: number[], scale: Scale, maxSide: number): LevelMap {
  const s = Math.min(1, Math.max(1, maxSide) / Math.max(w, h));
  const width = Math.max(1, Math.round(w * s)), height = Math.max(1, Math.round(h * s));
  const levels = new Uint8Array(width * height), channel = scale === 'luma' ? 3 : 0;
  for (let y = 0; y < height; y++) {
    const row = Math.floor(((y + 0.5) * h) / height) * w;
    for (let x = 0; x < width; x++) {
      levels[y * width + x] = levelOf(lab8[(row + Math.floor(((x + 0.5) * w) / width)) * 4 + channel], thresholds);
    }
  }
  const k = thresholds.length + 1;
  const toL = (t: number) => (scale === 'luma' ? grayToLstar(t) : t / 2.55);
  const range = Array.from({ length: k }, (_, i): [number, number] => [i ? toL(thresholds[i - 1]) : 0, i < k - 1 ? toL(thresholds[i]) : 100]);
  return { levels, width, height, k, share: levelStats(hist, thresholds, scale).share, range, thresholds: [...thresholds], hist: Array.from(hist) };
}
