import { describe, expect, it } from 'vitest';
import { DEFAULT_PRINT, normalizePrint, normalizeView } from '../src/core/normalize';
import { DEFAULT_VIEW } from '../src/core/view';
import { NO_EDITS } from '../src/core/edit';
import { followEdits, moveSheetTo, planSheets, printFrame } from '../dev/print';

describe('print settings (B8)', () => {
  it('stays absent in old projects and survives a round trip', () => {
    expect(normalizeView({}).print).toBeUndefined();
    expect(normalizeView(DEFAULT_VIEW)).toEqual(DEFAULT_VIEW);
    const print = { ...DEFAULT_PRINT, mode: 'manual' as const, sheets: [{ x: -12.5, y: 3, orient: 'landscape' as const }], basis: { rotate: 90 as const, flipH: true, crop: null, sourceW: 4000, sourceH: 3000, widthMm: 360 } };
    expect(normalizeView(JSON.parse(JSON.stringify({ ...DEFAULT_VIEW, print }))).print).toEqual(print);
  });
  it('drops NaN, huge numbers and unknown fields', () => {
    const p = normalizePrint({ mode: 'x', orient: 5, marginMm: NaN, overlapMm: 1e9, mirror: 'yes', evil: 1, sheets: [{ x: NaN, y: 0 }, { x: 1e300, y: 1, orient: 'z', extra: 2 }, null], basis: { sourceW: Infinity } });
    expect(p).toEqual({ ...DEFAULT_PRINT, overlapMm: 30, sheets: [{ x: 1e5, y: 1, orient: 'portrait' }] });
    expect(normalizePrint({ sheets: Array(1000).fill({ x: 0, y: 0 }) }).sheets).toHaveLength(200);
    expect(normalizeView({ print: 'bad' }).print).toBeUndefined();
  });
});

describe('print planning (B11)', () => {
  const wide = 360, high = 480;
  it('auto, one and manual', () => {
    const auto = planSheets(DEFAULT_PRINT, wide, high);
    expect(auto).toHaveLength(4);
    const manual = moveSheetTo(DEFAULT_PRINT, auto, 1, auto[1].x + 1, auto[1].y, wide, high);
    expect(manual.mode).toBe('manual');
    const after = planSheets(manual, wide, high);
    expect(after.map((s) => s.id)).toEqual(['A1', 'A2', 'B1', 'B2']);
    expect(after[1].x).toBeCloseTo(auto[1].x + 1, 9);
    expect(planSheets({ ...DEFAULT_PRINT, mode: 'one' }, wide, high)).toHaveLength(1);
  });
  it('keeps 20 mm of a sheet on the artwork', () => {
    const one = { ...DEFAULT_PRINT, mode: 'one' as const };
    const s = moveSheetTo(one, planSheets(one, wide, high), 0, 9999, -9999, wide, high).sheets[0];
    expect(s.x).toBe(wide - 20);
    expect(s.y).toBe(20 - 287);
  });
  it('follows a crop: 360 mm cut to 80 % is 288 mm, sheets stay on the same spot', () => {
    const first = followEdits({ ...DEFAULT_PRINT, mode: 'manual', sheets: [{ x: 100, y: 50, orient: 'portrait' }] }, NO_EDITS, 3600, 4800, 360)!;
    const cropped = { ...NO_EDITS, crop: { x: 0.1, y: 0, w: 0.8, h: 1 } };
    const next = followEdits(first.settings, cropped, 3600, 4800, 360)!;
    expect(next.widthMm).toBeCloseTo(288, 9);
    expect(next.settings.sheets[0].x).toBeCloseTo(64, 9);
    expect(next.settings.sheets[0].y).toBeCloseTo(50, 9);
    expect(followEdits(next.settings, cropped, 3600, 4800, next.widthMm)).toBeNull();
    // A new source bitmap changes neither the width nor the sheets.
    const baked = followEdits(next.settings, NO_EDITS, 2880, 4800, next.widthMm)!;
    expect(baked.widthMm).toBe(next.widthMm);
    expect(baked.settings.sheets).toEqual(next.settings.sheets);
  });
  it('never upscales and stops at 300 ppi', () => {
    expect(printFrame(1000, 500, 360)).toEqual({ w: 1000, h: 500 });
    expect(printFrame(6048, 8064, 254)).toEqual({ w: 3000, h: 4000 });
  });
});

describe('paper size: A4 and US Legal', () => {
  it('old settings stay A4 and only Legal is stored', () => {
    expect(normalizePrint({})).toEqual(DEFAULT_PRINT);
    expect('paper' in normalizePrint({ paper: 'a4' })).toBe(false);
    expect('paper' in normalizePrint({ paper: 'letter' })).toBe(false);
    expect(normalizePrint({ paper: 'legal' }).paper).toBe('legal');
  });
  it.each([
    ['a4', 'portrait', 200, 287], ['a4', 'landscape', 287, 200],
    ['legal', 'portrait', 205.9, 345.6], ['legal', 'landscape', 345.6, 205.9],
  ] as const)('%s %s: printable area', (paper, orient, w, h) => {
    for (const mode of ['auto', 'one'] as const) {
      const [sheet] = planSheets({ ...DEFAULT_PRINT, mode, orient, ...(paper === 'legal' ? { paper } : {}) }, 100, 80);
      expect([sheet.w, sheet.h].map((v) => +v.toFixed(6))).toEqual([w, h]);
    }
  });
  it('a taller sheet needs fewer of them, with the same overlap', () => {
    const a4 = planSheets(DEFAULT_PRINT, 200, 330), legal = planSheets({ ...DEFAULT_PRINT, paper: 'legal' }, 200, 330);
    expect([a4.length, legal.length]).toEqual([2, 1]);
    const two = planSheets({ ...DEFAULT_PRINT, paper: 'legal', orient: 'portrait' }, 200, 500);
    expect(two[0].y + two[0].h - two[1].y).toBeCloseTo(10, 6);
  });
});
