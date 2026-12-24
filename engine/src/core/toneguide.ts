// Tone guide: pure functions, no DOM. Points for labels and leader lines of the tone map.
// Coordinates: u, v are fractions of the frame (x across the width, y down the height);
// r is the depth of the region as a fraction of the frame width (see toneAnchors).
// Ported from the prototype src/guide.js (regionDepth, toneAnchors, labelZooms, leaders).

/** A labelled point of one tone level. */
export interface TonePoint {
  u: number;
  v: number;
  /** Tone level index, 0 … k-1. */
  l: number;
  /** Depth of the region at this point, as a fraction of the frame width. */
  r: number;
  main?: boolean;
  /** A point with a pin gets its place before the others (see labelZooms). */
  pin?: number | null;
}

export interface ToneAnchor {
  u: number;
  v: number;
  l: number;
  r: number;
  main: boolean;
}

/**
 * Exact squared-Euclidean distance transform of the tone boundaries (Felzenszwalb, by rows and then
 * by columns). For each cell: distance in cells from its centre to the nearest boundary, where a
 * boundary lies halfway between two 4-neighbours of different level and on the frame edge.
 * Returns the distance (not squared), as Float32Array of w * h.
 */
export function regionDepth(levels: ArrayLike<number>, w: number, h: number): Float32Array {
  const D = new Float32Array(w * h);
  const INF = 1e9;
  const n = Math.max(w, h) + 2;
  // By rows: steps to the level change inside the row. Neighbours of different levels are separated by a boundary.
  for (let y = 0; y < h; y++) {
    for (let x = 0, a = 0; x <= w; x++) {
      if (x === w || levels[y * w + x] !== levels[y * w + a]) {
        for (let i = a; i < x; i++) D[y * w + i] = Math.min(i - a, x - 1 - i) + 0.5;
        a = x;
      }
    }
  }
  // By columns: inside a run of one level the minimum of (dy² + d²); the ends of the run are boundaries too.
  const f = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const out = new Float32Array(w * h);
  for (let x = 0; x < w; x++) {
    for (let y = 0, a = 0; y <= h; y++) {
      if (y === h || levels[y * w + x] !== levels[a * w + x]) {
        const m = y - a;
        f[0] = 0;
        f[m + 1] = 0;
        for (let i = 0; i < m; i++) f[i + 1] = D[(a + i) * w + x] ** 2;
        const q = (i: number): number => (i === 0 ? 0.5 : i === m + 1 ? m + 0.5 : i);
        let k = 0;
        v[0] = 0;
        z[0] = -INF;
        z[1] = INF;
        for (let i = 1; i <= m + 1; i++) {
          let s = 0;
          for (;;) {
            const j = v[k];
            s = (f[i] + q(i) ** 2 - f[j] - q(j) ** 2) / (2 * (q(i) - q(j)));
            if (s <= z[k] && k > 0) k--;
            else break;
          }
          v[++k] = i;
          z[k] = s;
          z[k + 1] = INF;
        }
        for (let i = 1, j = 0; i <= m; i++) {
          while (z[j + 1] < i) j++;
          out[(a + i - 1) * w + x] = Math.sqrt((i - q(v[j])) ** 2 + f[v[j]]);
        }
        a = y;
      }
    }
  }
  return out;
}

/**
 * Points for labels: the deepest place of each region, then repeats inside large regions, most important first.
 * A level that is not present in the frame gets no point; a thin level with no deep place still gets one.
 * `k` is the number of levels; `max` caps the count.
 */
export function toneAnchors(levels: ArrayLike<number>, w: number, h: number, k: number, max = 160): ToneAnchor[] {
  const d = regionDepth(levels, w, h);
  const minR = Math.max(w, h) / 130;
  const spread = Math.max(w, h) * 0.2;
  const order: number[] = [];
  for (let i = 0; i < d.length; i++) if (d[i] >= minR) order.push(i);
  order.sort((a, b) => d[b] - d[a] || a - b);
  const got: { x: number; y: number; l: number; r: number; main: boolean }[] = [];
  const cnt = new Array<number>(k).fill(0);
  for (const i of order) {
    if (got.length >= max) break;
    const x = i % w;
    const y = (i / w) | 0;
    const l = levels[i];
    const r = d[i];
    let ok = true;
    for (const g of got) {
      if (g.l === l) {
        const q = Math.hypot(g.x - x, g.y - y);
        if (q < Math.max(g.r * 1.6, Math.min(spread, g.r * 3))) {
          ok = false;
          break;
        }
      }
    }
    if (ok) {
      const main = cnt[l] === 0;
      cnt[l]++;
      got.push({ x, y, l, r, main });
    }
  }
  // A thin tone with no deep place still gets one: its own deepest place.
  for (let l = 0; l < k; l++) {
    if (cnt[l]) continue;
    let b = -1;
    for (let i = 0; i < d.length; i++) if (levels[i] === l && (b < 0 || d[i] > d[b])) b = i;
    if (b >= 0 && d[b] >= 1) got.push({ x: b % w, y: (b / w) | 0, l, r: d[b], main: true });
  }
  got.sort((a, b) => Number(b.main) - Number(a.main) || b.r - a.r);
  return got.map((g) => ({ u: (g.x + 0.5) / w, v: (g.y + 0.5) / h, l: g.l, r: g.r / w, main: g.main }));
}

/**
 * Frame width in px from which each label is visible. `size(l)` → [width, height] of the label in px,
 * `aspect` = frame height / frame width. Position in px at scale s: (u·s, v·s·aspect).
 * Points with a pin get their place first, the rest in order of rarity of their level, then by depth.
 * A label waits until it is apart from every label that was placed before it, so raising the scale only adds labels.
 * Returns one scale per point; Infinity where the point never gets a place.
 */
export function labelZooms(
  points: readonly TonePoint[],
  aspect: number,
  size: (level: number) => [number, number],
): number[] {
  const z: number[] = new Array<number>(points.length).fill(Infinity);
  const done: TonePoint[] = [];
  const by = new Map<number, number[]>();
  const need = (p: TonePoint, main: boolean): number => {
    const [w, h] = size(p.l);
    let s = ((Math.hypot(w, h) / 2) / p.r) * (main ? 0.3 : 1);
    for (const q of done) {
      const [a, b] = size(q.l);
      const dx = Math.abs(p.u - q.u);
      const dy = Math.abs(p.v - q.v) * aspect;
      s = Math.max(s, Math.min((w + a) / 2 / (dx || 1e-9), (h + b) / 2 / (dy || 1e-9)));
    }
    return s;
  };
  const take = (i: number, s: number): void => {
    z[i] = s;
    done.push(points[i]);
  };
  points.forEach((p, i) => {
    if (p.pin != null) take(i, need(p, true));
    else {
      let g = by.get(p.l);
      if (!g) by.set(p.l, (g = []));
      g.push(i);
    }
  });
  const groups = [...by.values()].sort((a, b) => a.length - b.length || a[0] - b[0]);
  for (const ids of groups) {
    let bi = -1;
    let bs = Infinity;
    for (const i of ids.slice(0, 16)) {
      const s = need(points[i], true);
      if (s < bs * 0.8) {
        bs = s;
        bi = i;
      }
    }
    if (bi >= 0) take(bi, bs);
  }
  points.forEach((p, i) => {
    if (z[i] === Infinity) take(i, need(p, false));
  });
  return z;
}

type Pt = [number, number];

/** True when the segments a–b and c–d cross in their interiors. */
const cross = (a: Pt, b: Pt, c: Pt, d: Pt): boolean => {
  const o = (p: Pt, q: Pt, r: Pt): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
};

/**
 * One leader point per level: fewer crossings first, then a shorter line and a deeper place.
 * `from[l]` = where the legend entry of level l sits, in px; W, H = frame size in px.
 * Returns one point per level (undefined where the level has no point). Deterministic: fixed starts.
 */
export function leaders(
  points: readonly TonePoint[],
  from: readonly Pt[],
  W: number,
  H: number,
): (TonePoint | undefined)[] {
  const xy = (p: TonePoint): Pt => [p.u * W, p.v * H];
  const cand: TonePoint[][] = from.map((_, l) =>
    points
      .filter((p) => p.l === l)
      .sort((a, b) => b.r - a.r)
      .slice(0, 12),
  );
  const cur: (TonePoint | undefined)[] = cand.map((c) => c[0]);
  const cost = (l: number, p: TonePoint): number => {
    let n = 0;
    const a = from[l];
    const b = xy(p);
    cur.forEach((q, m) => {
      if (m !== l && q && from[m]) {
        const c = from[m];
        const e = xy(q);
        if (cross(a, b, c, e)) n += 10;
        if (Math.hypot(b[0] - e[0], b[1] - e[1]) < 30) n += 8;
      }
    });
    return n + Math.hypot(a[0] - b[0], a[1] - b[1]) / H - p.r * 6;
  };
  let best: (TonePoint | undefined)[] | null = null;
  let bs = Infinity;
  for (let st = 0; st < 16; st++) {
    // Sixteen fixed starts: the result is the same on every call.
    cand.forEach((c, l) => {
      cur[l] = c[st ? (st * 7 + l * 5) % c.length : 0];
    });
    for (let it = 0; it < 6; it++) {
      cand.forEach((c, l) => {
        if (c.length > 1) cur[l] = c.reduce((a, b) => (cost(l, b) < cost(l, a) - 1e-9 ? b : a));
      });
    }
    const s = cur.reduce((acc: number, p, l) => acc + (p ? cost(l, p) : 0), 0);
    if (s < bs) {
      bs = s;
      best = cur.slice();
    }
  }
  return best ?? cur;
}
