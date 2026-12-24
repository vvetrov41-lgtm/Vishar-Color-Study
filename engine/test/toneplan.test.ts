import { describe, expect, it } from 'vitest';
import { grayToLstar, lstarToGray } from '../src/core/color';
import { histogramsFromLab8 } from '../src/core/histogram';
import { normalizeView } from '../src/core/normalize';
import { mapColorsFor } from '../src/core/tonemap';
import { levelOf, levelStats, moveThreshold, setLevels, setScale, validManual, valuesThresholds, DEFAULT_VALUES, type ValuesParams } from '../src/core/values';
import { DEFAULT_VIEW, planView, renderReference, toneOf, type ViewState } from '../src/core/view';
import { srgbToLab } from '../src/core/color';
import { FIXTURES, lab8FromRgba, loadFixture } from './util';

const withValues = (v: Partial<ValuesParams>): ViewState => ({ ...DEFAULT_VIEW, view: 'values', values: { ...DEFAULT_VIEW.values, ...v } });

describe('tone plan without the new fields', () => {
  // The renderer before manual boundaries and map colours, kept here as the oracle.
  for (const name of FIXTURES) {
    it(`plan and pixels unchanged on ${name}`, () => {
      const img = loadFixture(name), h = histogramsFromLab8(lab8FromRgba(img.data));
      for (const [scale, method, highlight] of [['lstar', 'kmeans', -1], ['luma', 'kmeans', 3], ['lstar', 'even', 2]] as const) {
        const { plan } = planView(withValues({ scale, method, highlight }), h);
        const t = valuesThresholds(h[scale], { levels: 9, method }, scale === 'luma' && method === 'kmeans');
        const ls = levelStats(h[scale], t, scale);
        expect(plan.thresholds).toEqual(t);
        expect(plan.levelGray).toEqual(ls.gray);
        expect([plan.levelColor, plan.focusStyle]).toEqual([[], 0]);
        const want = new Uint8ClampedArray(img.data.length);
        for (let j = 0; j < img.data.length; j += 4) {
          const [r, g, b] = [img.data[j], img.data[j + 1], img.data[j + 2]];
          const lev = levelOf(toneOf(r, g, b, plan.scale, srgbToLab(r, g, b)[0]), t);
          let o = ls.gray[lev];
          if (highlight >= 0 && lev !== highlight) o = o * 0.3 + 230 * 0.7;
          want.set([o, o, o, 255], j);
        }
        expect(Buffer.from(renderReference(img.data, plan).buffer).equals(Buffer.from(want.buffer))).toBe(true);
      }
    });
  }
});

const img = loadFixture('portrait'), hist = histogramsFromLab8(lab8FromRgba(img.data));

describe('manual boundaries', () => {
  it('replace the automatic ones only when valid', () => {
    const manual = [40.5, 100.5, 180.5];
    expect(planView(withValues({ levels: 4, manual }), hist).plan.thresholds).toEqual(manual);
    const auto = planView(withValues({ levels: 4 }), hist).plan.thresholds;
    for (const bad of [[40.5, 100.5], [40.5, 40.5, 180.5], [40.5, 41.5, 180.5], [100.5, 40.5, 180.5], [NaN, 100.5, 180.5], [-3, 100, 180]]) {
      expect(planView(withValues({ levels: 4, manual: bad }), hist).plan.thresholds).toEqual(auto);
    }
  });
  it('first move puts every boundary on a half unit and keeps the gap', () => {
    expect(moveThreshold([30.2, 90.9, 200], 1, 120.7)).toEqual([30.5, 120.5, 200.5]);
    expect(moveThreshold([100.2, 101.3, 102.9], 0, 100)).toEqual([100.5, 102.5, 104.5]);
    expect(moveThreshold([30.5, 90.5, 200.5], 1, -50)).toEqual([30.5, 32.5, 200.5]);
    expect(moveThreshold([30.5, 90.5, 200.5], 1, 999)).toEqual([30.5, 198.5, 200.5]);
    expect(moveThreshold([0.2, 254.9], 0, -1)).toEqual([1.5, 253.5]);
  });
  it('stays valid under random moves of 19 boundaries', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let t = Array.from({ length: 19 }, () => rnd() * 255).sort((a, b) => a - b);
    for (let i = 0; i < 2000; i++) {
      t = moveThreshold(t, Math.floor(rnd() * 19), rnd() * 300 - 20);
      expect(validManual(t, 20) && t.every((x) => x % 1 === 0.5)).toBe(true);
    }
  });
});

describe('level count and scale', () => {
  const set: ValuesParams = { ...DEFAULT_VALUES, levels: 3, manual: [60.5, 160.5], paint: 'map', mapColors: ['#ff0000', null, null], tags: ['A', null, 'B'], highlight: 1 };
  it('a new level count drops per-level settings', () => {
    expect(setLevels(set, 3)).toBe(set);
    expect(setLevels(set, 5)).toEqual({ ...DEFAULT_VALUES, levels: 5, paint: 'map', highlight: -1 });
  });
  it('a new scale converts the boundaries through the same grey', () => {
    const luma = setScale(set, 'luma');
    expect(luma.manual).toEqual(set.manual!.map((t) => lstarToGray(t / 2.55) + 0.5));
    expect(luma.tags).toEqual(set.tags);
    expect(setScale(luma, 'lstar').manual).toEqual(luma.manual!.map((t) => Math.floor(grayToLstar(t) * 2.55) + 0.5));
    expect(setScale(set, 'lstar')).toBe(set);
  });
});

describe('tone map', () => {
  it('presets run dark to light; gray equals the level greys; own colour wins', () => {
    const gray = [10.25, 90, 240];
    expect(mapColorsFor('gray', gray)).toEqual([10.25, 10.25, 10.25, 90, 90, 90, 240, 240, 240]);
    const heat = mapColorsFor('heat', gray, [null, '#010203', 'red']);
    expect(heat.slice(0, 6)).toEqual([0x1b, 0x14, 0x64, 1, 2, 3]);
    expect(heat.slice(6)).toEqual([0xff, 0xf3, 0xb8]);
  });
  it('paints by level, and greys the others around the highlighted one', () => {
    const s = withValues({ levels: 6, paint: 'map', mapPreset: 'water', showHue: true, highlight: 2 });
    const { plan } = planView(s, hist);
    expect([plan.levelColor!.length, plan.focusStyle, plan.showHue]).toEqual([60, 1, false]);
    const out = renderReference(img.data, plan);
    const want = new Uint8ClampedArray(3);
    for (let j = 0; j < img.data.length; j += 4 * 997) {
      const lev = levelOf(toneOf(img.data[j], img.data[j + 1], img.data[j + 2], 0), plan.thresholds);
      const q = 168 + (plan.levelGray[lev] - 128) * 0.35;
      want.set(lev === 2 ? plan.levelColor!.slice(6, 9) : [q, q, q]);
      expect([...out.subarray(j, j + 3)]).toEqual([...want]);
    }
  });
  it('gray map without highlight equals the tone view', () => {
    const a = renderReference(img.data, planView(withValues({ paint: 'map' }), hist).plan);
    const b = renderReference(img.data, planView(withValues({}), hist).plan);
    expect(Buffer.from(a.buffer).equals(Buffer.from(b.buffer))).toBe(true);
  });
});

describe('normalizeView', () => {
  it('keeps a complete view as it is, as a copy', () => {
    const out = normalizeView(JSON.parse(JSON.stringify(DEFAULT_VIEW)));
    expect(out).toEqual(DEFAULT_VIEW);
    const d = normalizeView(undefined);
    expect(d).toEqual(DEFAULT_VIEW);
    expect(d.tattoo.skin.cal[0]).not.toBe(DEFAULT_VIEW.tattoo.skin.cal[0]);
    expect(d.tattoo.pigments.tonesL).not.toBe(DEFAULT_VIEW.tattoo.pigments.tonesL);
  });
  it('keeps valid new fields', () => {
    const v = { ...DEFAULT_VALUES, levels: 3, manual: [60.5, 160.5], paint: 'map' as const, mapPreset: 'earth' as const, mapColors: ['#A0b1C2', null, null], tags: ['ЧЁРН', null, 'КОЖА'] };
    expect(normalizeView({ values: v }).values).toEqual(v);
  });
  it('fills an old saved view', () => {
    const out = normalizeView({ view: 'notan', values: { levels: 4 }, tattoo: { widthCm: 15, pigments: { maxInks: 6 } } });
    expect(out.values).toEqual({ ...DEFAULT_VALUES, levels: 4 });
    expect([out.view, out.tattoo.widthCm, out.tattoo.pigments.maxInks, out.tattoo.pigments.farDE]).toEqual(['notan', 15, 6, 10]);
  });
  it('repairs garbage without throwing', () => {
    const junk = [null, 5, 'x', [], NaN, {}, { values: null, tattoo: 7, highlight: { target: [1, 'a', 2] } }];
    for (const j of junk) expect(normalizeView(j)).toEqual(DEFAULT_VIEW);
    const out = normalizeView({ view: 'zzz', values: { levels: 1e9, manual: [5, 4], paint: 'x', mapPreset: 'toString', mapColors: ['red', 3], tags: ['123456789', 8, '🖤🖤🖤🖤🖤🖤'], highlight: 99, brightness: Infinity } });
    expect(out.view).toBe('values');
    expect(out.values).toEqual({ ...DEFAULT_VALUES, levels: 20, highlight: 19, mapColors: [null, null], tags: ['12345', null, '🖤🖤🖤🖤🖤'] });
  });
});
