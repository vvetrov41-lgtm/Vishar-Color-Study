// Small previews for the view strip: the CPU reference renderer (and Simplify / Drawing) on a
// ~160 px copy. Pure functions: nothing here touches the on-screen view or its caches.

import { luma601, srgbToLab } from '../core/color';
import { DrawingCache, lightness } from '../core/drawing';
import { histogramsFromLab8, type Histograms } from '../core/histogram';
import { simplify } from '../core/simplify';
import { planView, renderReference, VIEW_CODE, type ViewState } from '../core/view';

export interface Thumb { px: Uint8ClampedArray; w: number; h: number }

/** Area-average copy with the long side at most `maxSide` (never enlarged). */
export function shrinkRgba(src: ArrayLike<number>, w: number, h: number, maxSide: number): Thumb {
  const k = Math.min(1, Math.max(1, maxSide) / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * k)), th = Math.max(1, Math.round(h * k));
  const px = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y++) {
    const y0 = Math.floor((y * h) / th), y1 = Math.floor(((y + 1) * h) / th);
    for (let x = 0; x < tw; x++) {
      const x0 = Math.floor((x * w) / tw), x1 = Math.floor(((x + 1) * w) / tw);
      let r = 0, g = 0, b = 0;
      for (let yy = y0; yy < y1; yy++) for (let j = (yy * w + x0) * 4, end = (yy * w + x1) * 4; j < end; j += 4) {
        r += src[j]; g += src[j + 1]; b += src[j + 2];
      }
      const n = (y1 - y0) * (x1 - x0), i = (y * tw + x) * 4;
      px[i] = r / n; px[i + 1] = g / n; px[i + 2] = b / n; px[i + 3] = 255;
    }
  }
  return { px, w: tw, h: th };
}

/** CPU twin of the GPU analysis buffer: (L*·2.55, a*+128, b*+128, luma601). */
export function analyzeRgba(px: ArrayLike<number>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px.length);
  for (let j = 0; j < px.length; j += 4) {
    const [L, a, b] = srgbToLab(px[j], px[j + 1], px[j + 2]);
    out[j] = L * 2.55; out[j + 1] = a + 128; out[j + 2] = b + 128; out[j + 3] = luma601(px[j], px[j + 1], px[j + 2]);
  }
  return out;
}

/** Views that have no cheap preview: tattoo tools, and Highlight before a colour is picked. */
export function hasThumb(state: ViewState): boolean {
  return state.view !== 'tattoo' && !(state.view === 'highlight' && !state.highlight.target);
}

/**
 * Pixels of `state.view` for a small copy. `src` is the copy at the state's smoothing level,
 * `src0` the unsmoothed one (Simplify reads both). `hist` are the working copy's histograms,
 * so thresholds match the screen; without them they come from the copy.
 */
export function renderThumb(state: ViewState, src: Thumb, src0: Thumb, hist?: Histograms): Uint8ClampedArray | null {
  if (!hasThumb(state)) return null;
  const { px, w, h } = src;
  if (state.view === 'simplify') {
    return simplify({
      w, h, px: new Uint8Array(px.buffer), lab8: new Uint8Array(analyzeRgba(px).buffer),
      px0: new Uint8Array(src0.px.buffer), lab0: new Uint8Array(analyzeRgba(src0.px).buffer),
    }, state.simplify).rgba;
  }
  if (state.view === 'drawing') return new DrawingCache(lightness(analyzeRgba(px), w * h), w, h).render(state.drawing).rgba;
  const needsHist = VIEW_CODE[state.view] >= 1 && VIEW_CODE[state.view] <= 3;
  const h8 = hist ?? histogramsFromLab8(needsHist ? analyzeRgba(px) : new Uint8Array(0));
  return renderReference(px, planView(state, h8).plan, w);
}
