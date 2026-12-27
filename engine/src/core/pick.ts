// Paints for one picked colour (Фото → pipette): the nearest catalogue shades, and, for art
// paints when no single one is close, mixes of two or three shades of one brand. Screen
// estimates from the catalogue swatches; nothing here knows how the real paint mixes or covers.
// Tattoo inks get no recipe: there is no verified mixing or compatibility data for them.

import { nearestPaints, inSet, type ArtCatalogue } from './artpaints';
import type { Lab } from './colorinfo';
import { findRecipes, type MixPaint, type Recipe } from './mixing';
import { nearestInks } from './pigments';

/** A single shade farther than this (ΔE00) is worth trying to reach with a mix. */
export const PICK_CLOSE = 2.5;
/** How many single shades are listed. */
export const PICK_COUNT = 5;
/** A mix farther than this is not offered: it would not be a match, however much it improves. */
export const PICK_USABLE = 5;

export interface PickMatch { id: string; name: string; code: string; brand: string; line: string; hex: string; dE: number; /** Colour read from a photo of the bottle or swatch, not published by the maker. */ byPhoto: boolean }

/** A shade's name with the maker's code. With the line it names one tube: brands repeat names across lines. */
export const shadeName = (p: { name: string; code: string }) => (p.code ? `${p.name} (${p.code})` : p.name);

export const pickArt = (cat: ArtCatalogue, type: string, brand: string, lab: Lab): PickMatch[] =>
  nearestPaints(cat, { type, brand, tint: false }, lab, PICK_COUNT)
    .map(({ paint: p, dE }) => ({ id: p.id, name: p.name, code: p.code, brand: p.brand, line: p.line, hex: p.hex, dE, byPhoto: p.conf !== 'm' }));

export const pickInks = (brand: string, lab: Lab): PickMatch[] =>
  nearestInks(lab, brand, PICK_COUNT).map((a) => ({ id: a.id, name: a.name, code: '', brand: a.brand, line: a.line, hex: a.hex, dE: a.dE, byPhoto: a.conf !== 'm' }));

/** The shades a mix may use: one brand and one medium. */
export const artPool = (cat: ArtCatalogue, type: string, brand: string): MixPaint[] =>
  cat.paints.filter((p) => inSet(p, { type, brand, tint: false })).map((p) => ({ id: p.id, lab: p.lab }));

/** Up to two mixes of 2–3 shades in whole parts, only those both close and clearly closer than the best single shade. */
export function pickMixes(pool: MixPaint[], lab: Lab, single: number): Recipe[] {
  const found = findRecipes(pool, lab, { variants: 8, preselect: 14 }).simple
    .filter((r) => r.parts.length > 1 && r.dE <= PICK_USABLE && r.dE <= single - 1)
    .sort((a, b) => a.dE - b.dE || a.parts.length - b.parts.length);
  const out: Recipe[] = [];
  for (const r of found) {
    // The same two main shades with no visible gain is the same suggestion, not a second one.
    const main = (x: Recipe) => x.parts.slice(0, 2).map((p) => p.id).sort().join();
    const same = out.findIndex((q) => main(q) === main(r) && r.dE >= q.dE - 0.3);
    if (same < 0) out.push(r);
    else if (r.parts.length < out[same].parts.length) out[same] = r;
  }
  return out.slice(0, 2);
}

/** pickMixes after a pause (so «counting» can paint). The set and the colour are read before it. */
export async function pickMixesLater(pool: () => MixPaint[], lab: Lab, single: number, pause: () => Promise<unknown>): Promise<Recipe[]> {
  const paints = pool(), target: Lab = [...lab];
  await pause();
  return pickMixes(paints, target, single);
}
