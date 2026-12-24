import { describe, expect, it } from 'vitest';
import { labelZooms, leaders, regionDepth, toneAnchors, type TonePoint } from '../src/core/toneguide';

/** Seeded PRNG (mulberry32): the same numbers on every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Brute force: distance from each cell centre to the nearest boundary midpoint (between differing neighbours) or frame edge. */
function bruteDepth(lev: ArrayLike<number>, w: number, h: number): Float32Array {
  const sites: [number, number][] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x === 0) sites.push([-0.5, y]);
      if (x === w - 1) sites.push([w - 0.5, y]);
      if (y === 0) sites.push([x, -0.5]);
      if (y === h - 1) sites.push([x, h - 0.5]);
      if (x + 1 < w && lev[i] !== lev[i + 1]) sites.push([x + 0.5, y]);
      if (y + 1 < h && lev[i] !== lev[i + w]) sites.push([x, y + 0.5]);
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let best = Infinity;
      for (const [sx, sy] of sites) best = Math.min(best, (sx - x) ** 2 + (sy - y) ** 2);
      out[y * w + x] = Math.sqrt(best);
    }
  }
  return out;
}

const sizeOf = (l: number): [number, number] => [40 + 10 * (l % 3), 14 + 4 * (l % 2)];

describe('toneguide', () => {
  it('regionDepth matches brute force within half a cell on 60 random grids', () => {
    const rand = rng(1);
    for (let g = 0; g < 60; g++) {
      const w = 1 + Math.floor(rand() * 12);
      const h = 1 + Math.floor(rand() * 12);
      const k = 2 + Math.floor(rand() * 4);
      const lev = Array.from({ length: w * h }, () => Math.floor(rand() * k));
      const fast = regionDepth(lev, w, h);
      const slow = bruteDepth(lev, w, h);
      for (let i = 0; i < w * h; i++) expect(Math.abs(fast[i] - slow[i])).toBeLessThanOrEqual(0.5);
    }
  });

  it('every anchor lies in its own level', () => {
    const rand = rng(2);
    for (let g = 0; g < 40; g++) {
      const w = 4 + Math.floor(rand() * 40);
      const h = 4 + Math.floor(rand() * 40);
      const k = 2 + Math.floor(rand() * 6);
      const lev = Array.from({ length: w * h }, () => Math.floor(rand() * k));
      for (const a of toneAnchors(lev, w, h, k)) {
        const x = Math.round(a.u * w - 0.5);
        const y = Math.round(a.v * h - 0.5);
        expect(x >= 0 && x < w && y >= 0 && y < h).toBe(true);
        expect(lev[y * w + x]).toBe(a.l);
      }
    }
  });

  it('10,000 random point sets: visible labels never overlap, and raising the scale only adds labels', () => {
    const rand = rng(3);
    const scales = [380, 760, 1520, 3040];
    for (let set = 0; set < 10000; set++) {
      const n = 1 + Math.floor(rand() * 25);
      const aspect = 0.5 + rand() * 1.5;
      const pts: TonePoint[] = Array.from({ length: n }, () => ({
        u: rand(),
        v: rand(),
        l: Math.floor(rand() * 5),
        r: 0.005 + rand() * 0.2,
        pin: rand() < 0.1 ? 1 : null,
      }));
      const z = labelZooms(pts, aspect, sizeOf);
      let prev: Set<number> | null = null;
      for (const S of scales) {
        const visible: number[] = [];
        for (let i = 0; i < n; i++) if (z[i] <= S) visible.push(i);
        for (let a = 0; a < visible.length; a++) {
          for (let b = a + 1; b < visible.length; b++) {
            const p = pts[visible[a]];
            const q = pts[visible[b]];
            const [w1, h1] = sizeOf(p.l);
            const [w2, h2] = sizeOf(q.l);
            const dx = Math.abs(p.u - q.u) * S;
            const dy = Math.abs(p.v - q.v) * S * aspect;
            const overlap = dx < (w1 + w2) / 2 - 1e-6 && dy < (h1 + h2) / 2 - 1e-6;
            if (overlap) throw new Error(`overlap in set ${set} at scale ${S}: ${visible[a]} and ${visible[b]}`);
          }
        }
        const now = new Set(visible);
        if (prev) for (const i of prev) expect(now.has(i)).toBe(true);
        prev = now;
      }
    }
  }, 50000);

  it('a pinned point gets its place before the others, regardless of them', () => {
    const pin: TonePoint = { u: 0.5, v: 0.5, l: 1, r: 0.1, pin: 1 };
    const others: TonePoint[] = [
      { u: 0.5, v: 0.5, l: 0, r: 0.2 },
      { u: 0.52, v: 0.5, l: 2, r: 0.05 },
    ];
    const alone = labelZooms([pin], 1, sizeOf)[0];
    const withOthers = labelZooms([...others, pin], 1, sizeOf)[2];
    expect(withOthers).toBe(alone);
  });

  it('empty level, one-colour frame, k=2 and k=20 do not crash and keep levels in range', () => {
    const empty = toneAnchors(new Uint8Array(20), 5, 4, 3);
    expect(empty.every((a) => a.l !== 2)).toBe(true);
    expect(toneAnchors(new Uint8Array(30 * 20), 30, 20, 1).every((a) => a.l === 0)).toBe(true);
    expect(toneAnchors(new Uint8Array(30 * 20), 30, 20, 1).length).toBeGreaterThan(0);
    const rand = rng(4);
    for (const k of [2, 20]) {
      const w = 30;
      const h = 22;
      const lev = Array.from({ length: w * h }, () => Math.floor(rand() * k));
      const anchors = toneAnchors(lev, w, h, k);
      expect(anchors.length).toBeGreaterThan(0);
      expect(anchors.every((a) => a.l >= 0 && a.l < k)).toBe(true);
      const pts = anchors.map((a) => ({ u: a.u, v: a.v, l: a.l, r: a.r, main: a.main }));
      const from = Array.from({ length: k }, (_, l) => [10 + l * 3, 10] as [number, number]);
      expect(() => leaders(pts, from, 300, 220)).not.toThrow();
      expect(() => labelZooms(pts, 0.7, sizeOf)).not.toThrow();
    }
    expect(labelZooms([], 1, sizeOf)).toEqual([]);
    expect(leaders([], [[0, 0]], 100, 100)).toEqual([undefined]);
  });

  it('leaders: one entry per level, on its own level, empty levels give undefined', () => {
    const pts: TonePoint[] = [
      { u: 0.2, v: 0.2, l: 0, r: 0.1 },
      { u: 0.8, v: 0.8, l: 1, r: 0.1 },
      { u: 0.3, v: 0.7, l: 1, r: 0.05 },
    ];
    const from: [number, number][] = [[0, 0], [100, 0], [50, 50]];
    const res = leaders(pts, from, 100, 100);
    expect(res.length).toBe(3);
    expect(res[0]?.l).toBe(0);
    expect(res[1]?.l).toBe(1);
    expect(res[2]).toBeUndefined();
  });

  it('same input gives the same output', () => {
    const rand = rng(5);
    const w = 40;
    const h = 30;
    const lev = Array.from({ length: w * h }, () => Math.floor(rand() * 4));
    expect(toneAnchors(lev, w, h, 4)).toEqual(toneAnchors(lev, w, h, 4));
    const pts: TonePoint[] = toneAnchors(lev, w, h, 4).map((a) => ({ u: a.u, v: a.v, l: a.l, r: a.r, main: a.main }));
    expect(labelZooms(pts, 0.75, sizeOf)).toEqual(labelZooms(pts, 0.75, sizeOf));
    const from: [number, number][] = [[10, 10], [60, 10], [10, 60], [60, 60]];
    expect(leaders(pts, from, 400, 300)).toEqual(leaders(pts, from, 400, 300));
  });
});
