import { describe, expect, it } from 'vitest';
import { editedSize, flipEdits, NO_EDITS, rotateEdits, type PhotoEdits } from '../src/core/edit';
import { axisStarts, layoutSheets, remapSheet, sheetWindow, widthAfterEdits, type SheetRect } from '../src/core/sheets';

const TOL = 0.01;
const near = (actual: number[], expected: number[], tol = TOL) => {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((v, i) => expect(Math.abs(v - expected[i])).toBeLessThan(tol));
};

/** Column starts (row A) and row starts (column 1) of a layout. */
const starts = (sheets: SheetRect[]) => ({
  xs: sheets.filter((s) => s.row === 0).sort((a, b) => a.col - b.col).map((s) => s.x),
  ys: sheets.filter((s) => s.col === 0).sort((a, b) => a.row - b.row).map((s) => s.y),
});

describe('axisStarts: table rows (m=5, o=10)', () => {
  it('200 mm on a 200 mm printable side is one sheet at 0', () => near(axisStarts(200, 210, 5, 10), [0]));
  it('201 mm portrait: 2 sheets at −94.5; 95.5', () => near(axisStarts(201, 210, 5, 10), [-94.5, 95.5]));
  it('360 mm portrait: 2 sheets at −15; 175', () => near(axisStarts(360, 210, 5, 10), [-15, 175]));
  it('480 mm on the 297 mm side: 2 sheets at −42; 235', () => near(axisStarts(480, 297, 5, 10), [-42, 235]));
  it('400 mm landscape: 2 sheets at −82; 195', () => near(axisStarts(400, 297, 5, 10), [-82, 195]));
  it('300 mm on the 210 mm side: 2 sheets at −45; 145', () => near(axisStarts(300, 210, 5, 10), [-45, 145]));
  it('533.33 mm portrait: 2 sheets at −15.33; 261.67', () => near(axisStarts(533.33, 297, 5, 10), [-15.33, 261.67]));
  it('400 mm portrait: 3 sheets at −90; 100; 290', () => near(axisStarts(400, 210, 5, 10), [-90, 100, 290]));
  it('525 mm landscape: 2 sheets at −19.5; 257.5', () => near(axisStarts(525, 297, 5, 10), [-19.5, 257.5]));
  it('700 mm on the 210 mm side: 4 sheets at −35; 155; 345; 535', () => near(axisStarts(700, 210, 5, 10), [-35, 155, 345, 535]));
});

describe('layoutSheets: table rows (auto orientation, m=5, o=10)', () => {
  const rows: [string, number, number, number, 'portrait' | 'landscape', number[], number[]][] = [
    ['200×287', 200, 287, 1, 'portrait', [0], [0]],
    ['201×287', 201, 287, 2, 'portrait', [-94.5, 95.5], [0]],
    ['360×480', 360, 480, 4, 'portrait', [-15, 175], [-42, 235]],
    ['400×300', 400, 300, 4, 'landscape', [-82, 195], [-45, 145]],
    ['400×533.33', 400, 533.33, 6, 'portrait', [-90, 100, 290], [-15.33, 261.67]],
    ['525×700', 525, 700, 8, 'landscape', [-19.5, 257.5], [-35, 155, 345, 535]],
  ];
  it.each(rows)('%s layout', (_name, w, h, count, orient, xs, ys) => {
    const sheets = layoutSheets(w, h);
    expect(sheets).toHaveLength(count);
    expect(new Set(sheets.map((s) => s.orient))).toEqual(new Set([orient]));
    const s = starts(sheets);
    near(s.xs, xs);
    near(s.ys, ys);
  });

  it('a tie in sheet count picks portrait', () => {
    expect(layoutSheets(201, 287)[0].orient).toBe('portrait');
  });

  it('sheet ids: row letters, column from 1, AA after Z', () => {
    const sheets = layoutSheets(400, 533.3333, { orient: 'portrait' });
    expect(sheets.map((s) => s.id)).toEqual(['A1', 'A2', 'A3', 'B1', 'B2', 'B3']);
    const tall = layoutSheets(100, 27 * 287, { orient: 'portrait', overlapMm: 0 });
    expect(tall[25].id).toBe('Z1');
    expect(tall[26].id).toBe('AA1');
  });

  it('sheet rectangles are the printable area, without margins', () => {
    const s = layoutSheets(400, 300, { orient: 'landscape' })[0];
    expect(s.w).toBeCloseTo(287, 9);
    expect(s.h).toBeCloseTo(200, 9);
  });
});

describe('sheetWindow: exact 48 MP windows (6048×8064, 400 mm wide)', () => {
  const W = 6048, H = 8064, MM = 400, M = 5;
  const sheets = layoutSheets(MM, H * MM / W, { orient: 'portrait' });
  const at = (id: string) => sheets.find((s) => s.id === id)!;

  it('A1 window 0,0 1664×4108, paper 95; 20.333', () => {
    const win = sheetWindow(at('A1'), W, H, MM, M)!;
    expect([win.x0, win.y0, win.w, win.h]).toEqual([0, 0, 1664, 4108]);
    near([win.place.x, win.place.y], [95, 20.333]);
  });
  it('A2 window 1512,0 3024×4108, paper 5; 20.333', () => {
    const win = sheetWindow(at('A2'), W, H, MM, M)!;
    expect([win.x0, win.y0, win.w, win.h]).toEqual([1512, 0, 3024, 4108]);
    near([win.place.x, win.place.y], [5, 20.333]);
  });
  it('A3 window 4384,0 1664×4108, paper 4.947; 20.333', () => {
    const win = sheetWindow(at('A3'), W, H, MM, M)!;
    expect([win.x0, win.y0, win.w, win.h]).toEqual([4384, 0, 1664, 4108]);
    near([win.place.x, win.place.y], [4.947, 20.333]);
  });
  it('B2 window 1512,3956 3024×4108, paper 5; 4.974', () => {
    const win = sheetWindow(at('B2'), W, H, MM, M)!;
    expect([win.x0, win.y0, win.w, win.h]).toEqual([1512, 3956, 3024, 4108]);
    near([win.place.x, win.place.y], [5, 4.974]);
  });
  it('point x = 105 mm lies on A1 at 105 mm and on A2 at 5 mm', () => {
    const a1 = at('A1'), a2 = at('A2');
    expect(105 - a1.x).toBeCloseTo(195, 6);
    expect(105 - a2.x).toBeCloseTo(5, 6);
  });
  it('a sheet away from the frame gives null', () => {
    expect(sheetWindow({ x: 1000, y: 0, w: 200, h: 287 }, W, H, MM, M)).toBeNull();
  });
});

describe('crop and rotation', () => {
  const SW = 1000, SH = 800; // source px
  const sheet0: SheetRect = { id: 'A1', row: 0, col: 0, orient: 'portrait', x: 0, y: 0, w: 200, h: 287 };

  it('crop to 80% at 360 mm is 288 mm', () => {
    expect(widthAfterEdits(360, 1000, 800)).toBeCloseTo(288, 9);
    expect(editedSize(SW, SH, { ...NO_EDITS, crop: { x: 0, y: 0, w: 0.8, h: 1 } })).toEqual([800, 800]);
  });

  it('crop keeps the sheet on the same part of the picture', () => {
    const cropped = remapSheet(sheet0, NO_EDITS, { ...NO_EDITS, crop: { x: 0, y: 0, w: 0.8, h: 1 } }, SW, SH, 360);
    near([cropped.x, cropped.y, cropped.w, cropped.h], [0, 0, 200, 287]);
    expect(cropped.orient).toBe('portrait');
  });

  it('rotation 90 swaps w/h and orientation', () => {
    const r = remapSheet(sheet0, NO_EDITS, { ...NO_EDITS, rotate: 90 }, SW, SH, 360);
    near([r.x, r.y, r.w, r.h], [1, 0, 287, 200]);
    expect(r.orient).toBe('landscape');
  });

  it('rotation 90 + crop: sheet maps through the inverse transform', () => {
    const sheet = { ...sheet0, x: -50, y: 10 };
    const next: PhotoEdits = { ...NO_EDITS, rotate: 90, crop: { x: 0.1, y: 0, w: 0.8, h: 1 } };
    const r = remapSheet(sheet, NO_EDITS, next, SW, SH, 360);
    near([r.x, r.y, r.w, r.h], [-37.8, -50, 287, 200]);
    expect(r.orient).toBe('landscape');
    expect(widthAfterEdits(360, 1000, 640)).toBeCloseTo(230.4, 9);
  });

  it('four 90° turns are the identity', () => {
    const sheet = layoutSheets(400, 533.3333, { orient: 'portrait' })[4];
    let e: PhotoEdits = NO_EDITS, mm = 360, cur = sheet;
    for (let i = 0; i < 4; i++) {
      const next = rotateEdits(e, 1);
      const [ow] = editedSize(SW, SH, e), [nw] = editedSize(SW, SH, next);
      cur = remapSheet(cur, e, next, SW, SH, mm);
      mm = widthAfterEdits(mm, ow, nw);
      e = next;
    }
    expect(e).toEqual(NO_EDITS);
    near([cur.x, cur.y, cur.w, cur.h], [sheet.x, sheet.y, sheet.w, sheet.h], 1e-6);
    expect(cur.orient).toBe(sheet.orient);
    expect(mm).toBeCloseTo(360, 6);
  });

  it('two mirrors are the identity and one keeps the size', () => {
    const once = remapSheet(sheet0, NO_EDITS, flipEdits(NO_EDITS), SW, SH, 360);
    expect(once.w).toBeCloseTo(sheet0.w, 9);
    expect(once.h).toBeCloseTo(sheet0.h, 9);
    expect(once.orient).toBe('portrait');
    const twice = remapSheet(once, flipEdits(NO_EDITS), NO_EDITS, SW, SH, 360);
    near([twice.x, twice.y, twice.w, twice.h], [0, 0, 200, 287], 1e-6);
  });
});

describe('rejection', () => {
  it('printable size <= 0 throws', () => {
    expect(() => layoutSheets(100, 100, { orient: 'portrait', marginMm: 105 })).toThrow();
    expect(() => axisStarts(100, 210, 105, 10)).toThrow();
  });
  it('step <= 0 throws', () => {
    expect(() => layoutSheets(100, 100, { orient: 'portrait', overlapMm: 200 })).toThrow();
    expect(() => axisStarts(100, 210, 5, 200)).toThrow();
  });
  it('NaN throws', () => {
    expect(() => layoutSheets(NaN, 100)).toThrow();
    expect(() => axisStarts(100, 210, NaN, 10)).toThrow();
  });
  it('more than 200 sheets throws', () => {
    expect(() => layoutSheets(5000, 5000, { orient: 'portrait' })).toThrow(/200/);
  });
});

// Deterministic PRNG (mulberry32) so the 10 000 cases are the same on every run.
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('random layouts (seed 20261224, 10 000 cases)', () => {
  it('cover the artwork, overlap exactly o, and use the minimal number of sheets per axis', () => {
    const rnd = rng(20261224);
    const TOL_MM = 1e-6;
    for (let i = 0; i < 10000; i++) {
      const D = [1 + rnd() * 1500, 1 + rnd() * 1500];
      const m = rnd() * 15, o = rnd() * 30;
      for (const orient of ['portrait', 'landscape'] as const) {
        const sheets = layoutSheets(D[0], D[1], { orient, marginMm: m, overlapMm: o });
        const [pw, ph] = orient === 'portrait' ? [210, 297] : [297, 210];
        const U = [pw - 2 * m, ph - 2 * m];
        const s = [U[0] - o, U[1] - o];
        const xs = starts(sheets).xs, ys = starts(sheets).ys;

        // Coverage: first sheet reaches the left edge, last one reaches the right edge.
        expect(sheets.length).toBe(xs.length * ys.length);
        expect(Math.min(...sheets.map((p) => p.x))).toBeLessThanOrEqual(TOL_MM);
        expect(Math.max(...sheets.map((p) => p.x + p.w))).toBeGreaterThanOrEqual(D[0] - TOL_MM);
        expect(Math.min(...sheets.map((p) => p.y))).toBeLessThanOrEqual(TOL_MM);
        expect(Math.max(...sheets.map((p) => p.y + p.h))).toBeGreaterThanOrEqual(D[1] - TOL_MM);

        // Exact overlap between neighbours: U − step = o.
        for (let k = 1; k < xs.length; k++) expect(Math.abs(U[0] - (xs[k] - xs[k - 1]) - o)).toBeLessThan(TOL_MM);
        for (let k = 1; k < ys.length; k++) expect(Math.abs(U[1] - (ys[k] - ys[k - 1]) - o)).toBeLessThan(TOL_MM);

        // Minimal: one sheet fewer on either axis leaves a gap.
        const minimal = (n: number, d: number, u: number, st: number) =>
          n === 1 ? d <= u + TOL_MM : u + (n - 2) * st < d - TOL_MM;
        expect(minimal(xs.length, D[0], U[0], s[0])).toBe(true);
        expect(minimal(ys.length, D[1], U[1], s[1])).toBe(true);
        expect(sheets.every((p) => p.w === U[0] && p.h === U[1])).toBe(true);
      }

      // Auto picks the orientation with fewer sheets (portrait on a tie).
      const p = layoutSheets(D[0], D[1], { orient: 'portrait', marginMm: m, overlapMm: o }).length;
      const l = layoutSheets(D[0], D[1], { orient: 'landscape', marginMm: m, overlapMm: o }).length;
      const auto = layoutSheets(D[0], D[1], { marginMm: m, overlapMm: o });
      expect(auto.length).toBe(Math.min(p, l));
      expect(auto[0].orient).toBe(p <= l ? 'portrait' : 'landscape');
    }
  });
});
