import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseArtCatalogue } from '../src/core/artpaints';
import { deltaE2000, type Lab } from '../src/core/colorinfo';
import { findRecipes, ksOf, mixLab, reflectanceFromLab, reflectanceToLab } from '../src/core/mixing';
import { palettePreset, PRESETS } from '../src/core/artpalette';

const cat = parseArtCatalogue(JSON.parse(readFileSync(new URL('../public/art-paints.json', import.meta.url), 'utf8')));
const ks = (l: Lab) => ksOf(reflectanceFromLab(l));
const hue = (l: Lab) => (Math.atan2(l[2], l[1]) * 180 / Math.PI + 360) % 360;

describe('mixing model', () => {
  test('a reflectance curve reproduces every opaque catalogue colour', () => {
    let worst = 0;
    for (const p of cat.paints.filter((p) => p.type === 'oil' || p.type === 'acrylic')) {
      const r = reflectanceFromLab(p.lab);
      expect(Math.min(...r)).toBeGreaterThan(0);
      expect(Math.max(...r)).toBeLessThan(1);
      worst = Math.max(worst, deltaE2000(reflectanceToLab(r), p.lab));
    }
    expect(worst).toBeLessThan(0.5);
  });

  test('yellow + blue is green, not grey', () => {
    const m = mixLab([ks([85, 5, 85]), ks([35, 10, -50])], [0.5, 0.5]);
    expect(hue(m)).toBeGreaterThan(100);
    expect(hue(m)).toBeLessThan(200);
    expect(Math.hypot(m[1], m[2])).toBeGreaterThan(15);
  });
  test('a little black turns yellow olive, a little red in white gives a light pink', () => {
    const olive = mixLab([ks([88, -2, 90]), ks([20, 0, 0])], [0.9, 0.1]);
    expect(olive[0]).toBeLessThan(80);
    expect(hue(olive)).toBeGreaterThan(90);
    const pink = mixLab([ks([95, 0, 2]), ks([48, 65, 45])], [0.95, 0.05]);
    expect(pink[0]).toBeGreaterThan(70);
    expect(pink[1]).toBeGreaterThan(10);
  });
  test('mixing is monotonic: more white is lighter', () => {
    const w = ks([95, 0, 1]), b = ks([30, 15, -55]);
    let last = 0;
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) { const L = mixLab([w, b], [t, 1 - t])[0]; expect(L).toBeGreaterThan(last); last = L; }
  });
});

describe('recipes', () => {
  const pal = (['white', 'lemon', 'warmRed', 'coolRed', 'ultramarine', 'phthalo', 'ochre', 'black'] as const)
    .map((_, i) => ({ id: `p${i}`, lab: ([[95, 0, 1], [88, -8, 85], [52, 62, 48], [40, 60, 5], [30, 15, -55], [25, -5, -35], [62, 10, 50], [18, 0, -1]] as Lab[])[i] }));
  test('finds the mix a target was made from', () => {
    const K = pal.map((p) => ks(p.lab));
    for (const [i, j, k, a, b] of [[0, 4, -1, 0.7, 0.3], [1, 5, -1, 0.85, 0.15], [0, 2, 6, 0.6, 0.3]] as const) {
      const ids = k < 0 ? [i, j] : [i, j, k];
      const fr = k < 0 ? [a, b] : [a, b, 1 - a - b];
      const target = mixLab(ids.map((x) => K[x]), fr);
      const r = findRecipes(pal, target);
      expect(r.precise[0].dE).toBeLessThan(0.6);
      expect(r.precise[0].parts.reduce((s, p) => s + p.frac, 0)).toBeCloseTo(1, 6);
      expect(r.simple.length).toBeGreaterThan(0);
      for (const s of r.simple) for (const p of s.parts) expect(Number.isInteger(p.parts)).toBe(true);
    }
  });
  test('a large set is preselected and stays fast enough', () => {
    const big = cat.paints.filter((p) => p.type === 'acrylic' && p.brand === 'Golden').map((p) => ({ id: p.id, lab: p.lab }));
    const r = findRecipes(big, [45, -30, 20]);
    expect(r.considered).toBeLessThanOrEqual(16);
    expect(r.precise[0].dE).toBeLessThan(3);
  });
});

describe('palette presets', () => {
  test('every preset finds paints in a big oil range', () => {
    for (const id of Object.keys(PRESETS)) {
      const ps = palettePreset(cat, { type: 'oil', brand: 'Winsor & Newton', tint: false }, id);
      expect(ps.length).toBeGreaterThanOrEqual(PRESETS[id].length - 1);
    }
  });
});
