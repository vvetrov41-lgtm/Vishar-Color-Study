// Paint mixing recipes for opaque art paints (oil, acrylic, gouache): which 1–3 paints of the
// artist's palette, in what proportions, give a target colour.
//
// Model (our own, from public methods):
// 1. Each paint colour (L*a*b* of its catalogue swatch) becomes a smooth reflectance curve
//    380–730 nm: R(λ) = sigmoid(c0·x² + c1·x + c2), the three coefficients fitted so the curve
//    has exactly the swatch colour under D65 (the sigmoid-polynomial form of Jakob & Hanika 2019).
// 2. Mixing is single-constant Kubelka–Munk: K/S(λ) = (1 − R)² / 2R of each paint, averaged with
//    the mass fractions, then back to reflectance and to L*a*b*.
// So blue + yellow gives green rather than grey, and a drop of a strong dark paint moves a white a
// lot. Limits: one scattering constant for all paints (no tinting strength per paint), swatch
// colours from retailer photos, no surface (Saunderson) correction. Accuracy on real paint must be
// checked by mixing and photographing (see the PR checklist).

import { labToSrgb } from './color';
import { deltaE2000, type Lab } from './colorinfo';
import { NW, WX, WY, WZ } from './cmf';

const XN = 0.95047, ZN = 1.08883, EPS = 216 / 24389, KAPPA = 24389 / 27;
const RMIN = 0.0005, RMAX = 0.9995;

const fl = (t: number) => (t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116);
function xyzToLab(x: number, y: number, z: number): Lab {
  const fx = fl(x / XN), fy = fl(y), fz = fl(z / ZN);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function reflectanceToLab(r: ArrayLike<number>): Lab {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < NW; i++) { x += WX[i] * r[i]; y += WY[i] * r[i]; z += WZ[i] * r[i]; }
  return xyzToLab(x, y, z);
}

// Normalised wavelength in [-1, 1] for the polynomial.
const XS = Float64Array.from({ length: NW }, (_, i) => (i - (NW - 1) / 2) / ((NW - 1) / 2));
const sig = (z: number) => 0.5 + z / (2 * Math.sqrt(1 + z * z));

function curve(c: ArrayLike<number>, out: Float64Array = new Float64Array(NW)): Float64Array {
  for (let i = 0; i < NW; i++) {
    const v = sig((c[0] * XS[i] + c[1]) * XS[i] + c[2]);
    out[i] = v < RMIN ? RMIN : v > RMAX ? RMAX : v;
  }
  return out;
}

function labOfCoeffs(c: ArrayLike<number>, buf: Float64Array): Lab { return reflectanceToLab(curve(c, buf)); }

/**
 * A smooth reflectance curve with the given colour (Levenberg–Marquardt on the three sigmoid
 * coefficients, several starts). Colours no smooth reflectance can reach (beyond the
 * optimal-colour solid) get the nearest reachable one.
 */
export function reflectanceFromLab(target: Lab): Float64Array {
  const buf = new Float64Array(NW);
  const err = (c: number[]) => {
    const l = labOfCoeffs(c, buf);
    return [l[0] - target[0], l[1] - target[1], l[2] - target[2]];
  };
  const norm = (e: number[]) => e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
  const y = Math.max(0.002, Math.min(0.998, ((target[0] + 16) / 116) ** 3));
  const z0 = (2 * y - 1) / Math.sqrt(1 - (2 * y - 1) ** 2);
  const starts = [[0, 0, z0], [0, 3, z0], [0, -3, z0], [-6, 0, z0], [6, 0, z0], [-20, 0, z0 + 2]];
  let best: number[] = starts[0], bestE = Infinity;
  for (const s of starts) {
    let c = s.slice(), e = err(c), E = norm(e), lambda = 1e-2;
    for (let it = 0; it < 80 && E > 1e-6; it++) {
      // Numerical Jacobian 3×3.
      const J: number[][] = [[], [], []];
      for (let k = 0; k < 3; k++) {
        const h = 1e-4 * Math.max(1, Math.abs(c[k]));
        const cp = c.slice(); cp[k] += h;
        const ep = err(cp);
        for (let r = 0; r < 3; r++) J[r][k] = (ep[r] - e[r]) / h;
      }
      // (JᵀJ + λ diag) δ = −Jᵀe
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], g = [0, 0, 0];
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) for (let r = 0; r < 3; r++) A[i][j] += J[r][i] * J[r][j];
        for (let r = 0; r < 3; r++) g[i] -= J[r][i] * e[r];
      }
      let improved = false;
      for (let tries = 0; tries < 8; tries++) {
        const M = A.map((row, i) => row.map((v, j) => (i === j ? v * (1 + lambda) + 1e-9 : v)));
        const d = solve3(M, g);
        if (!d) { lambda *= 10; continue; }
        const cn = [c[0] + d[0], c[1] + d[1], c[2] + d[2]];
        const en = err(cn), En = norm(en);
        if (En < E) { c = cn; e = en; E = En; lambda = Math.max(1e-7, lambda / 3); improved = true; break; }
        lambda *= 10;
      }
      if (!improved) break;
    }
    if (E < bestE) { bestE = E; best = c; }
    if (bestE < 1e-4) break;
  }
  return curve(best);
}

function solve3(A: number[][], b: number[]): number[] | null {
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
    - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(A);
  if (!isFinite(D) || Math.abs(D) < 1e-300) return null;
  return [0, 1, 2].map((k) => det(A.map((row, i) => row.map((v, j) => (j === k ? b[i] : v)))) / D);
}

export const ksOf = (r: ArrayLike<number>) => Float64Array.from({ length: NW }, (_, i) => (1 - r[i]) ** 2 / (2 * r[i]));

/** Reflectance of a mix: K/S averaged with the fractions (they need not sum to 1, they are normalised). */
export function mixReflectance(ks: Float64Array[], frac: ArrayLike<number>, out: Float64Array = new Float64Array(NW)): Float64Array {
  let sum = 0;
  for (let j = 0; j < ks.length; j++) sum += frac[j];
  for (let i = 0; i < NW; i++) {
    let k = 0;
    for (let j = 0; j < ks.length; j++) k += frac[j] * ks[j][i];
    k /= sum;
    out[i] = 1 + k - Math.sqrt(k * k + 2 * k);
  }
  return out;
}

export function mixLab(ks: Float64Array[], frac: ArrayLike<number>): Lab {
  return reflectanceToLab(mixReflectance(ks, frac));
}

// ---------------------------------------------------------------------------------------------
// Recipes

export interface MixPaint { id: string; lab: Lab }

export interface RecipePart { id: string; /** Share of the mix, 0..1. */ frac: number; /** Whole parts, simple recipes only. */ parts?: number }
export interface Recipe { parts: RecipePart[]; lab: Lab; hex: string; dE: number }
export interface Recipes {
  /** Best match, 1% steps, up to three paints; up to three variants with different paint sets. */
  precise: Recipe[];
  /** Whole parts easy to count with a palette knife: up to 6 each, or one base paint up to 20 with 1–3 parts of the others; fewer paints preferred. */
  simple: Recipe[];
  /** Paints considered (the whole palette, or a preselection of a large set). */
  considered: number;
  ms: number;
}

const ksCache = new Map<string, Float64Array>();
function ksFor(p: MixPaint) {
  const key = `${p.id}|${p.lab.map((v) => v.toFixed(2)).join(',')}`;
  let k = ksCache.get(key);
  if (!k) { k = ksOf(reflectanceFromLab(p.lab)); ksCache.set(key, k); }
  return k;
}

const hexOf = (lab: Lab) => '#' + labToSrgb(...lab).map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
const hueOf = (l: Lab) => (Math.atan2(l[2], l[1]) * 180 / Math.PI + 360) % 360;
const chromaOf = (l: Lab) => Math.hypot(l[1], l[2]);

/**
 * Up to `max` paints of a large set worth trying for a target: the nearest by colour, the
 * lightest and darkest neutrals, and the most chromatic paints on either side of the target hue.
 */
export function preselect(paints: MixPaint[], target: Lab, max = 16): MixPaint[] {
  if (paints.length <= max) return paints;
  const out = new Map<string, MixPaint>();
  const add = (p?: MixPaint) => { if (p && out.size < max) out.set(p.id, p); };
  const by = (f: (p: MixPaint) => number) => paints.slice().sort((a, b) => f(a) - f(b));
  add(by((p) => -p.lab[0] + chromaOf(p.lab))[0]); // white
  add(by((p) => p.lab[0] + chromaOf(p.lab) * 0.5)[0]); // black / darkest neutral
  const near = by((p) => deltaE2000(p.lab, target));
  near.slice(0, 5).forEach(add);
  const th = hueOf(target);
  for (const side of [1, -1]) {
    const cands = paints.filter((p) => chromaOf(p.lab) > 15).map((p) => {
      let d = (hueOf(p.lab) - th + 540) % 360 - 180; // signed
      return { p, d: d * side };
    }).filter((x) => x.d > 0 && x.d < 120).sort((a, b) => (a.d - b.d) - 0.05 * (chromaOf(b.p.lab) - chromaOf(a.p.lab)));
    cands.slice(0, 3).forEach((x) => add(x.p));
  }
  near.forEach(add);
  return [...out.values()];
}

// Fractions tried on the coarse grid: fine near 0 and 1, where a drop of a strong paint matters.
const STEPS = [0.01, 0.02, 0.03, 0.05, 0.07, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.93, 0.95, 0.97, 0.98, 0.99];
const TRI_STEPS = [0.01, 0.03, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.97];

const d76 = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

interface Cand { idx: number[]; frac: number[]; d: number }

/** Recipes for a target colour from a palette (typically 3–20 paints; larger sets are preselected). */
export interface RecipeOptions {
  variants?: number;
  maxPaints?: 2 | 3;
  /** Paints considered from a large palette (default 16). */
  preselect?: number;
  /**
   * A thinner that may join any recipe without counting as a paint: for tattoo ink, the skin
   * the diluted ink sits in (mixing solution lets more of it through). Its id appears in parts.
   */
  diluent?: MixPaint;
}

export function findRecipes(palette: MixPaint[], target: Lab, opt: RecipeOptions = {}): Recipes {
  const t0 = performance.now();
  const variants = opt.variants ?? 3, maxPaints = opt.maxPaints ?? 3;
  const paints = preselect(palette.filter((p) => p.id !== opt.diluent?.id), target, opt.preselect ?? 16);
  const n = paints.length;
  if (opt.diluent) paints.push(opt.diluent);
  const ks = paints.map(ksFor);
  const dil = opt.diluent ? n : -1;
  // Dilutions tried on the grid (share of thinner in the whole mix); refined afterwards.
  const DIL = opt.diluent ? [0, 0.4, 0.7, 0.9] : [0];
  const buf = new Float64Array(NW);
  const labAt = (idx: number[], frac: number[]) => reflectanceToLab(mixReflectance(idx.map((i) => ks[i]), frac, buf));

  // Coarse search, ΔE76 on the grid; keep the best candidate per paint set.
  const bestBySet = new Map<string, Cand>();
  const keep = (idx0: number[], frac0: number[]) => {
    for (const w of DIL) {
      const idx = w ? [...idx0, dil] : idx0, frac = w ? [...frac0.map((f) => f * (1 - w)), w] : frac0;
      const d = d76(labAt(idx, frac), target);
      const key = idx0.join(',');
      const cur = bestBySet.get(key);
      if (!cur || d < cur.d) bestBySet.set(key, { idx, frac, d });
    }
  };
  for (let i = 0; i < n; i++) keep([i], [1]);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (const s of STEPS) keep([i, j], [s, 1 - s]);
  if (maxPaints === 3) {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
      for (const a of TRI_STEPS) for (const b of TRI_STEPS) {
        const c = 1 - a - b;
        if (c >= 0.01 - 1e-9) keep([i, j, k], [a, b, c]);
      }
    }
  }

  // Precise: refine the best sets with 1% coordinate moves, then rank by ΔE2000.
  const cands = [...bestBySet.values()].sort((a, b) => a.d - b.d).slice(0, 40);
  const precise: Recipe[] = cands.map((c) => refine(c)).map((c) => toRecipe(c.idx, c.frac))
    .sort((a, b) => a.dE - b.dE);
  // Drop recipes that only add a third paint for a tiny gain over a two-paint subset of them.
  const pruned: Recipe[] = [];
  for (const r of precise) {
    const ids = r.parts.map((p) => p.id);
    const better = pruned.some((q) => q.parts.every((p) => ids.includes(p.id)) && q.dE <= r.dE + 0.3);
    if (!better) pruned.push(r);
    if (pruned.length >= variants) break;
  }

  // Simple: easy whole parts, each extra paint costs 0.7 ΔE in the ranking.
  const simpleAll: Array<Recipe & { score: number }> = [];
  for (const c of cands.slice(0, 25)) {
    let best: (Recipe & { score: number }) | null = null;
    // With a thinner the simple search also tries the recipe without it.
    const sets = [c.idx, ...(c.idx.includes(dil) && c.idx.length > 2 ? [c.idx.filter((i) => i !== dil)] : [])];
    for (const idx of sets) for (const parts of partSets(idx.length)) {
      const r = toRecipe(idx, parts.map((p) => p), parts);
      const score = r.dE + 0.7 * (idx.filter((i) => i !== dil).length - 1);
      if (!best || score < best.score) best = { ...r, score };
    }
    if (best) simpleAll.push(best);
  }
  simpleAll.sort((a, b) => a.score - b.score);
  const simple: Recipe[] = [];
  for (const r of simpleAll) {
    const ids = r.parts.map((p) => p.id).sort().join(',');
    if (simple.some((q) => q.parts.map((p) => p.id).sort().join(',') === ids)) continue;
    simple.push({ parts: r.parts, lab: r.lab, hex: r.hex, dE: r.dE });
    if (simple.length >= variants) break;
  }

  return { precise: pruned, simple, considered: n, ms: Math.round(performance.now() - t0) };

  function refine(c: Cand): Cand {
    let frac = c.frac.slice(), d = deltaE2000(labAt(c.idx, frac), target);
    if (frac.length === 1) return { ...c, d };
    for (const step of [0.02, 0.01, 0.005]) {
      let moved = true;
      for (let guard = 0; moved && guard < 200; guard++) {
        moved = false;
        for (let a = 0; a < frac.length; a++) for (let b = 0; b < frac.length; b++) {
          if (a === b || frac[b] - step < 0.005) continue;
          const f2 = frac.slice(); f2[a] += step; f2[b] -= step;
          const d2 = deltaE2000(labAt(c.idx, f2), target);
          if (d2 < d - 1e-6) { frac = f2; d = d2; moved = true; }
        }
      }
    }
    // Round to whole percent, keeping the sum at 100.
    const pct = frac.map((f) => Math.max(1, Math.round(f * 100)));
    const diff = 100 - pct.reduce((s, v) => s + v, 0);
    pct[pct.indexOf(Math.max(...pct))] += diff;
    frac = pct.map((v) => v / 100);
    return { idx: c.idx, frac, d: deltaE2000(labAt(c.idx, frac), target) };
  }

  function toRecipe(idx: number[], frac: number[], parts?: number[]): Recipe {
    const sum = frac.reduce((s, v) => s + v, 0);
    const lab = labAt(idx, frac);
    const order = idx.map((_, k) => k).sort((a, b) => frac[b] - frac[a]);
    return {
      parts: order.map((k) => ({ id: paints[idx[k]].id, frac: frac[k] / sum, ...(parts ? { parts: parts[k] } : {}) })),
      lab, hex: hexOf(lab), dE: Math.round(deltaE2000(lab, target) * 10) / 10,
    };
  }
}

const EASY = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20];
const PART_SETS: Record<number, number[][]> = { 1: [[1]], 2: [], 3: [], 4: [] };
// Either every part ≤ 6, or one base paint (any of EASY) with 1–3 parts of the others.
const easy = (ps: number[]) => ps.every((v) => v <= 6) || ps.filter((v) => v > 3).length <= 1;
for (const a of EASY) for (const b of EASY) if (gcd(a, b) === 1 && easy([a, b])) PART_SETS[2].push([a, b]);
for (const a of EASY) for (const b of EASY) for (const c of EASY) if (gcd(gcd(a, b), c) === 1 && easy([a, b, c])) PART_SETS[3].push([a, b, c]);
// Three paints and a thinner: smaller counts only, to keep the search short.
const EASY4 = [1, 2, 3, 4, 6, 8];
for (const a of EASY4) for (const b of EASY4) for (const c of EASY4) for (const d of EASY4) {
  if (gcd(gcd(a, b), gcd(c, d)) === 1) PART_SETS[4].push([a, b, c, d]);
}
function partSets(n: number) { return PART_SETS[n]; }
function gcd(a: number, b: number): number { return b ? gcd(b, a % b) : a; }

/** Paint types whose swatches mix as opaque body colour (the model above). */
export const MIXABLE_TYPES = ['oil', 'acrylic', 'water-mixable-oil', 'gouache', 'acrylic-gouache'];

/** A word for how far a recipe is from the target. */
export function matchLevel(dE: number): 'same' | 'close' | 'near' | 'far' {
  return dE <= 1 ? 'same' : dE <= 2.5 ? 'close' : dE <= 5 ? 'near' : 'far';
}
