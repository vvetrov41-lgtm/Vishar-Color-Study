// A small ink limit on a coloured design, and the mismatch threshold.
import { deltaE2000 } from '../src/core/colorinfo';
import { describe, expect, it } from 'vitest';
import { srgbToLab } from '../src/core/color';
import { DEFAULT_PIGMENTS, focusOn, inkById, pigmentMap, PHOTO_SHIFT, type PigmentParams } from '../src/core/pigments';
import { loadFixture } from './util';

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
  it('with one ink draws in a colour, or in the closest ink when asked for accuracy', () => {
    const hue = by.get(1)!, exact = run({ maxInks: 1, keepHue: false });
    expect(coloured([hue.inks[0].id])).toBe(1);
    expect(coloured([exact.inks[0].id])).toBe(0);
    expect(hue.lostColor).toBeLessThan(exact.lostColor - 0.15);
    // The price of the colour is reported, not hidden.
    expect(hue.meanDE).toBeGreaterThan(exact.meanDE);
    // A grey design gets no colour it never had.
    const grey = Uint8Array.from(img, (v, i) => (i % 4 === 3 ? v : img[i - (i % 4)]));
    const g = (keepHue: boolean) => pigmentMap(grey, W, H, { ...DEFAULT_PIGMENTS, maxInks: 1, keepHue }, PHOTO_SHIFT);
    expect(g(true).inks.map((i) => i.id)).toEqual(g(false).inks.map((i) => i.id));
  });
  it('keeps the hues of a still life with three inks', () => {
    const s = loadFixture('stilllife'), r = pigmentMap(s.data, s.w, s.h, { ...DEFAULT_PIGMENTS, maxInks: 3 }, PHOTO_SHIFT);
    expect(r.lostColor).toBeLessThan(0.02);
    expect(r.meanDE).toBeLessThanOrEqual(3.6);
  });
  it('keeps the studio choices: an ink put in stays, one left out is never used', () => {
    const black = run({ maxInks: 1, keepHue: false }).inks[0].id;
    expect(run({ maxInks: 2, include: [black] }).inks.map((i) => i.id)).toContain(black);
    expect(run({ maxInks: 4, excluded: [black] }).inks.map((i) => i.id)).not.toContain(black);
    // Two put in with a limit of one: both are used (the panel says so); one left out still wins.
    const other = run({ maxInks: 1 }).inks[0].id;
    expect(other).not.toBe(black);
    expect(run({ maxInks: 1, include: [black, other] }).inks.map((i) => i.id).sort()).toEqual([black, other].sort());
    expect(run({ maxInks: 1, include: [black, other], excluded: [other] }).inks.map((i) => i.id)).toEqual([black]);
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
  it('judges each pixel, not the colour bin it falls in', () => {
    // Two greens of one 8×8×8 bin: the bin is painted as their mean.
    const two = [[64, 128, 64], [71, 135, 71]], w = 20, data = new Uint8Array(w * w * 4);
    for (let i = 0; i < w * w; i++) data.set([...two[i < w * w / 2 ? 0 : 1], 255], i * 4);
    const map = (farDE: number) => pigmentMap(data, w, w, { ...DEFAULT_PIGMENTS, maxInks: 1, farDE }, PHOTO_SHIFT);
    const r = map(3), de = two.map((c) => deltaE2000(srgbToLab(c[0], c[1], c[2]), srgbToLab(r.rgba[0], r.rgba[1], r.rgba[2])));
    expect(Math.abs(de[0] - de[1])).toBeGreaterThan(0.3);
    const cut = map((de[0] + de[1]) / 2), worse = de[0] > de[1] ? 0 : 1;
    expect(cut.farShare).toBe(0.5);
    expect(cut.far[0]).toBe(worse === 0 ? 1 : 0);
    expect(cut.far[w * w - 1]).toBe(worse === 1 ? 1 : 0);
    expect(cut.misses.map((m) => m.share)).toEqual([0.5]);
  });
  it('is measured in ΔE2000 against the preview', () => {
    const r = run({ maxInks: 1, farDE: 10 });
    const paper = srgbToLab(245, 242, 236);
    expect(paper[0]).toBeGreaterThan(90);
    expect(r.far[5 * W + 10]).toBe(0);
  });
});

describe('one ink on the design', () => {
  it('highlights exactly the pixels it colours, with the tones they really have', () => {
    const s = loadFixture('stilllife'), r = pigmentMap(s.data, s.w, s.h, { ...DEFAULT_PIGMENTS, maxInks: 16 }, PHOTO_SHIFT), n = s.w * s.h;
    r.inks.forEach((k, j) => {
      const out = focusOn(r.rgba, r.index, j, r.index2, false), tones = new Set<string>();
      let own = 0, coloured = 0;
      for (let i = 0; i < n; i++) {
        if (r.index[i] === j && r.index2![i] < 0) { own++; tones.add('#' + [0, 1, 2].map((c) => out[i * 4 + c].toString(16).padStart(2, '0')).join('').toUpperCase()); }
        else if (out[i * 4] !== out[i * 4 + 2]) coloured++;
      }
      expect(own / n).toBeCloseTo(k.pure, 6);
      // Never alone: an empty highlight, not the whole picture standing in for it.
      expect(coloured).toBe(0);
      expect(k.pureShades.length > 0).toBe(own > 0);
      for (const c of k.pureShades) expect(tones.has(c)).toBe(true);
    });
  });
});
