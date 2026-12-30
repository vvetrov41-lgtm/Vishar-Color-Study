// A saved view comes from an older version of the app, or from a damaged file. normalizeView
// turns anything into a complete ViewState: defaults for what is missing or wrong, numbers
// clamped to the range of their controls. It never throws and never shares objects with
// DEFAULT_VIEW or with the input.

import { HEX_COLOR, MAP_PRESETS } from './tonemap';
import { NEUTRAL } from './skin';
import { validManual, type ValuesParams } from './values';
import { DEFAULT_VIEW, type PrintSettings, type ViewState } from './view';
import { normalizeEdits } from './edit';
import { MAX_SHEETS } from './sheets';
import { IOS_BUILD } from './appname';

export const DEFAULT_PRINT: PrintSettings = { mode: 'auto', orient: 'auto', marginMm: 5, overlapMm: 10, mirror: false, sheets: [] };

type Obj = Record<string, unknown>;

const obj = (x: unknown): Obj => (x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : {});
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const num = (x: unknown, d: number, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
const int = (x: unknown, d: number, lo: number, hi: number) => Math.round(num(x, d, lo, hi));
const bool = (x: unknown, d: boolean) => (typeof x === 'boolean' ? x : d);
const one = <T>(x: unknown, all: readonly T[], d: T): T => (all.includes(x as T) ? (x as T) : d);
const strings = (x: unknown) => list(x).filter((s): s is string => typeof s === 'string');
const triple = (x: unknown, lo: number, hi: number): [number, number, number] | null =>
  Array.isArray(x) && x.length === 3 && x.every((v) => Number.isFinite(v)) ? [num(x[0], 0, lo, hi), num(x[1], 0, lo, hi), num(x[2], 0, lo, hi)] : null;

const TAG_MAX = 5;

function values(raw: unknown): ValuesParams {
  const r = obj(raw), d = DEFAULT_VIEW.values;
  const levels = int(r.levels, d.levels, 2, 20);
  const out: ValuesParams = {
    levels,
    scale: one(r.scale, ['lstar', 'luma'] as const, d.scale),
    method: one(r.method, ['kmeans', 'kmeans-sqrt', 'even'] as const, d.method),
    brightness: num(r.brightness, d.brightness, -50, 50),
    showHue: bool(r.showHue, d.showHue),
    highlight: int(r.highlight, d.highlight, -1, levels - 1),
  };
  if (validManual(r.manual, levels)) out.manual = [...r.manual];
  if (r.paint === 'tone' || r.paint === 'map') out.paint = r.paint;
  const preset = MAP_PRESETS.find((p) => p === r.mapPreset);
  if (preset) out.mapPreset = preset;
  if (Array.isArray(r.mapColors)) out.mapColors = r.mapColors.slice(0, levels).map((c) => (typeof c === 'string' && HEX_COLOR.test(c) ? c : null));
  // By characters, not UTF-16 units: a tag is never cut inside a symbol.
  if (Array.isArray(r.tags)) out.tags = r.tags.slice(0, levels).map((s) => (typeof s === 'string' ? [...s].slice(0, TAG_MAX).join('') : null));
  return out;
}

const ORIENTS = ['portrait', 'landscape'] as const;

/** Print settings from a project or a file: unknown fields dropped, numbers clamped (B8). */
export function normalizePrint(raw: unknown): PrintSettings {
  const r = obj(raw), d = DEFAULT_PRINT;
  const out: PrintSettings = {
    mode: one(r.mode, ['auto', 'manual', 'one'] as const, d.mode),
    orient: one(r.orient, ['auto', ...ORIENTS] as const, d.orient),
    marginMm: num(r.marginMm, d.marginMm, 0, 25),
    overlapMm: num(r.overlapMm, d.overlapMm, 0, 30),
    mirror: bool(r.mirror, d.mirror),
    sheets: list(r.sheets).slice(0, MAX_SHEETS).flatMap((v) => {
      const s = obj(v);
      if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) return [];
      return [{ x: num(s.x, 0, -1e5, 1e5), y: num(s.y, 0, -1e5, 1e5), orient: one(s.orient, ORIENTS, 'portrait') }];
    }),
  };
  if (r.paper === 'legal') out.paper = 'legal';
  const b = obj(r.basis);
  const size = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 1e5;
  if (size(b.sourceW) && size(b.sourceH) && size(b.widthMm)) {
    const e = normalizeEdits({ rotate: b.rotate, flipH: b.flipH, crop: b.crop });
    out.basis = { rotate: e.rotate, flipH: e.flipH, crop: e.crop, sourceW: Math.round(b.sourceW as number), sourceH: Math.round(b.sourceH as number), widthMm: b.widthMm as number };
  }
  return out;
}

export function normalizeView(raw: unknown): ViewState {
  const r = obj(raw), D = DEFAULT_VIEW;
  const n = obj(r.notan), tm = obj(r.temperature), hl = obj(r.highlight), sm = obj(r.simplify), dr = obj(r.drawing), tt = obj(r.tattoo);
  const T = D.tattoo, con = obj(tt.contrast), pg = obj(tt.pigments), ln = obj(tt.lines), ds = obj(tt.distance), sp = obj(tt.spread), sk = obj(tt.skin);
  const tones = list(pg.tonesL), own = triple(sk.own, 0, 255), cal = list(sk.cal);
  // A saved catalogue-based view is not equivalent to a manual grey-tone view.
  // Native v1 reopens that unsupported tool as Design, keeping the source photo.
  const nativeColour = IOS_BUILD && pg.mode !== 'bg';
  return {
    // Absent in old projects and stays absent.
    ...(r.print !== null && typeof r.print === 'object' ? { print: normalizePrint(r.print) } : {}),
    view: one(r.view, ['original', 'values', 'notan', 'temperature', 'highlight', 'simplify', 'drawing', 'tattoo'] as const, D.view),
    smoothing: one(r.smoothing, [0, 1, 2] as const, D.smoothing),
    values: values(r.values),
    notan: {
      scale: one(n.scale, ['lstar', 'luma'] as const, D.notan.scale),
      mode: one(n.mode, ['otsu', 'median', 'auto'] as const, D.notan.mode),
      balance: num(n.balance, D.notan.balance, -50, 50),
      levels: one(n.levels, [2, 3] as const, D.notan.levels),
      invert: bool(n.invert, D.notan.invert),
    },
    temperature: {
      mode: one(tm.mode, ['relative', 'absolute'] as const, D.temperature.mode),
      style: one(tm.style, ['map', 'shaded', 'two'] as const, D.temperature.style),
      balance: num(tm.balance, D.temperature.balance, -30, 30),
    },
    highlight: {
      target: triple(hl.target, -200, 200),
      tolerance: num(hl.tolerance, D.highlight.tolerance, 0, 50),
      mode: one(hl.mode, ['highlight', 'outline'] as const, D.highlight.mode),
    },
    simplify: {
      mode: one(sm.mode, ['clustering', 'graph', 'posterize'] as const, D.simplify.mode),
      details: int(sm.details, D.simplify.details, 0, 8),
      paletteLimit: int(sm.paletteLimit, D.simplify.paletteLimit, 0, 16),
      keepDark: bool(sm.keepDark, D.simplify.keepDark),
      darkDelta: num(sm.darkDelta, D.simplify.darkDelta, 0, 100),
    },
    drawing: {
      mode: one(dr.mode, ['sketch', 'contours'] as const, D.drawing.mode),
      line: num(dr.line, D.drawing.line, 0, 100),
      stroke: int(dr.stroke, D.drawing.stroke, 1, 5),
      invert: bool(dr.invert, D.drawing.invert),
    },
    tattoo: {
      tool: nativeColour && tt.tool === 'pigments' ? 'design' : one(tt.tool, ['design', 'contrast', 'pigments', 'lines', 'distance', 'spread', 'skin'] as const, T.tool),
      widthCm: num(tt.widthCm, T.widthCm, 0.1, 1000),
      contrast: {
        levels: int(con.levels, T.contrast.levels, 0, 5),
        details: int(con.details, T.contrast.details, 0, 8),
        minDL: num(con.minDL, T.contrast.minDL, 0, 100),
        hueDE: num(con.hueDE, T.contrast.hueDE, 0, 100),
        sameDE: num(con.sameDE, T.contrast.sameDE, 0, 100),
        bw: bool(con.bw, T.contrast.bw),
      },
      pigments: {
        mode: IOS_BUILD ? 'bg' : one(pg.mode, ['color', 'bg'] as const, T.pigments.mode),
        blend: bool(pg.blend, T.pigments.blend),
        source: one(pg.source, ['photo', 'patches'] as const, T.pigments.source),
        focus: IOS_BUILD ? -1 : int(pg.focus, T.pigments.focus, -3, 1000),
        focusMix: !IOS_BUILD && bool(pg.focusMix, false),
        brand: IOS_BUILD ? '' : typeof pg.brand === 'string' ? pg.brand : T.pigments.brand,
        maxInks: int(pg.maxInks, T.pigments.maxInks, 1, 16),
        keepHue: bool(pg.keepHue, T.pigments.keepHue ?? true),
        details: int(pg.details, T.pigments.details, 0, 8),
        farDE: num(pg.farDE, T.pigments.farDE, 0, 100),
        excluded: IOS_BUILD ? [] : strings(pg.excluded),
        include: IOS_BUILD ? [] : strings(pg.include),
        series: IOS_BUILD ? -1 : int(pg.series, T.pigments.series, -1, 1000),
        tonesL: tones.length >= 2 && tones.length <= 6 && tones.every((v) => Number.isFinite(v))
          ? tones.map((v) => num(v, 0, 0, 95)) : [...T.pigments.tonesL],
      },
      lines: {
        source: one(ln.source, ['design', 'drawing'] as const, T.lines.source),
        inkL: num(ln.inkL, T.lines.inkL, 0, 100),
        minLineMm: num(ln.minLineMm, T.lines.minLineMm, 0.05, 10),
        minGapMm: num(ln.minGapMm, T.lines.minGapMm, 0.05, 10),
        mirror: bool(ln.mirror, T.lines.mirror),
      },
      distance: {
        distanceM: num(ds.distanceM, T.distance.distanceM, 0.1, 100),
        arcmin: num(ds.arcmin, T.distance.arcmin, 0.1, 10),
      },
      spread: {
        spreadMm: num(sp.spreadMm, T.spread.spreadMm, 0, 5),
        contrast: num(sp.contrast, T.spread.contrast, 0, 1),
        blurMm: num(sp.blurMm, T.spread.blurMm, 0, 5),
      },
      skin: {
        tone: int(sk.tone, T.skin.tone, 0, 6),
        own: own ?? [...T.skin.own],
        cal: T.skin.cal.map((_, i) => {
          const c = obj(cal[i]);
          return {
            brightness: num(c.brightness, NEUTRAL.brightness, -100, 100),
            contrast: num(c.contrast, NEUTRAL.contrast, 0, 300),
            shadows: num(c.shadows, NEUTRAL.shadows, -100, 100),
            highlights: num(c.highlights, NEUTRAL.highlights, -100, 100),
            saturation: num(c.saturation, NEUTRAL.saturation, 0, 300),
            warmth: num(c.warmth, NEUTRAL.warmth, -100, 100),
          };
        }),
        show: one(sk.show, ['one', 'compare', 'all'] as const, T.skin.show),
        use: bool(sk.use, T.skin.use),
      },
    },
  };
}
