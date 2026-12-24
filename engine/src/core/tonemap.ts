// Colour scales of the tone map. Anchors run from the darkest level to the lightest,
// with linear interpolation in sRGB between them.

import type { MapPreset } from './values';

export const TONE_ANCHORS: Record<Exclude<MapPreset, 'gray'>, readonly string[]> = {
  heat: ['#1b1464', '#5b2a9d', '#b0307f', '#ea6a3f', '#f7b23c', '#fff3b8'],
  water: ['#0e2433', '#15506b', '#1f8596', '#58b8a4', '#a9dcb0', '#f6f3d2'],
  earth: ['#24140f', '#5c2a1c', '#9b4a26', '#cf8141', '#e8bb7f', '#fbeeda'],
};
export const MAP_PRESETS: readonly MapPreset[] = ['gray', 'heat', 'water', 'earth'];
export const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const unhex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/**
 * Flat sRGB list, 3 per level. 'gray' = the level greys as the tone view paints them;
 * an own colour of a level wins over the preset.
 */
export function mapColorsFor(preset: MapPreset, gray: ArrayLike<number>, own?: ArrayLike<string | null>): number[] {
  const k = gray.length, out: number[] = [];
  for (let i = 0; i < k; i++) {
    const c = own?.[i];
    if (c && HEX_COLOR.test(c)) { out.push(...unhex(c)); continue; }
    if (preset === 'gray') { out.push(gray[i], gray[i], gray[i]); continue; }
    const st = TONE_ANCHORS[preset], t = (i / Math.max(1, k - 1)) * (st.length - 1);
    const a = Math.min(st.length - 2, Math.floor(t)), p = unhex(st[a]), q = unhex(st[a + 1]);
    out.push(...p.map((x, j) => Math.round(x + (q[j] - x) * (t - a))));
  }
  return out;
}
