// Colour masses under real pigments (plan 5.2). The design is simplified to patches, then
// every patch colour is painted with the nearest of a few pigments of one brand, chosen so
// that the area-weighted ΔE is lowest; from two inks up, saturated colours count for more and
// losing their hue costs extra, so a small set does not go neutral. With one ink the choice is
// between a coloured monochrome (keepHue) and the plain lowest ΔE, often black. Colours the set
// leaves farther than farDE (ΔE2000) are reported. Black & Grey maps L* to the master's tones.
// Catalogue colours are estimates from shop photos (except Radiant's published swatches):
// a first approximation, never a replacement for the studio's own swatches.

import { enc, labToSrgb, SRGB_TO_LINEAR, srgbToLab } from './color';
import { deltaE2000, type Lab } from './colorinfo';
import catalogue from './inks.json';
import { IOS_BUILD } from './appname';
import { findRecipes, type Recipes } from './mixing';
import type { SimplifyParams } from './simplify';

export type Confidence = 'm' | 'l' | 'v';

export interface Ink {
  id: string;
  brand: string;
  line: string;
  name: string;
  family: string;
  hex: string;
  lab: Lab;
  conf: Confidence;
  bg?: { role: string; step: number };
}

export interface GreySeries {
  brand: string;
  line: string;
  series: string;
  names: string[];
}

type Row = [string, number, string, string, string, string, Confidence, string?, number?];
const cat = catalogue as unknown as { brands: string[]; inks: Row[]; series: Array<GreySeries & { ids: string[] }> };

export const INKS: Ink[] = cat.inks.map(([id, b, line, name, family, hex, conf, role, step]) => {
  const v = parseInt(hex.slice(1), 16);
  return { id, brand: cat.brands[b], line, name, family, hex, conf, lab: srgbToLab(v >> 16, (v >> 8) & 255, v & 255), ...(role ? { bg: { role, step: step ?? 0 } } : {}) };
});
export const GREY_SERIES: GreySeries[] = cat.series.map(({ brand, line, series, names }) => ({ brand, line, series, names }));

/** Inks usable for colour matching: medium/low colours, plus black and white (their flask is the ink). */
const usable = (i: Ink) => i.conf !== 'v' || i.family === 'black' || i.family === 'white';
/** Brands with at least a few usable colours, most first. */
export const INK_BRANDS: string[] = (() => {
  const n = new Map<string, number>();
  for (const i of INKS) if (usable(i)) n.set(i.brand, (n.get(i.brand) ?? 0) + 1);
  return [...n].filter(([, c]) => c >= 10).sort((a, b) => b[1] - a[1]).map(([b]) => b);
})();

export interface PigmentParams {
  mode: 'color' | 'bg';
  /**
   * Blend: every pixel is up to two inks at their own dilution over skin (realism), instead of
   * one flat ink per zone. B&G: tones stay smooth between the master's tones.
   */
  blend: boolean;
  /** photo: every pixel of the photo (as smoothed); patches: Simplify patches first. */
  source: 'photo' | 'patches';
  /** Pigment (colour) or tone (B&G) to show on the image, −1 = all, −2 = skin. */
  focus: number;
  /** Blend: the focused ink also shows where it is one half of a mix (off: only where it is alone). */
  focusMix?: boolean;
  /** Brand name; '' = every brand. */
  brand: string;
  /** Pigments the design may use, besides untouched skin. */
  maxInks: number;
  details: number;
  /** Mismatch threshold: a design colour this far (ΔE2000) or farther from its preview is reported. Changes no colour. */
  farDE: number;
  /** One ink only: take a coloured one for a coloured design (off: whatever gives the lowest ΔE). */
  keepHue?: boolean;
  /** Ink ids the studio does not have: never chosen. */
  excluded: string[];
  /** Ink ids (any brand) always in the set, e.g. an alternative picked instead of a missing ink. */
  include: string[];
  /** Black & Grey: index in GREY_SERIES for the tone names, −1 = no series. */
  series: number;
  /** Black & Grey: L* of each tone from light to dark (the darkest one is black). */
  tonesL: number[];
}

export const DEFAULT_PIGMENTS: PigmentParams = { mode: IOS_BUILD ? 'bg' : 'color', blend: true, source: 'photo', focus: -1, focusMix: false, brand: INK_BRANDS[0] ?? '', maxInks: 4, keepHue: true, details: 3, farDE: 10, excluded: [], include: [], series: -1, tonesL: [75, 55, 35, 12] };

/** Evenly spaced tones for n dilutions, light to dark, the last one black. */
export const evenTones = (n: number): number[] => Array.from({ length: n }, (_, i) => Math.round(80 - (i * (80 - 12)) / Math.max(1, n - 1)));

export const pigmentSimplify = (p: PigmentParams): SimplifyParams => ({ mode: 'clustering', details: p.details, paletteLimit: 0, keepDark: true, darkDelta: 18 });

/** Blend: the areas where an ink is mixed with one other ink, with real result colours, light to dark. */
export interface InkMixArea { with: number; share: number; shades: string[] }
export interface UsedInk {
  id: string; name: string; line: string; hex: string; conf: Confidence;
  /** Share of the design where this ink gives most of the colour (the list is ordered by it). */
  share: number;
  /**
   * Area where no other ink is mixed in, and area where one is (flat mode: all pure). Not
   * rounded, like the pair areas: a few pixels must not read as «never», they still light up.
   */
  pure: number;
  mixed: number;
  /** Real result colours where it is alone, light to dark; at its dilution, not the bottle's. */
  pureShades: string[];
  mixes: InkMixArea[];
}
export interface MissColor { hex: string; share: number; nearest: string; nearestHex: string; nearestDE: number; usedDE: number }

export interface PigmentResult {
  rgba: Uint8ClampedArray;
  /** Per pixel: index in inks (−1 = skin); with blend, the ink that gives most of the colour. */
  index: Int8Array;
  /** Blend only: per pixel, the second ink of the mix (−1 = none). */
  index2?: Int8Array;
  /** Chosen pigments with their share of the design; skin is the unpainted rest. */
  inks: UsedInk[];
  skinShare: number;
  /** Groups of design colours the preview misses by farDE or more, biggest first. */
  misses: MissColor[];
  /** Share of the design missed by farDE or more, and which pixels those are (paper left out). */
  farShare: number;
  far: Uint8Array;
  /** Share of the design that is saturated and lost its hue (gone grey or to another family). */
  lostColor: number;
  /** Mean ΔE2000 between the design's own pixels (sampled) and the preview: model error only. */
  meanDE: number;
  ms: number;
}

const SKIN: Lab = [96, 0, 2];
const hex = (c: readonly number[]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();

/**
 * Colour classes: colour, Lab and area per distinct colour. A photo has too many colours,
 * so with shift > 0 they are binned (shift bits per channel) and each bin takes its mean colour.
 */
function classes(rgba: ArrayLike<number>, n: number, shift = 0) {
  const idx = new Map<number, number>(), cls = new Int32Array(n), sum: number[] = [], area: number[] = [];
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const c = ((rgba[j] >> shift) << 16) | ((rgba[j + 1] >> shift) << 8) | (rgba[j + 2] >> shift);
    let k = idx.get(c);
    if (k === undefined) { k = area.length; idx.set(c, k); area.push(0); sum.push(0, 0, 0); }
    cls[i] = k; area[k]++;
    sum[k * 3] += rgba[j]; sum[k * 3 + 1] += rgba[j + 1]; sum[k * 3 + 2] += rgba[j + 2];
  }
  const cols = area.map((a, k) => (Math.round(sum[k * 3] / a) << 16) | (Math.round(sum[k * 3 + 1] / a) << 8) | Math.round(sum[k * 3 + 2] / a));
  const lab: Lab[] = cols.map((c) => srgbToLab(c >> 16, (c >> 8) & 255, c & 255));
  return { cls, cols, area, lab };
}

/** Bits dropped per channel when the source is the photo: 32 levels, a few thousand bins. */
export const PHOTO_SHIFT = 3;
/** Above this many class × pigment pairs the choice uses plain Lab distance (ΔE76) to stay fast. */
const DE2000_PAIRS = 400_000;
const de76 = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const chromaOf = (l: Lab) => Math.hypot(l[1], l[2]);
/** A saturated colour that came out grey or in another colour family. */
const hueLost = (want: Lab, got: Lab) => {
  const turn = Math.abs(Math.atan2(want[2], want[1]) - Math.atan2(got[2], got[1])) * 180 / Math.PI;
  return chromaOf(got) < 0.35 * chromaOf(want) || Math.min(turn, 360 - turn) > 35;
};
const hueOf = (l: Lab) => Math.atan2(l[2], l[1]) * 180 / Math.PI;
const hueGap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

/**
 * The single ink that keeps a hue: a coloured one near the design's strongest hue (by area ×
 * chroma), or any coloured one when the brand has none there. null: nothing coloured to use.
 */
function hueCandidates(cand: Ink[], lab: Lab[], area: number[]): boolean[] | null {
  const bins = new Float64Array(36);
  lab.forEach((l, k) => { if (chromaOf(l) > 25) bins[Math.floor((hueOf(l) + 180) / 10) % 36] += area[k] * chromaOf(l); });
  // The strongest 30° of the hue circle.
  let top = 0, mass = -1;
  for (let i = 0; i < 36; i++) { const m = bins[(i + 35) % 36] + bins[i] + bins[(i + 1) % 36]; if (m > mass) { mass = m; top = i; } }
  const want = top * 10 - 175, coloured = cand.map((c) => chromaOf(c.lab) >= 20);
  const near = cand.map((c, j) => coloured[j] && hueGap(hueOf(c.lab), want) <= 25);
  return near.some(Boolean) ? near : coloured.some(Boolean) ? coloured : null;
}
/** What a lost hue adds, in ΔE units, when inks are chosen. Never to what is reported. */
const HUE_PENALTY = 8;

export interface AltInk { id: string; brand: string; line: string; name: string; hex: string; conf: Confidence; dE: number }

/**
 * Inks close to the given one, for a pigment the studio does not have: the nearest of the same
 * brand and of every other brand, by ΔE2000 of catalogue colours (estimates, see conf).
 */
export function alternatives(id: string, sameBrand = 4, otherBrands = 6): { same: AltInk[]; other: AltInk[] } {
  const ink = INKS.find((i) => i.id === id);
  if (!ink) return { same: [], other: [] };
  const all = INKS.filter((i) => i.id !== id && usable(i)).map((i) => ({ id: i.id, brand: i.brand, line: i.line, name: i.name, hex: i.hex, conf: i.conf, dE: round1(deltaE2000(ink.lab, i.lab)) }))
    .sort((a, b) => a.dE - b.dE);
  // Other brands: the closest ink of each brand first, so one brand does not fill the list.
  const seen = new Set<string>(), other: AltInk[] = [];
  for (const a of all) if (a.brand !== ink.brand && !seen.has(a.brand) && other.length < otherBrands) { seen.add(a.brand); other.push(a); }
  return { same: all.filter((a) => a.brand === ink.brand).slice(0, sameBrand), other };
}

export const inkById = (id: string) => INKS.find((i) => i.id === id);


/**
 * Ink over skin, Beer–Lambert style: reflectance = skin × Π inkᶜ per linear channel, where an
 * ink's swatch is its full strength on white and c ∈ [0, 1] its dilution. In log space that is
 * linear, so the best dilutions are a small least-squares fit.
 */
const LOG_MIN = Math.log(1e-3);
const logLin = (r: number, g: number, b: number) => [r, g, b].map((v) => Math.max(LOG_MIN, Math.log(SRGB_TO_LINEAR[v])));
const hexLog = (h: string) => { const v = parseInt(h.slice(1), 16); return logLin(v >> 16, (v >> 8) & 255, v & 255); };
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Best dilutions of one or two inks (log vectors u, v) for target t (log, relative to skin). */
function fit2(t: number[], u: number[], v: number[] | null): [number, number, number] {
  const err = (a: number, b: number) => {
    let e = 0;
    for (let k = 0; k < 3; k++) { const d = a * u[k] + (v ? b * v[k] : 0) - t[k]; e += d * d; }
    return e;
  };
  const uu = dot(u, u) || 1e-9, ut = dot(u, t);
  let a = clamp01(ut / uu), b = 0, e = err(a, 0);
  if (!v) return [a, 0, e];
  const vv = dot(v, v) || 1e-9, vt = dot(v, t), uv = dot(u, v), det = uu * vv - uv * uv;
  const tryAB = (x: number, y: number) => { const f = err(x, y); if (f < e) { e = f; a = x; b = y; } };
  if (Math.abs(det) > 1e-9) {
    const x = (ut * vv - vt * uv) / det, y = (vt * uu - ut * uv) / det;
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) tryAB(x, y);
  }
  // Box edges: one dilution fixed at 0 or 1, the other fitted.
  tryAB(0, clamp01(vt / vv));
  tryAB(1, clamp01((vt - uv) / vv));
  tryAB(clamp01((ut - uv) / uu), 1);
  return [a, b, e];
}

const fromLog = (s: number[], u: number[], a: number, v: number[] | null, b: number): [number, number, number] =>
  [0, 1, 2].map((k) => enc(Math.exp(s[k] + a * u[k] + (v ? b * v[k] : 0)))) as [number, number, number];

/** Below this optical strength (dilution × mean log density) an ink counts as absent. */
const TRACE = 0.06;

/** Inks of a brand ('' = all) nearest to a colour, by ΔE2000; the pipette in Тату → Пигменты. */
export function nearestInks(lab: Lab, brand: string, n = 5, excluded: string[] = []): AltInk[] {
  const out = new Set(excluded);
  return INKS.filter((i) => usable(i) && !out.has(i.id) && (!brand || i.brand === brand))
    .map((i) => ({ id: i.id, brand: i.brand, line: i.line, name: i.name, hex: i.hex, conf: i.conf, dE: round1(deltaE2000(lab, i.lab)) }))
    .sort((a, b) => a.dE - b.dE).slice(0, n);
}

export interface Recipe { inks: Array<{ id: string; name: string; hex: string; pct: number }>; hex: string; dE: number }

/** How the given inks reach a colour on skin: one or two of them at their dilution (as blend does). */
export function inkRecipe(rgb: readonly number[], ids: string[]): Recipe | null {
  const set = ids.map(inkById).filter((i): i is Ink => !!i);
  if (!set.length) return null;
  const skinRgb = labToSrgb(...SKIN), S = logLin(...skinRgb), lab = srgbToLab(rgb[0], rgb[1], rgb[2]);
  const t = logLin(rgb[0], rgb[1], rgb[2]).map((v, k) => v - S[k]), U = set.map((i) => hexLog(i.hex).map((v, k) => v - S[k]));
  let best: { x: number; y: number; a: number; b: number; e: number } = { x: -1, y: -1, a: 0, b: 0, e: dot(t, t) };
  for (let x = 0; x < set.length; x++) {
    const [a, , e] = fit2(t, U[x], null);
    if (e < best.e) best = { x, y: -1, a, b: 0, e };
    for (let y = x + 1; y < set.length; y++) {
      const [a2, b2, e2] = fit2(t, U[x], U[y]);
      if (e2 < best.e - 1e-9) best = { x, y, a: a2, b: b2, e: e2 };
    }
  }
  const m = best.x < 0 ? skinRgb : fromLog(S, U[best.x], best.a, best.y < 0 ? null : U[best.y], best.b);
  const inks = [[best.x, best.a], [best.y, best.b]].filter(([j, c]) => j >= 0 && c > 0.02).sort((p, q) => q[1] - p[1])
    .map(([j, c]) => ({ id: set[j].id, name: set[j].name, hex: set[j].hex, pct: Math.round(c * 100) }));
  return { inks, hex: hex(m), dE: round1(deltaE2000(lab, srgbToLab(m[0], m[1], m[2]))) };
}

/** Pigment version of a simplified design (plan 5.2, colour). */
export function pigmentMap(rgba: ArrayLike<number>, w: number, h: number, p: PigmentParams, shift = 0): PigmentResult {
  const t0 = performance.now(), n = w * h, { cls, cols, area, lab } = classes(rgba, n, shift);
  const out0 = new Set(p.excluded ?? []), forced = new Set(p.include ?? []);
  const cand = INKS.filter((i) => !out0.has(i.id) && (forced.has(i.id) || (usable(i) && (!p.brand || i.brand === p.brand))));
  const K = cols.length, C = cand.length, de = K * C <= DE2000_PAIRS ? deltaE2000 : de76;
  // ΔE from every design colour to every pigment (at its best dilution when blending), and to untouched skin.
  const blend = !!p.blend, skinRgb = labToSrgb(...SKIN), S = logLin(...skinRgb);
  const U = cand.map((c) => hexLog(c.hex).map((v, k) => v - S[k]));
  const T = blend ? cols.map((c) => logLin(c >> 16, (c >> 8) & 255, c & 255).map((v, k) => v - S[k])) : [];
  const D = new Float32Array(K * C), skin = new Float32Array(K);
  const limit = Math.max(1, Math.round(p.maxInks)), hue = limit > 1 || p.keepHue !== false;
  // What the choice minimises: D, plus the penalty where a saturated colour would lose its hue.
  const P = new Float32Array(K * C), skinP = new Float32Array(K);
  for (let k = 0; k < K; k++) {
    const saturated = hue && chromaOf(lab[k]) > 25;
    skin[k] = de(lab[k], SKIN);
    skinP[k] = skin[k] + (saturated ? HUE_PENALTY : 0);
    for (let c = 0; c < C; c++) {
      let got = cand[c].lab;
      if (blend) { const [a] = fit2(T[k], U[c], null), m = fromLog(S, U[c], a, null, 0); got = srgbToLab(m[0], m[1], m[2]); }
      D[k * C + c] = blend ? de76(lab[k], got) : de(lab[k], got);
      P[k * C + c] = D[k * C + c] + (saturated && hueLost(lab[k], got) ? HUE_PENALTY : 0);
    }
  }
  // Greedy choice: add the pigment that lowers the area-weighted ΔE most, up to maxInks.
  // Inks the master put in are chosen first, the greedy choice fills the rest.
  const best = Float32Array.from(skinP), chosen: number[] = [];
  cand.forEach((c, j) => {
    if (!forced.has(c.id)) return;
    chosen.push(j);
    for (let k = 0; k < K; k++) best[k] = Math.min(best[k], P[k * C + j]);
  });
  // From two inks up, saturated colours weigh up to twice as much, or they all give way to the
  // large neutral areas. A single ink that must keep a hue is picked among the coloured ones.
  const colourful = area.reduce((t, a, k) => t + (chromaOf(lab[k]) > 25 ? a : 0), 0) >= 0.05 * n;
  const fits = limit === 1 && hue && colourful ? hueCandidates(cand, lab, area) : null;
  const weight = area.map((a, k) => (limit > 1 ? a * (1 + Math.min(1, chromaOf(lab[k]) / 60)) : a));
  for (let step = chosen.length; step < limit; step++) {
    let pick = -1, gain = 0;
    for (let c = 0; c < C; c++) {
      if (chosen.includes(c) || (fits && !fits[c])) continue;
      let g = 0;
      for (let k = 0; k < K; k++) { const d = P[k * C + c]; if (d < best[k]) g += (best[k] - d) * weight[k]; }
      if (g > gain) { gain = g; pick = c; }
    }
    if (pick < 0) break;
    chosen.push(pick);
    for (let k = 0; k < K; k++) best[k] = Math.min(best[k], P[k * C + pick]);
  }
  // The greedy order keeps early picks that later ones made redundant: try swapping each.
  for (let pass = 0, moved = true; moved && pass < 3; pass++) {
    moved = false;
    for (let i = 0; i < chosen.length; i++) {
      if (forced.has(cand[chosen[i]].id)) continue;
      const base = Float32Array.from(skinP);
      chosen.forEach((c, j) => { if (j !== i) for (let k = 0; k < K; k++) if (P[k * C + c] < base[k]) base[k] = P[k * C + c]; });
      const cost = (c: number) => { let t = 0; for (let k = 0; k < K; k++) t += Math.min(base[k], P[k * C + c]) * weight[k]; return t; };
      let low = cost(chosen[i]) * (1 - 1e-6);
      for (let c = 0; c < C; c++) {
        if (chosen.includes(c) || (fits && !fits[c])) continue;
        const t = cost(c);
        if (t < low) { low = t; chosen[i] = c; moved = true; }
      }
    }
  }
  // Assignment per class: −1 = skin. With blend, the best one- or two-ink mix of the chosen set.
  const asg = new Int32Array(K).fill(-1), asg2 = new Int32Array(K).fill(-1), used = new Float64Array(chosen.length);
  const mixRgb: Array<[number, number, number]> = [], fitDE = new Float32Array(K);
  let skinArea = 0;
  const strength = (u: number[], a: number) => -a * (u[0] + u[1] + u[2]) / 3;
  for (let k = 0; k < K; k++) {
    if (!blend) {
      let a = -1, d = skin[k];
      chosen.forEach((c, j) => { if (D[k * C + c] < d) { d = D[k * C + c]; a = j; } });
      asg[k] = a;
      const de2 = a < 0 ? deltaE2000(lab[k], SKIN) : deltaE2000(lab[k], cand[chosen[a]].lab);
      fitDE[k] = de2;
      if (a < 0) skinArea += area[k]; else used[a] += area[k];
      continue;
    }
    let bj = -1, bj2 = -1, ba = 0, bb = 0, be = dot(T[k], T[k]);
    for (let x = 0; x < chosen.length; x++) {
      const u = U[chosen[x]];
      const [a, , e] = fit2(T[k], u, null);
      if (e < be) { be = e; bj = x; bj2 = -1; ba = a; bb = 0; }
      for (let y = x + 1; y < chosen.length; y++) {
        const [a2, b2, e2] = fit2(T[k], u, U[chosen[y]]);
        if (e2 < be - 1e-9) { be = e2; bj = x; bj2 = y; ba = a2; bb = b2; }
      }
    }
    // The ink that gives most of the colour comes first; traces count as absent.
    let sa = bj >= 0 ? strength(U[chosen[bj]], ba) : 0, sb = bj2 >= 0 ? strength(U[chosen[bj2]], bb) : 0;
    if (sb > sa) { [bj, bj2, ba, bb, sa, sb] = [bj2, bj, bb, ba, sb, sa]; }
    if (sb < TRACE) { bj2 = -1; bb = 0; }
    if (sa < TRACE) { bj = -1; ba = 0; }
    const m = bj < 0 ? skinRgb : fromLog(S, U[chosen[bj]], ba, bj2 < 0 ? null : U[chosen[bj2]], bb);
    mixRgb[k] = m;
    const ml = srgbToLab(m[0], m[1], m[2]), de2 = deltaE2000(lab[k], ml);
    asg[k] = bj; asg2[k] = bj2; fitDE[k] = de2;
    if (bj < 0) skinArea += area[k]; else used[bj] += area[k];
  }
  // Inks are reported by share, largest first; the per-pixel index follows that order.
  const order = chosen.map((_, j) => j).sort((x, y) => used[y] - used[x]), rank = new Int8Array(chosen.length);
  order.forEach((j, r) => (rank[j] = r));
  const index = new Int8Array(n), index2 = blend ? new Int8Array(n) : undefined;
  for (let i = 0; i < n; i++) {
    const a = asg[cls[i]]; index[i] = a < 0 ? -1 : rank[a];
    if (index2) { const b = asg2[cls[i]]; index2[i] = b < 0 ? -1 : rank[b]; }
  }
  const paint = chosen.map((c) => { const v = parseInt(cand[c].hex.slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255]; });
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const k = cls[i], a = asg[k], c = blend ? mixRgb[k] : a < 0 ? skinRgb : paint[a];
    out[j] = c[0]; out[j + 1] = c[1]; out[j + 2] = c[2]; out[j + 3] = 255;
  }
  // The mean error is measured on real pixels, not on the colour classes (binned in a photo),
  // which would flatter it. An odd stride keeps the sample off the image's columns.
  const step = Math.max(1, Math.floor(n / 60_000)) | 1;
  let sumDE = 0, samples = 0;
  for (let i = 0; i < n; i += step, samples++) {
    const j = i * 4;
    sumDE += deltaE2000(srgbToLab(rgba[j], rgba[j + 1], rgba[j + 2]), srgbToLab(out[j], out[j + 1], out[j + 2]));
  }
  let lostArea = 0;
  for (let k = 0; k < K; k++) {
    if (chromaOf(lab[k]) <= 25) continue;
    const c = blend ? mixRgb[k] : asg[k] < 0 ? skinRgb : paint[asg[k]];
    if (hueLost(lab[k], srgbToLab(c[0], c[1], c[2]))) lostArea += area[k];
  }
  // What the preview gets wrong: ΔE2000 between each real pixel and what is drawn over it. A colour
  // class can straddle the threshold, so it is not judged as a whole. A colour always lands in one
  // class, so one answer per colour is enough. The misses are listed as groups of similar colours.
  interface Group { id: number; n: number; r: number; g: number; b: number; de: number }
  // A cached answer is one number: the group (0: within the threshold) above the ΔE, which stays under 256.
  const groups = new Map<string, Group>(), list: Group[] = [], seen = new Map<number, number>(), far = new Uint8Array(n);
  const drawn = new Map<number, Lab>();
  let farCount = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = rgba[j], g = rgba[j + 1], b = rgba[j + 2], c = (r << 16) | (g << 8) | b;
    let hit = seen.get(c);
    if (hit === undefined) {
      const k = cls[i];
      let got = drawn.get(k);
      if (!got) drawn.set(k, (got = srgbToLab(out[j], out[j + 1], out[j + 2])));
      const want = srgbToLab(r, g, b), d = deltaE2000(want, got);
      // Paper (light, almost neutral: it stays skin) is not reported.
      let id = 0;
      if (d >= p.farDE && !(want[0] > 90 && chromaOf(want) < 10)) {
        const key = `${Math.round(want[0] / 20)}:${Math.round(want[1] / 30)}:${Math.round(want[2] / 30)}`;
        let group = groups.get(key);
        if (!group) { groups.set(key, (group = { id: list.length + 1, n: 0, r: 0, g: 0, b: 0, de: 0 })); list.push(group); }
        id = group.id;
      }
      seen.set(c, (hit = id * 256 + d));
    }
    if (hit < 256) continue;
    const group = list[Math.floor(hit / 256) - 1];
    far[i] = 1; farCount++;
    group.n++; group.r += r; group.g += g; group.b += b; group.de += hit % 256;
  }
  const misses: MissColor[] = list.sort((a, b) => b.n - a.n).filter((g, i) => i < 3 || g.n >= 0.005 * n).slice(0, 8).flatMap((g) => {
    const mean = [g.r, g.g, g.b].map((v) => Math.round(v / g.n)) as [number, number, number], want = srgbToLab(...mean);
    const t = blend ? logLin(...mean).map((v, k) => v - S[k]) : [];
    let c0 = -1, d0 = Infinity, nearest: Lab = SKIN;
    for (let c = 0; c < C; c++) {
      let got = cand[c].lab;
      if (blend) { const m = fromLog(S, U[c], fit2(t, U[c], null)[0], null, 0); got = srgbToLab(m[0], m[1], m[2]); }
      const d = blend ? de76(want, got) : de(want, got);
      if (d < d0) { d0 = d; c0 = c; nearest = got; }
    }
    if (c0 < 0) return [];
    // The nearest single ink, at its best dilution when blending, measured like the preview.
    return [{ hex: hex(mean), share: round3(g.n / n), nearest: `${cand[c0].name} (${cand[c0].line})`, nearestHex: cand[c0].hex, nearestDE: round1(deltaE2000(want, nearest)), usedDE: round1(g.de / g.n) }];
  });
  // Per ink: how much of the design is this ink alone, and which mixes it is part of.
  const pure = chosen.map(() => 0), pairs = new Map<number, number[]>(), m = chosen.length;
  for (let k = 0; k < K; k++) {
    if (asg[k] < 0) continue;
    const a = rank[asg[k]], b = asg2[k] < 0 ? -1 : rank[asg2[k]];
    if (b < 0) { pure[a] += area[k]; continue; }
    const key = Math.min(a, b) * m + Math.max(a, b), list = pairs.get(key);
    if (list) list.push(k); else pairs.set(key, [k]);
  }
  const mixes: InkMixArea[][] = chosen.map(() => []);
  const shown = (k: number) => (blend ? mixRgb[k] : paint[asg[k]]);
  /** Light, middle and dark of what these classes really give, by area. */
  const shadesOf = (list: number[]) => {
    const total = list.reduce((s, k) => s + area[k], 0);
    list.sort((x, y) => lab[y][0] - lab[x][0]);
    return [...new Set([0.15, 0.5, 0.85].map((q) => {
      let left = q * total, i = 0;
      while (i < list.length - 1 && left > area[list[i]]) left -= area[list[i++]];
      return hex(shown(list[i]));
    }))];
  };
  const alone: number[][] = chosen.map(() => []);
  for (let k = 0; k < K; k++) if (asg[k] >= 0 && asg2[k] < 0) alone[rank[asg[k]]].push(k);
  for (const [key, list] of pairs) {
    const total = list.reduce((s, k) => s + area[k], 0), shades = shadesOf(list);
    const x = Math.floor(key / m), y = key % m;
    mixes[x].push({ with: y, share: total / n, shades });
    mixes[y].push({ with: x, share: total / n, shades });
  }
  const inks = order.map((j, r) => {
    const c = cand[chosen[j]], own = mixes[r].sort((a, b) => b.share - a.share);
    const inMix = own.reduce((s, x) => s + x.share, 0);
    return { id: c.id, name: c.name, line: c.line, hex: c.hex, conf: c.conf, share: round3(used[j] / n), pure: pure[r] / n, mixed: inMix, pureShades: alone[r].length ? shadesOf(alone[r]) : [], mixes: own };
  });
  return { rgba: out, index, ...(index2 ? { index2 } : {}), inks, skinShare: round3(skinArea / n), misses, farShare: farCount / n, far, lostColor: lostArea / n, meanDE: round1(sumDE / samples), ms: Math.round(performance.now() - t0) };
}

export interface GreyResult {
  rgba: Uint8ClampedArray;
  /** Per pixel: tone index (−1 = skin). */
  index: Int8Array;
  /** Share of the design per tone, light to dark; skin is the rest. */
  shares: number[];
  skinShare: number;
  ms: number;
}

/** Black & Grey: every patch goes to the tone of nearest L*; lighter than the lightest tone's midpoint to 100 stays skin. */
export function greyTones(rgba: ArrayLike<number>, w: number, h: number, tonesL: number[], shift = 0, blend = false): GreyResult {
  const t0 = performance.now(), n = w * h, { cls, area, lab } = classes(rgba, n, shift);
  const tones = [...tonesL].map((v) => Math.min(100, Math.max(0, v)));
  const skinFrom = (100 + Math.max(...tones)) / 2;
  const grey = tones.map((L) => labToSrgb(L, 0, 0)[0]);
  const asg = lab.map(([L]) => {
    if (L >= skinFrom) return -1;
    let a = 0;
    tones.forEach((t, j) => { if (Math.abs(L - t) < Math.abs(L - tones[a])) a = j; });
    return a;
  });
  const shares = tones.map(() => 0);
  let skinArea = 0;
  asg.forEach((a, k) => { if (a < 0) skinArea += area[k]; else shares[a] += area[k]; });
  // Blend: each colour keeps its own lightness, within the darkest tone and skin.
  const darkest = Math.min(...tones), own = blend ? lab.map(([L]) => labToSrgb(Math.max(darkest, L), 0, 0)[0]) : null;
  const out = new Uint8ClampedArray(n * 4), index = new Int8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const a = asg[cls[i]], g = a < 0 ? 255 : own ? own[cls[i]] : grey[a];
    out[j] = out[j + 1] = out[j + 2] = g; out[j + 3] = 255;
    index[i] = a;
  }
  return { rgba: out, index, shares: shares.map((s) => round3(s / n)), skinShare: round3(skinArea / n), ms: Math.round(performance.now() - t0) };
}

/**
 * One pigment or tone on the image: its pixels keep their colour, the rest fades to a pale
 * grey of its own lightness. focus −2 shows the untouched skin, −3 the pixels set in `far`. With blend (index2) a pigment
 * keeps only the pixels where it is alone, or with `mix` every pixel it is part of. A pigment
 * that is never alone leaves nothing coloured, so no foreign colour is shown as its own.
 */
export function focusOn(rgba: Uint8ClampedArray, index: Int8Array, focus: number, index2?: Int8Array, mix = false, far?: Uint8Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length), want = focus === -2 ? -1 : focus, blended = !!index2 && want >= 0;
  for (let i = 0, j = 0; i < index.length; i++, j += 4) {
    const own = focus === -3 ? !!far?.[i] : blended ? (mix ? index[i] === want || index2[i] === want : index[i] === want && index2[i] < 0) : index[i] === want;
    if (own) { out[j] = rgba[j]; out[j + 1] = rgba[j + 1]; out[j + 2] = rgba[j + 2]; }
    else { const y = (rgba[j] * 0.3 + rgba[j + 1] * 0.59 + rgba[j + 2] * 0.11) * 0.25 + 190; out[j] = out[j + 1] = out[j + 2] = y; }
    out[j + 3] = 255;
  }
  return out;
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const round3 = (v: number) => Math.round(v * 1000) / 1000;

// ---------------------------------------------------------------------------------------------
// Mixing recipes for the pipette: 1–3 inks of the brand mixed in a cap, no mixing solution, with
// the same Kubelka–Munk model as art paints (mixing.ts). White ink is an ordinary ink here. The
// result is the colour of the mixed ink as on its swatch; healed colour in skin is not predicted.

export interface InkMix extends Recipes {
  /** Share of white ink in each precise / simple recipe, for the warning. */
  white: { precise: number[]; simple: number[] };
}

/** Recipes for a colour from the given inks (ids; very-low-confidence colours are left out except black and white). */
export function inkMixRecipes(lab: Lab, ids: string[]): InkMix {
  const pool = ids.map(inkById).filter((i): i is Ink => !!i && usable(i));
  const r = findRecipes(pool.map((i) => ({ id: i.id, lab: i.lab })), lab, { preselect: 14 });
  const isWhite = (id: string) => inkById(id)?.family === 'white';
  const share = (list: Recipes['precise']) => list.map((x) => x.parts.filter((p) => isWhite(p.id)).reduce((s, p) => s + p.frac, 0));
  return { ...r, white: { precise: share(r.precise), simple: share(r.simple) } };
}

/** Usable inks of a brand ('' = all) for mixing, minus the ones the studio does not have. */
export const brandInkIds = (brand: string, excluded: string[] = []) =>
  INKS.filter((i) => usable(i) && (!brand || i.brand === brand) && !excluded.includes(i.id)).map((i) => i.id);
