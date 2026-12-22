// The artist's own palette of art paints ("my paints") and ready-made palettes picked from a
// brand range by Colour Index pigment. Presets are classic painting palettes described by their
// pigments; the paint for each slot is chosen from the catalogue, so they work for any brand.

import type { ArtCatalogue, ArtPaint, ArtSet } from './artpaints';
import { inSet } from './artpaints';

export interface PresetSlot {
  /** Pigments in order of preference; a paint qualifies when it is made of exactly one of them. */
  pigs: string[];
  /** Wanted hue angle (L*a*b*, degrees) to choose between paints of the same pigment. */
  hue?: number;
  /** 'light': the lightest of the candidates, 'dark': the darkest. */
  pick?: 'light' | 'dark';
  /** Wanted lightness L*, to tell e.g. a light red oxide from a violet one. */
  L?: number;
}

const WHITE: PresetSlot = { pigs: ['PW6', 'PW4+PW6', 'PW4', 'PW1'], pick: 'light' };
const LEMON: PresetSlot = { pigs: ['PY3', 'PY175', 'PY35', 'PY184', 'PY74', 'PY154'], hue: 98 };
const WARM_YELLOW: PresetSlot = { pigs: ['PY35', 'PY65', 'PY110', 'PY74', 'PY83', 'PY150'], hue: 78 };
const WARM_RED: PresetSlot = { pigs: ['PR108', 'PR255', 'PR254', 'PR188', 'PR112'], hue: 35 };
const COOL_RED: PresetSlot = { pigs: ['PV19', 'PR122', 'PR202', 'PR209', 'PR264', 'PR177'], hue: 0 };
const ULTRAMARINE: PresetSlot = { pigs: ['PB29'], hue: 290 };
const PHTHALO: PresetSlot = { pigs: ['PB15:3', 'PB15:1', 'PB15', 'PB15:4', 'PB15:6'], hue: 245 };
const CYAN: PresetSlot = { pigs: ['PB15:3', 'PB15:4', 'PB15:1', 'PB15', 'PB17'], hue: 235 };
const MAGENTA: PresetSlot = { pigs: ['PR122', 'PV19', 'PR202', 'PV42'], hue: 350 };
const OCHRE: PresetSlot = { pigs: ['PY42', 'PY43'], hue: 75, L: 62 };
const RED_OXIDE: PresetSlot = { pigs: ['PR101', 'PR102'], hue: 40, L: 42 };
const UMBER: PresetSlot = { pigs: ['PBr7'], hue: 60, pick: 'dark' };
const BLACK: PresetSlot = { pigs: ['PBk9', 'PBk11', 'PBk7', 'PBk6', 'PBk31'], pick: 'dark' };

export const PRESETS: Record<string, PresetSlot[]> = {
  /** Split primary: a warm and a cool of each primary, white and an earth to dull colours. */
  split: [WHITE, LEMON, WARM_YELLOW, WARM_RED, COOL_RED, ULTRAMARINE, PHTHALO, UMBER],
  /** Zorn palette: white, ochre, warm red, black. */
  zorn: [WHITE, OCHRE, WARM_RED, BLACK],
  /** Earth palette for portraits and landscapes. */
  earth: [WHITE, OCHRE, RED_OXIDE, UMBER, ULTRAMARINE, BLACK],
  /** Printer's triad with white. */
  triad: [WHITE, LEMON, MAGENTA, CYAN],
};

const hueOf = (p: ArtPaint) => (Math.atan2(p.lab[2], p.lab[1]) * 180 / Math.PI + 360) % 360;
const hueDist = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/** Paints of the set for a preset, one per slot when the range has one. */
export function palettePreset(cat: ArtCatalogue, set: ArtSet, id: string): ArtPaint[] {
  const pool = cat.paints.filter((p) => inSet(p, set));
  const out: ArtPaint[] = [];
  for (const slot of PRESETS[id] ?? []) {
    for (const pig of slot.pigs) {
      const c = pool.filter((p) => p.pigmentKey === pig && !out.includes(p));
      if (!c.length) continue;
      // Transparent / glazing versions of a pigment mix weakly: last choice for a palette.
      const glaze = (p: ArtPaint) => (/transparent|translucent|glaz/i.test(p.name) ? 100 : 0);
      const score = (p: ArtPaint) => glaze(p) + (slot.pick === 'light' ? -p.lab[0]
        : slot.pick === 'dark' ? p.lab[0] + (slot.hue != null ? hueDist(hueOf(p), slot.hue) / 20 : 0)
        : (slot.hue != null ? hueDist(hueOf(p), slot.hue) : 0) + (slot.L != null ? Math.abs(p.lab[0] - slot.L) / 2 : 0));
      out.push(c.sort((a, b) => score(a) - score(b))[0]);
      break;
    }
  }
  return out;
}

/** Key of a set for the saved palette: paint type and brand. */
export const setKey = (s: ArtSet) => `${s.type}|${s.brand}`;

const STORE = 'vishar.artMine';
export function loadMine(): Record<string, string[]> {
  try { return JSON.parse(localStorage.getItem(STORE) ?? '{}'); } catch { return {}; }
}
export function saveMine(m: Record<string, string[]>) {
  try { localStorage.setItem(STORE, JSON.stringify(m)); } catch { /* private mode: keep in memory */ }
}

/** Up to how many paints a palette holds. */
export const MAX_MINE = 24;
