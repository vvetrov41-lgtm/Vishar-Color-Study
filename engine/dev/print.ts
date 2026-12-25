// Print section logic (B10, B11): where the sheets are, and how they become PDF and PNG.
// The planning functions are pure; the export functions need a DOM canvas.
import { DEFAULT_PRINT } from '../src/core/normalize';
import type { PrintSettings } from '../src/core/view';
import { editedSize, type PhotoEdits } from '../src/core/edit';
import { paperMm, remapSheet, sheetWindow, widthAfterEdits, type Orient, type PaperSize, type SheetRect } from '../src/core/sheets';
import { crossPoints, FlateImageWriter, layoutForPrint, PrintPdfWriter, sheetSize, type FlateImage } from '../src/core/printpdf';
import { PngWriter, PPM_300DPI } from '../src/core/png';
import { toneText } from './locales/tone';
import { drawLayout, drawPlate, fileLayout, LEGEND_H, PRINT_TAG, sheetTags, TAG_H, type SheetTag, type TagScene } from './tone';

export { DEFAULT_PRINT };

export const RULER_KEY = 'vishar.print.ruler';
/** At least this much of a sheet stays on the artwork, mm. */
export const MIN_ON_ART = 20;
export const MAX_PPI = 300;
export const LOW_PPI = 150;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export const validRuler = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 80 && v <= 120 ? v : 100);

const idAt = (i: number) => `A${i + 1}`;

/** Keeps a sheet at least MIN_ON_ART mm over the artwork. */
export function clampSheet<T extends { x: number; y: number; w: number; h: number }>(s: T, widthMm: number, heightMm: number): T {
  const ox = Math.min(MIN_ON_ART, widthMm), oy = Math.min(MIN_ON_ART, heightMm);
  return { ...s, x: clamp(s.x, ox - s.w, widthMm - ox), y: clamp(s.y, oy - s.h, heightMm - oy) };
}

/** Row-and-column names for hand-placed sheets, kept from the order they were stored in. */
function rect(p: { x: number; y: number; orient: Orient }, id: string, s: PrintSettings, measured: number): SheetRect {
  return { id, row: 0, col: 0, orient: p.orient, x: p.x, y: p.y, ...sheetSize(p.orient, s.marginMm, measured, s.paper) };
}

/** Orientation of the single sheet when the user left it on 'auto'. */
const oneOrient = (s: PrintSettings, widthMm: number, heightMm: number): Orient =>
  s.orient !== 'auto' ? s.orient : widthMm > heightMm ? 'landscape' : 'portrait';

/** The sheets to show and print. Throws RangeError when the artwork needs too many. */
export function planSheets(s: PrintSettings, widthMm: number, heightMm: number, measured = 100): SheetRect[] {
  const auto = () => layoutForPrint(widthMm, heightMm, { paper: s.paper, orient: s.orient, marginMm: s.marginMm, overlapMm: s.overlapMm, measuredMm: measured });
  if (s.mode === 'one') {
    const orient = s.sheets[0]?.orient ?? oneOrient(s, widthMm, heightMm), size = sheetSize(orient, s.marginMm, measured, s.paper);
    const at = s.sheets[0] ?? { x: (widthMm - size.w) / 2, y: (heightMm - size.h) / 2 };
    return [clampSheet(rect({ x: at.x, y: at.y, orient }, 'A1', s, measured), widthMm, heightMm)];
  }
  if (s.mode === 'manual' && s.sheets.length) {
    // Names come from the automatic layout when the count still matches, else A1, A2, …
    let names: string[] = [];
    try { names = auto().map((a) => a.id); } catch {}
    return s.sheets.map((p, i) => clampSheet(rect(p, names.length === s.sheets.length ? names[i] : idAt(i), s, measured), widthMm, heightMm));
  }
  return auto();
}

export const positions = (sheets: readonly SheetRect[]) => sheets.map(({ x, y, orient }) => ({ x, y, orient }));

/** Settings after sheet `index` was put at (x, y): automatic layout becomes manual. */
export function moveSheetTo(
  s: PrintSettings, sheets: readonly SheetRect[], index: number, x: number, y: number, widthMm: number, heightMm: number,
): PrintSettings {
  const next = sheets.map((q, i) => (i === index ? clampSheet({ ...q, x, y }, widthMm, heightMm) : q));
  return { ...s, mode: s.mode === 'one' ? 'one' : 'manual', sheets: positions(next) };
}

export type Basis = NonNullable<PrintSettings['basis']>;

export const basisOf = (e: PhotoEdits, sourceW: number, sourceH: number, widthMm: number): Basis => ({
  rotate: e.rotate, flipH: e.flipH, crop: e.crop ? { ...e.crop } : null, sourceW, sourceH, widthMm,
});

const sameFrame = (a: Basis, b: Basis) =>
  a.rotate === b.rotate && a.flipH === b.flipH && JSON.stringify(a.crop && [a.crop.x, a.crop.y, a.crop.w, a.crop.h]) === JSON.stringify(b.crop && [b.crop.x, b.crop.y, b.crop.w, b.crop.h]);

/**
 * Follows a crop or turn made since `s.basis`: a centimetre stays a centimetre (the width
 * follows the frame) and hand-placed sheets stay on the same part of the picture. A width
 * set by the user in between is kept. A new source bitmap changes neither.
 * Returns null when there is nothing to store.
 */
export function followEdits(
  s: PrintSettings, edits: PhotoEdits, sourceW: number, sourceH: number, widthMm: number, measured = 100,
): { settings: PrintSettings; widthMm: number } | null {
  const now = basisOf(edits, sourceW, sourceH, widthMm), old = s.basis;
  const source = old && old.sourceW === sourceW && old.sourceH === sourceH;
  if (old && source && sameFrame(old, now)) {
    if (Math.abs(old.widthMm - widthMm) < 1e-6) return null;
    return { settings: { ...s, basis: now }, widthMm };
  }
  if (!old || !source) return { settings: { ...s, basis: now }, widthMm };

  const oldEdits: PhotoEdits = { ...edits, rotate: old.rotate, flipH: old.flipH, crop: old.crop };
  const [oldW] = editedSize(sourceW, sourceH, oldEdits), [newW] = editedSize(sourceW, sourceH, edits);
  const scaled = widthAfterEdits(old.widthMm, oldW, newW);
  const width = Math.abs(widthMm - old.widthMm) < 1e-6 ? scaled : widthMm;
  const sheets = s.sheets.map((p) => {
    const moved = remapSheet(rect(p, 'A1', s, measured), oldEdits, edits, sourceW, sourceH, old.widthMm);
    return { x: moved.x, y: moved.y, orient: moved.orient };
  });
  return { settings: { ...s, sheets, basis: { ...now, widthMm: width } }, widthMm: width };
}

/** Pixels per inch of the printed artwork for a frame frameW px wide. */
export const sourcePpi = (frameW: number, widthMm: number) => (frameW * 25.4) / widthMm;

/** Frame the PDF images are cut from: at most 300 ppi, never larger than the source. */
export function printFrame(bitmapW: number, bitmapH: number, widthMm: number): { w: number; h: number } {
  const q = Math.min(1, (MAX_PPI * widthMm) / 25.4 / bitmapW);
  return { w: Math.max(1, Math.round(bitmapW * q)), h: Math.max(1, Math.round(bitmapH * q)) };
}

// --- export (browser only)

export interface ExportJob {
  sheets: readonly SheetRect[];
  widthMm: number;
  settings: PrintSettings;
  measuredMm: number;
  signal: AbortSignal;
  progress(done: number, total: number): void;
  /** Tone tags (T7). Absent = the output is exactly as without the feature. */
  tags?: { mode: 'sheets' | 'map'; scene: TagScene; lang: string };
}

/** Tags of every sheet in 'sheets' mode (and how many did not fit); empty otherwise. */
export const tagsForSheets = (job: ExportJob) =>
  job.tags?.mode === 'sheets'
    ? sheetTags(job.tags.scene, job.sheets, job.widthMm, job.settings.marginMm, job.measuredMm)
    : { sheets: job.sheets.map((): SheetTag[] => []), skipped: 0 };

const DPMM = 300 / 25.4;

/** The tone map page: the whole artwork with tags and leaders, and the levels with their areas. */
function toneMapPage(bm: ImageBitmap, scene: TagScene, lang: string, paper?: PaperSize) {
  const orient: Orient = bm.width > bm.height ? 'landscape' : 'portrait';
  const [pw, ph] = paperMm(orient, paper);
  const ppmm = 200 / 25.4, m = 12, cols = orient === 'portrait' ? 3 : 4, rowH = 7;
  const listH = Math.ceil(scene.k / cols) * rowH;
  const unit = (PRINT_TAG.h / TAG_H) * ppmm, head = LEGEND_H * unit;
  const boxW = (pw - 2 * m) * ppmm, boxH = (ph - 2 * m - 8 - listH - 4) * ppmm - head;
  const q = Math.min(boxW / bm.width, boxH / bm.height), w = bm.width * q, h = bm.height * q;
  const [c, g] = canvas(Math.round(pw * ppmm), Math.round(ph * ppmm));
  const x = (c.width - w) / 2, y = (m + 8) * ppmm;
  g.fillStyle = '#000';
  g.font = `600 ${5 * ppmm}px system-ui, sans-serif`;
  g.fillText(toneText(lang, 'mapTitle'), m * ppmm, (m + 4) * ppmm);
  g.drawImage(bm, x, y + head, w, h);
  drawLayout(g, scene, fileLayout(scene, w, h, unit), unit, x, y);
  const top = y + head + h + 6 * ppmm, colW = boxW / cols;
  scene.colors.forEach((color, l) => {
    const cx = m * ppmm + (l % cols) * colW, cy = top + Math.floor(l / cols) * rowH * ppmm;
    drawPlate(g, cx + 6 * ppmm, cy, 11 * ppmm, 5 * ppmm, scene.tags[l], color);
    g.fillStyle = '#000';
    g.font = `${2.8 * ppmm}px system-ui, sans-serif`;
    g.textAlign = 'left';
    const [lo, hi] = scene.range[l];
    g.fillText(toneText(lang, 'mapRow', { lo: Math.round(lo), hi: Math.round(hi), share: Math.round(scene.share[l] * 100) }), cx + 13 * ppmm, cy, colW - 14 * ppmm);
  });
  return { c, g, orient };
}

export async function exportToneMapPng(bm: ImageBitmap, job: ExportJob): Promise<Blob> {
  const { c, g } = toneMapPage(bm, job.tags!.scene, job.tags!.lang, job.settings.paper);
  const png = new PngWriter(c.width, c.height, { pixelsPerMetre: Math.round(200 / 0.0254) });
  await rows(c, g, png, job.signal);
  return png.finish();
}

const BAND = 256;
const stop = (signal: AbortSignal) => { if (signal.aborted) throw new DOMException('cancelled', 'AbortError'); };
/** Lets the page repaint and take the Cancel tap. */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('canvas');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = 'high';
  return [c, g];
}

/** Hands the canvas rows to a writer band by band, then frees the canvas. */
async function rows(
  c: HTMLCanvasElement, g: CanvasRenderingContext2D, out: { addRows(d: Uint8Array, n: number): Promise<void> }, signal: AbortSignal,
) {
  try {
    for (let y = 0; y < c.height; y += BAND) {
      stop(signal);
      const n = Math.min(BAND, c.height - y);
      await out.addRows(new Uint8Array(g.getImageData(0, y, c.width, n).data.buffer), n);
      await breathe();
    }
  } finally {
    c.width = c.height = 0;
  }
}

async function flate(c: HTMLCanvasElement, g: CanvasRenderingContext2D, signal: AbortSignal): Promise<FlateImage> {
  const out = new FlateImageWriter(c.width, c.height);
  await rows(c, g, out, signal);
  return out.finish();
}

/** One PDF with the sheet map and a page per sheet. The bitmap stays open. */
export async function exportPdf(bm: ImageBitmap, job: ExportJob): Promise<Blob> {
  const { sheets, widthMm, settings, measuredMm, signal } = job;
  const frame = printFrame(bm.width, bm.height, widthMm);
  const mw = Math.min(600, bm.width), [mc, mg] = canvas(mw, Math.max(1, Math.round((bm.height * mw) / bm.width)));
  mg.drawImage(bm, 0, 0, mc.width, mc.height);
  const pdf = new PrintPdfWriter({
    frameW: frame.w, frameH: frame.h, widthMm, sheets, marginMm: settings.marginMm, measuredMm,
    mirror: settings.mirror, paper: settings.paper, mapImage: await flate(mc, mg, signal),
  });
  const fx = bm.width / frame.w, fy = bm.height / frame.h;
  const tags = tagsForSheets(job), pictures = new Map<string, FlateImage>();
  /** Each distinct tag is one small 300 dpi picture, shared by the pages. */
  const stamp = async (t: SheetTag) => {
    const key = `${t.l} ${t.w}`;
    let image = pictures.get(key);
    if (!image) {
      const [c, g] = canvas(Math.round(t.w * DPMM), Math.round(t.h * DPMM));
      drawPlate(g, c.width / 2, c.height / 2, c.width - 2, c.height - 2, t.text, job.tags!.scene.colors[t.l], 0);
      pictures.set(key, (image = await flate(c, g, signal)));
    }
    return { image, x: t.x, y: t.y, w: t.w, h: t.h };
  };
  for (let i = 0; i < sheets.length; i++) {
    stop(signal);
    job.progress(i, sheets.length);
    const win = pdf.window(i);
    let image: FlateImage | null = null;
    if (win) {
      const [c, g] = canvas(win.w, win.h);
      g.drawImage(bm, win.x0 * fx, win.y0 * fy, win.w * fx, win.h * fy, 0, 0, win.w, win.h);
      image = await flate(c, g, signal);
    }
    const stamps = [];
    for (const t of tags.sheets[i]) stamps.push(await stamp(t));
    pdf.addPage(image, stamps);
  }
  if (job.tags?.mode === 'map') {
    const page = toneMapPage(bm, job.tags.scene, job.tags.lang, job.settings.paper);
    pdf.addExtraPage(await flate(page.c, page.g, signal), page.orient);
  }
  stop(signal);
  job.progress(sheets.length, sheets.length);
  return pdf.finish();
}

/** One page at 300 dpi (A4 2480×3508, US Legal 2550×4200, or turned), with the pHYs density. */
export async function exportSheetPng(bm: ImageBitmap, job: ExportJob, index: number): Promise<Blob> {
  const { sheets, widthMm, settings, measuredMm, signal } = job;
  const s = sheets[index], m = settings.marginMm, f = 100 / measuredMm, ppmm = 300 / 25.4;
  const [pw, ph] = paperMm(s.orient, settings.paper);
  const [c, g] = canvas(Math.round(pw * ppmm), Math.round(ph * ppmm));
  const X = (ax: number) => (m + f * (ax - s.x)) * ppmm, Y = (ay: number) => (m + f * (ay - s.y)) * ppmm;
  g.save();
  if (settings.mirror) { g.translate(c.width, 0); g.scale(-1, 1); }
  g.beginPath();
  g.rect(m * ppmm, m * ppmm, f * s.w * ppmm, f * s.h * ppmm);
  g.clip();
  const heightMm = (widthMm * bm.height) / bm.width;
  if (sheetWindow(s, bm.width, bm.height, widthMm, m)) g.drawImage(bm, X(0), Y(0), X(widthMm) - X(0), Y(heightMm) - Y(0));
  for (const p of crossPoints(sheets)) {
    if (!p.sheets.includes(index)) continue;
    const x = X(p.x), y = Y(p.y), a = 3 * ppmm, r = 1.5 * ppmm;
    for (const [color, mm] of [['#fff', 0.55], ['#000', 0.15]] as const) {
      g.strokeStyle = color;
      g.lineWidth = mm * ppmm;
      g.beginPath();
      g.moveTo(x - a, y); g.lineTo(x + a, y); g.moveTo(x, y - a); g.lineTo(x, y + a);
      g.rect(x - r, y - r, 2 * r, 2 * r);
      g.stroke();
    }
  }
  g.restore();
  for (const t of tagsForSheets(job).sheets[index]) {
    const x = settings.mirror ? pw - t.x : t.x;
    drawPlate(g, x * ppmm, t.y * ppmm, t.w * ppmm, t.h * ppmm, t.text, job.tags!.scene.colors[t.l], 0);
  }
  g.textAlign = 'start';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#000';
  g.font = `${2.5 * ppmm}px sans-serif`;
  g.fillText(`${s.id}  (${index + 1}/${sheets.length})`, m * ppmm, Math.max(2.5, m - 1.5) * ppmm);
  const png = new PngWriter(c.width, c.height, { pixelsPerMetre: PPM_300DPI });
  await rows(c, g, png, signal);
  return png.finish();
}
