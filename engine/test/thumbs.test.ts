import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW, type ViewState } from '../src/core/view';
import { renderThumb, shrinkRgba } from '../src/worker/thumbs';

const w = 400, h = 300;
const src = new Uint8Array(w * h * 4);
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) src.set([(x * 255) / w, (y * 255) / h, 90, 255], (y * w + x) * 4);

describe('view-strip thumbnails', () => {
  it('shrinks to the long side, averaging, never enlarging', () => {
    const t = shrinkRgba(src, w, h, 160);
    expect([t.w, t.h, t.px.length]).toEqual([160, 120, 160 * 120 * 4]);
    expect([...shrinkRgba([0, 0, 0, 255, 200, 100, 50, 255], 2, 1, 1).px]).toEqual([100, 50, 25, 255]);
    expect(shrinkRgba(src, w, h, 1000).w).toBe(w);
  });

  it('renders every cheap view and skips the rest', () => {
    const t = shrinkRgba(src, w, h, 160);
    const at = (patch: Partial<ViewState>) => renderThumb({ ...DEFAULT_VIEW, ...patch }, t, t);
    for (const view of ['original', 'values', 'notan', 'temperature', 'simplify', 'drawing'] as const) {
      expect(at({ view })?.length, view).toBe(t.px.length);
    }
    expect(at({ view: 'highlight', highlight: { target: [50, 20, 20], tolerance: 10, mode: 'highlight' } })?.length).toBe(t.px.length);
    expect(at({ view: 'highlight', highlight: { ...DEFAULT_VIEW.highlight, target: null } })).toBeNull();
    expect(at({ view: 'tattoo' })).toBeNull();
    expect(at({ view: 'original' })).toEqual(t.px);
  });
});
