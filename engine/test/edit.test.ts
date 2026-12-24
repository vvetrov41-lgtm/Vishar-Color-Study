import { describe, expect, it } from 'vitest';
import {
  applyAffine, applyColor, colorAdjust, cropPixels, dragCrop, editTransform, editedSize, fitAspect, flipEdits,
  isIdentity, NO_EDITS, normalizeEdits, rotateEdits, toneCurve, type PhotoEdits,
} from '../src/core/edit';

const E = (p: Partial<PhotoEdits>): PhotoEdits => ({ ...NO_EDITS, ...p });

/** Reference: edits applied pixel by pixel the slow way (rotate, mirror, crop). */
function reference(src: Uint8Array, w: number, h: number, e: PhotoEdits): { px: Uint8Array; w: number; h: number } {
  let cur = src, cw = w, ch = h;
  for (let k = 0; k < e.rotate / 90; k++) {
    const out = new Uint8Array(cur.length), nw = ch, nh = cw;
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const nx = ch - 1 - y, ny = x;
      out.set(cur.subarray((y * cw + x) * 4, (y * cw + x) * 4 + 4), (ny * nw + nx) * 4);
    }
    cur = out; cw = nw; ch = nh;
  }
  if (e.flipH) {
    const out = new Uint8Array(cur.length);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) out.set(cur.subarray((y * cw + x) * 4, (y * cw + x) * 4 + 4), (y * cw + cw - 1 - x) * 4);
    cur = out;
  }
  const c = cropPixels(w, h, e), out = new Uint8Array(c.w * c.h * 4);
  for (let y = 0; y < c.h; y++) out.set(cur.subarray(((y + c.y) * cw + c.x) * 4, ((y + c.y) * cw + c.x + c.w) * 4), y * c.w * 4);
  return { px: out, w: c.w, h: c.h };
}

/** What a canvas does with editTransform and smoothing off: each output pixel centre mapped back. */
function viaTransform(src: Uint8Array, w: number, h: number, e: PhotoEdits): { px: Uint8Array; w: number; h: number } {
  const [ow, oh] = editedSize(w, h, e), m = editTransform(w, h, e), out = new Uint8Array(ow * oh * 4);
  // Inverse of the affine map.
  const det = m[0] * m[3] - m[1] * m[2];
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const X = x + 0.5 - m[4], Y = y + 0.5 - m[5];
    const sx = Math.floor((m[3] * X - m[2] * Y) / det), sy = Math.floor((-m[1] * X + m[0] * Y) / det);
    out.set(src.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (y * ow + x) * 4);
  }
  return { px: out, w: ow, h: oh };
}

describe('photo editor: geometry', () => {
  const w = 7, h = 5, src = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) src.set([i, i * 3 % 256, i * 7 % 256, 255], i * 4);

  for (const rotate of [0, 90, 180, 270] as const) for (const flipH of [false, true]) for (const crop of [null, { x: 0.2, y: 0.1, w: 0.5, h: 0.6 }]) {
    it(`rotate ${rotate}${flipH ? ' + mirror' : ''}${crop ? ' + crop' : ''}: transform = pixel-by-pixel reference`, () => {
      const e = E({ rotate, flipH, crop }), a = reference(src, w, h, e), b = viaTransform(src, w, h, e);
      expect([b.w, b.h]).toEqual([a.w, a.h]);
      expect(Array.from(b.px)).toEqual(Array.from(a.px));
    });
  }

  it('turning the photo keeps the crop on the same part of it', () => {
    const e0 = E({ crop: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }), mark = (e: PhotoEdits) => reference(src, w, h, e).px;
    const base = Array.from(mark(e0)).filter((_, i) => i % 4 === 0).sort((p, q) => p - q);
    for (const e of [rotateEdits(e0), rotateEdits(e0, -1), flipEdits(e0), rotateEdits(flipEdits(e0)), rotateEdits(rotateEdits(flipEdits(e0)), -1)]) {
      const got = Array.from(mark(e)).filter((_, i) => i % 4 === 0).sort((p, q) => p - q);
      expect(got).toEqual(base);
    }
    let e = e0;
    for (let k = 0; k < 4; k++) e = rotateEdits(e);
    expect(e.rotate).toBe(0);
    expect(e.crop!.x).toBeCloseTo(0.1);
    expect(e.crop!.w).toBeCloseTo(0.3);
  });

  it('scale and offset address a tile of the edited photo', () => {
    const e = E({ rotate: 90, crop: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 } }), m = editTransform(100, 50, e), t = editTransform(100, 50, e, 1, 10, 20);
    const [x, y] = applyAffine(m, 30, 40), [tx, ty] = applyAffine(t, 30, 40);
    expect([tx, ty]).toEqual([x - 10, y - 20]);
    const half = editTransform(100, 50, e, 0.5);
    expect(applyAffine(half, 30, 40)).toEqual([x * 0.5, y * 0.5]);
  });

  it('aspect presets fit inside the frame', () => {
    const c = fitAspect(NO_EDITS, 1, 4000, 3000)!;
    expect(c.w * 4000).toBeCloseTo(c.h * 3000);
    expect(c.h).toBeCloseTo(1);
    expect(c.x).toBeCloseTo((1 - 0.75) / 2);
    const r = fitAspect(E({ rotate: 90 }), 16 / 9, 4000, 3000)!;
    expect((r.w * 3000) / (r.h * 4000)).toBeCloseTo(16 / 9);
  });

  it('dragging a corner with a ratio keeps the ratio and stays in the frame', () => {
    const c0 = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, fw = 1600, fh = 1200;
    for (const [hd, dx, dy] of [['se', 0.6, 0.6], ['nw', -0.5, -0.1], ['e', 0.3, 0], ['n', 0, -0.5], ['sw', -0.1, 0.2]] as const) {
      const c = dragCrop(c0, hd, dx, dy, 4 / 5, fw, fh);
      expect((c.w * fw) / (c.h * fh), hd).toBeCloseTo(4 / 5, 3);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.x + c.w).toBeLessThanOrEqual(1 + 1e-9);
      expect(c.y + c.h).toBeLessThanOrEqual(1 + 1e-9);
    }
    const free = dragCrop(c0, 'se', 0.1, -0.1, null, fw, fh);
    expect([free.w, free.h]).toEqual([0.6, 0.4]);
    const moved = dragCrop(c0, 'move', 0.5, 0.5, null, fw, fh);
    expect([moved.x, moved.y]).toEqual([0.5, 0.5]);
  });
});

describe('photo editor: colour', () => {
  const grey = (v: number) => new Uint8Array([v, v, v, 255]);

  it('no edits change nothing', () => {
    expect(isIdentity(NO_EDITS)).toBe(true);
    expect(isIdentity(normalizeEdits({ exposure: 0, filter: 'none', crop: { x: 0, y: 0, w: 1, h: 1 } }))).toBe(true);
    const px = new Uint8Array([10, 120, 250, 255]);
    applyColor(px, colorAdjust(NO_EDITS));
    expect(Array.from(px)).toEqual([10, 120, 250, 255]);
    // A zero filter with zero sliders round-trips every value exactly.
    const all = new Uint8Array(256 * 4);
    for (let v = 0; v < 256; v++) all.set([v, 255 - v, v, 255], v * 4);
    const copy = all.slice();
    applyColor(all, { ...colorAdjust(E({ tint: 1e-9 })), identity: false });
    expect(Array.from(all)).toEqual(Array.from(copy));
  });

  it('+1 stop doubles linear light, −1 halves it', () => {
    const up = grey(100), down = grey(100);
    applyColor(up, colorAdjust(E({ exposure: 1 })));
    applyColor(down, colorAdjust(E({ exposure: -1 })));
    const lin = (v: number) => ((v / 255 + 0.055) / 1.055) ** 2.4;
    expect(lin(up[0]) / lin(100)).toBeCloseTo(2, 1);
    expect(lin(down[0]) / lin(100)).toBeCloseTo(0.5, 1);
  });

  it('warmth: warmer = more red, less blue; grey stays about as light', () => {
    const p = grey(128);
    applyColor(p, colorAdjust(E({ warmth: 60 })));
    expect(p[0]).toBeGreaterThan(p[2]);
    const q = grey(128);
    applyColor(q, colorAdjust(E({ warmth: -60 })));
    expect(q[2]).toBeGreaterThan(q[0]);
    const y = (a: Uint8Array) => 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
    expect(Math.abs(y(p) - 128)).toBeLessThan(8);
  });

  it('tone curve is monotone and keeps black and white for every slider extreme', () => {
    for (const s of [-100, 0, 100]) for (const hi of [-100, 0, 100]) for (const c of [0, 100]) {
      let prev = -1;
      for (let i = 0; i <= 255; i++) {
        const y = toneCurve(i / 255, s, hi, c);
        expect(y, `${s} ${hi} ${c} @${i}`).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = y;
      }
      expect(toneCurve(0, s, hi, c)).toBeCloseTo(0);
      expect(toneCurve(1, s, hi, c)).toBeCloseTo(1);
    }
    expect(toneCurve(0.2, 100, 0, 0)).toBeGreaterThan(0.2);
    expect(toneCurve(0.8, 0, -100, 0)).toBeLessThan(0.8);
  });

  it('mono filter gives grey, vivid raises chroma', () => {
    const p = new Uint8Array([200, 80, 40, 255]);
    applyColor(p, colorAdjust(E({ filter: 'mono' })));
    expect(p[0]).toBe(p[1]);
    expect(p[1]).toBe(p[2]);
    const v = new Uint8Array([200, 80, 40, 255]);
    applyColor(v, colorAdjust(E({ filter: 'vivid' })));
    expect(v[0] - v[2]).toBeGreaterThan(160);
  });

  it('normalize: bad input is clamped or dropped', () => {
    const e = normalizeEdits({ rotate: 45, exposure: 9, contrast: -500, filter: 'sepia', crop: { x: 0.9, y: -1, w: 0.5, h: 0.01 }, extra: 1 });
    expect(e.rotate).toBe(0);
    expect(e.exposure).toBe(2);
    expect(e.contrast).toBe(-100);
    expect(e.filter).toBe('none');
    expect(e.crop!.x + e.crop!.w).toBeLessThanOrEqual(1);
    expect(e.crop!.h).toBeGreaterThanOrEqual(0.05);
    expect('extra' in e).toBe(false);
  });
});
