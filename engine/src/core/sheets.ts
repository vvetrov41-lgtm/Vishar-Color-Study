// Sheet geometry for printing at 1:1 (B7), A4 or US Legal. Pure TypeScript, no DOM.
//
// Sheets move over the artwork; the artwork itself stays whole. Sheet rectangles are the
// printable area (margins excluded), in mm relative to the artwork's top-left corner.
// Per axis: D = artwork, P = paper side, m = margin, o = overlap, U = P − 2m (printable),
// s = U − o (step). Sheet i starts at x_i = (D − (U + (n−1)·s)) / 2 + i·s; a negative start
// means a white margin on the artwork's left/top edge.
//
// Frame pixels: the working frame is frameW × frameH px and widthMm is its width in mm, so
// the scale k = widthMm / frameW (mm per px) is the same on both axes. Crop, rotation and
// mirror keep k, so a sheet is moved by a rigid transform in mm (see remapSheet).

import { applyAffine, editedSize, editTransform, type Affine, type PhotoEdits } from './edit';

/** The only place that knows the physical paper sizes (mm, portrait). US Legal is 8.5 × 14 in. */
export const PAPERS = {
  a4: { w: 210, h: 297, name: 'A4' },
  legal: { w: 215.9, h: 355.6, name: 'US Legal' },
} as const;
export type PaperSize = keyof typeof PAPERS;
export const MAX_SHEETS = 200;

export type Orient = 'portrait' | 'landscape';

/** Printable area of a sheet on the artwork, mm. */
export interface SheetPos { x: number; y: number; w: number; h: number }

export interface SheetRect extends SheetPos {
  /** Row letters A..Z, AA..; column from 1, e.g. "A1", "B2". */
  id: string;
  row: number;
  col: number;
  orient: Orient;
}

export interface LayoutOptions {
  /** Default 'a4'. */
  paper?: PaperSize;
  /** Default 'auto': the orientation with fewer sheets; a tie picks portrait. */
  orient?: Orient | 'auto';
  /** Printer margin on each side, mm. Default 5. */
  marginMm?: number;
  /** Overlap between neighbouring sheets, mm. Default 10. */
  overlapMm?: number;
}

const EPS = 1e-9;
const PX_EPS = 1e-7;

function need(name: string, v: number): void {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RangeError(`${name} must be a finite number`);
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** [width, height] of the paper as it lies, mm. */
export function paperMm(o: Orient, paper: PaperSize = 'a4'): [number, number] {
  const { w, h } = PAPERS[paper];
  return o === 'portrait' ? [w, h] : [h, w];
}

/** Row letters A..Z, AA.. (bijective base 26) and column number from 1. */
function sheetId(row: number, col: number): string {
  let s = '', n = row + 1;
  while (n > 0) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s + (col + 1);
}

/** Left (or top) edges of the sheets along one axis, mm relative to the artwork. */
export function axisStarts(designMm: number, paperMm: number, marginMm: number, overlapMm: number): number[] {
  need('designMm', designMm);
  need('paperMm', paperMm);
  need('marginMm', marginMm);
  need('overlapMm', overlapMm);
  if (designMm <= 0) throw new RangeError('design size must be > 0');
  if (marginMm < 0 || overlapMm < 0) throw new RangeError('margin and overlap must be >= 0');
  const U = paperMm - 2 * marginMm;
  if (!(U > 0)) throw new RangeError('printable size must be > 0');
  const s = U - overlapMm;
  if (!(s > 0)) throw new RangeError('step must be > 0: overlap is not smaller than the printable size');
  const n = designMm <= U ? 1 : Math.ceil((designMm - overlapMm) / s - EPS);
  if (n > MAX_SHEETS) throw new RangeError(`more than ${MAX_SHEETS} sheets`);
  const first = (designMm - (U + (n - 1) * s)) / 2;
  return Array.from({ length: n }, (_, i) => first + i * s);
}

/** Sheets that cover a widthMm × heightMm artwork, row-major (A1, A2, …, B1, …). */
export function layoutSheets(widthMm: number, heightMm: number, options: LayoutOptions = {}): SheetRect[] {
  const orient = options.orient ?? 'auto';
  const margin = options.marginMm ?? 5;
  const overlap = options.overlapMm ?? 10;
  need('widthMm', widthMm);
  need('heightMm', heightMm);
  need('marginMm', margin);
  need('overlapMm', overlap);

  type Layout = { orient: Orient; xs: number[]; ys: number[]; w: number; h: number };
  const candidates: Orient[] = orient === 'auto' ? ['portrait', 'landscape'] : [orient];
  let best: Layout | undefined;
  let lastError: unknown;
  for (const o of candidates) {
    const [pw, ph] = paperMm(o, options.paper);
    let xs: number[], ys: number[];
    try {
      xs = axisStarts(widthMm, pw, margin, overlap);
      ys = axisStarts(heightMm, ph, margin, overlap);
    } catch (e) {
      if (orient !== 'auto') throw e;
      lastError = e;
      continue;
    }
    // Strict "<" keeps portrait on a tie (it is tried first).
    if (!best || xs.length * ys.length < best.xs.length * best.ys.length) {
      best = { orient: o, xs, ys, w: pw - 2 * margin, h: ph - 2 * margin };
    }
  }
  if (!best) throw lastError;
  const b: Layout = best;
  if (b.xs.length * b.ys.length > MAX_SHEETS) throw new RangeError(`more than ${MAX_SHEETS} sheets`);

  const sheets: SheetRect[] = [];
  b.ys.forEach((y, row) => b.xs.forEach((x, col) => {
    sheets.push({ id: sheetId(row, col), row, col, orient: b.orient, x, y, w: b.w, h: b.h });
  }));
  return sheets;
}

/**
 * Window of the working frame (whole px, rounded outwards) under a sheet, and the place
 * of that window on paper. Null when the sheet does not touch the frame.
 */
export function sheetWindow(
  sheet: SheetPos, frameW: number, frameH: number, widthMm: number, marginMm: number,
): { x0: number; y0: number; w: number; h: number; place: SheetPos } | null {
  need('sheet.x', sheet.x);
  need('sheet.y', sheet.y);
  need('sheet.w', sheet.w);
  need('sheet.h', sheet.h);
  need('frameW', frameW);
  need('frameH', frameH);
  need('widthMm', widthMm);
  need('marginMm', marginMm);
  if (!(sheet.w > 0 && sheet.h > 0)) throw new RangeError('sheet size must be > 0');
  if (!(frameW > 0 && frameH > 0 && widthMm > 0)) throw new RangeError('frame and width must be > 0');
  if (marginMm < 0) throw new RangeError('margin must be >= 0');

  const k = widthMm / frameW; // mm per px
  const px = (mm: number) => mm / k;
  const x0 = clamp(Math.floor(px(sheet.x) + PX_EPS), 0, frameW);
  const x1 = clamp(Math.ceil(px(sheet.x + sheet.w) - PX_EPS), 0, frameW);
  const y0 = clamp(Math.floor(px(sheet.y) + PX_EPS), 0, frameH);
  const y1 = clamp(Math.ceil(px(sheet.y + sheet.h) - PX_EPS), 0, frameH);
  if (x1 <= x0 || y1 <= y0) return null;
  return {
    x0, y0, w: x1 - x0, h: y1 - y0,
    place: {
      x: marginMm + k * x0 - sheet.x,
      y: marginMm + k * y0 - sheet.y,
      w: (x1 - x0) * k,
      h: (y1 - y0) * k,
    },
  };
}

/** New width in mm after crop or rotation: the scale k = widthMm / frameW stays the same. */
export function widthAfterEdits(widthMm: number, oldFrameW: number, newFrameW: number): number {
  need('widthMm', widthMm);
  need('oldFrameW', oldFrameW);
  need('newFrameW', newFrameW);
  if (!(widthMm > 0 && oldFrameW > 0 && newFrameW > 0)) throw new RangeError('sizes must be > 0');
  return (widthMm * newFrameW) / oldFrameW;
}

function invertAffine(m: Affine): Affine {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!(Math.abs(det) > 0)) throw new RangeError('transform is not invertible');
  return [
    m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det,
  ];
}

/**
 * Moves a sheet from one edit state to another, keeping it on the same part of the picture:
 * mm → old px → source px (inverse of editTransform) → new px → mm. A 90° or 270° turn
 * swaps w/h and orientation; a mirror keeps the size. The source size is the decoded bitmap
 * (EXIF already applied), not the file.
 */
export function remapSheet(
  sheet: SheetRect, oldEdits: PhotoEdits, newEdits: PhotoEdits, sourceW: number, sourceH: number, oldWidthMm: number,
): SheetRect {
  need('sheet.x', sheet.x);
  need('sheet.y', sheet.y);
  need('sheet.w', sheet.w);
  need('sheet.h', sheet.h);
  need('sourceW', sourceW);
  need('sourceH', sourceH);
  need('oldWidthMm', oldWidthMm);
  if (!(sourceW > 0 && sourceH > 0 && oldWidthMm > 0)) throw new RangeError('sizes must be > 0');

  const [oldW] = editedSize(sourceW, sourceH, oldEdits);
  const [newW] = editedSize(sourceW, sourceH, newEdits);
  const newWidthMm = widthAfterEdits(oldWidthMm, oldW, newW);
  const kOld = oldWidthMm / oldW, kNew = newWidthMm / newW;
  const toSource = invertAffine(editTransform(sourceW, sourceH, oldEdits));
  const toNew = editTransform(sourceW, sourceH, newEdits);

  const corners: [number, number][] = [
    [sheet.x, sheet.y], [sheet.x + sheet.w, sheet.y],
    [sheet.x, sheet.y + sheet.h], [sheet.x + sheet.w, sheet.y + sheet.h],
  ];
  const mapped = corners.map(([x, y]): [number, number] => {
    const [sx, sy] = applyAffine(toSource, x / kOld, y / kOld);
    const [nx, ny] = applyAffine(toNew, sx, sy);
    return [nx * kNew, ny * kNew];
  });
  const xs = mapped.map((p) => p[0]), ys = mapped.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);

  // A quarter turn (odd number of 90° steps) swaps the sides; mirrors do not.
  const quarterTurns = Math.round((newEdits.rotate - oldEdits.rotate) / 90);
  const swapped = ((quarterTurns % 2) + 2) % 2 === 1;
  const orient = swapped ? (sheet.orient === 'portrait' ? 'landscape' : 'portrait') : sheet.orient;
  return { ...sheet, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, orient };
}
