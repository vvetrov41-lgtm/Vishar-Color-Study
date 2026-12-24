import { describe, expect, it } from 'vitest';
import { buildScene, changeLevels, changeScale, cleanTag, defaultTags, fileLayout, inkOn, keyThreshold, layoutTags, levelAt, sheetTags, zoomsOf, MAX_LEADERS } from '../dev/tone';
import { TONE_STRINGS } from '../dev/locales/tone';
import { DEFAULT_VALUES, type ValuesParams } from '../src/core/values';
import { PrintPdfWriter, sheetSize } from '../src/core/printpdf';
import type { LevelMap } from '../src/types';

/** k vertical stripes, darkest left. */
function stripes(k: number, width = 120, height = 160): LevelMap {
  const levels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) levels[y * width + x] = Math.floor((x * k) / width);
  const hist = new Array(256).fill(1);
  return {
    levels, width, height, k, hist, share: Array(k).fill(1 / k),
    range: Array.from({ length: k }, (_, i) => [(i * 100) / k, ((i + 1) * 100) / k]),
    thresholds: Array.from({ length: k - 1 }, (_, i) => Math.floor((256 * (i + 1)) / k) - 0.5),
  };
}
const values = (p: Partial<ValuesParams> = {}): ValuesParams => ({ ...DEFAULT_VALUES, levels: 6, ...p });
const view = { rect: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, stageW: 343, stageH: 420, zoom: { s: 1, x: 0, y: 0 } };

describe('tag texts and colours', () => {
  it('defaults', () => {
    expect(defaultTags(6, 'ru')).toEqual(['ЧЁРН', '50%', '25%', '10%', '5%', 'КОЖА']);
    expect(defaultTags(7, 'en')).toEqual(['BLACK', '2', '3', '4', '5', '6', 'SKIN']);
    for (const lang of ['ru', 'en', 'es']) for (const t of defaultTags(6, lang)) expect([...t].length).toBeLessThanOrEqual(5);
    expect(cleanTag('  abcdefg ')).toBe('abcde');
    expect(cleanTag('  ')).toBeNull();
    expect(inkOn('#000000')).toBe('#ffffff');
    expect(inkOn('#ffffff')).toBe('#000000');
  });
  it('own tag and own map colour win', () => {
    const s = buildScene(stripes(6), values({ paint: 'map', mapColors: [null, '#ff0000'], tags: [null, 'мой'] }), 'ru');
    expect(s.tags[1]).toBe('мой');
    expect(s.colors[1]).toBe('#ff0000');
  });
  it('dictionaries have the same keys', () => {
    for (const d of [TONE_STRINGS.en, TONE_STRINGS.es]) expect(Object.keys(d).sort()).toEqual(Object.keys(TONE_STRINGS.ru).sort());
  });
});

describe('layout', () => {
  const s = buildScene(stripes(6), values(), 'ru');
  const z = zoomsOf(s);
  it('tags sit on their tone, one leader per tone, more tags when zoomed in', () => {
    const a = layoutTags(s, z, view);
    expect(a.legend).toHaveLength(6);
    expect(a.lines).toHaveLength(6);
    for (const t of a.tags) expect(levelAt(s, (t.x - a.image.x) / a.image.w, (t.y - a.image.y) / a.image.h)).toBe(t.l);
    const b = layoutTags(s, z, { ...view, stageW: 343 * 4, stageH: 420 * 4 });
    expect(b.tags.length).toBeGreaterThan(a.tags.length);
    // Screen size of a tag does not change with zoom.
    const c = layoutTags(s, z, { ...view, zoom: { s: 4, x: -500, y: -600 } });
    for (const t of c.tags) expect([t.w, t.h]).toEqual([a.tags.find((q) => q.l === t.l)?.w ?? t.w, 24]);
  });
  it('above MAX_LEADERS only the selected tone has a leader', () => {
    const many = buildScene(stripes(MAX_LEADERS + 2), values({ levels: MAX_LEADERS + 2 }), 'en');
    expect(layoutTags(many, zoomsOf(many), view).lines).toHaveLength(0);
    expect(layoutTags(many, zoomsOf(many), view, 3).lines.map((l) => l.l)).toEqual([3]);
  });
  it('a file layout puts the legend above the picture', () => {
    const l = fileLayout(s, 3000, 4000, 4);
    expect(l.image).toMatchObject({ x: 0, y: 44, w: 750, h: 1000 });
    for (const b of l.legend) expect(b.y + b.h / 2).toBeLessThanOrEqual(l.image.y);
  });
  it('a moved tag replaces its automatic one and names the tone under it', () => {
    const p = s.points[0];
    const moved = buildScene(stripes(6), values(), 'ru', [{ u: 0.95, v: 0.5, fu: p.u, fv: p.v }]);
    expect(moved.points[0]).toMatchObject({ u: 0.95, v: 0.5, l: 5, pin: 0 });
    // It was the only tone 0 tag or not: tone 0 still has one either way.
    expect(moved.points.some((q) => q.l === p.l)).toBe(true);
    const only = stripes(6);
    const one = buildScene(only, values(), 'ru').points.filter((q, i, all) => all.findIndex((o) => o.l === q.l) === i);
    const after = buildScene(only, values(), 'ru', [{ u: 0.95, v: 0.5, fu: one[0].u, fv: one[0].v }], one);
    expect(after.points).toHaveLength(one.length + 1);
  });
});

describe('tags on sheets', () => {
  const s = buildScene(stripes(6), values(), 'ru');
  it('every printed tag is whole and on its own tone', () => {
    const size = sheetSize('portrait', 5, 98);
    const sheets = [0, 1].map((i) => ({ x: i * (size.w - 10), y: 0, ...size }));
    const r = sheetTags(s, sheets, 360, 5, 98);
    expect(r.sheets.flat().length).toBeGreaterThan(0);
    const f = 100 / 98;
    r.sheets.forEach((list, n) => list.forEach((t) => {
      expect(t.x - t.w / 2).toBeGreaterThanOrEqual(5 - 1e-6);
      expect(t.x + t.w / 2).toBeLessThanOrEqual(5 + f * sheets[n].w + 1e-6);
      expect(t.y - t.h / 2).toBeGreaterThanOrEqual(5 - 1e-6);
      expect(t.w).toBeLessThanOrEqual(9.6);
      const ax = sheets[n].x + (t.x - 5) / f, ay = sheets[n].y + (t.y - 5) / f;
      expect(levelAt(s, ax / 360, ay / 480)).toBe(t.l);
    }));
  });
  it('a tag cut by every sheet edge is moved or counted', () => {
    const p = s.points[0], cx = p.u * 360;
    const r = sheetTags({ ...s, points: [p] }, [{ x: cx - 100, y: 0, w: 100, h: 480 }], 360, 5);
    expect(r.sheets[0].length + r.skipped).toBe(1);
  });
  it('PDF keeps its pages; stamps and the extra page are added', async () => {
    const size = sheetSize('portrait');
    const img = { width: 1, height: 1, data: new Uint8Array([0]) };
    const pdf = new PrintPdfWriter({ frameW: 100, frameH: 100, widthMm: 100, sheets: [{ id: 'A1', row: 0, col: 0, orient: 'portrait', x: 0, y: 0, ...size }], contour: { loops: [], w: 1, h: 1 }, mirror: true });
    expect(() => pdf.addExtraPage(img, 'portrait')).toThrow();
    pdf.addPage(null, [{ image: img, x: 20, y: 20, w: 8, h: 4.5 }, { image: img, x: 40, y: 20, w: 8, h: 4.5 }]);
    pdf.addExtraPage(img, 'portrait');
    const text = await (await pdf.finish()).text();
    expect(text).toContain('/Count 3');
    // Mirrored page: a stamp at x = 20 mm, 8 mm wide, starts at 210 − 20 − 4 = 186 mm and is not flipped.
    const pt = (mm: number) => ((mm * 72) / 25.4).toFixed(3);
    expect(text).toContain(`q ${pt(8)} 0 0 ${pt(4.5)} ${pt(186)} ${pt(297 - 22.25)} cm /S`);
    expect(text.match(/\/S\d+ Do/g)).toHaveLength(2);
    expect(text.match(/\/Subtype \/Image/g)).toHaveLength(2);
  });
});

describe('values changed in place', () => {
  it('levels drop what was per level, scale converts boundaries, keys move one boundary', () => {
    const v = values({ manual: [30.5, 60.5, 90.5, 120.5, 150.5], tags: ['a'], highlight: 2 });
    changeScale(v, 'luma');
    expect(v.scale).toBe('luma');
    expect(v.manual).toHaveLength(5);
    changeLevels(v, 4);
    expect(v).toMatchObject({ levels: 4, highlight: -1 });
    expect('manual' in v || 'tags' in v).toBe(false);
    expect(keyThreshold([30.5, 60.5], 0, 'ArrowRight')).toEqual([31.5, 60.5]);
    expect(keyThreshold([30.5, 60.5], 0, 'End')).toEqual([58.5, 60.5]);
    expect(keyThreshold([30.5, 60.5], 0, 'a')).toBeNull();
  });
});
