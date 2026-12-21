import { describe, expect, test } from 'vitest';
import { srgbToLab } from '../src/core/color';
import { brandInkIds, INK_BRANDS, inkById, inkMixRecipes, INKS } from '../src/core/pigments';
import { ksOf, mixLab, reflectanceFromLab } from '../src/core/mixing';
import type { Lab } from '../src/core/colorinfo';

const ks = (l: Lab) => ksOf(reflectanceFromLab(l));

describe('tattoo ink mixing (inks only, no mixing solution)', () => {
  const brand = INK_BRANDS[0];
  const ids = brandInkIds(brand);
  const pick = (fam: string) => INKS.find((i) => i.brand === brand && i.family === fam && (i.conf !== 'v' || fam === 'white'))!;

  test('recovers mixes of inks of the brand, white included', () => {
    const red = pick('red'), blue = pick('blue'), white = pick('white');
    for (const [parts, fr] of [[[red, white], [0.4, 0.6]], [[red, blue], [0.7, 0.3]]] as const) {
      const r = inkMixRecipes(mixLab(parts.map((p) => ks(p.lab)), fr), ids);
      expect(r.precise[0].dE).toBeLessThan(1.5);
      for (const x of [...r.precise, ...r.simple]) for (const p of x.parts) expect(inkById(p.id)?.brand).toBe(brand);
    }
  });

  test('reports the white share and stays fast on a whole brand', () => {
    const t = performance.now();
    const r = inkMixRecipes(srgbToLab(230, 180, 190), ids);
    expect(performance.now() - t).toBeLessThan(3000);
    expect(r.considered).toBeLessThanOrEqual(14);
    expect(r.white.precise.length).toBe(r.precise.length);
    expect(Math.max(...r.white.precise)).toBeGreaterThan(0.3);
  });
});
