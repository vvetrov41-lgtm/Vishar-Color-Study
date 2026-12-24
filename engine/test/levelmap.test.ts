import { describe, expect, it } from 'vitest';
import { grayToLstar } from '../src/core/color';
import { histogramsFromLab8 } from '../src/core/histogram';
import { DEFAULT_VIEW, planView } from '../src/core/view';
import { levelOf } from '../src/core/values';
import { buildLevelMap } from '../src/worker/levelmap';
import { lab8FromRgba, loadFixture } from './util';

const img = loadFixture('portrait'), lab8 = lab8FromRgba(img.data), h = histogramsFromLab8(lab8);
const w = img.w, ht = img.h;

describe('level map', () => {
  for (const scale of ['lstar', 'luma'] as const) {
    const { plan, stats } = planView({ ...DEFAULT_VIEW, values: { ...DEFAULT_VIEW.values, levels: 6, scale } }, h);
    it(`full size matches the render's levels (${scale})`, () => {
      const m = buildLevelMap(lab8, w, ht, h[scale], plan.thresholds, scale, 1e6);
      expect([m.width, m.height, m.k]).toEqual([w, ht, 6]);
      for (let i = 0; i < w * ht; i += 101) expect(m.levels[i]).toBe(levelOf(lab8[i * 4 + (scale === 'luma' ? 3 : 0)], plan.thresholds));
      expect(m.share).toEqual(stats.values!.share);
      expect(m.hist).toEqual(Array.from(h[scale]));
    });
    it(`small grid keeps the aspect; ranges are contiguous L* (${scale})`, () => {
      const m = buildLevelMap(lab8, w, ht, h[scale], plan.thresholds, scale, 100);
      expect(Math.max(m.width, m.height)).toBe(100);
      expect(Math.abs(m.width / m.height - w / ht)).toBeLessThan(0.02);
      expect(m.levels.length).toBe(m.width * m.height);
      expect([m.range[0][0], m.range[5][1]]).toEqual([0, 100]);
      for (let i = 1; i < 6; i++) expect(m.range[i][0]).toBe(m.range[i - 1][1]);
      const t = plan.thresholds[0];
      expect(m.range[0][1]).toBeCloseTo(scale === 'luma' ? grayToLstar(t) : t / 2.55);
    });
  }
});
