// Checks the RGB-based mixing model against single-constant Kubelka–Munk on measured masstone
// spectra of real paints (380–730 nm, 10 nm). The spectra are not part of the repository: point
// MIX_SPECTRA to a folder of tab-separated .rs files (name, 36 reflectances per row), for example
// painting_tools/measurements/pigments/cmt from github.com/rubenwiersma/painting_tools.
// What it measures: the error that comes from guessing a full spectrum from a colour alone.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { deltaE2000, type Lab } from '../src/core/colorinfo';
import { labToSrgb, srgbToLab, SRGB_TO_LINEAR, enc } from '../src/core/color';
import { ksOf, mixLab, reflectanceFromLab, reflectanceToLab } from '../src/core/mixing';

const dir = process.env.MIX_SPECTRA;

describe.skipIf(!dir)('mixing model vs measured spectra', () => {
  test('pairs with white and between colours', () => {
    const stats: Record<string, number[]> = { 'white 50:50': [], 'white 90:10': [], 'white 98:2': [], 'colour 50:50': [], 'colour 80:20': [], 'RGB avg 50:50': [] };
    // Baseline: averaging linear sRGB, what a naive "mix" does.
    const rgbMix = (a: Lab, b: Lab, t: number): Lab => {
      const ca = labToSrgb(...a), cb = labToSrgb(...b);
      const m = ca.map((v, k) => enc(t * SRGB_TO_LINEAR[v] + (1 - t) * SRGB_TO_LINEAR[cb[k]]));
      return srgbToLab(m[0], m[1], m[2]);
    };
    let files = 0, paints = 0;
    for (const f of readdirSync(dir!).filter((f) => f.endsWith('.rs') && !/Munsell|Gretag|ETAC|whites/.test(f))) {
      const rows = readFileSync(join(dir!, f), 'utf8').split('\n').map((l) => l.split('\t').slice(1).filter((v) => v.trim()).map(Number))
        .filter((r) => r.length === 36 && r.every((v) => v > 0 && v < 1.2)).map((r) => Float64Array.from(r, (v) => Math.min(0.9995, Math.max(0.0005, v))));
      if (rows.length < 5) continue;
      files++; paints += rows.length;
      const white = rows.reduce((a, b) => (reflectanceToLab(b)[0] > reflectanceToLab(a)[0] ? b : a));
      const ref = rows.map(ksOf);
      const ours = rows.map((r) => ksOf(reflectanceFromLab(reflectanceToLab(r))));
      const wi = rows.indexOf(white);
      const cmp = (i: number, j: number, a: number, key: string) => stats[key].push(deltaE2000(mixLab([ref[i], ref[j]], [a, 1 - a]), mixLab([ours[i], ours[j]], [a, 1 - a])));
      for (let i = 0; i < rows.length; i++) {
        if (i === wi) continue;
        cmp(wi, i, 0.5, 'white 50:50'); cmp(wi, i, 0.9, 'white 90:10'); cmp(wi, i, 0.98, 'white 98:2');
        const j = (i * 7 + 3) % rows.length;
        if (j !== i && j !== wi) {
          cmp(i, j, 0.5, 'colour 50:50'); cmp(i, j, 0.8, 'colour 80:20');
          stats['RGB avg 50:50'].push(deltaE2000(mixLab([ref[i], ref[j]], [0.5, 0.5]), rgbMix(reflectanceToLab(rows[i]), reflectanceToLab(rows[j]), 0.5)));
        }
      }
    }
    const q = (a: number[], p: number) => a.slice().sort((x, y) => x - y)[Math.floor(p * (a.length - 1))];
    console.log(`${files} sets, ${paints} measured paints`);
    for (const [k, v] of Object.entries(stats)) console.log(`${k.padEnd(14)} n=${v.length} mean ΔE00 ${(v.reduce((s, x) => s + x, 0) / v.length).toFixed(2)} median ${q(v, 0.5).toFixed(2)} p90 ${q(v, 0.9).toFixed(2)} max ${Math.max(...v).toFixed(1)}`);
    expect(files).toBeGreaterThan(0);
  });
});
