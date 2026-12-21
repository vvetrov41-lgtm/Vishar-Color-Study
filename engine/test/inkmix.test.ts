import { describe, expect, test } from 'vitest';
import { srgbToLab } from '../src/core/color';
import { brandInkIds, INK_BRANDS, inkById, inkMixRecipes, INKS, THINNER } from '../src/core/pigments';
import { ksOf, mixLab, reflectanceFromLab } from '../src/core/mixing';
import type { Lab } from '../src/core/colorinfo';

const ks = (l: Lab) => ksOf(reflectanceFromLab(l));
const SKIN: Lab = [96, 0, 2];

describe('tattoo ink mixing', () => {
  const brand = INK_BRANDS[0];
  const ids = brandInkIds(brand);
  const pick = (fam: string) => INKS.find((i) => i.brand === brand && i.family === fam && i.conf !== 'v')!;

  test('recovers ink + thinner mixes of the brand', () => {
    const red = pick('red'), blue = pick('blue');
    for (const [parts, fr] of [[[red], [0.4, 0.6]], [[red, blue], [0.3, 0.2, 0.5]]] as const) {
      const target = mixLab([...parts.map((p) => ks(p.lab)), ks(SKIN)], fr);
      const r = inkMixRecipes(target, ids);
      expect(r.precise[0].dE).toBeLessThan(1.5);
      // The same colour can come from thinner or from white ink: either is a valid recipe.
      expect(r.thinner.precise[0] + r.white.precise[0]).toBeGreaterThan(0.2);
    }
  });

  test('a light colour on a darker skin tone needs less thinner than on paper', () => {
    const target: Lab = [70, 25, 20];
    const paper = inkMixRecipes(target, ids);
    const tan = inkMixRecipes(target, ids, [208, 155, 118]);
    expect(paper.precise.length).toBeGreaterThan(0);
    expect(tan.thinner.precise[0]).toBeLessThanOrEqual(paper.thinner.precise[0] + 1e-9);
  });

  test('a whole brand stays fast and reports the white share', () => {
    const t = performance.now();
    const r = inkMixRecipes(srgbToLab(150, 200, 220), ids);
    expect(performance.now() - t).toBeLessThan(3000);
    expect(r.considered).toBeLessThanOrEqual(12);
    expect(r.white.precise.length).toBe(r.precise.length);
    for (const x of r.precise) for (const p of x.parts) if (p.id !== THINNER) expect(inkById(p.id)).toBeTruthy();
  });
});
