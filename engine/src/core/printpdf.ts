// Multi-page PDF at 1:1 (B9), A4 or US Legal. Page 1 is the sheet map with a 100 mm ruler, then one page
// per sheet. Written incrementally: each page's compressed image goes into a Blob at once,
// so memory holds one tile at a time. No DOM, usable from a Worker.
//
// Printer correction: the user prints an uncorrected 100 mm ruler and measures it. Everything
// printed to size is enlarged by f = 100 / measured, and each sheet covers (paper − 2·margin) / f
// millimetres of artwork, so nothing is cut off.
//
// Mirror: the artwork of each page (image, contour, crosses) is mirrored about the page
// centre; sheet ids and texts stay readable. The map shows the mirrored order.

import { APP_NAME } from './appname';
import { subFilterRows } from './png';
import { layoutSheets, paperMm, PAPERS, sheetWindow, type LayoutOptions, type Orient, type PaperSize, type SheetPos, type SheetRect } from './sheets';
import type { Loop } from './vector';

const PT = 72 / 25.4; // points per mm
const num = (v: number) => v.toFixed(3);
const fine = (v: number) => v.toFixed(6);
const pt = (mm: number) => num(mm * PT);
/** ASCII only (standard Helvetica encoding), escaped for a PDF string. */
const esc = (s: string) => s.replace(/[^\x20-\x7e]/g, '?').replace(/[()\\]/g, '\\$&');

export interface FlateImage {
  width: number;
  height: number;
  /** zlib stream of RGB 8-bit rows, each prefixed with a PNG filter byte. */
  data: Blob | Uint8Array;
}

/** Compresses the RGBA rows of one window into a FlateImage, band by band. */
export class FlateImageWriter {
  private parts: Blob[] = [];
  private writer: WritableStreamDefaultWriter<Uint8Array>;
  private pump: Promise<void>;
  private rows = 0;

  constructor(readonly width: number, readonly height: number) {
    const cs = new CompressionStream('deflate');
    this.writer = cs.writable.getWriter() as WritableStreamDefaultWriter<Uint8Array>;
    this.pump = (async () => {
      const reader = cs.readable.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        this.parts.push(new Blob([value as BlobPart]));
      }
    })();
  }

  /** Appends whole rows of RGBA pixels (alpha is dropped), top to bottom. */
  async addRows(rgba: Uint8Array, rows: number): Promise<void> {
    const out = subFilterRows(rgba, this.width, rows);
    this.rows += rows;
    await this.writer.ready;
    await this.writer.write(out);
  }

  async finish(): Promise<FlateImage> {
    if (this.rows !== this.height) throw new Error(`PDF image: ${this.rows} of ${this.height} rows`);
    await this.writer.close();
    await this.pump;
    return { width: this.width, height: this.height, data: new Blob(this.parts) };
  }
}

function correction(measuredMm: number): number {
  if (!(Number.isFinite(measuredMm) && measuredMm >= 80 && measuredMm <= 120)) {
    throw new RangeError('measured ruler must be 80…120 mm');
  }
  return 100 / measuredMm;
}

/** Artwork area (mm) one sheet covers; for hand-placed sheets. */
export function sheetSize(orient: Orient, marginMm = 5, measuredMm = 100, paper: PaperSize = 'a4'): { w: number; h: number } {
  const f = correction(measuredMm);
  const [pw, ph] = paperMm(orient, paper);
  return { w: (pw - 2 * marginMm) / f, h: (ph - 2 * marginMm) / f };
}

/** layoutSheets with the printer correction; positions and sizes are in artwork mm. */
export function layoutForPrint(
  widthMm: number, heightMm: number, options: LayoutOptions & { measuredMm?: number } = {},
): SheetRect[] {
  const f = correction(options.measuredMm ?? 100);
  return layoutSheets(widthMm * f, heightMm * f, { ...options, overlapMm: (options.overlapMm ?? 10) * f })
    .map((s) => ({ ...s, x: s.x / f, y: s.y / f, w: s.w / f, h: s.h / f }));
}

/** Points of the artwork (mm) that two overlapping sheets both mark with a cross. */
export function crossPoints(sheets: readonly SheetPos[]): { x: number; y: number; sheets: [number, number] }[] {
  const out: { x: number; y: number; sheets: [number, number] }[] = [];
  for (let i = 0; i < sheets.length; i++) {
    for (let j = i + 1; j < sheets.length; j++) {
      const a = sheets[i], b = sheets[j];
      const x0 = Math.max(a.x, b.x), x1 = Math.min(a.x + a.w, b.x + b.w);
      const y0 = Math.max(a.y, b.y), y1 = Math.min(a.y + a.h, b.y + b.h);
      const w = x1 - x0, h = y1 - y0;
      if (!(w > 1e-6 && h > 1e-6)) continue;
      const add = (x: number, y: number) => out.push({ x, y, sheets: [i, j] });
      if (h > 3 * w) { add(x0 + w / 2, y0 + h * 0.2); add(x0 + w / 2, y0 + h * 0.8); }
      else if (w > 3 * h) { add(x0 + w * 0.2, y0 + h / 2); add(x0 + w * 0.8, y0 + h / 2); }
      else add(x0 + w / 2, y0 + h / 2);
    }
  }
  return out;
}

/** A small picture placed on a sheet page; x, y = centre in paper mm from the top-left, before mirroring. */
export interface PdfStamp {
  image: FlateImage;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PrintPdfOptions {
  /** Size of the pixel frame the sheet images are cut from. */
  frameW: number;
  frameH: number;
  /** Width of the whole artwork (frameW px), mm. */
  widthMm: number;
  /** From layoutForPrint (same marginMm and measuredMm), or hand-placed with sheetSize. */
  sheets: readonly SheetRect[];
  /** Paper of every page, the map included. Default 'a4'. */
  paper?: PaperSize;
  /** Default 5. */
  marginMm?: number;
  /** What a nominal 100 mm ruler measured on an uncorrected print. Default 100. */
  measuredMm?: number;
  mirror?: boolean;
  /** Vector outlines (even-odd, black) in their own pixel grid spanning the same artwork. */
  contour?: { loops: readonly Loop[]; w: number; h: number };
  /** Small picture of the whole artwork for the map page. */
  mapImage?: FlateImage;
  /** ASCII only. */
  title?: string;
}

export class PrintPdfWriter {
  private parts: BlobPart[] = [];
  private len = 0;
  private offsets: number[] = [];
  private objects = 5; // 1 catalog, 2 pages, 3 font, 4 cross, 5 contour
  private pages: number[] = [];
  private readonly stamps = new Map<FlateImage, number>();
  private next = 0;
  private done = false;
  private readonly margin: number;
  private readonly f: number;
  private readonly marks: ReturnType<typeof crossPoints>;

  constructor(private readonly o: PrintPdfOptions) {
    this.margin = o.marginMm ?? 5;
    this.f = correction(o.measuredMm ?? 100);
    if (!o.sheets.length) throw new RangeError('no sheets');
    if (!(o.frameW > 0 && o.frameH > 0 && o.widthMm > 0)) throw new RangeError('frame and width must be > 0');
    for (const s of o.sheets) {
      const want = sheetSize(s.orient, this.margin, o.measuredMm ?? 100, o.paper);
      if (!(Math.abs(s.w - want.w) < 0.01 && Math.abs(s.h - want.h) < 0.01)) {
        throw new RangeError(`sheet ${s.id}: size does not match the paper, margin and printer correction`);
      }
    }
    this.marks = crossPoints(o.sheets);
    this.push('%PDF-1.6\n%\u00e2\u00e3\u00cf\u00d3\n');
    this.object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    // Cross, 6 mm: white halo under a black hairline, centred on the origin.
    const a = pt(3), r = pt(1.5);
    const lines = `-${a} 0 m ${a} 0 l 0 -${a} m 0 ${a} l -${r} -${r} ${pt(3)} ${pt(3)} re S`;
    this.stream(4, `/Type /XObject /Subtype /Form /BBox [-${pt(4)} -${pt(4)} ${pt(4)} ${pt(4)}]`,
      `1 G 1.6 w ${lines}\n0 G 0.4 w ${lines}`);
  }

  /** Index of the sheet the next addPage is for; equals sheets.length when all are in. */
  get nextSheet(): number { return this.next; }

  /** Window of the frame to render for a sheet; null when the sheet misses the artwork. */
  window(i: number): ReturnType<typeof sheetWindow> {
    const o = this.o;
    return sheetWindow(o.sheets[i], o.frameW, o.frameH, o.widthMm, this.margin);
  }

  /**
   * Adds the page of the next sheet. `image` is the window(nextSheet) pixels; it may be
   * omitted when the window is null or the page is vector only.
   */
  addPage(image?: FlateImage | null, stamps: readonly PdfStamp[] = []): void {
    const o = this.o, i = this.next, sheet = o.sheets[i], m = this.margin, f = this.f;
    if (this.done || !sheet) throw new Error('PDF: no sheet left');
    const win = this.window(i);
    if (win && !image && !o.contour) throw new Error(`sheet ${sheet.id}: image is missing`);
    if (image && (!win || image.width !== win.w || image.height !== win.h)) {
      throw new Error(`sheet ${sheet.id}: image must be ${win ? `${win.w}x${win.h}` : 'absent'}`);
    }
    const [pw, ph] = paperMm(sheet.orient, o.paper);
    // Artwork mm → paper mm (from the page's top-left corner).
    const X = (ax: number) => m + f * (ax - sheet.x), Y = (ay: number) => m + f * (ay - sheet.y);
    const c: string[] = ['q'];
    if (o.mirror) c.push(`-1 0 0 1 ${pt(pw)} 0 cm`);
    c.push(`${pt(m)} ${pt(ph - m - f * sheet.h)} ${pt(f * sheet.w)} ${pt(f * sheet.h)} re W n`);
    let xobjects = '/X0 4 0 R';
    if (image && win) {
      const id = this.image(image);
      xobjects += ` /Im0 ${id} 0 R`;
      // win.place is margin + k·x0 − sheet.x, before the printer correction.
      const x = m + f * (win.place.x - m), y = m + f * (win.place.y - m), w = f * win.place.w, h = f * win.place.h;
      c.push(`q ${pt(w)} 0 0 ${pt(h)} ${pt(x)} ${pt(ph - y - h)} cm /Im0 Do Q`);
    }
    if (o.contour) {
      xobjects += ' /C0 5 0 R';
      const s = (f * o.widthMm * PT) / o.contour.w;
      c.push(`q ${fine(s)} 0 0 -${fine(s)} ${pt(X(0))} ${pt(ph - Y(0))} cm /C0 Do Q`);
    }
    for (const p of this.marks) {
      if (p.sheets.includes(i)) c.push(`q 1 0 0 1 ${pt(X(p.x))} ${pt(ph - Y(p.y))} cm /X0 Do Q`);
    }
    c.push('Q');
    // Stamps (tone tags) stay readable: a mirrored page moves their place, not their picture.
    const names = new Set<number>();
    for (const t of stamps) {
      let id = this.stamps.get(t.image);
      if (id === undefined) this.stamps.set(t.image, (id = this.image(t.image)));
      names.add(id);
      const x = (o.mirror ? pw - t.x : t.x) - t.w / 2;
      c.push(`q ${pt(t.w)} 0 0 ${pt(t.h)} ${pt(x)} ${pt(ph - t.y - t.h / 2)} cm /S${id} Do Q`);
    }
    for (const id of names) xobjects += ` /S${id} ${id} 0 R`;
    const label = `${sheet.id}  (${i + 1}/${o.sheets.length})${o.mirror ? '  mirrored' : ''}`;
    c.push(`0 g ${this.text(label, m, Math.max(1, m - 2.5), 7)}`);
    this.page(pw, ph, xobjects, c.join('\n'));
    this.next++;
  }

  /** A whole-page picture after the sheets (the tone map). */
  addExtraPage(image: FlateImage, orient: Orient): void {
    if (this.done || this.next !== this.o.sheets.length) throw new Error('PDF: extra pages go after the sheets');
    const [pw, ph] = paperMm(orient, this.o.paper);
    const id = this.image(image);
    this.page(pw, ph, `/Im0 ${id} 0 R`, `q ${pt(pw)} 0 0 ${pt(ph)} 0 0 cm /Im0 Do Q`);
  }

  async finish(): Promise<Blob> {
    if (this.done) throw new Error('PDF: already finished');
    if (this.next !== this.o.sheets.length) throw new Error(`PDF: ${this.next} of ${this.o.sheets.length} sheets`);
    this.done = true;
    await this.contourForm();
    this.mapPage();
    const map = this.pages.pop()!;
    const kids = [map, ...this.pages];
    this.object(2, `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`);
    this.object(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>');
    const xref = this.len, size = this.objects + 1;
    let table = `xref\n0 ${size}\n0000000000 65535 f \n`;
    for (let id = 1; id < size; id++) table += `${String(this.offsets[id]).padStart(10, '0')} 00000 n \n`;
    this.push(`${table}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(this.parts, { type: 'application/pdf' });
  }

  // --- internals

  private push(part: string | Blob): void {
    if (typeof part === 'string') {
      // Everything written as text is ASCII except the binary comment: one byte per char.
      const u = new Uint8Array(part.length);
      for (let i = 0; i < part.length; i++) u[i] = part.charCodeAt(i);
      this.parts.push(u);
      this.len += u.length;
    } else {
      this.parts.push(part);
      this.len += part.size;
    }
  }

  private object(id: number, body: string): void {
    this.offsets[id] = this.len;
    this.push(`${id} 0 obj\n${body}\nendobj\n`);
  }

  private stream(id: number, dict: string, data: string | Blob): void {
    this.offsets[id] = this.len;
    this.push(`${id} 0 obj\n<< ${dict} /Length ${typeof data === 'string' ? data.length : data.size} >>\nstream\n`);
    this.push(data);
    this.push('\nendstream\nendobj\n');
  }

  private image(img: FlateImage): number {
    const id = ++this.objects;
    const data = img.data instanceof Blob ? img.data : new Blob([img.data as BlobPart]);
    this.stream(id, `/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB `
      + `/BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${img.width} >>`, data);
    return id;
  }

  private text(s: string, xMm: number, yFromBottomMm: number, size: number): string {
    return `BT /F1 ${size} Tf ${pt(xMm)} ${pt(yFromBottomMm)} Td (${esc(s)}) Tj ET`;
  }

  private page(pw: number, ph: number, xobjects: string, content: string): void {
    const contents = ++this.objects, page = ++this.objects;
    this.stream(contents, '', content);
    this.object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(pw)} ${pt(ph)}] `
      + `/Resources << /Font << /F1 3 0 R >> /XObject << ${xobjects} >> >> /Contents ${contents} 0 R >>`);
    this.pages.push(page);
  }

  private async contourForm(): Promise<void> {
    const c = this.o.contour;
    if (!c) { this.object(5, '<< >>'); return; }
    const cs = new CompressionStream('deflate');
    const out = new Response(cs.readable).blob();
    const writer = cs.writable.getWriter(), enc = new TextEncoder();
    let buf = '0 g\n';
    for (const l of c.loops) {
      if (l.length < 6) continue;
      buf += `${l[0]} ${l[1]} m`;
      for (let i = 2; i < l.length; i += 2) buf += ` ${l[i]} ${l[i + 1]} l`;
      buf += ' h\n';
      if (buf.length > 1 << 20) { await writer.ready; await writer.write(enc.encode(buf)); buf = ''; }
    }
    // A lone "f*" without a path is not valid PDF.
    if (c.loops.some((l) => l.length >= 6)) buf += 'f*\n';
    await writer.write(enc.encode(buf));
    await writer.close();
    this.stream(5, `/Type /XObject /Subtype /Form /BBox [0 0 ${c.w} ${c.h}] /Filter /FlateDecode`, await out);
  }

  private mapPage(): void {
    const o = this.o, [pw, ph] = paperMm('portrait', o.paper), f = this.f;
    const artW = o.widthMm, artH = (o.widthMm * o.frameH) / o.frameW;
    const minX = Math.min(0, ...o.sheets.map((s) => s.x)), maxX = Math.max(artW, ...o.sheets.map((s) => s.x + s.w));
    const minY = Math.min(0, ...o.sheets.map((s) => s.y)), maxY = Math.max(artH, ...o.sheets.map((s) => s.y + s.h));
    // Diagram box: 180 × 210 mm, 45 mm below the top edge.
    const q = Math.min(180 / (maxX - minX), 210 / (maxY - minY));
    const left = (pw - (maxX - minX) * q) / 2, top = 45;
    // Mirrored: the whole diagram flips, so a rectangle's left edge comes from its right edge.
    const X = (ax: number, w: number) => left + (o.mirror ? maxX - ax - w : ax - minX) * q;
    const Y = (ay: number, h: number) => ph - top - (ay - minY + h) * q;
    const rect = (x: number, y: number, w: number, h: number) => `${pt(X(x, w))} ${pt(Y(y, h))} ${pt(w * q)} ${pt(h * q)} re S`;
    const c: string[] = ['0 g 0 G'];
    c.push(this.text(o.title ?? `Vishar ${APP_NAME}`, 15, ph - 15, 14));
    c.push(this.text(`Artwork ${artW.toFixed(1)} x ${artH.toFixed(1)} mm, ${o.sheets.length} sheet(s) ${PAPERS[o.paper ?? 'a4'].name}${o.mirror ? ', mirrored' : ''}`, 15, ph - 22, 10));
    c.push(this.text(`Print at 100 % (actual size).${o.measuredMm && o.measuredMm !== 100 ? ` Printer correction: ${o.measuredMm} mm.` : ''}`, 15, ph - 28, 10));
    let xobjects = '';
    if (o.mapImage) {
      const id = this.image(o.mapImage);
      xobjects = `/Im0 ${id} 0 R`;
      const w = artW * q, h = artH * q, x = X(0, artW), y = Y(0, artH);
      c.push(o.mirror
        ? `q -${pt(w)} 0 0 ${pt(h)} ${pt(x + w)} ${pt(y)} cm /Im0 Do Q`
        : `q ${pt(w)} 0 0 ${pt(h)} ${pt(x)} ${pt(y)} cm /Im0 Do Q`);
    }
    c.push(`0.5 w ${rect(0, 0, artW, artH)}`);
    c.push('0 0.4 0.9 RG 0.8 w');
    for (const s of o.sheets) {
      c.push(rect(s.x, s.y, s.w, s.h));
      const cx = X(s.x, s.w) + (s.w * q) / 2, cy = Y(s.y, s.h) + (s.h * q) / 2;
      // White plate so the id reads over the picture.
      c.push(`q 1 g ${pt(cx - 4)} ${pt(cy - 2)} ${pt(8)} ${pt(5)} re f Q ${this.text(s.id, cx - 2.5, cy - 1, 10)}`);
    }
    // 100 mm ruler (enlarged by the printer correction), ticks every 10 mm.
    const x0 = 15, y0 = 20, len = 100 * f;
    c.push(`0 G 0.5 w ${pt(x0)} ${pt(y0)} m ${pt(x0 + len)} ${pt(y0)} l S`);
    for (let k = 0; k <= 10; k++) {
      const x = x0 + 10 * f * k, t = k % 5 === 0 ? 3 : 1.5;
      c.push(`${pt(x)} ${pt(y0)} m ${pt(x)} ${pt(y0 + t)} l S`);
    }
    c.push(this.text('100 mm - measure with a real ruler', x0, y0 - 5, 9));
    this.page(pw, ph, xobjects, c.join('\n'));
  }
}
