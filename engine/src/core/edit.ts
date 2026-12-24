// Photo editor (IPA delta P1): crop with aspect presets, 90° rotation, mirror, exposure,
// contrast, highlights, shadows, warmth, tint, saturation and a few filters. Edits are
// non-destructive: the opened file stays as it is, the edits are a small JSON object kept
// with the photo (project, .vishar) and applied whenever a working copy or an export is made.
//
// Order of operations: rotate (clockwise, 0/90/180/270) → mirror left-right → crop (in the
// rotated and mirrored frame, 0..1) → colour. Colour: sRGB → linear → white balance
// (warmth, tint) and exposure → clip → sRGB → shadows / highlights → contrast →
// saturation around Rec.601 luma. The first steps are per channel, so they are one
// 256-entry table per channel; only saturation is computed per pixel.

export type Rotation = 0 | 90 | 180 | 270;
export type FilterName = 'none' | 'vivid' | 'warm' | 'cool' | 'dramatic' | 'mono';
export type AspectName = 'free' | 'original' | '1:1' | '4:5' | '3:4' | '2:3' | '16:9';

export interface CropRect { x: number; y: number; w: number; h: number }

export interface PhotoEdits {
  rotate: Rotation;
  flipH: boolean;
  /** Crop in the rotated + mirrored frame, 0..1; null = whole photo. */
  crop: CropRect | null;
  /** Aspect the crop frame keeps while dragged (interface only). */
  aspect: AspectName;
  /** Stops, −2…+2. */
  exposure: number;
  /** −100…+100 each. */
  contrast: number;
  highlights: number;
  shadows: number;
  warmth: number;
  tint: number;
  saturation: number;
  filter: FilterName;
}

export const NO_EDITS: PhotoEdits = {
  rotate: 0, flipH: false, crop: null, aspect: 'free',
  exposure: 0, contrast: 0, highlights: 0, shadows: 0, warmth: 0, tint: 0, saturation: 0, filter: 'none',
};

export const FILTERS: FilterName[] = ['none', 'vivid', 'warm', 'cool', 'dramatic', 'mono'];
export const ASPECTS: AspectName[] = ['free', 'original', '1:1', '4:5', '3:4', '2:3', '16:9'];
export const ADJUSTMENTS = ['exposure', 'contrast', 'highlights', 'shadows', 'warmth', 'tint', 'saturation'] as const;
export type Adjustment = (typeof ADJUSTMENTS)[number];

/** Our own filter settings, added to the sliders (−100…+100 units, exposure in stops). */
const FILTER_DELTA: Record<FilterName, Partial<Record<Adjustment, number>>> = {
  none: {},
  vivid: { saturation: 35, contrast: 15 },
  warm: { warmth: 35, saturation: 5 },
  cool: { warmth: -35 },
  dramatic: { contrast: 40, shadows: -20, highlights: -25, saturation: -15 },
  mono: { saturation: -100, contrast: 10 },
};

/** Smallest crop side, share of the frame. */
export const MIN_CROP = 0.05;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : 0);

/** Edits read from a project or a file: unknown fields dropped, numbers clamped. */
export function normalizeEdits(v: unknown): PhotoEdits {
  if (!v || typeof v !== 'object') return { ...NO_EDITS };
  const o = v as Record<string, unknown>, e: PhotoEdits = { ...NO_EDITS };
  e.rotate = ([0, 90, 180, 270] as const).find((r) => r === o.rotate) ?? 0;
  e.flipH = o.flipH === true;
  e.aspect = ASPECTS.find((a) => a === o.aspect) ?? 'free';
  e.filter = FILTERS.find((f) => f === o.filter) ?? 'none';
  e.exposure = num(o.exposure, -2, 2);
  for (const k of ADJUSTMENTS) if (k !== 'exposure') e[k] = num(o[k], -100, 100);
  const c = o.crop as Record<string, unknown> | null | undefined;
  if (c && typeof c === 'object') e.crop = clampCrop({ x: num(c.x, 0, 1), y: num(c.y, 0, 1), w: num(c.w, 0, 1), h: num(c.h, 0, 1) });
  if (e.crop && isFullCrop(e.crop)) e.crop = null;
  return e;
}

export function clampCrop(c: CropRect): CropRect {
  const w = clamp(c.w, MIN_CROP, 1), h = clamp(c.h, MIN_CROP, 1);
  return { x: clamp(c.x, 0, 1 - w), y: clamp(c.y, 0, 1 - h), w, h };
}

const isFullCrop = (c: CropRect) => c.x <= 1e-4 && c.y <= 1e-4 && c.w >= 1 - 1e-4 && c.h >= 1 - 1e-4;

export const hasGeometry = (e: PhotoEdits) => e.rotate !== 0 || e.flipH || (!!e.crop && !isFullCrop(e.crop));

/** Effective colour settings: sliders plus the filter, clamped. */
export function colorSettings(e: PhotoEdits): Record<Adjustment, number> {
  const d = FILTER_DELTA[e.filter] ?? {}, out = {} as Record<Adjustment, number>;
  for (const k of ADJUSTMENTS) out[k] = k === 'exposure' ? clamp(e.exposure + (d.exposure ?? 0), -2, 2) : clamp(e[k] + (d[k] ?? 0), -100, 100);
  return out;
}

export const hasColor = (e: PhotoEdits) => Object.values(colorSettings(e)).some((v) => Math.abs(v) > 1e-6);
export const isIdentity = (e: PhotoEdits | null | undefined) => !e || (!hasGeometry(e) && !hasColor(e));

// ── Geometry ──────────────────────────────────────────────────────────────────────────────

/** Size of the photo after rotation (before the crop). */
export const rotatedSize = (w: number, h: number, r: Rotation): [number, number] => (r % 180 ? [h, w] : [w, h]);

/** Crop in pixels of the rotated frame of a w×h photo, whole pixels. */
export function cropPixels(w: number, h: number, e: PhotoEdits): { x: number; y: number; w: number; h: number } {
  const [rw, rh] = rotatedSize(w, h, e.rotate), c = e.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const x0 = Math.round(c.x * rw), y0 = Math.round(c.y * rh);
  const x1 = Math.max(x0 + 1, Math.min(rw, Math.round((c.x + c.w) * rw))), y1 = Math.max(y0 + 1, Math.min(rh, Math.round((c.y + c.h) * rh)));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Size of the edited photo, px, for a w×h source. */
export function editedSize(w: number, h: number, e: PhotoEdits): [number, number] {
  const c = cropPixels(w, h, e);
  return [c.w, c.h];
}

/** 2-D affine map [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f (canvas order). */
export type Affine = [number, number, number, number, number, number];

const mul = (m: Affine, n: Affine): Affine => [
  // m ∘ n: apply n, then m.
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/**
 * Map from source pixels (a w×h bitmap) to pixels of the edited photo, scaled by `scale`
 * and shifted so that (ox, oy) of the edited photo lands at 0, 0: the transform to draw
 * the source with when making a tile or the working copy.
 */
export function editTransform(w: number, h: number, e: PhotoEdits, scale = 1, ox = 0, oy = 0): Affine {
  const [rw] = rotatedSize(w, h, e.rotate);
  const rot: Affine = e.rotate === 90 ? [0, 1, -1, 0, h, 0]
    : e.rotate === 180 ? [-1, 0, 0, -1, w, h]
      : e.rotate === 270 ? [0, -1, 1, 0, 0, w]
        : [1, 0, 0, 1, 0, 0];
  const flip: Affine = e.flipH ? [-1, 0, 0, 1, rw, 0] : [1, 0, 0, 1, 0, 0];
  const c = cropPixels(w, h, e);
  const crop: Affine = [scale, 0, 0, scale, -c.x * scale - ox, -c.y * scale - oy];
  return mul(crop, mul(flip, rot));
}

export const applyAffine = (m: Affine, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Turns the photo by 90° (clockwise when dir = 1), keeping the crop on the same part of it. */
export function rotateEdits(e: PhotoEdits, dir: 1 | -1 = 1): PhotoEdits {
  // Rotation is applied before the mirror, so a turn of a mirrored photo is the opposite turn underneath.
  const step = e.flipH ? -dir : dir, rotate = ((((e.rotate + 90 * step) % 360) + 360) % 360) as Rotation;
  const c = e.crop;
  const crop = !c ? null : dir === 1 ? { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w } : { x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w };
  return { ...e, rotate, crop };
}

export function flipEdits(e: PhotoEdits): PhotoEdits {
  const c = e.crop;
  return { ...e, flipH: !e.flipH, crop: c ? { ...c, x: 1 - c.x - c.w } : null };
}

/** Width / height of an aspect preset; original = of the rotated photo; null = free. */
export function aspectRatio(a: AspectName, w: number, h: number, r: Rotation): number | null {
  if (a === 'free') return null;
  if (a === 'original') { const [rw, rh] = rotatedSize(w, h, r); return rw / rh; }
  const [p, q] = a.split(':').map(Number);
  return p / q;
}

/**
 * Largest centred crop of aspect `ratio` (px width / px height) inside the current crop,
 * or the whole frame when there is none. `portrait` flips the ratio (4:5 ↔ 5:4).
 */
export function fitAspect(e: PhotoEdits, ratio: number | null, w: number, h: number): CropRect | null {
  if (ratio === null) return e.crop;
  const [rw, rh] = rotatedSize(w, h, e.rotate), c = e.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const cw = c.w * rw, ch = c.h * rh, cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  let nw = cw, nh = cw / ratio;
  if (nh > ch) { nh = ch; nw = ch * ratio; }
  const out = clampCrop({ x: cx - nw / rw / 2, y: cy - nh / rh / 2, w: nw / rw, h: nh / rh });
  return isFullCrop(out) ? null : out;
}

/**
 * Drags a crop handle: `handle` is a combination of n/s/e/w, or 'move'. dx, dy in 0..1 of the
 * frame. With a ratio the opposite corner (or edge centre) stays put and the aspect is kept.
 */
export function dragCrop(c0: CropRect, handle: string, dx: number, dy: number, ratio: number | null, fw: number, fh: number): CropRect {
  if (handle === 'move') return clampCrop({ ...c0, x: c0.x + dx, y: c0.y + dy });
  let x0 = c0.x, y0 = c0.y, x1 = c0.x + c0.w, y1 = c0.y + c0.h;
  if (handle.includes('w')) x0 = clamp(x0 + dx, 0, x1 - MIN_CROP);
  if (handle.includes('e')) x1 = clamp(x1 + dx, x0 + MIN_CROP, 1);
  if (handle.includes('n')) y0 = clamp(y0 + dy, 0, y1 - MIN_CROP);
  if (handle.includes('s')) y1 = clamp(y1 + dy, y0 + MIN_CROP, 1);
  if (ratio !== null) {
    // Width in px decides on corners and side edges, height on top / bottom edges.
    const byH = handle === 'n' || handle === 's';
    let pw = (x1 - x0) * fw, ph = (y1 - y0) * fh;
    if (byH) pw = ph * ratio; else ph = pw / ratio;
    // Keep inside the frame: shrink both until it fits from the fixed side.
    const ax = handle.includes('w') ? x1 : handle.includes('e') ? x0 : (x0 + x1) / 2;
    const ay = handle.includes('n') ? y1 : handle.includes('s') ? y0 : (y0 + y1) / 2;
    const roomX = handle.includes('w') ? ax : handle.includes('e') ? 1 - ax : 2 * Math.min(ax, 1 - ax);
    const roomY = handle.includes('n') ? ay : handle.includes('s') ? 1 - ay : 2 * Math.min(ay, 1 - ay);
    const k = Math.min(1, (roomX * fw) / pw, (roomY * fh) / ph);
    pw *= k; ph *= k;
    const nw = pw / fw, nh = ph / fh;
    x0 = handle.includes('w') ? ax - nw : handle.includes('e') ? ax : ax - nw / 2;
    y0 = handle.includes('n') ? ay - nh : handle.includes('s') ? ay : ay - nh / 2;
    x1 = x0 + nw; y1 = y0 + nh;
  }
  return clampCrop({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
}

// ── Colour ────────────────────────────────────────────────────────────────────────────────

export interface ColorAdjust {
  /** sRGB 0..255 → output 0..255 (float), per channel: R at 0, G at 256, B at 512. */
  lut: Float32Array;
  /** Saturation factor around luma, 1 = unchanged. */
  sat: number;
  identity: boolean;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** Tone curve on sRGB 0..1: shadows, highlights, contrast. Monotone for any slider position. */
export function toneCurve(x: number, shadows: number, highlights: number, contrast: number): number {
  const s = shadows / 100, hi = highlights / 100, c = contrast / 100;
  // Bumps that vanish at 0 and 1: x(1−x)² peaks in the shadows, x²(1−x) in the highlights.
  let y = x + 0.9 * s * x * (1 - x) * (1 - x) + 0.9 * hi * x * x * (1 - x);
  y = clamp(y, 0, 1);
  // Contrast: towards smoothstep for +, a flatter line around mid-grey for −.
  if (c > 0) y += c * (y * y * (3 - 2 * y) - y);
  else if (c < 0) y = 0.5 + (y - 0.5) * (1 + 0.5 * c);
  return clamp(y, 0, 1);
}

export function colorAdjust(e: PhotoEdits): ColorAdjust {
  const s = colorSettings(e), lut = new Float32Array(768);
  // White balance in linear light: warmth shifts red against blue, tint green against magenta;
  // the gains are scaled to keep the luminance of white, so warmth alone does not brighten.
  const wv = s.warmth / 100, tv = s.tint / 100;
  const g0 = [2 ** (0.32 * wv), 2 ** (-0.22 * tv), 2 ** (-0.32 * wv)];
  const yw = 0.2126 * g0[0] + 0.7152 * g0[1] + 0.0722 * g0[2], ev = 2 ** s.exposure;
  for (let ch = 0; ch < 3; ch++) {
    const gain = (g0[ch] / yw) * ev;
    for (let v = 0; v < 256; v++) {
      const lin = Math.min(1, toLinear(v / 255) * gain);
      lut[ch * 256 + v] = toneCurve(toSrgb(lin), s.shadows, s.highlights, s.contrast) * 255;
    }
  }
  const sat = 1 + s.saturation / 100;
  return { lut, sat, identity: !hasColor(e) };
}

/** Applies the colour edits in place to RGBA pixels (alpha untouched). */
export function applyColor(px: Uint8Array | Uint8ClampedArray, adj: ColorAdjust): void {
  if (adj.identity) return;
  const { lut, sat } = adj, n = px.length;
  if (Math.abs(sat - 1) < 1e-6) {
    for (let i = 0; i < n; i += 4) {
      px[i] = lut[px[i]] + 0.5; px[i + 1] = lut[256 + px[i + 1]] + 0.5; px[i + 2] = lut[512 + px[i + 2]] + 0.5;
    }
    return;
  }
  for (let i = 0; i < n; i += 4) {
    const r = lut[px[i]], g = lut[256 + px[i + 1]], b = lut[512 + px[i + 2]];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    px[i] = clamp(y + (r - y) * sat + 0.5, 0, 255);
    px[i + 1] = clamp(y + (g - y) * sat + 0.5, 0, 255);
    px[i + 2] = clamp(y + (b - y) * sat + 0.5, 0, 255);
  }
}

/** Short summary of what is edited, as keys: ['crop', 'rotate', 'color', 'filter']. */
export function editSummary(e: PhotoEdits | null | undefined): string[] {
  if (!e) return [];
  const out: string[] = [];
  if (e.crop) out.push('crop');
  if (e.rotate || e.flipH) out.push('rotate');
  if (ADJUSTMENTS.some((k) => Math.abs(e[k]) > 1e-6)) out.push('color');
  if (e.filter !== 'none') out.push('filter');
  return out;
}
