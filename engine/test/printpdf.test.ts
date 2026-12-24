import { writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { FlateImageWriter, PrintPdfWriter, layoutForPrint, sheetSize, type PrintPdfOptions } from '../src/core/printpdf';
import { traceLoops } from '../src/core/vector';

const MM = 72 / 25.4;
const FW = 360, FH = 480;

async function image(w: number, h: number) {
  const img = new FlateImageWriter(w, h);
  const row = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) row.set([x & 255, y & 255, (x + y) & 255, 255], x * 4);
    await img.addRows(row, 1);
  }
  return img.finish();
}

async function build(extra: Partial<PrintPdfOptions> & { overlapMm?: number } = {}) {
  const widthMm = extra.widthMm ?? 360;
  const sheets = extra.sheets ?? layoutForPrint(widthMm, (widthMm * FH) / FW, {
    measuredMm: extra.measuredMm, marginMm: extra.marginMm, overlapMm: extra.overlapMm,
  });
  const w = new PrintPdfWriter({ frameW: FW, frameH: FH, widthMm, sheets, ...extra });
  while (w.nextSheet < sheets.length) {
    const win = w.window(w.nextSheet);
    w.addPage(win && (await image(win.w, win.h)));
  }
  const bytes = Buffer.from(await (await w.finish()).arrayBuffer());
  return { bytes, sheets, ...parse(bytes) };
}

/** Reads the file through its xref table; checks offsets and stream lengths on the way. */
function parse(buf: Buffer) {
  const s = buf.toString('latin1');
  const xref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(s)![1]);
  expect(s.slice(xref, xref + 5)).toBe('xref\n');
  const size = Number(/^xref\n0 (\d+)\n/.exec(s.slice(xref))![1]);
  const rows = s.slice(xref).split('\n').slice(2, 2 + size);
  const objects = new Map<number, { dict: string; data?: Buffer }>();
  for (let id = 1; id < size; id++) {
    const at = Number(rows[id].slice(0, 10)), head = `${id} 0 obj\n`;
    expect(s.slice(at, at + head.length)).toBe(head);
    const body = at + head.length, end = s.indexOf('endobj', body), st = s.indexOf('\nstream\n', body);
    if (st >= 0 && st < end) {
      const dict = s.slice(body, st), len = Number(/\/Length (\d+)/.exec(dict)![1]), from = st + 8;
      expect(s.slice(from + len, from + len + 18)).toBe('\nendstream\nendobj\n');
      objects.set(id, { dict, data: buf.subarray(from, from + len) });
    } else objects.set(id, { dict: s.slice(body, end) });
  }
  const kids = [.../\/Kids \[([^\]]*)\]/.exec(objects.get(2)!.dict)![1].matchAll(/(\d+) 0 R/g)].map((m) => Number(m[1]));
  const pages = kids.map((k) => {
    const d = objects.get(k)!.dict;
    const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(d)!;
    const content = objects.get(Number(/\/Contents (\d+) 0 R/.exec(d)![1]))!.data!.toString('latin1');
    return { dict: d, box: [Number(box[1]), Number(box[2])], content };
  });
  return { s, objects, pages };
}

/** Cross centres of a sheet page, mapped back to artwork mm. */
// Coordinates are inside the (possibly mirrored) group, so they read unmirrored.
function crosses(page: { box: number[]; content: string }, sheet: { x: number; y: number }, f = 1) {
  return [...page.content.matchAll(/q 1 0 0 1 (-?[\d.]+) (-?[\d.]+) cm \/X0 Do Q/g)].map((m) => {
    const x = Number(m[1]) / MM, y = (page.box[1] - Number(m[2])) / MM;
    return [sheet.x + (x - 5) / f, sheet.y + (y - 5) / f];
  });
}

function sharedCrossError(pages: ReturnType<typeof parse>['pages'], sheets: readonly { x: number; y: number }[], f = 1) {
  const all = sheets.map((s, i) => crosses(pages[i + 1], s, f));
  let worst = 0;
  all.forEach((list, i) => list.forEach(([x, y]) => {
    // Every cross has a twin on at least one other sheet.
    const d = Math.min(...all.flatMap((other, j) => (j === i ? [] : other.map(([u, v]) => Math.hypot(u - x, v - y)))));
    worst = Math.max(worst, d);
  }));
  return { worst, count: all.reduce((n, l) => n + l.length, 0) };
}

describe('multi-page print pdf', () => {
  it('writes a map and one exact A4 page per sheet', async () => {
    const { s, pages, sheets, objects } = await build();
    expect(s.startsWith('%PDF-1.6\n')).toBe(true);
    expect(sheets).toHaveLength(4);
    expect(pages).toHaveLength(5);
    for (const p of pages) {
      expect(Math.abs(p.box[0] - 595.276)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(p.box[1] - 841.89)).toBeLessThanOrEqual(0.01);
    }
    expect(objects.get(1)!.dict).toContain('/ViewerPreferences << /PrintScaling /None >>');
    expect(pages[0].content).toContain('(A1)');
    expect(pages[0].content).toContain('(100 mm');
    pages.slice(1).forEach((p, i) => expect(p.content).toContain(`(${sheets[i].id}  \\(${i + 1}/4\\))`));
    const { worst, count } = sharedCrossError(pages, sheets);
    expect(count).toBeGreaterThan(0);
    expect(worst).toBeLessThanOrEqual(0.05);
    if (process.env.PDF_SAMPLE) writeFileSync(process.env.PDF_SAMPLE, (await build()).bytes);
  });

  it('places the image at the exact millimetres and stores its pixels', async () => {
    const { pages, sheets, objects } = await build();
    // Sheet A1 of 360×480 mm starts at (−15, −42); 1 px = 1 mm; window starts at pixel 0,0.
    expect([sheets[0].x, sheets[0].y]).toEqual([-15, -42]);
    const m = /q ([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm \/Im0 Do Q/.exec(pages[1].content)!.slice(1).map(Number);
    const [w, h, x, y] = m.map((v) => v / MM);
    expect(x).toBeCloseTo(5 + 15, 2);
    expect(297 - y - h).toBeCloseTo(5 + 42, 2);
    expect(w).toBeCloseTo(185, 2);
    expect(h).toBeCloseTo(245, 2);
    const id = Number(/\/Im0 (\d+) 0 R/.exec(pages[1].dict)![1]), img = objects.get(id)!;
    expect(img.dict).toContain('/Predictor 15');
    const raw = inflateSync(img.data!);
    expect(raw.length).toBe((185 * 3 + 1) * 245);
    expect([...raw.subarray(0, 7)]).toEqual([1, 0, 0, 0, 1, 0, 1]);
  });

  it('applies the printer correction to sheets, image and ruler', async () => {
    const f = 100 / 98;
    const { pages, sheets } = await build({ measuredMm: 98 });
    expect(sheets[0].w).toBeCloseTo(200 / f, 9);
    expect(sharedCrossError(pages, sheets, f).worst).toBeLessThanOrEqual(0.05);
    const ruler = /0 G 0\.5 w ([\d.]+) [\d.]+ m ([\d.]+) [\d.]+ l S/.exec(pages[0].content)!;
    expect((Number(ruler[2]) - Number(ruler[1])) / MM).toBeCloseTo(100 * f, 2);
    const w = Number(/q ([\d.]+) 0 0 [\d.]+ [\d.]+ [\d.]+ cm \/Im0/.exec(pages[1].content)![1]) / MM;
    const win = new PrintPdfWriter({ frameW: FW, frameH: FH, widthMm: 360, sheets, measuredMm: 98 }).window(0)!;
    expect(w).toBeCloseTo(win.w * f, 2);
    expect(() => new PrintPdfWriter({ frameW: FW, frameH: FH, widthMm: 360, sheets })).toThrow(/correction/);
  });

  it('mirrors the artwork but not the labels', async () => {
    const { pages, sheets } = await build({ mirror: true });
    for (const p of pages.slice(1)) {
      expect(p.content).toMatch(/^q\n-1 0 0 1 595\.276 0 cm\n/);
      expect(p.content.slice(p.content.lastIndexOf('\nQ\n'))).toContain('mirrored');
    }
    // On the map A1 moves to the right of A2.
    const at = (id: string) => Number(new RegExp(`([\\d.]+) [\\d.]+ Td \\(${id}\\)`).exec(pages[0].content)![1]);
    expect(at(sheets[0].id)).toBeGreaterThan(at(sheets[1].id));
  });

  it('swaps the MediaBox for landscape and draws one shared contour form', async () => {
    const mask = new Uint8Array(FW * FH);
    for (let y = 100; y < 300; y++) for (let x = 50; x < 300; x++) mask[y * FW + x] = 1;
    const sheets = layoutForPrint(400, 300, {});
    const w = new PrintPdfWriter({ frameW: 400, frameH: 300, widthMm: 400, sheets, contour: { loops: traceLoops(mask, FW, FH), w: FW, h: FH } });
    while (w.nextSheet < sheets.length) w.addPage();
    const { pages, objects } = parse(Buffer.from(await (await w.finish()).arrayBuffer()));
    expect(sheets[0].orient).toBe('landscape');
    expect(pages[1].box).toEqual([841.89, 595.276]);
    for (const p of pages.slice(1)) expect(p.dict).toContain('/C0 5 0 R');
    const form = objects.get(5)!;
    expect(form.dict).toContain('/Subtype /Form');
    expect(inflateSync(form.data!).toString()).toBe('0 g\n50 100 m 300 100 l 300 300 l 50 300 l h\nf*\n');
    const at = pages.slice(1).map((p) => /cm \/C0 Do/.exec(p.content) && /q [\d.]+ 0 0 -[\d.]+ (\S+ \S+) cm \/C0/.exec(p.content)![1]);
    expect(new Set(at).size).toBe(sheets.length);
  });

  it('keeps shared crosses aligned for hand-placed sheets', async () => {
    const size = sheetSize('portrait');
    const sheets = [
      { id: 'A1', row: 0, col: 0, orient: 'portrait' as const, x: -3.3, y: 7.7, ...size },
      { id: 'A2', row: 0, col: 1, orient: 'portrait' as const, x: 151.27, y: 41.13, ...size },
    ];
    const { pages } = await build({ sheets });
    const r = sharedCrossError(pages, sheets);
    expect(r.count).toBe(4);
    expect(r.worst).toBeLessThanOrEqual(0.05);
  });

  it('refuses wrong images and missing pages', async () => {
    const sheets = layoutForPrint(360, 480);
    const w = new PrintPdfWriter({ frameW: FW, frameH: FH, widthMm: 360, sheets });
    expect(() => w.addPage()).toThrow(/missing/);
    expect(() => w.addPage({ width: 1, height: 1, data: new Uint8Array(1) })).toThrow(/must be/);
    await expect(w.finish()).rejects.toThrow(/0 of 4/);
    expect(() => layoutForPrint(360, 480, { measuredMm: 0 })).toThrow();
  });
});
