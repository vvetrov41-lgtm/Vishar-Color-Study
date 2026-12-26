import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseArtCatalogue } from '../src/core/artpaints';
import { srgbToLab } from '../src/core/color';
import { deltaE2000 } from '../src/core/colorinfo';
import { artPool, inkPool, PICK_CLOSE, pickArt, pickInks, pickMixes } from '../src/core/pick';
import { inkById } from '../src/core/pigments';

const cat = parseArtCatalogue(JSON.parse(readFileSync(new URL('../public/art-paints.json', import.meta.url), 'utf8')));
const near = cat.paints.find((p) => p.type === 'acrylic' && p.brand === 'Golden')!;
const colours = { neutral: srgbToLab(128, 128, 128), saturated: srgbToLab(0, 160, 90), catalogued: near.lab, absent: srgbToLab(0, 255, 255) };

describe('paints for one picked colour', () => {
  it('lists the nearest shades of one category and brand, closest first', () => {
    for (const lab of Object.values(colours)) {
      const art = pickArt(cat, 'acrylic', 'Golden', lab), inks = pickInks('Eternal', lab);
      for (const list of [art, inks]) {
        expect(list.length).toBe(5);
        expect(list.map((m) => m.dE)).toEqual(list.map((m) => m.dE).sort((a, b) => a - b));
      }
      expect(art.every((m) => m.brand === 'Golden' && cat.paints.find((p) => p.id === m.id)!.type === 'acrylic')).toBe(true);
      expect(inks.every((m) => m.brand === 'Eternal' && !!inkById(m.id))).toBe(true);
    }
    expect(pickArt(cat, 'acrylic', 'Golden', colours.catalogued)[0].dE).toBe(0);
    expect(pickArt(cat, 'acrylic', '', colours.absent)[0].dE).toBeGreaterThan(PICK_CLOSE);
  });

  it('offers a mix only from the same set and only when it is clearly closer', () => {
    for (const pool of [artPool(cat, 'acrylic', 'Golden'), inkPool('Eternal')]) {
      const ids = new Set(pool.map((p) => p.id));
      for (const lab of Object.values(colours)) {
        const single = Math.min(...pool.map((p) => deltaE2000(p.lab, lab)));
        for (const r of pickMixes(pool, lab, single)) {
          expect(r.parts.length).toBeGreaterThanOrEqual(2);
          expect(r.parts.length).toBeLessThanOrEqual(3);
          expect(r.parts.every((p) => ids.has(p.id) && (p.parts ?? 0) > 0)).toBe(true);
          expect(r.dE).toBeLessThanOrEqual(single - 1);
        }
      }
    }
    // A colour that is a catalogue shade needs no mix.
    expect(pickMixes(artPool(cat, 'acrylic', 'Golden'), colours.catalogued, 0)).toEqual([]);
  });
});
