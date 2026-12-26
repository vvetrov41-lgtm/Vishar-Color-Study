// A small ink limit on a coloured design, and the mismatch threshold.
import { describe, expect, it } from 'vitest';
import { srgbToLab } from '../src/core/color';
import { DEFAULT_PIGMENTS, focusOn, inkById, pigmentMap, PHOTO_SHIFT, type PigmentParams } from '../src/core/pigments';

// Paper, black lines, shaded red, yellow, green and blue fields, a brown band.
const W = 200, H = 200, FIELDS = [[200, 30, 40], [240, 200, 30], [40, 140, 70], [30, 80, 170]];
const img = new Uint8Array(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let c = [245, 242, 236];
  if (y > 30 && y < 130) c = FIELDS[Math.floor(x / 50)].map((v) => Math.round(v + (255 - v) * ((y - 30) / 200)));
  else if (y >= 140 && y < 170) c = [150, 90, 60];
  if (x % 50 < 4 || (y > 170 && y < 182)) c = [20, 20, 22];
  img.set([...c, 255], (y * W + x) * 4);
}
const run = (over: Partial<PigmentParams>) => pigmentMap(img, W, H, { ...DEFAULT_PIGMENTS, ...over }, PHOTO_SHIFT);
const coloured = (ids: string[]) => ids.filter((id) => { const [, a, b] = inkById(id)!.lab; return Math.hypot(a, b) > 20; }).length;

describe('pigment limit', () => {
  const by = new Map([1, 2, 3, 4, 5, 6, 16].map((n) => [n, run({ maxInks: n })]));
  it('never uses more inks than allowed and keeps more colour with more of them', () => {
    for (const [n, r] of by) expect(r.inks.length).toBeLessThanOrEqual(n);
    const lost = [...by.values()].map((r) => r.lostColor);
    for (let i = 1; i < lost.length; i++) expect(lost[i]).toBeLessThanOrEqual(lost[i - 1] + 0.01);
    expect(by.get(1)!.lostColor).toBeGreaterThan(0.3);
    expect(by.get(6)!.lostColor).toBeLessThan(0.02);
    expect(by.get(16)!.lostColor).toBeLessThan(0.02);
  });
  it('spends a small set on colour, not only on the neutral lines', () => {
    expect(coloured(by.get(2)!.inks.map((i) => i.id))).toBeGreaterThanOrEqual(1);
    expect(by.get(2)!.lostColor).toBeLessThan(0.45);
    expect(coloured(by.get(4)!.inks.map((i) => i.id))).toBeGreaterThanOrEqual(3);
  });
  it('keeps the studio choices: an ink put in stays, one left out is never used', () => {
    const black = by.get(1)!.inks[0].id;
    expect(run({ maxInks: 2, include: [black] }).inks.map((i) => i.id)).toContain(black);
    expect(run({ maxInks: 4, excluded: [black] }).inks.map((i) => i.id)).not.toContain(black);
  });
});

describe('mismatch threshold', () => {
  for (const blend of [true, false]) {
    it(`changes what is reported and no colour (${blend ? 'blend' : 'flat'})`, () => {
      const low = run({ blend, maxInks: 2, farDE: 3 }), high = run({ blend, maxInks: 2, farDE: 25 });
      expect(high.rgba).toEqual(low.rgba);
      expect(high.inks.map((i) => i.id)).toEqual(low.inks.map((i) => i.id));
      expect(low.farShare).toBeGreaterThan(high.farShare + 0.05);
      expect(low.misses.length).toBeGreaterThan(0);
      for (const m of low.misses) expect(m.usedDE).toBeGreaterThanOrEqual(3);
      // The share, the mask and the highlight are the same pixels.
      const marked = low.far.reduce((s, v) => s + v, 0);
      expect(marked / (W * H)).toBeCloseTo(low.farShare, 6);
      const shown = focusOn(low.rgba, low.index, -3, low.index2, false, low.far);
      let faded = 0;
      for (let i = 0; i < low.far.length; i++) {
        if (low.far[i]) expect(shown[i * 4]).toBe(low.rgba[i * 4]);
        else if (shown[i * 4] === shown[i * 4 + 2] && shown[i * 4] >= 190) faded++;
      }
      expect(faded).toBe(W * H - marked);
    });
  }
  it('is measured in ΔE2000 against the preview', () => {
    const r = run({ maxInks: 1, farDE: 10 });
    const paper = srgbToLab(245, 242, 236);
    expect(paper[0]).toBeGreaterThan(90);
    expect(r.far[0]).toBe(0);
  });
});
