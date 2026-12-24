// Tone tags (T4–T7): tag texts and colours, where tags and leaders go, and how they are drawn.
// Screen, PNG and the A4 map page use one layout (layoutTags). No DOM at import time.
import type { EngineClient } from '../src/client';
import { PngWriter } from '../src/core/png';
import { mapColorsFor } from '../src/core/tonemap';
import { labelZooms, leaders, regionDepth, toneAnchors, type TonePoint } from '../src/core/toneguide';
import { levelStats, moveThreshold, setLevels, setScale, type ValuesParams } from '../src/core/values';
import type { LevelMap } from '../src/types';
import type { Scale } from '../src/core/histogram';
import { toneText } from './locales/tone';

export const TAG_MAX = 5;
/** Tag plate height and legend strip, design px (= CSS px on screen). */
export const TAG_H = 24;
export const LEGEND_H = 44;
/** Above this many tones only the selected one has a legend entry and a leader. */
export const MAX_LEADERS = 8;
/** A printed tag, paper mm. */
export const PRINT_TAG = { h: 4.5, maxW: 9.6 } as const;

/** A tag moved by hand: (u, v) where it is now, (fu, fv) the automatic place it was taken from. Fractions of the frame. */
export interface TagPin { u: number; v: number; fu: number; fv: number }

export const cleanTag = (s: string): string | null => Array.from(s.trim()).slice(0, TAG_MAX).join('') || null;

export function defaultTags(k: number, lang: string): string[] {
  const black = toneText(lang, 'tagBlack'), skin = toneText(lang, 'tagSkin');
  if (k === 6) return [black, '50%', '25%', '10%', '5%', skin];
  return Array.from({ length: k }, (_, i) => (i === 0 ? black : i === k - 1 ? skin : String(i + 1)));
}

export function tagsOf(values: Pick<ValuesParams, 'tags'>, k: number, lang: string): string[] {
  return defaultTags(k, lang).map((d, i) => values.tags?.[i] || d);
}

/** Black or white text, whichever contrasts more with #rrggbb. */
export function inkOn(hex: string): '#000000' | '#ffffff' {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}

const hex2 = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');

export interface TagScene {
  /** Level grid the points come from. */
  width: number;
  height: number;
  k: number;
  levels: Uint8Array;
  /** Automatic points (most important first) and, with `pin` set, the hand-placed ones. */
  points: TonePoint[];
  /** Per level: plate colour #rrggbb, tag text, share of the area 0..1, L* range. */
  colors: string[];
  tags: string[];
  share: number[];
  range: Array<[number, number]>;
}

export const levelAt = (s: Pick<TagScene, 'levels' | 'width' | 'height'>, u: number, v: number) =>
  s.levels[Math.min(s.height - 1, Math.max(0, Math.floor(v * s.height))) * s.width + Math.min(s.width - 1, Math.max(0, Math.floor(u * s.width)))];

export const anchorsOf = (map: LevelMap) => toneAnchors(map.levels, map.width, map.height, map.k);

/** Does not read values.highlight, so a tap on a tone does not rebuild the scene. */
export function buildScene(
  map: LevelMap, values: ValuesParams, lang: string, pins: readonly TagPin[] = [], anchors: readonly TonePoint[] = anchorsOf(map),
): TagScene {
  const gray = levelStats(map.hist, map.thresholds, values.scale, values.brightness).gray;
  const flat = values.paint === 'map' ? mapColorsFor(values.mapPreset ?? 'gray', gray, values.mapColors) : gray.flatMap((g) => [g, g, g]);
  const colors = Array.from({ length: map.k }, (_, i) => `#${hex2(flat[i * 3])}${hex2(flat[i * 3 + 1])}${hex2(flat[i * 3 + 2])}`);
  const scene: TagScene = {
    width: map.width, height: map.height, k: map.k, levels: map.levels, points: [],
    colors, tags: tagsOf(values, map.k, lang), share: map.share, range: map.range,
  };
  const depth = pins.length ? regionDepth(map.levels, map.width, map.height) : null;
  const pinned: TonePoint[] = pins.map((q, i) => {
    const x = Math.min(map.width - 1, Math.max(0, Math.floor(q.u * map.width))), y = Math.min(map.height - 1, Math.max(0, Math.floor(q.v * map.height)));
    // The label always names the tone that is under it now.
    return { u: q.u, v: q.v, l: map.levels[y * map.width + x], r: depth![y * map.width + x] / map.width, pin: i };
  });
  // A moved tag leaves its automatic place, unless that was the last tag of its tone.
  const taken = (p: TonePoint) => pins.some((q) => Math.abs(q.fu - p.u) < 1e-6 && Math.abs(q.fv - p.v) < 1e-6);
  const left = anchors.filter((p) => !taken(p)), has = new Set([...pinned, ...left].map((p) => p.l));
  const kept = anchors.filter((p) => taken(p) && !has.has(p.l));
  scene.points = [...pinned, ...left, ...kept];
  return scene;
}

export async function loadScene(
  engine: EngineClient, values: ValuesParams, opts: { lang: string; pins?: readonly TagPin[] },
): Promise<TagScene> {
  return buildScene(await engine.levelMap(), values, opts.lang, opts.pins);
}

export const tagWidth = (text: string) => Math.max(28, Array.from(text).length * 9 + 10);

/** For each point: the frame width in design px from which its tag is shown. */
export const zoomsOf = (s: TagScene) =>
  labelZooms(s.points, s.height / s.width, (l) => [tagWidth(s.tags[l]) + 4, TAG_H + 4]);

export interface TagView {
  /** Image rectangle as fractions of the stage. */
  rect: { x: number; y: number; w: number; h: number };
  stageW: number;
  stageH: number;
  zoom: { s: number; x: number; y: number };
  /** Top of the legend strip, px (room for a toolbar above it). */
  top?: number;
  /** Width kept free at the right of the legend, px. */
  right?: number;
}

export interface Box { x: number; y: number; w: number; h: number }
export interface PlacedTag extends Box { i: number; l: number; text: string }
export interface TagLayout {
  /** x, y = centre. */
  tags: PlacedTag[];
  legend: (Box & { l: number })[];
  lines: { l: number; x1: number; y1: number; x2: number; y2: number }[];
  /** Image rectangle in stage px. */
  image: Box;
}

const hits = (a: Box, b: Box) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;

export function layoutTags(s: TagScene, zooms: readonly number[], view: TagView, highlight = -1): TagLayout {
  const { rect, stageW, stageH, zoom } = view, top = view.top ?? 0;
  const image: Box = {
    x: rect.x * stageW * zoom.s + zoom.x, y: rect.y * stageH * zoom.s + zoom.y,
    w: rect.w * stageW * zoom.s, h: rect.h * stageH * zoom.s,
  };
  const inStage = (x: number, y: number) => x >= 0 && x <= stageW && y >= 0 && y <= stageH;
  const entries = s.k <= MAX_LEADERS ? [...Array(s.k).keys()] : highlight >= 0 && highlight < s.k ? [highlight] : [];
  const slot = (stageW - (view.right ?? 0)) / Math.max(1, entries.length);
  const legend = entries.map((l, n) => ({ l, x: slot * (n + 0.5), y: top + LEGEND_H / 2, w: Math.min(tagWidth(s.tags[l]), Math.max(20, slot - 2)), h: TAG_H }));
  const tags: PlacedTag[] = [];
  s.points.forEach((p, i) => {
    if (!(zooms[i] <= image.w)) return;
    const t = { i, l: p.l, text: s.tags[p.l], x: image.x + p.u * image.w, y: image.y + p.v * image.h, w: tagWidth(s.tags[p.l]), h: TAG_H };
    if (inStage(t.x, t.y) && !legend.some((b) => hits(b, t))) tags.push(t);
  });
  // A leader goes to a tag of its tone; a tone with no tag on screen gets the line to its own place.
  const shown = new Set(tags.map((t) => t.i));
  const cand: TonePoint[] = [];
  for (const { l } of legend) {
    const own = s.points.filter((p) => p.l === l && inStage(image.x + p.u * image.w, image.y + p.v * image.h));
    const tagged = own.filter((p) => shown.has(s.points.indexOf(p)));
    cand.push(...(tagged.length ? tagged : own));
  }
  const from: [number, number][] = [];
  for (const b of legend) from[b.l] = [b.x - image.x, b.y + b.h / 2 - image.y];
  const ends = leaders(cand, from, image.w, image.h);
  const lines = legend.flatMap((b) => {
    const p = ends[b.l];
    return p ? [{ l: b.l, x1: b.x, y1: b.y + b.h / 2, x2: image.x + p.u * image.w, y2: image.y + p.v * image.h }] : [];
  });
  return { tags, legend, lines, image };
}

// --- drawing

type Ctx = CanvasRenderingContext2D;

export function drawPlate(g: Ctx, x: number, y: number, w: number, h: number, text: string, color: string, radius = h / 4): void {
  const ink = inkOn(color);
  g.beginPath();
  if (radius > 0) g.roundRect(x - w / 2, y - h / 2, w, h, radius);
  else g.rect(x - w / 2, y - h / 2, w, h);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = h / 16;
  g.strokeStyle = ink;
  g.stroke();
  g.fillStyle = ink;
  g.font = `600 ${h * 0.56}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x, y + h * 0.03, w - h * 0.2);
}

/** Draws a layout made in design px; `unit` = canvas px per design px, (ox, oy) = canvas offset. */
export function drawLayout(g: Ctx, s: TagScene, l: TagLayout, unit: number, ox = 0, oy = 0): void {
  g.save();
  g.translate(ox, oy);
  g.scale(unit, unit);
  for (const [color, width] of [['#000000', 3], ['#ffffff', 1.25]] as const) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    for (const q of l.lines) { g.moveTo(q.x1, q.y1); g.lineTo(q.x2, q.y2); }
    g.stroke();
  }
  for (const q of l.lines) {
    g.beginPath();
    g.arc(q.x2, q.y2, 3, 0, 2 * Math.PI);
    g.fillStyle = '#ffffff';
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = '#000000';
    g.stroke();
  }
  for (const t of l.tags) drawPlate(g, t.x, t.y, t.w, t.h, t.text, s.colors[t.l]);
  for (const b of l.legend) drawPlate(g, b.x, b.y, b.w, b.h, s.tags[b.l], s.colors[b.l]);
  g.restore();
}

/** Layout of the whole picture with a legend strip above it, for files. `unit` = output px per design px. */
export function fileLayout(s: TagScene, width: number, height: number, unit: number, highlight = -1): TagLayout {
  const stageW = width / unit, imageH = height / unit, stageH = imageH + LEGEND_H;
  const view = { rect: { x: 0, y: LEGEND_H / stageH, w: 1, h: imageH / stageH }, stageW, stageH, zoom: { s: 1, x: 0, y: 0 } };
  return layoutTags(s, zoomsOf(s), view, highlight);
}

/**
 * The exported view PNG with tags and leaders. The legend goes on a white strip above the
 * picture, so the file is taller than the source. Written band by band.
 */
export async function exportTaggedPng(
  blob: Blob, engine: EngineClient, values: ValuesParams, opts: { pins?: readonly TagPin[]; lang?: string } = {},
): Promise<Blob> {
  // i18n keeps <html lang> equal to the interface language.
  const lang = opts.lang ?? document.documentElement.lang;
  const scene = await loadScene(engine, values, { lang, pins: opts.pins });
  const bm = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  try {
    const unit = Math.max(1, Math.max(bm.width, bm.height) / 1000);
    const layout = fileLayout(scene, bm.width, bm.height, unit, values.highlight);
    const head = Math.round(LEGEND_H * unit), height = bm.height + head, band = 512;
    const png = new PngWriter(bm.width, height);
    c.width = bm.width;
    for (let y = 0; y < height; y += band) {
      c.height = Math.min(band, height - y);
      const g = c.getContext('2d', { willReadFrequently: true });
      if (!g) throw new Error('canvas');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bm, 0, head - y);
      drawLayout(g, scene, layout, unit, 0, -y);
      await png.addRows(new Uint8Array(g.getImageData(0, 0, c.width, c.height).data.buffer), c.height);
    }
    return await png.finish();
  } finally {
    bm.close();
    c.width = c.height = 0;
  }
}

// --- tags on A4 sheets

export interface SheetTag { point: number; l: number; text: string; x: number; y: number; w: number; h: number }

/**
 * Tags of each sheet, centre and size in paper mm from the page's top-left corner, before any
 * mirroring. A tag is printed only whole. One that fits no sheet is moved inside a sheet while
 * it stays on its own tone, else skipped and counted.
 */
export function sheetTags(
  s: TagScene, sheets: readonly { x: number; y: number; w: number; h: number }[], widthMm: number, marginMm: number, measuredMm = 100,
): { sheets: SheetTag[][]; skipped: number } {
  const f = 100 / measuredMm, aspect = s.height / s.width, heightMm = widthMm * aspect;
  const paper = (text: string) => Math.min(PRINT_TAG.maxW, Math.max(5.4, Array.from(text).length * 1.7 + 1.4));
  const zooms = labelZooms(s.points, aspect, (l) => [(paper(s.tags[l]) + 1) / f, (PRINT_TAG.h + 1) / f]);
  const out: SheetTag[][] = sheets.map(() => []);
  let skipped = 0;
  s.points.forEach((p, point) => {
    if (!(zooms[point] <= widthMm)) return;
    const text = s.tags[p.l], w = paper(text), h = PRINT_TAG.h, aw = w / f, ah = h / f;
    const add = (n: number, ax: number, ay: number) =>
      out[n].push({ point, l: p.l, text, w, h, x: marginMm + f * (ax - sheets[n].x), y: marginMm + f * (ay - sheets[n].y) });
    const cx = p.u * widthMm, cy = p.v * heightMm, eps = 1e-6;
    let done = false;
    sheets.forEach((q, n) => {
      if (cx - aw / 2 >= q.x - eps && cx + aw / 2 <= q.x + q.w + eps && cy - ah / 2 >= q.y - eps && cy + ah / 2 <= q.y + q.h + eps) {
        add(n, cx, cy);
        done = true;
      }
    });
    if (done) return;
    let onSheet = false;
    for (let n = 0; n < sheets.length && !done; n++) {
      const q = sheets[n];
      if (cx + aw / 2 <= q.x || cx - aw / 2 >= q.x + q.w || cy + ah / 2 <= q.y || cy - ah / 2 >= q.y + q.h) continue;
      onSheet = true;
      const x = Math.min(q.x + q.w - aw / 2, Math.max(q.x + aw / 2, cx)), y = Math.min(q.y + q.h - ah / 2, Math.max(q.y + ah / 2, cy));
      if (levelAt(s, x / widthMm, y / heightMm) === p.l) {
        add(n, x, y);
        done = true;
      }
    }
    // A place that no sheet covers at all (single-sheet print) is not a lost tag.
    if (!done && onSheet) skipped++;
  });
  return { sheets: out, skipped };
}

// --- values changed in place (the panel and App hold a $state proxy)

function replaceWith(target: ValuesParams, next: ValuesParams): void {
  if (next === target) return;
  const t = target as unknown as Record<string, unknown>;
  for (const k of Object.keys(t)) if (!(k in next)) delete t[k];
  Object.assign(t, next);
}

/** setLevels on a live object: per-level boundaries, colours, tags and the selection are dropped. */
export const changeLevels = (values: ValuesParams, levels: number) => replaceWith(values, setLevels(values, levels));
/** setScale on a live object: hand-set boundaries follow to the same greys. */
export const changeScale = (values: ValuesParams, scale: Scale) => replaceWith(values, setScale(values, scale));

/** Boundary i after a key press; null = not a key of the control. */
export function keyThreshold(thr: ArrayLike<number>, i: number, key: string, shift = false): number[] | null {
  const step = shift ? 10 : 1;
  const d: Record<string, number> = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -10, PageUp: 10, Home: -256, End: 256 };
  return key in d ? moveThreshold(thr, i, thr[i] + d[key]) : null;
}
