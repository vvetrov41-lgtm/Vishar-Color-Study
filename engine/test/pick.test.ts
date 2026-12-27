import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseArtCatalogue } from '../src/core/artpaints';
import { srgbToLab } from '../src/core/color';
import { deltaE2000 } from '../src/core/colorinfo';
import { artPool, PICK_CLOSE, PICK_USABLE, pickArt, pickInks, pickMixes, pickMixesLater, shadeName } from '../src/core/pick';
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

  it('offers a mix only from the same set, clearly closer and close in itself', () => {
    for (const pool of [artPool(cat, 'acrylic', 'Golden')]) {
      const ids = new Set(pool.map((p) => p.id));
      for (const lab of Object.values(colours)) {
        const single = Math.min(...pool.map((p) => deltaE2000(p.lab, lab)));
        for (const r of pickMixes(pool, lab, single)) {
          expect(r.parts.length).toBeGreaterThanOrEqual(2);
          expect(r.parts.length).toBeLessThanOrEqual(3);
          expect(r.parts.every((p) => ids.has(p.id) && (p.parts ?? 0) > 0)).toBe(true);
          expect(r.dE).toBeLessThanOrEqual(Math.min(single - 1, PICK_USABLE));
        }
      }
    }
    // Far better than the best shade, but still far: not offered.
    expect(pickMixes(artPool(cat, 'acrylic', 'Golden'), colours.absent, 100)).toEqual([]);
    // A colour that is a catalogue shade needs no mix.
    expect(pickMixes(artPool(cat, 'acrylic', 'Golden'), colours.catalogued, 0)).toEqual([]);
  });

  it('mixes the set chosen when asked, even if the choice changes while counting', async () => {
    let type = 'acrylic';
    const asked = pickMixesLater(() => artPool(cat, type, 'Golden'), colours.neutral, 100, async () => { type = 'oil'; });
    const ids = new Set(artPool(cat, 'acrylic', 'Golden').map((p) => p.id)), found = await asked;
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((r) => r.parts.every((p) => ids.has(p.id)))).toBe(true);
  });

  it('names each recipe shade so it cannot be taken for another line (Golden, RGB 200 120 120)', () => {
    const lab = srgbToLab(200, 120, 120), set = cat.paints.filter((p) => p.type === 'acrylic' && p.brand === 'Golden');
    const label = (p: (typeof set)[number]) => `${shadeName(p)} · ${p.line}`;
    const parts = pickMixes(artPool(cat, 'acrylic', 'Golden'), lab, pickArt(cat, 'acrylic', 'Golden', lab)[0].dE)
      .flatMap((r) => r.parts.map((part) => set.find((p) => p.id === part.id)!));
    expect(parts.map(label)).toContain('Alizarin Crimson Hue (7450) · OPEN');
    for (const p of parts) expect(set.filter((q) => label(q) === label(p))).toHaveLength(1);
    expect(set.filter((p) => p.name === 'Alizarin Crimson Hue').map(label).sort())
      .toEqual(['Alizarin Crimson Hue (1450) · Heavy Body', 'Alizarin Crimson Hue (2435) · Fluid', 'Alizarin Crimson Hue (7450) · OPEN']);
  });
});
