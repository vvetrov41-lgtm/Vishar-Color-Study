<script lang="ts">
  // Vishar Color Study: the working prototype. The engine runs in a Worker; this page holds the
  // interface in three languages (RU/EN/ES). The stage diagnostics stay behind «Диагностика».
  import { onMount, tick, untrack } from 'svelte';
  import { EngineClient } from '../src/client';
  import { labToSrgb } from '../src/core/color';
  import { colorInfo, compareColors, compareVerdict, deltaE2000, hex, valueOf10, type ColorInfo, type CompareVerdict } from '../src/core/colorinfo';
  import { DEFAULT_PALETTE, type Swatch } from '../src/core/palette';
  import { DEFAULT_VIEW, type ViewState } from '../src/core/view';
  import { DEFAULT_TATTOO, SKIN_TONES, type TattooTool } from '../src/core/tattoo';
  import { NEUTRAL, OWN_TONE, skinRgb, tileAt, type Calibration } from '../src/core/skin';
  import { artPool, pickArt, pickInks, pickMixesLater, PICK_CLOSE, shadeName, type PickMatch } from '../src/core/pick';
  import { inSet, nearestPaints, paintAlternatives, parseArtCatalogue, type ArtCatalogue, type ArtPaint, type ArtSet } from '../src/core/artpaints';
  import { findRecipes, matchLevel, MIXABLE_TYPES, type Recipes } from '../src/core/mixing';
  import { loadMine, MAX_MINE, palettePreset, PRESETS, saveMine, setKey } from '../src/core/artpalette';
  import { alternatives, brandInkIds, evenTones, GREY_SERIES, INK_BRANDS, inkById, inkMixRecipes, nearestInks, type InkMix } from '../src/core/pigments';
  import { HINTS } from './hints';
  import { APP_NAME, IOS_BUILD } from '../src/core/appname';
  import { backupProject, laterPerId, isNative, nativeShare } from './native';
  import Editor from './Editor.svelte';
  import Help from './Help.svelte';
  import Print from './Print.svelte';
  import TonePanel from './TonePanel.svelte';
  import TagsLayer from './TagsLayer.svelte';
  import { changeLevels, changeScale, loadScene, exportTaggedPng, type TagPin } from './tone';
  import { DEFAULT_PRINT, normalizeView } from '../src/core/normalize';
  import { basisOf, followEdits } from './print';
  import { History } from './history';
  import { editSummary, isIdentity, NO_EDITS, type PhotoEdits } from '../src/core/edit';
  import { i18n, LANGS, num, needsLangChoice, plural, setLang, t, type Key, type Lang } from './i18n.svelte';
  import { DEFAULT_GRID, gridGeometry, type GridParams } from '../src/core/grid';
  import { askPersist, DRAFT, deleteProject, getProject, inMemory, exportProjectFile, getBlob, importProjectFile, listProjects, renameProject, saveProject, saveView, storageInfo, type ProjectMeta, type StorageInfo } from './projects';
  import type { FullExport, OpenResult, PaletteResult, ParityReport, PickResult, SvgExport, ViewResult } from '../src/types';

  const VERSION = __ENGINE_VERSION__;
  // Built-in examples for everyone; the 12/48 MP synthetic photos only with diagnostics on.
  const SAMPLES = ([
    ['sample.stilllife', 'fixtures/stilllife_1k.png'],
    ['sample.landscape', 'fixtures/landscape_1k.png'],
    ['sample.flash', 'fixtures/flash_1k.png'],
    ['sample.portrait', 'fixtures/portrait_1k.png'],
  ] as Array<[Key, string]>).filter(([, url]) => !IOS_BUILD || url === 'fixtures/flash_1k.png');
  const BIG_SAMPLES: Array<[string, string]> = [
    ['12 MP JPEG', 'samples/synth_12mp.jpg'],
    ['12 MP HEIC', 'samples/synth_12mp.heic'],
    ['48 MP JPEG', 'samples/synth_48mp.jpg'],
    ['48 MP HEIC', 'samples/synth_48mp.heic'],
  ];
  const FIXTURES = Object.fromEntries(['stilllife', 'landscape', 'flash', 'portrait'].map((n) => [n, new URL(`fixtures/${n}_1k.png`, location.href).href]));
  // Stage 1 targets from IMPLEMENTATION_PLAN, section 6.
  const TARGET = { previewMs: 1500, sliderMs: 50, stallMs: 100 };
  // Stage 2 targets: palette ≤ 500 ms, Highlight slider ≤ 50 ms, marker = where the colour is.
  const TARGET2 = { paletteMs: 500, highlightMs: 50, markerDE: 2 };
  // Stage 3 targets: Clustering ≤ 1 s on the working copy, Graph ≤ 3 s with a progress indicator.
  const TARGET3 = { clusteringMs: 1000, graphMs: 3000, drawSliderMs: 50 };
  const TABS = [['original', 'tab.original'], ['palette', 'tab.palette'], ['values', 'tab.values'], ['notan', 'tab.notan'], ['temperature', 'tab.temperature'], ['highlight', 'tab.highlight'], ['simplify', 'tab.simplify'], ['drawing', 'tab.drawing'], ['tattoo', 'tab.tattoo']] as const satisfies ReadonlyArray<readonly [string, Key]>;
  const FULL_VIEWS = ['original', 'values', 'notan', 'temperature', 'highlight'];
  const TOOLS: Array<[TattooTool, Key]> = [['design', 'tool.design'], ['contrast', 'tool.contrast'], ['pigments', 'tool.pigments'], ['lines', 'tool.lines'], ['distance', 'tool.distance'], ['spread', 'tool.spread'], ['skin', 'tool.skin']];
  const SKIN_NAMES = ['I', 'II', 'III', 'IV', 'V', 'VI'];
  const toneName = (k: number) => (k === OWN_TONE ? t('skin.ownTone') : t('skin.toneN', { n: SKIN_NAMES[k] }));
  // Calibration sliders of the skin tool: key, label, min, max, unit.
  const CAL: Array<[keyof Calibration, Key, number, number, string]> = [
    ['brightness', 'cal.brightness', -40, 40, ''], ['contrast', 'cal.contrast', 50, 200, '%'], ['shadows', 'cal.shadows', -40, 40, ''],
    ['highlights', 'cal.highlights', -40, 40, ''], ['saturation', 'cal.saturation', 0, 200, '%'], ['warmth', 'cal.warmth', -30, 30, ''],
  ];
  const ART_TYPES: Array<[string, Key]> = [['acrylic', 'art.acrylic'], ['oil', 'art.oil'], ['water-mixable-oil', 'art.wmOil'], ['watercolor', 'art.watercolor'], ['gouache', 'art.gouache'], ['acrylic-gouache', 'art.acrylicGouache'], ['soft-pastel', 'art.softPastel'], ['alcohol-marker', 'art.alcoholMarker'], ['colored-pencil', 'art.coloredPencil']];
  const TEMP_KEY: Record<string, Key> = { 'тёплый': 'temp.warm', 'холодный': 'temp.cool', 'нейтральный': 'temp.neutral' };
  const WHY_KEY: Record<string, Key> = { 'тот же состав': 'art.samePigments', 'близкий цвет': 'art.closeColor' };

  /** Plain colour name in the interface language. */
  function colorLabel(c: ColorInfo): string {
    const p = c.nameParts;
    return t('color.name', { base: t(`hue.${p.base}` as Key), tone: p.tone ? t(`hueTone.${p.tone}` as Key) : '', muted: p.muted ? t('hue.muted') : '' })
      .replace(/\s+/g, ' ').trim();
  }

  /** The A/B verdict as one sentence in the interface language. */
  function verdictText(v: CompareVerdict): string {
    const de = t(v.opposite ? 'cmp.de.opposite' : (`cmp.de.${v.dE}` as Key));
    if (v.dE === 'same') return t('cmp.sentenceSame', { de });
    const part = (k: string, p: CompareVerdict['value']) => t((p.step ? `cmp.${k}.${p.step}.${p.dir > 0 ? 'up' : 'down'}` : `cmp.${k}.0`) as Key);
    return t('cmp.sentence', { de, parts: [part('v', v.value), part('w', v.warmth), part('c', v.chroma)].join(i18n.lang === 'ja' ? '、' : ', ') });
  }

  // Engine and storage errors come in Russian from the core: known ones are shown translated.
  const ERRORS: Array<[RegExp, Key]> = [
    [/WebGL-контекст потерян/, 'err.glLost'], [/WebGL2 недоступен/, 'err.noWebgl'], [/не удалось декодировать|could not be decoded|decode/i, 'err.decode'],
    [/нечего экспортировать/, 'err.nothing'], [/не хватило памяти/, 'err.memory'], [/SVG есть только/, 'err.svgOnly'],
    [/прозрачный PNG есть только/, 'err.svgOnly'], [/трафарет делается/, 'err.stencilTab'], [/в полном размере экспортируются/, 'err.fullOnly'],
    [/это не файл проекта/, 'err.notProject'], [/файл проекта обрезан/, 'err.truncated'], [/проект не найден|нет файла проекта/, 'err.projectMissing'],
    [/в проекте нет фото/, 'err.projectEmpty'], [/QuotaExceeded|quota/i, 'err.quota'],
  ];
  function errText(e: unknown): string {
    const m = String((e as Error)?.message ?? e);
    const hit = ERRORS.find(([re]) => re.test(m));
    return hit ? t(hit[1]) : m;
  }

  // Diagnostics (stage targets, GPU/CPU parity, JSON report) are for checks on a device, not for
  // everyday work: hidden unless turned on in the footer or with ?debug=1.
  const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} };
  // The App Store build has no diagnostics at all.
  let debug = $state(!IOS_BUILD && (params.get('debug') === '1' || lsGet('vishar.debug') === '1'));
  function toggleDebug() { debug = !debug; lsSet('vishar.debug', debug ? '1' : null); }

  // Opened from the home screen already: the install step has nothing to say.
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  let help = $state(false);
  let helpAbout = $state(false);

  // Drawing grid: on screen over the photo and, when asked, burnt into the exported PNG.
  type GridColor = 'white' | 'black' | 'accent';
  const GRID_RGB: Record<GridColor, [number, number, number]> = { white: [255, 255, 255], black: [0, 0, 0], accent: [234, 88, 12] };
  type GridUi = Omit<GridParams, 'color' | 'widthCm'> & { on: boolean; color: GridColor; inExport: boolean };
  const GRID0: GridUi = { ...DEFAULT_GRID, on: false, color: 'white', inExport: true };
  let grid = $state<GridUi>((() => { try { return { ...GRID0, ...JSON.parse(lsGet('vishar.grid') ?? '{}'), on: false }; } catch { return { ...GRID0 }; } })());
  let gridOpen = $state(false);
  $effect(() => { lsSet('vishar.grid', JSON.stringify($state.snapshot(grid))); });
  const SIZES = [1, 3, 5, 11];
  const KINDS = [['dominant', 'Dominant'], ['range', 'Range'], ['accents', 'Accents']] as const;
  type Kind = (typeof KINDS)[number][0];

  let canvas: HTMLCanvasElement;
  let box: HTMLDivElement;
  let hcanvas: HTMLCanvasElement | undefined = $state();
  let engine: EngineClient | null = $state(null);
  let error = $state('');
  let busy = $state('');
  let vs: ViewState = $state(structuredClone(DEFAULT_VIEW));
  let opened: (OpenResult & { label: string; bytes: number; firstFrameMs: number; stallMs: number }) | null = $state(null);
  let last: ViewResult | null = $state(null);
  let slider = $state({ n: 0, max: 0, sum: 0, samples: [] as number[] });
  let stall = $state({ max: 0 });
  let parity: ParityReport | null = $state(null);
  let lastBlob: { blob: Blob; label: string; edits?: PhotoEdits } | null = null;

  // Stage 2: pipette, palette, colour card, compare, Highlight.
  let stageW = $state(0);
  let stageH = $state(0);

  // Full screen: the stage covers the window; two fingers (or the wheel, or ± buttons) zoom
  // and pan. One finger keeps its usual job (pipette, level, tile), so a tap still picks.
  let full = $state(false);
  let zoom = $state({ s: 1, x: 0, y: 0 });
  const ZOOM_MAX = 12;
  let gestured = $state(false);
  const touches = new Map<number, { x: number; y: number }>();
  let gesture: { d: number; mx: number; my: number; z: { s: number; x: number; y: number } } | null = null;
  // The first finger of a pinch lands alone and already picks: the pinch puts the pick back.
  // The same for a Values level and a skin tile. A pinch consumes every finger in it: until
  // all are lifted, nothing picks, and answers still in flight are dropped.
  let beforePick: { picked: PickResult | null; current: { info: ColorInfo; from: string } | null; target: ViewState['highlight']['target']; level: number; skin: ViewState['tattoo']['skin'] } | null = null;
  let consumed = false;
  let pinches = 0;
  function clampZoom(z: { s: number; x: number; y: number }) {
    const s = Math.min(ZOOM_MAX, Math.max(1, z.s));
    return { s, x: Math.min(0, Math.max(stageW - stageW * s, z.x)), y: Math.min(0, Math.max(stageH - stageH * s, z.y)) };
  }
  /** Zoom by k around a point of the stage (CSS px), keeping that point under the finger. */
  function zoomAt(k: number, px = stageW / 2, py = stageH / 2) {
    const z = zoom, s = Math.min(ZOOM_MAX, Math.max(1, z.s * k)), cx = (px - z.x) / z.s, cy = (py - z.y) / z.s;
    zoom = clampZoom({ s, x: px - cx * s, y: py - cy * s });
  }
  function setFull(on: boolean) {
    full = on;
    zoom = { s: 1, x: 0, y: 0 };
    touches.clear();
    gesture = null;
    consumed = false;
    gestured = false;
    release();
    document.body.classList.toggle('noscroll', on);
  }
  // A new stage size (panel height, rotation) keeps the picture within bounds.
  // The point in the middle stays in the middle.
  let stageWas: [number, number] = [0, 0];
  $effect(() => {
    const w = stageW, h = stageH;
    untrack(() => {
      const [pw, ph] = stageWas, z = zoom;
      if (!w || !h) return;
      stageWas = [w, h];
      if (z.s === 1 || !pw) { zoom = clampZoom(z); return; }
      const cx = (pw / 2 - z.x) / z.s / pw, cy = (ph / 2 - z.y) / z.s / ph;
      zoom = clampZoom({ s: z.s, x: w / 2 - cx * w * z.s, y: h / 2 - cy * h * z.s });
    });
  });
  function stagePoint(e: PointerEvent | WheelEvent) {
    const r = box.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function gestureStart() {
    const [a, b] = [...touches.values()];
    gesture = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, z: { ...zoom } };
    consumed = true;
    gestured = true;
    pinches++;
    release();
    if (beforePick) {
      const b = beforePick;
      ({ picked, current } = b);
      if (vs.highlight.target !== b.target) vs.highlight = { ...vs.highlight, target: b.target };
      if (vs.values.highlight !== b.level) vs.values.highlight = b.level;
      if (vs.tattoo.skin !== b.skin) vs.tattoo.skin = b.skin;
      beforePick = null;
    }
  }
  /**
   * iOS reads a tap-and-hold on the photo as «select text» and marks the controls around it.
   * Cancelling the touch stops that; pointer events still arrive. Buttons keep their click.
   */
  function noCallout(node: HTMLElement) {
    const stop = (e: TouchEvent) => { if (!(e.target as Element).closest('button, input, [role=button]')) e.preventDefault(); };
    node.addEventListener('touchstart', stop, { passive: false });
    return { destroy: () => node.removeEventListener('touchstart', stop) };
  }
  // A mouse has one finger, and it is the pipette: the picture moves with the middle button,
  // Space+drag, a sideways wheel or the arrows.
  const PAN_STEP = 40;
  let spaceHeld = false;
  let drag: { id: number; x: number; y: number } | null = null;
  function panBy(dx: number, dy: number) {
    zoom = clampZoom({ s: zoom.s, x: zoom.x + dx, y: zoom.y + dy });
    gestured = true;
  }
  function keyUp(e: KeyboardEvent) { if (e.key === ' ') spaceHeld = false; }
  function stageDown(e: PointerEvent) {
    // Buttons and tags over the photo keep their own pointer.
    if (!opened || (e.target as Element).closest('input, .hud, .fsbar, .fsbtn, .wipe')) return;
    if (e.pointerType === 'mouse' && (e.button === 1 || (e.button === 0 && spaceHeld))) {
      e.preventDefault();
      e.stopPropagation();
      box.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, ...stagePoint(e) };
      return;
    }
    touches.set(e.pointerId, stagePoint(e));
    if (touches.size === 1) beforePick = { picked, current, target: vs.highlight.target, level: vs.values.highlight, skin: vs.tattoo.skin };
    if (touches.size === 2) gestureStart();
  }
  function stageMove(e: PointerEvent) {
    if (drag?.id === e.pointerId) {
      const p = stagePoint(e);
      panBy(p.x - drag.x, p.y - drag.y);
      drag = { id: drag.id, ...p };
      return;
    }
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, stagePoint(e));
    if (!gesture || touches.size < 2) return;
    const [a, b] = [...touches.values()], g = gesture;
    const s = Math.min(ZOOM_MAX, Math.max(1, g.z.s * Math.hypot(a.x - b.x, a.y - b.y) / g.d));
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, cx = (g.mx - g.z.x) / g.z.s, cy = (g.my - g.z.y) / g.z.s;
    zoom = clampZoom({ s, x: mx - cx * s, y: my - cy * s });
  }
  function stageUp(e: PointerEvent) {
    if (drag?.id === e.pointerId) { drag = null; return; }
    touches.delete(e.pointerId);
    if (touches.size < 2) gesture = null;
    if (touches.size === 2) gestureStart();
    if (touches.size === 0) consumed = false;
  }
  function stageWheel(e: WheelEvent) {
    if (!opened) return;
    e.preventDefault();
    if (e.shiftKey) { panBy(-(e.deltaX || e.deltaY), 0); return; }
    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) { panBy(-e.deltaX, -e.deltaY); return; }
    const p = stagePoint(e);
    gestured = true;
    zoomAt(Math.exp(-e.deltaY * 0.002), p.x, p.y);
  }
  function fullKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (shelf && e.key === 'Escape' && !ask) { shelf = false; return; }
    if (!opened || help || ask || editing || (e.target as Element)?.closest?.('input, select, textarea, dialog')) return;
    if (e.key === ' ' && !(e.target as Element)?.closest?.('button, [role=button], [role=slider], a, summary, label')) {
      spaceHeld = true;
      e.preventDefault();
      return;
    }
    const arrow = ({ ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key];
    // The wipe, the tone bounds and the tags take their own arrows first.
    if (arrow && zoom.s > 1 && !e.defaultPrevented) {
      e.preventDefault();
      panBy(arrow[0] * PAN_STEP, arrow[1] * PAN_STEP);
      return;
    }
    if (e.key === 'Escape' && full) setFull(false);
    else if (e.key === '+' || e.key === '=') zoomAt(1.5);
    else if (e.key === '-') zoomAt(1 / 1.5);
    else if (e.key === '0') zoom = { s: 1, x: 0, y: 0 };
  }
  // Page section: a view of the engine, or the palette (shown over the original).
  type Section = (typeof TABS)[number][0];
  let section = $state<Section>('original');
  // Five sections (B4). A mode shows its last used view; «Печать» prints the view on screen.
  type Mode = 'photo' | 'study' | 'color' | 'tattoo' | 'print';
  // «Editor» is a tab but not a mode: it lays the editor sheet over the section you are in, which stays put.
  const MODES: Array<[Mode | 'edit', Key, string]> = [
    ['photo', 'mode.photo', 'M4 6h16v13H4z M4 16l5-5 4 4 3-3 4 4 M15.5 9.5h.01'],
    ['edit', 'mode.edit', 'M6 2v16h16 M2 6h16v16'],
    ['study', 'mode.study', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 3v18 M12 8h7 M12 12h9 M12 16h7'],
    ['color', 'mode.color', 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z'],
    ['tattoo', 'mode.tattoo', 'M14 4l6 6-9 9-5 1 1-5z M12 6l6 6'],
    ['print', 'mode.print', 'M7 9V3h10v6 M7 18H4v-8h16v8h-3 M7 14h10v7H7z'],
  ];
  const STUDY: Section[] = ['values', 'notan', 'temperature', 'simplify', 'drawing'];
  const COLOR: Section[] = ['palette', 'highlight'];
  let printing = $state(false);
  // Drawing is one view with two doors: «Разбор», and a tool row entry in «Тату». The flag only says
  // which door was used; the parameters and exports are the same vs.drawing either way.
  let drawingInTattoo = $state(false);
  const tattooDrawing = $derived(section === 'drawing' && drawingInTattoo);
  let lastTattoo: 'tattoo' | 'drawing' = 'tattoo';
  const mode: Mode = $derived(printing ? 'print' : section === 'original' ? 'photo' : COLOR.includes(section) ? 'color' : section === 'tattoo' || tattooDrawing ? 'tattoo' : 'study');
  const tip: Key | undefined = $derived.by(() => {
    if (tips.off) return undefined;
    const list: Key[] = mode === 'photo' ? ['tip.tap', 'tip.study']
      : mode === 'color' ? (IOS_BUILD ? ['tip.loupe'] : ['tip.loupe', 'tip.palette'])
      : mode === 'tattoo' ? ['tip.width']
      : mode === 'print' ? ['tip.print', 'tip.sheets']
      : section === 'values' ? ['tip.tones', 'tip.bounds', 'tip.tags'] : section === 'notan' ? ['tip.notan'] : [];
    return list.find((k) => !tips.seen.includes(k));
  });
  let lastStudy: Section = 'values', lastColor: Section = 'palette';
  $effect(() => {
    if (section === 'tattoo' || tattooDrawing) lastTattoo = tattooDrawing ? 'drawing' : 'tattoo';
    else if (STUDY.includes(section)) lastStudy = section;
    else if (COLOR.includes(section)) lastColor = section;
  });
  function goMode(m: Mode | 'edit') {
    if (m === 'edit') { if (!working) { hint = null; editing = true; } return; }
    keepScroll();
    printing = m === 'print';
    hint = null;
    setWipe(null);
    if (m === 'print') { if (panel === 'min') panel = 'half'; return; }
    if (m === 'tattoo' && lastTattoo === 'drawing') openTattooDrawing();
    else openSection(m === 'photo' ? 'original' : m === 'study' ? lastStudy : m === 'color' ? lastColor : 'tattoo');
  }
  function openTattooDrawing() {
    openSection('drawing');
    drawingInTattoo = true;
  }
  function openTool(k: TattooTool) {
    vs.tattoo.tool = k;
    vs.tattoo.pigments.focus = -1;
    openSection('tattoo');
  }
  /** From the drawing straight to «Линии», reading these same lines. */
  function checkDrawingLines() {
    vs.tattoo.lines.source = 'drawing';
    openTool('lines');
  }
  function goSection(v: Section) {
    printing = false;
    openSection(v);
  }
  const strip = $derived(mode === 'study' ? STUDY : mode === 'color' ? COLOR : []);
  const tabKey = (v: Section) => TABS.find(([k]) => k === v)![1];

  // Bottom panel: three heights (B4). Short screens start collapsed.
  type Panel = 'min' | 'half' | 'full';
  let panel = $state<Panel>(innerHeight < 700 && innerWidth < 700 ? 'min' : 'half');
  let grabY: number | null = null;
  function grabDown(e: PointerEvent) { grabY = e.clientY; (e.currentTarget as Element).setPointerCapture(e.pointerId); }
  function grabUp(e: PointerEvent) {
    if (grabY === null) return;
    const d = e.clientY - grabY, order: Panel[] = ['min', 'half', 'full'], k = order.indexOf(panel);
    grabY = null;
    if (Math.abs(d) < 24) panel = order[(k + 1) % 3];
    else panel = order[Math.min(2, Math.max(0, k + (d < 0 ? 1 : -1)))];
  }
  function grabKey(e: KeyboardEvent) {
    const order: Panel[] = ['min', 'half', 'full'], k = order.indexOf(panel);
    if (e.key === 'ArrowUp') panel = order[Math.min(2, k + 1)];
    else if (e.key === 'ArrowDown') panel = order[Math.max(0, k - 1)];
    else if (e.key === 'Enter' || e.key === ' ') panel = order[(k + 1) % 3];
    else return;
    e.preventDefault();
  }
  // Projects list: a layer over the whole screen.
  let shelf = $state(false);

  // Before/after wipe: left of the handle is the untouched photo. null = off.
  let wipe = $state<number | null>(null);
  function setWipe(x: number | null) {
    wipe = x;
    void engine?.setWipe(x);
  }
  const wipeLeft = $derived.by(() => {
    if (wipe === null || !last) return 0;
    // The handle stays reachable when its line is off screen.
    return Math.min(stageW - 22, Math.max(22, (last.rect.x + wipe * last.rect.w) * stageW * zoom.s + zoom.x));
  });
  function wipeDrag(e: PointerEvent) {
    if (!last || !(e.buttons || e.type === 'pointerdown')) return;
    e.stopPropagation();
    if (e.type === 'pointerdown') (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const r = box.getBoundingClientRect(), x = (e.clientX - r.left - zoom.x) / zoom.s / stageW;
    setWipe(Math.min(1, Math.max(0, (x - last.rect.x) / last.rect.w)));
  }
  function wipeKey(e: KeyboardEvent) {
    const d = e.key === 'ArrowLeft' ? -0.02 : e.key === 'ArrowRight' ? 0.02 : 0;
    if (!d || wipe === null) return;
    e.preventDefault();
    setWipe(Math.min(1, Math.max(0, wipe + d)));
  }
  // Holding «Оригинал» shows the untouched photo until released.
  let held: number | null | undefined;
  function hold(on: boolean) {
    if (on && held === undefined) { held = wipe; void engine?.setWipe(1); }
    else if (!on && held !== undefined) { void engine?.setWipe(held); held = undefined; }
  }

  // Tone tags (T4-T7): hand-placed tags belong to the current working copy.
  let pins = $state<TagPin[]>([]);
  // The name of the picture itself; the step labels name the results taken into work.
  let photoName = $state('');
  let tagsOn = $state(true);
  let photoGen = $state(0);

  // A tap on the photo: picks the level in Values, the target in Highlight, a colour elsewhere.
  // Only where a tap means something: a colour on the original or palette, the target in Highlight,
  // the level in Values, the pigment in Тату → Пигменты. Elsewhere a tap does nothing.
  const tool: 'pipette' | 'level' | 'none' = $derived(
    section === 'original' || section === 'palette' || section === 'highlight' || (section === 'tattoo' && vs.tattoo.tool === 'pigments') ? 'pipette'
      : section === 'values' ? 'level' : 'none');
  const inkPipette = $derived(section === 'tattoo' && vs.tattoo.tool === 'pigments');

  // Work chain: the original, then each result taken into work. A result becomes the photo every
  // section works on (at working-copy resolution), so e.g. pigments follow a calibrated version.
  let chain: Array<{ label: string; blob: Blob; edits?: PhotoEdits }> = $state([]);
  // Editor (crop, turn, colour): edits belong to the photo at the top of the chain. A result
  // taken into work already has them baked in, so its own edits start empty.
  let editing = $state(false);
  let editMsg = $state('');
  // A running print export reads the photo from the engine: nothing may replace it until it ends.
  // Counted here, not in Print: the export outlives that screen when you switch tabs.
  let exporting = $state(0);
  const working = $derived(!!busy || exporting > 0);
  function lockPrint() {
    exporting++;
    let held = true;
    return () => { if (held) { held = false; exporting--; } };
  }
  /** After the editor closes, the focus goes back to its tab, unless you have moved on. */
  async function focusEditorTab() {
    await tick();
    if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>('.modes [data-mode=edit]')?.focus({ preventScroll: true });
  }
  const topEdits = $derived(chain[chain.length - 1]?.edits ?? NO_EDITS);
  const editList = $derived(editSummary(chain[chain.length - 1]?.edits).map((k) => t(`edit.sum.${k}` as Key)).join(', '));

  async function applyEdits(next: PhotoEdits) {
    editing = false;
    const top = chain[chain.length - 1];
    if (!top || !engine) return;
    const ed = isIdentity(next) ? undefined : next;
    if (JSON.stringify(ed ?? null) === JSON.stringify(top.edits ?? null)) return;
    const hadPalette = !!palette;
    const was = $state.snapshot(top.edits ?? NO_EDITS) as PhotoEdits, width = vs.tattoo.widthCm * 10;
    await openBlob(top.blob, top.label, true, ed, t('busy.edit'));
    if (error) return;
    chain = [...chain.slice(0, -1), { ...top, edits: ed }];
    if (opened) {
      const { width: w, height: h } = opened.info, print = $state.snapshot(vs.print) ?? DEFAULT_PRINT;
      const next = followEdits({ ...print, basis: basisOf(was, w, h, width) }, ed ?? NO_EDITS, w, h, width);
      if (next) { vs.print = next.settings; vs.tattoo.widthCm = Math.round(next.widthMm) / 10; }
    }
    // Everything tied to pixels of the old working copy is recomputed or dropped.
    palette = null; markerCheck = null; current = null; picked = null; loupeAt = null;
    vs.values.highlight = -1;
    vs.tattoo.pigments.focus = -1;
    zoom = { s: 1, x: 0, y: 0 };
    editMsg = ed ? t('edit.applied', { list: editSummary(ed).map((k) => t(`edit.sum.${k}` as Key)).join(', ') }) : '';
    if (hadPalette) {
      await runPalette();
      editMsg = [editMsg, t('edit.markers')].filter(Boolean).join(' · ');
    }
    void saveChain();
  }

  /** Step names are stored as keys (`notan`, `tattoo:skin`) and shown in the current language. */
  function stepName(): string {
    const v = section === 'palette' ? 'original' : vs.view;
    return v === 'tattoo' ? `tattoo:${vs.tattoo.tool}` : v;
  }
  function stepLabel(k: string): string {
    if (k === 'original' || k === 'Оригинал') return t('tab.original');
    const tab = TABS.find(([v]) => v === k);
    if (tab) return t(tab[1]);
    if (k.startsWith('tattoo:')) {
      const tool = TOOLS.find(([v]) => v === k.slice(7));
      return `${t('tab.tattoo')}: ${tool ? t(tool[1]) : k.slice(7)}`;
    }
    return k; // projects saved before the translation keep their Russian labels
  }

  /** Takes what is on screen into work and goes back to «Оригинал» showing it. */
  async function commit() {
    if (!engine || !opened) return;
    const full = opened.edited ?? opened.info, work = opened.work;
    if (work.width < full.width || work.height < full.height) {
      const text = t('ask.commitSize', { w: work.width, h: work.height, fw: full.width, fh: full.height });
      if ((await question({ text, ok: t('chain.commit') })) !== 'ok') return;
    }
    try {
      busy = t('busy.commit');
      const blob = await engine.exportWork(), name = stepName();
      vs.tattoo.pigments.focus = -1;
      vs.tattoo.tool = 'design';
      lastTattoo = 'tattoo';
      await openBlob(blob, name, true);
      chain = [...chain, { label: name, blob }];
      palette = null; current = null; picked = null;
      openSection('original');
      void saveChain();
    } catch (e) {
      error = errText(e);
      busy = '';
    }
  }

  /** One step back along the chain, or back to the original. */
  async function stepBack(toStart = false) {
    if (chain.length < 2) return;
    const next = toStart ? chain.slice(0, 1) : chain.slice(0, -1), top = next[next.length - 1];
    await openBlob(top.blob, top.label, true, top.edits);
    chain = next;
    editMsg = '';
    palette = null; current = null; picked = null;
    void saveChain();
  }

  // Service Worker version, to see that the offline copy matches this build.
  let swInfo = $state<{ version: string; precached: number } | null>(null);
  if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.version) swInfo = e.data; });
    void navigator.serviceWorker.ready.then((r) => r.active?.postMessage('version'));
  }

  // Projects (stage 5): the chain and view settings saved on the device, autosaved while open.
  let project = $state<{ id: string; name: string } | null>(null);
  let projects = $state<ProjectMeta[]>([]);
  let storage = $state<StorageInfo | null>(null);
  let projectMsg = $state('');
  let loadingProject = false;

  const thumbs = new Map<string, { at: number; url: string }>();
  function thumbUrl(p: ProjectMeta) {
    const old = thumbs.get(p.id);
    if (old?.at === p.updated) return old.url;
    if (old) URL.revokeObjectURL(old.url);
    const url = URL.createObjectURL(p.thumb!);
    thumbs.set(p.id, { at: p.updated, url });
    return url;
  }
  const stepsWord = (n: number) => plural(n, 'steps');

  async function refreshProjects() {
    try {
      projects = await listProjects();
      storage = await storageInfo();
    } catch (e) {
      projectMsg = t('proj.storageError', { e: errText(e) });
    }
  }

  /**
   * The chain for saving. Not $state.snapshot: it structured-clones each Blob into a new object,
   * so the store no longer recognised saved images and rewrote (and deleted) them on every save.
   */
  function plainChain() {
    return chain.map((c) => ({ label: c.label, blob: c.blob, edits: c.edits ? ($state.snapshot(c.edits) as PhotoEdits) : undefined }));
  }

  async function saveChain() {
    if (!project || !chain.length) return;
    const id = project.id, name = project.name, steps = plainChain(), view = $state.snapshot(vs), extra = extraState();
    await queued(async () => { await saveProject({ id, name, chain: steps, view, extra }); mirrorNow(id); });
    await refreshProjects();
  }

  async function newProject() {
    if (!opened || !chain.length) return;
    busy = t('busy.saveProject');
    saving = true;
    clearTimeout(viewTimer);
    try {
      // Asked once, on the first save: without it Safari may clear the data after 7 days unused.
      if (storage && !storage.persisted) await askPersist();
      const name = photoName.split('/').pop()!.replace(/\.[a-z0-9]+$/i, '') || t('proj.defaultName');
      const m = await saveProject({ name, chain: plainChain(), view: $state.snapshot(vs), extra: extraState() });
      mirrorNow(m.id);
      lsSet(LAST_KEY, m.id);
      await forgetDraft();
      project = { id: m.id, name: m.name };
      projectMsg = t('proj.saved', { name: m.name });
      await refreshProjects();
    } catch (e) {
      projectMsg = t('proj.saveFailed', { e: errText(e) });
    } finally {
      saving = false;
      busy = '';
    }
  }

  async function openProject(p: ProjectMeta) {
    busy = t('busy.openProject', { name: p.name });
    try {
      const steps = await Promise.all(p.steps.map(async (s) => ({ label: s.label, blob: await getBlob(s.key), edits: s.edits })));
      if (!steps.length) throw new Error('в проекте нет фото');
      loadingProject = true;
      // Undo and autosave may delete stored files: the chain keeps its images in memory.
      for (const s of steps) s.blob = await inMemory(s.blob);
      const top = steps[steps.length - 1];
      await openBlob(top.blob, top.label, false, top.edits);
      const view = normalizeView(p.view);
      Object.assign(vs, view);
      vs.print = view.print;
      section = (TABS.some(([k]) => k === vs.view) ? vs.view : 'original') as Section;
      drawingInTattoo = false;
      lastTattoo = 'tattoo';
      chain = steps;
      project = p.id === DRAFT ? null : { id: p.id, name: p.name };
      if (project) { photoName = p.name; await forgetDraft(); }
      else photoName = p.name || photoName;
      lsSet(LAST_KEY, project?.id ?? null);
      await apply();
      await restoreExtra(p.extra);
      history.clear();
      shelf = false;
      projectMsg = '';
    } catch (e) {
      projectMsg = t('proj.openFailed', { e: errText(e) });
    } finally {
      loadingProject = false;
      busy = '';
    }
  }

  async function removeProject(p: ProjectMeta) {
    if ((await question({ text: t('proj.confirmDelete', { name: p.name }), ok: t('proj.delete'), danger: true })) !== 'ok') return;
    if (project?.id === p.id) {
      // The images may be backed by files about to be deleted: read them into memory first.
      busy = t('busy.saveProject');
      try {
        project = null;
        chain = await Promise.all(chain.map(async (c) => ({ ...c, blob: new Blob([await c.blob.arrayBuffer()], { type: c.blob.type }) })));
        const top = chain[chain.length - 1];
        if (top) await openBlob(top.blob, top.label, true, top.edits ? ($state.snapshot(top.edits) as PhotoEdits) : undefined);
      } finally {
        busy = '';
      }
    }
    if (lsGet(LAST_KEY) === p.id) lsSet(LAST_KEY, null);
    await queued(() => deleteProject(p.id));
    await refreshProjects();
  }

  async function renameCurrent(name: string) {
    if (!project || !name.trim()) return;
    await renameProject(project.id, name.trim());
    project = { ...project, name: name.trim() };
    await refreshProjects();
  }

  // In the iOS app a saved project also lands in Files as a .vishar, outside the web storage.
  async function mirror(id: string) {
    if (!isNative() || id === DRAFT) return;
    try { await backupProject(id, await exportProjectFile(id)); } catch (e) { console.warn('backup failed', e); }
  }
  // In line with the other writes, without touching the «not saved» mark: mirror never rejects.
  function mirrorNow(id: string) {
    writes = writes.then(() => mirror(id));
  }
  const viewMirror = laterPerId(mirrorNow, 3000);

  async function shareProject(p: ProjectMeta) {
    const f = await exportProjectFile(p.id);
    await shareFile(f.blob, f.name);
  }

  async function onProjectFile(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const m = await importProjectFile(f);
      await refreshProjects();
      if (await mayReplace()) await openProject(m);
    } catch (err) {
      projectMsg = t('proj.importFailed', { e: errText(err) });
      if (!shelf) error = projectMsg;
    } finally {
      (e.target as HTMLInputElement).value = '';
    }
  }

  // Palette settings and the A/B colours travel with a project and the draft.
  function extraState() {
    return { palette: palette ? $state.snapshot(pparams) : null, a: compareA?.codes.HEX ?? null, b: compareB?.codes.HEX ?? null, pins: $state.snapshot(pins) };
  }
  async function restoreExtra(raw: unknown) {
    const x = (raw ?? {}) as { palette?: Record<string, unknown> | null; a?: unknown; b?: unknown; pins?: unknown };
    const unit = (v: unknown) => typeof v === 'number' && v >= 0 && v < 1;
    pins = (Array.isArray(x.pins) ? (x.pins as TagPin[]) : []).filter((p) => p && unit(p.u) && unit(p.v) && unit(p.fu) && unit(p.fv)).slice(0, 100).map(({ u, v, fu, fv }) => ({ u, v, fu, fv }));
    const info = (h: unknown) => (typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h)
      ? colorInfo([1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)) as [number, number, number]) : null);
    compareA = info(x.a);
    compareB = info(x.b);
    if (x.palette) {
      const p = { ...DEFAULT_PALETTE };
      for (const k of ['dominant', 'range', 'accents', 'mergeDE'] as const) {
        const v = x.palette[k];
        if (typeof v === 'number' && v >= 0 && v <= 20) p[k] = v;
      }
      pparams = p;
      await runPalette();
    }
  }

  // Autosave (B6), a moment after the last change: into the open project, else into the draft.
  let viewTimer: ReturnType<typeof setTimeout> | undefined;
  const LAST_KEY = 'vishar.lastProject';
  let writes: Promise<void> = Promise.resolve();
  let saving = false;
  let draftFailed = $state(false);
  /** One write to the device at a time, in order; a failure shows «not saved». */
  function queued(fn: () => Promise<unknown>): Promise<void> {
    return (writes = writes.then(fn).then(() => { draftFailed = false; }, () => { draftFailed = true; }));
  }
  const forgetDraft = () => queued(() => deleteProject(DRAFT));
  function saveNow() {
    clearTimeout(viewTimer);
    if (!chain.length || loadingProject || saving) return;
    const view = $state.snapshot(vs), extra = extraState(), id = project?.id;
    if (id) { void queued(async () => { await saveView(id, view, extra); viewMirror.schedule(id); }); return; }
    const steps = plainChain(), name = photoName;
    void queued(() => saveProject({ id: DRAFT, name, chain: steps, view, extra }));
  }
  $effect(() => {
    $state.snapshot(vs);
    void [project?.id, chain, palette, compareA, compareB, pins];
    clearTimeout(viewTimer);
    viewTimer = setTimeout(() => untrack(saveNow), 600);
  });
  async function restoreDraft() {
    if (params.get('draft') === '0') return;
    const d = await getProject(DRAFT).catch(() => undefined);
    const last = lsGet(LAST_KEY);
    const p = d ?? (last ? await getProject(last).catch(() => undefined) : undefined);
    if (p && !opened && !busy) await openProject(p);
  }

  // Undo and redo (B6): view settings and the work chain.
  type Snap = { view: string; chain: typeof chain; section: Section; pins: TagPin[] };
  const history = new History<Snap>();
  let histFlags = $state({ undo: false, redo: false });
  let travelling = false;
  let histTimer: ReturnType<typeof setTimeout> | undefined;
  const chainKey = (c: typeof chain) => c.map((x) => `${x.label}:${x.blob.size}:${JSON.stringify(x.edits ?? null)}`).join('|');
  const flags = () => (histFlags = { undo: history.canUndo, redo: history.canRedo });
  function record() {
    clearTimeout(histTimer);
    if (!chain.length || travelling || loadingProject || busy) return;
    const view = JSON.stringify(vs);
    const tags = $state.snapshot(pins) as TagPin[];
    // The print basis is bookkeeping the print screen adds on its own: not a change to undo.
    const key = JSON.stringify({ ...vs, print: { ...DEFAULT_PRINT, ...vs.print, basis: undefined } });
    history.push(`${key}|${section}|${chainKey(chain)}|${JSON.stringify(tags)}`, { view, chain: [...chain], section, pins: tags });
    flags();
  }
  $effect(() => {
    JSON.stringify(vs);
    void [chain, section, busy, pins];
    clearTimeout(histTimer);
    histTimer = setTimeout(() => untrack(record), 400);
  });
  async function travel(redo = false) {
    if (travelling || working) return;
    record();
    const to = redo ? history.redo() : history.undo();
    flags();
    if (!to) return;
    travelling = true;
    try {
      const view = JSON.parse(to.view) as ViewState;
      if (chainKey(to.chain) !== chainKey(chain)) {
        const top = to.chain[to.chain.length - 1];
        await openBlob(top.blob, top.label, true, top.edits);
        chain = to.chain;
        palette = null; current = null; picked = null;
        void saveChain();
      }
      Object.assign(vs, view);
      vs.print = view.print;
      for (const k of ['manual', 'tags', 'mapColors'] as const) if (!(k in view.values)) delete vs.values[k];
      pins = to.pins;
      section = to.section;
      await tick();
      await apply();
    } finally {
      travelling = false;
    }
  }

  // Live previews for the view strip (B5), a moment after the last change.
  let thumbs2 = $state<Record<string, ImageBitmap>>({});
  let thumbTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const view = $state.snapshot(vs) as ViewState, views = [...strip].filter((v) => v !== 'palette') as ViewState['view'][];
    const gen = photoGen;
    clearTimeout(thumbTimer);
    if (!engine || !gen || !views.length) return;
    thumbTimer = setTimeout(() => {
      void engine!.thumbnails(view, views).then((list) => {
        const next = { ...untrack(() => thumbs2) };
        for (const x of list) { next[x.view]?.close(); next[x.view] = x.bitmap; }
        thumbs2 = next;
      }).catch(() => {});
    }, 500);
  });
  function drawThumb(c: HTMLCanvasElement, b: ImageBitmap | undefined) {
    const draw = (bm: ImageBitmap | undefined) => {
      if (!bm || !bm.width) return;
      c.width = bm.width; c.height = bm.height;
      c.getContext('2d')!.drawImage(bm, 0, 0);
    };
    draw(b);
    return { update: draw };
  }

  // Print (B8-B11): the sheet component takes the view on screen.
  const printKey = $derived(`${photoGen}|${JSON.stringify({ ...vs, print: undefined })}|${grid.on && grid.inExport ? JSON.stringify(grid) : ''}`);
  const cpuView = $derived(!FULL_VIEWS.includes(vs.view));
  const printPreview = () => engine!.exportWork(exportGrid());
  async function printFull() {
    if (cpuView) return engine!.exportWork(exportGrid());
    const g = exportGrid();
    try { return (await engine!.exportFull({ grid: g })).blob; }
    catch { return (await engine!.exportFull({ tile: 1024, grid: g })).blob; }
    finally { progress = 0; }
  }

  // Network audit (stage 5 target): photos are opened from local files and never sent anywhere.
  let net = $state<{ total: number; external: string[]; bodies: number; images: string[] } | null>(null);
  let sentBodies = 0;
  if (typeof window !== 'undefined') {
    const f0 = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const m = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
      if (m !== 'GET' && m !== 'HEAD') sentBodies++;
      return f0(input, init);
    };
  }
  function auditNetwork() {
    const all = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const ext = all.filter((r) => new URL(r.name).origin !== location.origin).map((r) => r.name);
    // Images fetched at all: only the built-in test photos may be here (opened from the chips).
    const imgs = all.map((r) => new URL(r.name)).filter((u) => /\.(jpe?g|png|heic|heif|webp|dng)$/i.test(u.pathname) && !/(fixtures|samples)\//.test(u.pathname) && !/icon|touch|wordmark-|v-light|v-dark|start-sample/.test(u.pathname)).map((u) => u.pathname);
    net = { total: all.length, external: ext, bodies: sentBodies, images: imgs };
  }

  function exportCsv() {
    if (!palette) return;
    const rows = [['group', 'n', 'hex', 'r', 'g', 'b', 'L', 'a', 'b*', 'share', 'marker_x', 'marker_y', ...(artOn ? ['paint', 'paint_brand', 'paint_dE'] : [])]];
    for (const [k] of KINDS) palette[k].forEach((sw, j) => {
      const m = artOn ? nearestPaints(artCat!, artSet, sw.lab, 1)[0] : null;
      rows.push([k, String(j + 1), sw.hex, ...sw.rgb.map(String), ...sw.lab.map((v) => v.toFixed(1)), sw.share.toFixed(4), sw.marker.x.toFixed(4), sw.marker.y.toFixed(4),
        ...(artOn ? [m?.paint.name ?? '', m?.paint.brand ?? '', m ? String(m.dE) : ''] : [])]);
    });
    const csv = rows.map((r) => r.map((c) => (/[",;\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
    void shareFile(new Blob(['\uFEFF' + csv], { type: 'text/csv' }), `vishar-palette.csv`);
  }

  // Art paints: the catalogue loads on demand when a paint type is chosen in the palette.
  let artCat = $state<ArtCatalogue | null>(null);
  // The paint choice stays between visits, like «My paints».
  const ART_KEY = 'vishar.artSet';
  function loadArtSet(): ArtSet {
    try {
      const v = JSON.parse(localStorage.getItem(ART_KEY) ?? '{}');
      const type = ART_TYPES.some(([id]) => id === v.type) ? (v.type as string) : '';
      return { type, brand: type && typeof v.brand === 'string' ? v.brand : '', tint: v.tint === true };
    } catch { return { type: '', brand: '', tint: false }; }
  }
  let artSet = $state<ArtSet>(loadArtSet());
  $effect(() => { try { localStorage.setItem(ART_KEY, JSON.stringify(artSet)); } catch { /* private mode */ } });
  let artAlt = $state<string | null>(null);
  let artErr = $state('');
  function chooseArtType(type: string) {
    if (type !== artSet.type) artSet = { ...artSet, type, brand: '' };
    artAlt = null;
    void loadArtCat().then(showPaints);
  }
  /** Back to the choice of type, with the focus on the current one. */
  function toTypes() {
    if (bodyBox) bodyBox.scrollTop = 0;
    const type = document.querySelector<HTMLElement>('[data-testid=art-types] [aria-pressed=true]');
    type?.focus({ preventScroll: true });
    // Types wrap to several rows: on a small screen the lower ones start below the fold.
    type?.scrollIntoView({ block: 'nearest' });
  }
  /** After a choice the brands, colours and matched paints come to the top of the panel. */
  let artResult = $state<HTMLDivElement>();
  async function showPaints() {
    await tick();
    if (!artResult || !bodyBox) return;
    bodyBox.scrollTop += artResult.getBoundingClientRect().top - bodyBox.getBoundingClientRect().top - 8;
  }
  /** `any`: the catalogue is wanted even with no paint type chosen for the palette. */
  async function loadArtCat(any = false) {
    if (IOS_BUILD || (!artSet.type && !any) || artCat) return;
    artErr = '';
    try {
      const res = await fetch('art-paints.json');
      if (!res.ok) throw new Error(`${res.status}`);
      artCat = parseArtCatalogue(await res.json());
      // A stored brand the catalogue no longer has would hide every paint.
      if (artSet.type && artSet.brand && !artCat.paints.some((p) => p.type === artSet.type && p.brand === artSet.brand)) artSet = { ...artSet, brand: '' };
    } catch (e) {
      artErr = t('art.loadFailed', { e: errText(e) });
    }
  }
  const artBrands = $derived(artCat && artSet.type ? [...new Set(artCat.paints.filter((p) => p.type === artSet.type).map((p) => p.brand))].sort() : []);
  const artOn = $derived(!!artCat && !!artSet.type);

  // «Мои краски» (per paint type and brand) and mixing recipes for opaque paints.
  let mine = $state<Record<string, string[]>>(loadMine());
  let mineEdit = $state(false);
  let mineQuery = $state('');
  const mineIds = $derived(mine[setKey(artSet)] ?? []);
  const setPaints = $derived(artOn ? artCat!.paints.filter((p) => inSet(p, artSet)) : []);
  const minePaints = $derived(setPaints.filter((p) => mineIds.includes(p.id)));
  const mixable = $derived(artOn && MIXABLE_TYPES.includes(artSet.type));
  const MINE_LIST = 150;
  const mineFound = $derived.by(() => {
    const q = mineQuery.trim().toLowerCase();
    return q ? setPaints.filter((p) => `${p.name} ${p.pigmentKey} ${p.line} ${p.brand}`.toLowerCase().includes(q)) : setPaints;
  });
  function setMine(ids: string[]) {
    mine = { ...mine, [setKey(artSet)]: ids.slice(0, MAX_MINE) };
    saveMine($state.snapshot(mine));
  }
  let mix = $state<{ key: string; r: Recipes } | null>(null);
  let mixBusy = $state(false);
  let mixMode = $state<'precise' | 'simple'>('precise');
  async function runMix(lab: [number, number, number], key: string) {
    mixBusy = true;
    await new Promise((r) => setTimeout(r, 30)); // let «Считаю…» paint first
    try {
      const pool = (minePaints.length ? minePaints : setPaints).map((p) => ({ id: p.id, lab: p.lab }));
      mix = { key, r: findRecipes(pool, lab) };
    } finally { mixBusy = false; }
  }
  const paintById = (id: string) => artCat?.paints.find((p) => p.id === id);

  // Tattoo ink mixes for the pipette in Тату → Пигменты, with warning thresholds the master sets.
  let inkPool = $state<'set' | 'brand'>('set');
  let inkMix = $state<{ key: string; r: InkMix } | null>(null);
  const INK_WARN_KEY = 'vishar.inkWarn';
  let inkWarn = $state<{ white: number }>((() => {
    try { return { white: Number(JSON.parse(localStorage.getItem(INK_WARN_KEY) ?? '{}').white) || 25 }; } catch { return { white: 25 }; }
  })());
  $effect(() => { try { localStorage.setItem(INK_WARN_KEY, JSON.stringify(inkWarn)); } catch { /* private mode */ } });
  async function runInkMix(lab: [number, number, number], pool: string[], key: string) {
    mixBusy = true;
    await new Promise((r) => setTimeout(r, 30));
    try { inkMix = { key, r: inkMixRecipes(lab, pool) }; } finally { mixBusy = false; }
  }

  // Фото → pipette: paints for the picked colour. Kept apart from the palette and tattoo
  // settings, so choosing here changes neither the image nor those screens.
  const PICK_KEY = 'vishar.pickMatch';
  let pickSet = $state<{ type: string; artBrand: string; inkBrand: string }>((() => {
    const d = { type: '', artBrand: '', inkBrand: '' };
    try {
      const v = JSON.parse(localStorage.getItem(PICK_KEY) ?? '{}');
      return { type: ART_TYPES.some(([id]) => id === v.type) ? v.type : '', artBrand: String(v.artBrand ?? ''), inkBrand: INK_BRANDS.includes(v.inkBrand) ? v.inkBrand : '' };
    } catch { return d; }
  })());
  $effect(() => { try { localStorage.setItem(PICK_KEY, JSON.stringify(pickSet)); } catch { /* private mode */ } });
  let pickOpen = $state({ art: false, ink: false });
  const pickType = $derived(pickSet.type || artSet.type || 'acrylic');
  const pickBrands = $derived(artCat ? [...new Set(artCat.paints.filter((p) => p.type === pickType).map((p) => p.brand))].sort() : []);
  const pickBrand = $derived(pickBrands.includes(pickSet.artBrand) ? pickSet.artBrand : '');
  const brandOptions = (brands: string[]) => [['', t('common.allBrands')], ...brands.map((b) => [b, b])];
  /** Puts a section's button at the top of the panel, so its list starts right under it. */
  async function showPick(k: 'art' | 'ink') {
    await tick();
    const btn = document.getElementById(`pick-${k}-btn`);
    if (btn && bodyBox) bodyBox.scrollTop += btn.getBoundingClientRect().top - bodyBox.getBoundingClientRect().top - 4;
  }
  /** Counts what the user did last, so a slow first load cannot scroll over a newer action. */
  let pickIntent = 0;
  async function togglePick(k: 'art' | 'ink') {
    const intent = ++pickIntent;
    const btn = document.getElementById(`pick-${k}-btn`), was = btn?.getBoundingClientRect().top ?? 0;
    pickOpen[k] = !pickOpen[k];
    if (pickOpen[k]) {
      // The catalogue first: the panel cannot scroll to a list that is not there yet.
      if (k === 'art' && !artCat) await loadArtCat(true);
      if (intent === pickIntent && pickOpen[k]) await showPick(k);
    } else {
      await tick();
      // Closing leaves the button where the finger is.
      if (btn && bodyBox) bodyBox.scrollTop += btn.getBoundingClientRect().top - was;
    }
  }
  let pickMix = $state<{ key: string; list: Recipes['simple'] } | null>(null);
  async function runPickMix(pool: () => { id: string; lab: [number, number, number] }[], lab: [number, number, number], single: number, key: string) {
    mixBusy = true;
    try { pickMix = { key, list: await pickMixesLater(pool, lab, single, () => new Promise((r) => setTimeout(r, 30))) }; } finally { mixBusy = false; }
  }

  // Ink whose alternatives are open in Тату → Пигменты.
  let altFor: string | null = $state(null);

  /** The studio has no `id`: never pick it; with `by`, that ink goes into the set instead. */
  function replaceInk(id: string, by: string | null) {
    const p = vs.tattoo.pigments;
    vs.tattoo.pigments = {
      ...p, focus: -1,
      excluded: p.include.includes(id) ? p.excluded : [...new Set([...p.excluded, id])],
      include: [...p.include.filter((x) => x !== id), ...(by ? [by] : [])],
    };
    altFor = null;
  }

  /** Shows one pigment (or tone, −2 = skin) on the image; the same again shows all. */
  function focusPigment(k: number) {
    vs.tattoo.pigments.focus = vs.tattoo.pigments.focus === k ? -1 : k;
    vs.tattoo.pigments.focusMix = false;
  }
  /** Colour pigments of the view on screen, for the notes next to their two sliders. */
  const pigs = $derived.by(() => { const p = last?.stats.tattoo?.pigments; return p && 'inks' in p ? p : null; });
  const oneNeutral = $derived(!!pigs && vs.tattoo.pigments.maxInks === 1 && pigs.inks.length === 1 && (() => { const l = inkById(pigs.inks[0].id)?.lab; return !!l && Math.hypot(l[1], l[2]) < 10; })());
  /** Inks put in by hand are all used, whatever the limit; one left out stays out. */
  const forcedInks = $derived(vs.tattoo.pigments.include.filter((id) => !vs.tattoo.pigments.excluded.includes(id)).length);
  let missList = $state<HTMLParagraphElement>();
  // Nothing left to highlight: back to the whole design.
  $effect(() => { if (vs.tattoo.pigments.focus === -3 && pigs && !pigs.farShare) vs.tattoo.pigments.focus = -1; });
  /** Share of the design in whole percent; a small but real part is never shown as 0. */
  const inkPct = (v: number) => (v > 0 && v < 0.005 ? '<1%' : `${Math.round(v * 100)}%`);
  // The focus is a place in the ink list: when the list changes, it would point at another ink.
  let inkSet = '';
  $effect(() => {
    const p = last?.stats.tattoo?.pigments;
    if (!p || !('inks' in p)) return;
    const ids = p.inks.map((k) => k.id).join();
    untrack(() => { if (inkSet && inkSet !== ids && vs.tattoo.pigments.focus >= 0) vs.tattoo.pigments.focus = -1; });
    inkSet = ids;
  });
  // Explanation sheet opened by an «i» next to a control.
  let hint: string | null = $state(null);
  // First run: the language is asked before anything else. Nothing is reset by changing it.
  let needLang = $state(needsLangChoice());
  function chooseLang(l: (typeof LANGS)[number][0]) { setLang(l); needLang = false; }

  // Short tips above the settings of the current section, one at a time. Which were dismissed
  // and whether they are on at all is remembered on the device.
  const TIPS_STORE = 'vishar.tips';
  let tips: { off: boolean; seen: string[] } = $state(readTips());
  function readTips(): { off: boolean; seen: string[] } {
    try {
      if (new URLSearchParams(location.search).get('intro') === '0') return { off: true, seen: [] };
      const v = JSON.parse(localStorage.getItem(TIPS_STORE) ?? '{}') as { off?: boolean; seen?: unknown };
      return { off: v.off === true, seen: Array.isArray(v.seen) ? v.seen.filter((x): x is string => typeof x === 'string') : [] };
    } catch { return { off: false, seen: [] }; }
  }
  function saveTips(next: { off: boolean; seen: string[] }) {
    tips = next;
    try { localStorage.setItem(TIPS_STORE, JSON.stringify(next)); } catch { /* private mode: the tips come back next time */ }
  }

  let sampleSize = $state(5);
  let picked: PickResult | null = $state(null);
  let loupeAt: { x: number; y: number } | null = $state(null);
  let lcanvas: HTMLCanvasElement | undefined = $state();
  let current: { info: ColorInfo; from: string } | null = $state(null);
  // Compare A/B: two slots, the one that palette swatches fill, the background under the swatches.
  let compareA: ColorInfo | null = $state(null);
  let compareB: ColorInfo | null = $state(null);
  let cmpSlot: 'A' | 'B' = $state('A');
  let cmpBg: 'grey' | 'white' | 'black' = $state('grey');
  const CMP_BG = { grey: '#808080', white: '#ffffff', black: '#000000' } as const;
  const CMP_BGS = ['grey', 'white', 'black'] as const;
  /** Puts a colour into a slot; after A the next swatch goes to B if B is still empty. */
  function toSlot(s: 'A' | 'B', info: ColorInfo) {
    if (s === 'A') compareA = info; else compareB = info;
    cmpSlot = s === 'A' && !compareB ? 'B' : s;
  }
  let palette: PaletteResult | null = $state(null);
  let pparams = $state({ ...DEFAULT_PALETTE });
  let pkind: Kind = $state('dominant');
  let showMarkers = $state(true);
  let markerCheck: { maxDE: number; n: number } | null = $state(null);
  let hlSlider = $state({ n: 0, max: 0, samples: [] as number[] });
  let pickMs = $state([] as number[]);
  let copiedCode = $state('');

  // Stage 3: Simplify / Drawing timings per mode, progress of long computations, SVG export.
  let computeLog = $state({} as Record<string, { ms: number; algoMs?: number; work: string; regions?: number; colors?: number }>);
  let progress = $state(0);
  let progressEvents = $state(0);
  let drawSlider = $state({ n: 0, max: 0, samples: [] as number[] });
  let lastDraw = { base: '', line: -1 };
  let svgInfo: (Omit<SvgExport, 'svg'> & { bytes: number }) | null = $state(null);
  // Stage 4: time of the first computation of each tattoo tool on this photo, stencil export.
  let tattooLog = $state({} as Record<string, { ms: number; work: string }>);
  let stencilInfo: { pageMm: [number, number]; designMm: [number, number]; ms: number; bytes: number } | null = $state(null);

  // Main-thread stall monitor: a 16 ms timer that measures its own lateness.
  function jank() {
    let prev = performance.now();
    setInterval(() => {
      const t = performance.now(), late = t - prev - 16;
      if (late > stall.max) stall.max = Math.round(late);
      prev = t;
    }, 16);
  }

  function bgColor(): [number, number, number] {
    return matchMedia('(prefers-color-scheme: dark)').matches ? [28, 28, 28] : [204, 204, 204];
  }

  onMount(() => {
    void loadArtCat();
    // Leaving the app: save, then back up without waiting for the quiet moment.
    const onHide = () => { if (document.visibilityState === 'hidden') { saveNow(); void writes.then(() => viewMirror.flush()); } };
    document.addEventListener('visibilitychange', onHide);
    void refreshProjects();
    jank();
    EngineClient.create(canvas).then((c) => {
      engine = c;
      const ro = new ResizeObserver(() => {
        const r = box.getBoundingClientRect();
        // Hidden while «Печать» shows its own picture.
        if (!r.width || !r.height) return;
        void c.resize(r.width, r.height, devicePixelRatio, bgColor()).then(() => apply());
      });
      ro.observe(box);
      void restoreDraft();
      void c.onProgress((share) => { progress = share < 1 ? share : 0; progressEvents++; });
      // Hooks for the browser check scripts. They can change and delete projects, so the App Store
      // build does not have them.
      if (!IOS_BUILD) Object.assign(window, {
        __engineDev: {
          selftest: async () => { await runSelftest(); return $state.snapshot(parity); },
          open: async (url: string) => { await openSample(url, url); return report(); },
          set: async (patch: Partial<ViewState>) => { Object.assign(vs, patch); await apply(); return report(); },
          palette: async () => { await runPalette(); return { palette: $state.snapshot(palette), markers: $state.snapshot(markerCheck) }; },
          pick: (u: number, v: number, size: number) => engine?.pickColor(u, v, size),
          tattoo: async (tool: TattooTool) => { vs.view = 'tattoo'; vs.tattoo = { ...vs.tattoo, tool }; await apply(); return report(); },
          stencil: async () => { const r = await engine!.exportStencil(); return { pageMm: r.pageMm, designMm: r.designMm, ms: r.ms, bytes: r.pdf.length, head: new TextDecoder().decode(r.pdf.subarray(0, 8)) }; },
          svg: async () => { const s = await engine!.exportSvg(); return { loops: s.loops, points: s.points, ms: s.ms, bytes: s.svg.length, head: s.svg.slice(0, 200) }; },
          report,
          lang: (l: Lang) => setLang(l),
          help: (on: boolean) => { help = on; },
          grid: (patch: Partial<GridUi>) => { Object.assign(grid, patch); return $state.snapshot(grid); },
          projects: {
            save: async () => { await newProject(); return { project: $state.snapshot(project), msg: projectMsg }; },
            list: async () => { await refreshProjects(); return { list: $state.snapshot(projects).map((p) => ({ id: p.id, name: p.name, steps: p.steps.length, bytes: p.bytes })), storage: $state.snapshot(storage) }; },
            open: async (k: number) => { await openProject(projects[k]); return { project: $state.snapshot(project), chain: chain.map((c) => c.label), view: vs.view, msg: projectMsg, opened: !!opened }; },
            commit: async () => { await commit(); return chain.map((c) => c.label); },
            fileBytes: async (k: number) => { const f = await exportProjectFile(projects[k].id); return Array.from(new Uint8Array(await f.blob.arrayBuffer())); },
            importBytes: async (b: number[]) => { const m = await importProjectFile(new Blob([new Uint8Array(b)])); await refreshProjects(); return m.name; },
            remove: async (k: number) => { await deleteProject(projects[k].id); await refreshProjects(); return projects.length; },
          },
          full: async (opts?: { tile?: number; budgetMB?: number; grid?: boolean }) => { const r = await engine!.exportFull({ ...opts, grid: opts?.grid ? exportGrid() : null }); return { ...r, blob: undefined, bytes: Array.from(new Uint8Array(await r.blob.arrayBuffer())) }; },
          work: async (withGrid = false) => Array.from(new Uint8Array(await (await engine!.exportWork(withGrid ? exportGrid() : null)).arrayBuffer())),
          edit: async (e: Partial<PhotoEdits> | null) => {
            await applyEdits(e ? { ...NO_EDITS, ...e } : { ...NO_EDITS });
            return { work: last?.work, edited: opened?.edited, chain: $state.snapshot(chain).map((c) => ({ label: c.label, edits: c.edits ?? null })), msg: editMsg, error };
          },
          sw: () => $state.snapshot(swInfo),
          net: () => { auditNetwork(); return $state.snapshot(net); },
        },
      });
    }).catch((e) => (error = errText(e)));
  });

  /** keep: re-open of the same photo after the selftest, measurements made on it stay. */
  async function openBlob(blob: Blob, label: string, keep = false, edits?: PhotoEdits, busyText?: string) {
    if (!engine) return;
    error = '';
    busy = busyText ?? t('busy.opening', { name: label });
    lastBlob = { blob, label, edits };
    stall.max = 0;
    const t0 = performance.now();
    try {
      const r = await engine.open(blob, { edits: edits ? $state.snapshot(edits) as PhotoEdits : null });
      if (!keep) { editMsg = ''; vs.tattoo.tool = 'design'; drawingInTattoo = false; lastTattoo = 'tattoo'; }
      if (!keep && !loadingProject) {
        project = null;
        lsSet(LAST_KEY, null);
        photoName = label;
        // A new photo starts on «Оригинал»; settings tied to the previous picture go back to defaults.
        section = 'original';
        vs.view = 'original';
        vs.values.highlight = -1;
        delete vs.values.manual; delete vs.values.tags; delete vs.values.mapColors;
        vs.tattoo.widthCm = DEFAULT_VIEW.tattoo.widthCm;
        vs.print = undefined;
        current = null; loupeAt = null; hint = null;
      }
      const v = await engine.setView($state.snapshot(vs));
      // Let the timer catch up so a stall during decode is counted.
      await new Promise((res) => setTimeout(res, 50));
      opened = { ...r, label, bytes: blob.size, firstFrameMs: Math.round(performance.now() - t0), stallMs: stall.max };
      last = v;
      photoGen++;
      scrolls.clear();
      if (bodyBox) bodyBox.scrollTop = 0;
      pins = [];
      wipe = null; held = undefined;
      zoom = { s: 1, x: 0, y: 0 };
      logCompute(v);
      drawHist();
      if (keep) return;
      chain = [{ label: 'original', blob }];
      printing = false;
      history.clear();
      slider = { n: 0, max: 0, sum: 0, samples: [] };
      hlSlider = { n: 0, max: 0, samples: [] };
      palette = null;
      markerCheck = null;
      picked = null;
      pickMs = [];
      computeLog = {};
      drawSlider = { n: 0, max: 0, samples: [] };
      svgInfo = null;
      tattooLog = {};
      stencilInfo = null;
    } catch (e) {
      error = errText(e);
    } finally {
      busy = '';
    }
  }

  function logCompute(r: ViewResult) {
    if (vs.view === 'tattoo' && r.timings.computeMs > 0) {
      tattooLog[vs.tattoo.tool] = { ms: r.timings.computeMs, work: `${r.work.width}×${r.work.height}` };
      return;
    }
    if ((vs.view !== 'simplify' && vs.view !== 'drawing') || !(r.timings.computeMs > 0)) return;
    const key = vs.view === 'simplify' ? vs.simplify.mode : vs.drawing.mode;
    computeLog[key] = { ms: r.timings.computeMs, algoMs: r.stats.simplify?.ms.total, work: `${r.work.width}×${r.work.height}`, regions: r.stats.simplify?.regions, colors: r.stats.simplify?.colors };
  }

  // One dialog for every question; Esc and the backdrop answer «cancel», focus returns to where it was.
  type Answer = 'cancel' | 'ok' | 'alt';
  let ask = $state<{ text: string; ok: string; alt?: string; danger?: boolean } | null>(null);
  let askBox = $state<HTMLDialogElement>();
  let answer: ((a: Answer) => void) | null = null, askFocus: HTMLElement | null = null;
  async function question(q: NonNullable<typeof ask>): Promise<Answer> {
    answer?.('cancel');
    askFocus = document.activeElement as HTMLElement | null;
    ask = q;
    await tick();
    askBox?.showModal();
    return new Promise((res) => (answer = res));
  }
  function reply(a: Answer) {
    const done = answer;
    answer = null;
    askBox?.close();
    ask = null;
    askFocus?.focus();
    done?.(a);
  }

  /** Work done by hand on this photo that only the draft holds. */
  function hasWork(): boolean {
    if (chain.length > 1 || chain[0]?.edits) return true;
    if (!chain.length) return false;
    const print = vs.print && JSON.stringify({ ...DEFAULT_PRINT, ...vs.print, basis: undefined }) !== JSON.stringify({ ...DEFAULT_PRINT, basis: undefined });
    return !!(vs.values.manual || vs.values.tags?.some((x) => x !== null) || vs.values.mapColors?.some((x) => x !== null)
      || pins.length || compareA || compareB || print || vs.tattoo.widthCm !== DEFAULT_VIEW.tattoo.widthCm);
  }

  /** Work that exists only in the draft is not replaced without asking. */
  async function mayReplace(): Promise<boolean> {
    // A photo picked while a print export is still finishing waits for it.
    while (exporting) await new Promise((r) => setTimeout(r, 100));
    if (project || !hasWork()) return true;
    const a = await question({ text: t('ask.replace'), ok: t('ask.saveOpen'), alt: t('ask.discard') });
    if (a === 'cancel') return false;
    if (a === 'ok') { await newProject(); return !!project; }
    await forgetDraft();
    return true;
  }

  async function openSample(url: string, label: string) {
    if (!(await mayReplace())) return;
    busy = t('busy.loading', { name: label });
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status}`);
      await openBlob(await res.blob(), label);
    } catch (e) {
      error = `${label}: ${errText(e)}`;
      busy = '';
    }
  }

  // The start screen's «Paint matching»: pick a photo and land on the paints.
  let paintInput = $state<HTMLInputElement>();
  function openPaints() {
    if (opened && !error) goSection('palette');
  }
  function onFile(e: Event, then?: () => void) {
    const input = e.target as HTMLInputElement, f = input.files?.[0];
    if (f) void mayReplace().then(async (yes) => { if (yes) { await openBlob(f, f.name); then?.(); } });
    // The same file again must still fire «change».
    input.value = '';
  }

  async function apply(fromSlider = false) {
    if (!engine || !opened) return;
    const r = await engine.setView($state.snapshot(vs));
    last = r;
    progress = 0;
    // Frames that had to re-run the analysis (new smoothing) are not slider frames.
    if (vs.view === 'tattoo') { logCompute(r); return; }
    if (vs.view === 'simplify' || vs.view === 'drawing') {
      logCompute(r);
      // Line slider frames only: same style, Stroke and smoothing, a new Line value.
      const base = JSON.stringify([vs.smoothing, vs.drawing.mode, vs.drawing.stroke, vs.drawing.invert]);
      const lineOnly = vs.view === 'drawing' && base === lastDraw.base && vs.drawing.line !== lastDraw.line;
      if (vs.view === 'drawing') lastDraw = { base, line: vs.drawing.line };
      if (lineOnly && fromSlider && r.roundTripMs != null && r.timings.analyzeMs === 0) {
        const s = drawSlider;
        s.samples.push(r.roundTripMs);
        if (s.samples.length > 200) s.samples.shift();
        drawSlider = { n: s.n + 1, max: Math.max(s.max, r.roundTripMs), samples: s.samples };
      }
      return;
    }
    if (vs.view === 'highlight') {
      // A new target builds its ΔE histogram once; only tolerance/mode frames are slider frames.
      if (!fromSlider || r.roundTripMs == null || r.timings.histMs > 0.5 || r.timings.analyzeMs > 0) { drawHist(); return; }
      const s = hlSlider;
      s.samples.push(r.roundTripMs);
      if (s.samples.length > 200) s.samples.shift();
      hlSlider = { n: s.n + 1, max: Math.max(s.max, r.roundTripMs), samples: s.samples };
    } else if (fromSlider && r.roundTripMs != null && r.timings.analyzeMs === 0) {
      const s = slider;
      s.samples.push(r.roundTripMs);
      if (s.samples.length > 200) s.samples.shift();
      slider = { n: s.n + 1, max: Math.max(s.max, r.roundTripMs), sum: s.sum + r.roundTripMs, samples: s.samples };
    }
    drawHist();
  }

  // Every state change re-renders; slider input counts towards the slider metric.
  $effect(() => {
    JSON.stringify(vs);
    void apply(true);
  });

  function setView(v: ViewState['view']) {
    vs.view = v;
  }

  /** Black & Grey: a brand series sets the number of tones and their names, L* evenly to start. */
  function setSeries(k: number) {
    vs.tattoo.pigments = { ...vs.tattoo.pigments, series: k, tonesL: evenTones(k >= 0 ? GREY_SERIES[k].names.length : vs.tattoo.pigments.tonesL.length) };
  }

  /** Switching sections drops what belonged to the previous one: the colour card and the loupe. */
  let bodyBox: HTMLDivElement | undefined = $state();
  /** Each section keeps its own place in the panel until another photo is opened. */
  const scrolls = new Map<Section, number>();
  // The panel is not there while printing, so the place is taken on the way out.
  const keepScroll = () => { pickIntent++; if (bodyBox?.isConnected) scrolls.set(section, bodyBox.scrollTop); };
  function openSection(v: Section) {
    error = '';
    keepScroll();
    if (v !== section) { current = null; picked = null; loupeAt = null; hint = null; }
    section = v;
    void tick().then(() => { if (bodyBox && section === v) bodyBox.scrollTop = scrolls.get(v) ?? 0; });
    drawingInTattoo = false;
    setView(v === 'palette' ? 'original' : v);
    if (v === 'palette' && opened) {
      // The paint choice must be in view on arrival, also after the panel was closed.
      if (panel === 'min') panel = 'half';
      if (!palette && !busy) void runPalette();
    }
  }

  function compat() {
    changeScale(vs.values, 'luma');
    changeLevels(vs.values, 9);
    vs.values = { ...vs.values, method: 'kmeans', brightness: 0 };
  }

  async function tap(e: PointerEvent) {
    if (!engine || consumed) return;
    // Тату → Кожа, all tones: a tap on a tile opens that tone.
    if (vs.view === 'tattoo' && vs.tattoo.tool === 'skin' && vs.tattoo.skin.show === 'all' && last) {
      const r = canvas.getBoundingClientRect();
      const u = ((e.clientX - r.left) / r.width - last.rect.x) / last.rect.w, v = ((e.clientY - r.top) / r.height - last.rect.y) / last.rect.h;
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1) vs.tattoo.skin = { ...vs.tattoo.skin, tone: tileAt(u, v), show: 'one' };
      return;
    }
    // In Highlight a tap (or drag) on the photo picks the colour to find.
    if (tool === 'pipette') {
      canvas.setPointerCapture(e.pointerId);
      pressed = true;
      void pipette(e);
      return;
    }
    if (tool !== 'level') return;
    const r = canvas.getBoundingClientRect(), k = canvas.clientWidth / r.width;
    const n = pinches, lev = await engine.pick((e.clientX - r.left) * k, (e.clientY - r.top) * k);
    if (consumed || n !== pinches) return;
    vs.values.highlight = lev === vs.values.highlight ? -1 : lev;
  }

  // Pipette: one request in flight, the latest pointer position wins.
  let picking = false;
  // A pick can come back after the finger is lifted: it updates the card, not the loupe.
  let pressed = false;
  let nextPick: PointerEvent | null = null;
  async function pipette(e: PointerEvent) {
    if (!engine || !last) return;
    if (picking) { nextPick = e; return; }
    picking = true;
    const r = canvas.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
    const u = (cx / r.width - last.rect.x) / last.rect.w, v = (cy / r.height - last.rect.y) / last.rect.h;
    const t0 = performance.now();
    try {
      const n = pinches, p = await engine.pickColor(u, v, sampleSize);
      if (p && !consumed && n === pinches) {
        picked = p;
        current = { info: p.info, from: t('card.fromPipette', { s: `${p.size}×${p.size}`, x: p.x, y: p.y }) };
        if (vs.view === 'highlight') vs.highlight = { ...vs.highlight, target: [...p.info.lab] as [number, number, number] };
        if (pressed && !consumed) loupeAt = stagePoint(e);
        pickMs = [...pickMs.slice(-199), Math.round((performance.now() - t0) * 10) / 10];
      }
    } finally {
      picking = false;
      const n = nextPick;
      nextPick = null;
      if (n && !consumed) void pipette(n);
    }
  }

  function move(e: PointerEvent) {
    if (tool === 'pipette' && e.buttons && !consumed) void pipette(e);
  }

  function release() {
    pressed = false;
    loupeAt = null;
  }

  /** The colour card lives in the panel: a tap must not answer into a collapsed one. */
  function lift() {
    const tapped = pressed && !consumed && tool === 'pipette';
    release();
    if (tapped && panel === 'min') panel = 'half';
  }

  // The loupe canvas mounts after loupeAt is set, so draw once it is bound.
  $effect(() => {
    if (lcanvas && picked && loupeAt) drawLoupe();
  });

  function drawLoupe() {
    if (!lcanvas || !picked) return;
    const n = Math.round(Math.sqrt(picked.patch.length / 4)), dpr = devicePixelRatio, css = 120;
    lcanvas.width = css * dpr;
    lcanvas.height = css * dpr;
    const ctx = lcanvas.getContext('2d')!, tmp = new OffscreenCanvas(n, n);
    tmp.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(picked.patch), n, n), 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, lcanvas.width, lcanvas.height);
    // The sample square, centred on the middle pixel.
    const cell = lcanvas.width / n, o = (n >> 1) - (picked.size >> 1);
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = '#000';
    ctx.strokeRect(o * cell, o * cell, picked.size * cell, picked.size * cell);
    ctx.lineWidth = dpr;
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(o * cell + dpr, o * cell + dpr, picked.size * cell - 2 * dpr, picked.size * cell - 2 * dpr);
  }

  async function runPalette() {
    if (!engine || !opened) return;
    busy = t('busy.palette');
    try {
      palette = await engine.palette($state.snapshot(pparams));
      // Marker check: tap every marker with its pipette size, compare with the swatch.
      let maxDE = 0, n = 0;
      for (const s of [...palette.dominant, ...palette.range, ...palette.accents]) {
        const p = await engine.pickColor(s.marker.x, s.marker.y, s.marker.size);
        if (!p) continue;
        maxDE = Math.max(maxDE, deltaE2000(p.info.lab, s.lab));
        n++;
      }
      markerCheck = { maxDE: Math.round(maxDE * 100) / 100, n };
    } catch (e) {
      error = errText(e);
    } finally {
      busy = '';
    }
  }

  function selectSwatch(s: Swatch, label: string) {
    current = { info: colorInfo(s.rgb), from: t('card.fromSwatch', { label, share: num(s.share * 100), size: s.marker.size }) };
  }

  function findOnPhoto(info: ColorInfo) {
    vs.highlight = { ...vs.highlight, target: [...info.lab] as [number, number, number] };
    // Go to the section itself, keeping the colour card that asked.
    const card = current;
    goSection('highlight');
    current = card;
  }

  async function copyCode(k: string, v: string) {
    try {
      await navigator.clipboard.writeText(v);
      copiedCode = k;
      setTimeout(() => (copiedCode = ''), 1200);
    } catch {}
  }

  const swatches: Swatch[] = $derived(palette ? palette[pkind] : []);
  /** Marker and strip positions in stage CSS px. */
  const overlay = $derived.by(() => {
    if (section !== 'palette' || !last || !palette || !showMarkers || !swatches.length) return [];
    const r = last.rect, n = swatches.length, sw = Math.min(40, (stageW - 16) / n), x0 = (stageW - sw * n) / 2;
    return swatches.map((s, i) => ({
      s, i,
      mx: (r.x + s.marker.x * r.w) * stageW * zoom.s + zoom.x, my: (r.y + s.marker.y * r.h) * stageH * zoom.s + zoom.y,
      sx: x0 + i * sw, sw, sy: stageH - sw - 8,
    }));
  });

  function p95(a: number[]) {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
  }

  function drawHist() {
    if (!hcanvas || !last) return;
    const dpr = devicePixelRatio, w = hcanvas.clientWidth, h = hcanvas.clientHeight;
    hcanvas.width = w * dpr;
    hcanvas.height = h * dpr;
    const ctx = hcanvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const css = getComputedStyle(document.documentElement);
    const hist = last.hist, nb = hist.length || 1, max = Math.max(...hist.map((v) => Math.sqrt(v))) || 1;
    ctx.fillStyle = css.getPropertyValue('--muted');
    for (let v = 0; v < nb; v++) {
      const bh = (Math.sqrt(hist[v]) / max) * (h - 4);
      ctx.fillRect((v / nb) * w, h - bh, w / nb + 0.5, bh);
    }
    // Marks as fractions of the axis: tone thresholds, neutral warmth, or the ΔE tolerance.
    const marks = last.stats.highlight ? [vs.highlight.tolerance / nb]
      : (last.stats.values?.thresholds ?? last.stats.notan?.thresholds
        ?? (last.stats.temperature ? [last.stats.temperature.neutral + 128] : [])).map((t) => (t + 0.5) / 256);
    ctx.fillStyle = css.getPropertyValue('--accent');
    for (const t of marks) ctx.fillRect(t * w - 1, 0, 2, h);
  }

  async function runSelftest() {
    if (!engine) return;
    busy = t('busy.selftest');
    error = '';
    try {
      const before = opened;
      parity = await engine.selftest(FIXTURES);
      opened = null;
      last = null;
      if (lastBlob) await openBlob(lastBlob.blob, lastBlob.label, true, lastBlob.edits);
      // The first-open timings belong to the original open, not the re-open after the test.
      const now = opened as typeof before;
      if (now && before) opened = { ...now, firstFrameMs: before.firstFrameMs, stallMs: before.stallMs };
    } catch (e) {
      error = errText(e);
    } finally {
      busy = '';
    }
  }

  function report() {
    return {
      schema: 'vishar-stage4-report/1',
      build: VERSION,
      at: new Date().toISOString(),
      userAgent: navigator.userAgent,
      screen: { w: screen.width, h: screen.height, dpr: devicePixelRatio },
      standalone: matchMedia('(display-mode: standalone)').matches,
      caps: engine?.caps,
      open: opened,
      fullExport: fullLog ? { ...$state.snapshot(fullLog), blob: undefined, bytes: fullLog.blob.size } : null,
      view: $state.snapshot(vs),
      viewer: { full, zoom: $state.snapshot(zoom), picked: picked ? { x: picked.x, y: picked.y, hex: picked.info.codes.HEX } : null },
      lastFrame: last ? { timings: last.timings, roundTripMs: last.roundTripMs, stats: last.stats } : null,
      slider: { frames: slider.n, maxMs: slider.max, p95Ms: p95(slider.samples), meanMs: slider.n ? Math.round((slider.sum / slider.n) * 10) / 10 : 0 },
      maxMainThreadStallMs: stall.max,
      parity,
      stage2: {
        palette: palette ? {
          totalMs: palette.totalMs, readMs: palette.readMs, gridMs: palette.gridMs, extractMs: palette.ms, params: $state.snapshot(pparams),
          counts: { dominant: palette.dominant.length, range: palette.range.length, accents: palette.accents.length },
          dominant: palette.dominant.map((s) => ({ hex: s.hex, share: s.share, markerDE: s.markerDE, size: s.marker.size })),
          accents: palette.accents.map((s) => s.hex),
        } : null,
        markers: markerCheck,
        highlightSlider: { frames: hlSlider.n, maxMs: hlSlider.max, p95Ms: p95(hlSlider.samples) },
        highlightShare: last?.stats.highlight?.share ?? null,
        pipette: { picks: pickMs.length, p95Ms: p95(pickMs), lastMs: picked?.ms ?? null },
      },
      stage3: {
        compute: $state.snapshot(computeLog),
        progressEvents,
        drawingSlider: { frames: drawSlider.n, maxMs: drawSlider.max, p95Ms: p95(drawSlider.samples) },
        svg: svgInfo,
        simplify: $state.snapshot(vs.simplify),
        drawing: $state.snapshot(vs.drawing),
      },
      stage4: {
        compute: $state.snapshot(tattooLog),
        tattoo: $state.snapshot(vs.tattoo),
        stats: last?.stats.tattoo ?? null,
        stencil: stencilInfo,
      },
    };
  }

  let copied = $state('');
  async function copyReport() {
    const text = JSON.stringify(report(), null, 1);
    try {
      await navigator.clipboard.writeText(text);
      copied = t('common.copied');
    } catch {
      copied = t('common.copyFailed');
    }
    setTimeout(() => (copied = ''), 2000);
  }

  async function shareReport() {
    const text = JSON.stringify(report(), null, 1);
    const file = new File([text], `vishar-stage4-${Date.now()}.json`, { type: 'application/json' });
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'Vishar Stage 4' });
      else await navigator.share({ text });
    } catch {}
  }

  function download(blob: Blob, name: string) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /** Share sheet on iPhone (Files, Illustrator, Procreate), download elsewhere. */
  async function shareFile(blob: Blob, name: string) {
    try { await saveFile(blob, name); } catch (e) { error = errText(e); }
  }
  /** As shareFile, but a failure reaches the caller (the print panel reports its own). */
  async function saveFile(blob: Blob, name: string) {
    if (isNative()) return nativeShare(blob, name);
    const file = new File([blob], name, { type: blob.type });
    try {
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
    download(blob, name);
  }

  async function exportSvg() {
    if (!engine) return;
    try {
      const s = await engine.exportSvg(), blob = new Blob([s.svg], { type: 'image/svg+xml' });
      svgInfo = { loops: s.loops, points: s.points, ms: s.ms, bytes: blob.size };
      await shareFile(blob, `vishar-${vs.drawing.mode}.svg`);
    } catch (e) {
      error = errText(e);
    }
  }

  async function exportInk() {
    if (!engine) return;
    await shareFile(await engine.exportInkPng(), `vishar-${vs.drawing.mode}-transparent.png`);
  }

  async function exportStencil() {
    if (!engine) return;
    try {
      const s = await engine.exportStencil(), blob = new Blob([s.pdf as BlobPart], { type: 'application/pdf' });
      stencilInfo = { pageMm: s.pageMm, designMm: s.designMm, ms: s.ms, bytes: blob.size };
      await shareFile(blob, `vishar-stencil-${vs.tattoo.widthCm}cm${vs.tattoo.lines.mirror ? '-mirror' : ''}.pdf`);
    } catch (e) {
      error = errText(e);
    }
  }

  async function exportCalibrated() {
    if (!engine) return;
    try {
      await shareFile(await engine.exportCalibrated(), `vishar-skin-${vs.tattoo.skin.tone === OWN_TONE ? 'own' : SKIN_NAMES[vs.tattoo.skin.tone]}.png`);
    } catch (e) {
      error = errText(e);
    }
  }

  // Export of the current view: GPU views at the source's full size (tiled), the rest at work size.
  let fullInfo = $state('');
  let fullLog = $state<FullExport | null>(null);
  async function exportView() {
    if (!engine || !opened) return;
    error = ''; fullInfo = '';
    const name = `vishar-${section === 'palette' ? 'original' : section}${section === 'tattoo' ? '-' + vs.tattoo.tool : ''}${exportGrid() ? '-grid' : ''}`;
    const g = exportGrid();
    try {
      if (!FULL_VIEWS.includes(vs.view)) {
        busy = t('busy.png');
        await shareFile(await engine.exportWork(g), `${name}.png`);
        fullInfo = t('export.workSize', { w: last?.work?.width ?? '', h: last?.work?.height ?? '' });
        return;
      }
      busy = t('busy.fullExport');
      let r: FullExport;
      try {
        r = await engine.exportFull({ grid: g });
      } catch (e) {
        // A tile too big for the GPU or memory: once more with smaller tiles.
        busy = t('busy.smallerTiles');
        r = await engine.exportFull({ tile: 1024, grid: g });
        r.notes.push(`тайлы 2048 не прошли: ${(e as Error).message}`);
      }
      fullLog = r;
      await shareFile(r.blob, `${name}-${r.width}x${r.height}.png`);
      const reduced = r.width !== r.sourceWidth || r.height !== r.sourceHeight;
      fullInfo = [
        t('export.full', { w: r.width, h: r.height, mb: num(r.blob.size / 1048576), s: num(r.ms.total / 1000) }),
        reduced ? t('export.reduced', { w: r.sourceWidth, h: r.sourceHeight }) : '',
        chain.length > 1 ? t('export.chainNote') : '',
      ].filter(Boolean).join(' · ');
    } catch (e) {
      error = t('export.failed', { e: errText(e) });
    } finally {
      busy = '';
      progress = 0;
    }
  }

  /** The Values view with its tags drawn in (T6). */
  async function exportTagged() {
    if (!engine || !opened) return;
    busy = t('busy.png');
    try {
      await shareFile(await exportTaggedPng(await engine.exportWork(exportGrid()), engine, $state.snapshot(vs.values), { pins: $state.snapshot(pins), lang: i18n.lang }), 'vishar-values-tags.png');
    } catch (e) {
      error = errText(e);
    } finally {
      busy = '';
    }
  }

  async function exportPng() {
    if (!engine) return;
    const blob = await engine.exportWork();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `vishar-${vs.view}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  const gridParams = $derived<GridParams>({ ...grid, color: GRID_RGB[grid.color], widthCm: vs.tattoo.widthCm });
  /** The grid for an export, or null when it is off or kept to the screen. */
  const exportGrid = () => (grid.on && grid.inExport ? $state.snapshot(gridParams) as GridParams : null);
  const hints = $derived(HINTS[i18n.lang]);
  const gridStroke = $derived(`rgb(${GRID_RGB[grid.color].join(',')})`);
  /** Grid lines in stage CSS px, over the image rectangle of the current frame. */
  const gridLines = $derived.by(() => {
    if (!grid.on || !last || !opened || !stageW) return null;
    const r = last.rect, g = gridGeometry(gridParams, last.work.width, last.work.height);
    const px = (s: [number, number, number, number]) => [(r.x + s[0] * r.w) * stageW, (r.y + s[1] * r.h) * stageH, (r.x + s[2] * r.w) * stageW, (r.y + s[3] * r.h) * stageH];
    return { main: g.main.map(px), sub: g.sub.map(px) };
  });

  const ok = (pass: boolean) => (pass ? 'pass' : 'fail');
</script>

<!-- One photo input for every «open» button, first in the page: scripts and the camera share it. -->
<input id="photo-input" class="vh" type="file" accept="image/*,.heic,.heif,.dng" onchange={(e) => onFile(e)} />
{#if !IOS_BUILD}<input id="paint-input" class="vh" type="file" accept="image/*,.heic,.heif,.dng" tabindex="-1" aria-hidden="true" bind:this={paintInput} onchange={(e) => onFile(e, openPaints)} />{/if}
<input id="camera-input" class="vh" type="file" accept="image/*" capture="environment" onchange={(e) => onFile(e)} />
<input id="project-input" class="vh" type="file" accept=".vishar,application/octet-stream" onchange={onProjectFile} />

<svelte:window onkeydown={fullKey} onkeyup={keyUp} onblur={() => (spaceHeld = false)} />

<main class="app p-{panel}" class:empty={!opened} class:printing>
  <header class="top">
    <div class="brand">
      <picture><source srcset="v-dark.png" media="(prefers-color-scheme: dark)" /><img src="v-light.png" alt="" width="28" height="28" /></picture>
      <h1 class="vh">Vishar {APP_NAME}</h1>
    </div>
    {#if opened}
      <button class="icon" onclick={() => travel()} disabled={!histFlags.undo || working} aria-label={t('top.undo')} title={t('top.undo')}>↶</button>
      <button class="icon" onclick={() => travel(true)} disabled={!histFlags.redo || working} aria-label={t('top.redo')} title={t('top.redo')}>↷</button>
    {/if}
    <button class="icon wide" onclick={() => { shelf = true; void refreshProjects(); }}>{t('proj.title')}</button>
    <button class="icon" onclick={() => { helpAbout = false; help = true; }} aria-label={t('intro.open')} title={t('intro.open')}>?</button>
    {#if opened}
      <button type="button" class="icon editor-about" onclick={() => { helpAbout = true; help = true; }} aria-label={t('about.project')} title={t('about.project')}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="8" r=".7" fill="currentColor" stroke="none" /></svg>
      </button>
    {/if}
  </header>

  <div class="stagebox">
  <div class="stage" class:full class:off={printing} bind:this={box} bind:clientWidth={stageW} bind:clientHeight={stageH} use:noCallout
    onpointerdowncapture={stageDown} onpointermovecapture={stageMove} onpointerupcapture={stageUp} onpointercancelcapture={stageUp} onwheel={stageWheel}>
    <div class="zoom" style:transform={zoom.s === 1 ? undefined : `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})`}>
    <canvas bind:this={canvas} onpointerdown={tap} onpointermove={move} onpointerup={lift} onpointercancel={release}
      aria-label={opened ? `${t(TABS.find(([v]) => v === section)?.[1] ?? 'tab.original')}: ${opened.label}` : t('stage.empty')}></canvas>
    {#if gridLines}
      <svg class="overlay grid" width={stageW} height={stageH} aria-hidden="true">
        {#each gridLines.sub as l}<line x1={l[0]} y1={l[1]} x2={l[2]} y2={l[3]} style:stroke={gridStroke} style:stroke-width="0.75px" stroke-opacity={grid.opacity * 0.6} />{/each}
        {#each gridLines.main as l}<line x1={l[0]} y1={l[1]} x2={l[2]} y2={l[3]} style:stroke={gridStroke} style:stroke-width="1.25px" stroke-opacity={grid.opacity} />{/each}
      </svg>
    {/if}
    </div>
    {#if overlay.length}
      <svg class="overlay" width={stageW} height={stageH}>
        {#each overlay as m}
          <line x1={m.mx} y1={m.my} x2={m.sx + m.sw / 2} y2={m.sy} />
        {/each}
        {#each overlay as m}
          <circle cx={m.mx} cy={m.my} r="9" fill={m.s.hex} />
          <text x={m.mx} y={m.my + 4} fill={m.s.lab[0] > 55 ? '#000' : '#fff'}>{m.i + 1}</text>
          <rect class="sw" x={m.sx} y={m.sy} width={m.sw} height={m.sw} fill={m.s.hex}
            role="button" tabindex="-1" aria-label={`${pkind} ${m.i + 1}`} onpointerdown={(e) => { e.stopPropagation(); selectSwatch(m.s, `${pkind} ${m.i + 1}`); }} />
        {/each}
      </svg>
    {/if}
    {#if loupeAt && picked}
      <div class="loupe" style="left: {loupeAt.x - 60}px; top: {Math.max(4, loupeAt.y - 150)}px">
        <canvas bind:this={lcanvas}></canvas>
        <span style="background: {picked.info.codes.HEX}"></span>
      </div>
    {/if}
    {#if last && opened}
      <TagsLayer engine={engine!} values={vs.values} viewKey={`${photoGen}|${vs.smoothing}`} rect={last.rect} {stageW} {stageH} {zoom} visible={tagsOn && section === 'values' && !printing} top={full ? 56 : 0} bind:pins />
    {/if}
    {#if wipe !== null}
      <div class="wipe" style="left: {wipeLeft}px" role="slider" tabindex="0" aria-label={t('wipe.handle')} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(wipe * 100)}
        onpointerdown={wipeDrag} onpointermove={wipeDrag} onkeydown={wipeKey}><span aria-hidden="true">⇆</span></div>
    {/if}
    {#if opened && !printing}
      <div class="hud">
        {#if section !== 'original' && section !== 'palette'}
          <button onpointerdown={() => hold(true)} onpointerup={() => hold(false)} onpointercancel={() => hold(false)} onpointerleave={() => hold(false)}
            onkeydown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); hold(true); } }} onkeyup={() => hold(false)} oncontextmenu={(e) => e.preventDefault()}>{t('hud.hold')}</button>
          <button aria-pressed={wipe !== null} onclick={() => setWipe(wipe === null ? 0.5 : null)}>{t('hud.wipe')}</button>
          {#if section === 'values'}<button aria-pressed={tagsOn} onclick={() => (tagsOn = !tagsOn)}>{t('hud.tags')}</button>{/if}
        {/if}
        {#if zoom.s > 1.01 && !full}
          <button onclick={() => zoomAt(1 / 1.5)} aria-label={t('stage.zoomOut')} title={t('stage.zoomOut')}>−</button>
          <button onclick={() => zoomAt(1.5)} disabled={zoom.s >= ZOOM_MAX} aria-label={t('stage.zoomIn')} title={t('stage.zoomIn')}>+</button>
          <button onclick={() => (zoom = { s: 1, x: 0, y: 0 })}>{t('stage.zoomFit')} · {num(zoom.s, 1)}×</button>
        {/if}
      </div>
    {/if}
    {#if opened && !full}
      <button class="fsbtn" onclick={() => setFull(true)} aria-label={t('stage.fullscreen')} title={t('stage.fullscreen')}>⛶</button>
    {/if}
    {#if full}
      <div class="fsbar">
        <span class="fsname">{t(TABS.find(([v]) => v === section)?.[1] ?? 'tab.original')}{zoom.s > 1.01 ? ` · ${num(zoom.s, 1)}×` : ''}</span>
        <button onclick={() => zoomAt(1 / 1.5)} disabled={zoom.s <= 1} aria-label={t('stage.zoomOut')} title={t('stage.zoomOut')}>−</button>
        <button onclick={() => zoomAt(1.5)} disabled={zoom.s >= ZOOM_MAX} aria-label={t('stage.zoomIn')} title={t('stage.zoomIn')}>+</button>
        <button onclick={() => (zoom = { s: 1, x: 0, y: 0 })} disabled={zoom.s === 1}>{t('stage.zoomFit')}</button>
        <button class="primary" onclick={() => setFull(false)} aria-label={t('stage.exitFull')} title={t('stage.exitFull')}>✕</button>
      </div>
      {#if !gestured}<p class="fshint">{t('stage.zoomHint')}</p>{/if}
    {/if}
    {#if !opened}<div class="cover"></div>{/if}
    {#if !opened && !busy}<p class="hint">{engine ? t('stage.empty') : error ? '' : t('stage.starting')}</p>{/if}
    {#if busy}<p class="hint" role="status">{busy}</p>{/if}
    {#if progress > 0}<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(progress * 100)}><span style="width: {Math.round(progress * 100)}%"></span></div>{/if}
  </div>
  {#if error}<div class="error floating" role="alert"><span>{error}</span><button onclick={() => (error = '')} aria-label={t('stage.exitFull')} title={t('stage.exitFull')}>✕</button></div>{/if}
  </div>

  {#if opened && printing}
    <Print lock={lockPrint} locked={working || editing} preview={printPreview} full={printFull} widthCm={vs.tattoo.widthCm} onwidth={(cm) => (vs.tattoo.widthCm = cm)} edits={topEdits}
      sourceW={opened.info.width} sourceH={opened.info.height} viewKey={printKey} settings={vs.print} onsettings={(v) => (vs.print = v)} save={saveFile}
      fullWidth={cpuView ? last?.work?.width : undefined}
      tip={tipCard}
      tagScene={vs.view === 'values' && engine ? () => loadScene(engine!, $state.snapshot(vs.values), { lang: i18n.lang, pins: $state.snapshot(pins) }) : undefined} />
  {:else}
    {#if strip.length}
      <nav class="strip" aria-label={t('tabs.label')}>
        {#each strip as v}
          <button data-section={v} class:on={section === v} aria-current={section === v ? 'page' : undefined} onclick={() => goSection(v)}>
            {#if v === 'palette'}
              <span class="palthumb" data-testid="palette-thumb" aria-hidden="true">{#each palette?.dominant ?? [] as sw}<i style="background: {sw.hex}"></i>{:else}{#each ['#c9573f', '#e2a93b', '#5e8c61', '#3f6f9e', '#6d4c7d'] as c}<i style="background: {c}"></i>{/each}{/each}</span>
            {:else if thumbs2[v]}<canvas use:drawThumb={thumbs2[v]} aria-hidden="true"></canvas>{/if}
            {#if v === 'palette' && !IOS_BUILD}{t('art.matchTitle')}<small>{t('tab.palette')}</small>{:else}{t(tabKey(v))}{/if}
          </button>
        {/each}
      </nav>
    {/if}
    <div class="panel">
      {#if opened}
        <button class="grab" aria-label={t('panel.size')} aria-expanded={panel !== 'min'} onpointerdown={grabDown} onpointerup={grabUp} onpointercancel={() => (grabY = null)} onkeydown={grabKey}>
          <b>{section === 'palette' && !IOS_BUILD ? t('art.matchTitle') : t(tabKey(section))}</b>
          <span>{section === 'palette' && !IOS_BUILD ? t('tab.palette') : section === 'values' ? `${vs.values.levels} · ${vs.values.scale === 'lstar' ? 'L*' : 'luma'}` : section === 'original' ? photoName : ''}{draftFailed ? ` · ${t('draft.failed')}` : ''}</span>
          <i aria-hidden="true">{panel === 'full' ? '▾' : '▴'}</i>
        </button>
      {/if}
      <div class="body" class:noanchor={section === 'original'} bind:this={bodyBox}>
        {#if opened && section !== 'palette'}{@render tipCard()}{/if}
        {#if !opened && needLang}
    <section class="card start langstep">
      <div class="hero"><img src="wordmark-white.webp" alt="Vishar" width="900" height="600" /><span>{APP_NAME}</span></div>
      <h2>{t('lang.choose')}</h2>
      <div class="langs">
        {#each LANGS as [l, name]}
          <button class="btn" class:primary={i18n.lang === l} lang={l} onclick={() => chooseLang(l)}>{name}</button>
        {/each}
      </div>
      <p class="muted">{t('lang.later')}</p>
    </section>
        {:else if !opened}
    <section class="card start">
      <div class="hero"><img src="wordmark-white.webp" alt="Vishar" width="900" height="600" /><span>{APP_NAME}</span></div>
      {#if !IOS_BUILD}<button class="paintentry" data-testid="start-paints" onclick={() => paintInput?.click()} disabled={!engine || !!busy} aria-describedby="start-paints-hint">{t('art.matchTitle')}</button>
      <p class="muted" id="start-paints-hint">{t('start.paintsHint')}</p>{/if}
      <figure class="tri">
        <img src="start-sample.webp" alt="" width="800" height="600" />
        <figcaption><span>{t('start.tri.photo')}</span><span>{t('start.tri.tone')}</span><span>{t('start.tri.contour')}</span></figcaption>
      </figure>
      <h2>{t('start.title')}</h2>
      <p class="muted">{t('start.lead')}</p>
      <div class="row">
        <label class="btn primary" for="photo-input">{t('start.open')}</label>
        <label class="btn" for="camera-input">{t('start.camera')}</label>
        <label class="btn" for="project-input">{t('start.openFile')}</label>
      </div>
      <p class="muted">{t('start.private')}</p>
      <p class="beta-note">{t('start.beta')} <button type="button" class="link beta-about" onclick={() => { helpAbout = true; help = true; }}>{t('about.project')}</button></p>
      <p class="label">{t('start.samples')}</p>
      <div class="chips">
        {#each SAMPLES as [key, url]}
          <button class="chip" onclick={() => openSample(url, t(key))} disabled={!engine || !!busy}>{t(key)}</button>
        {/each}
        {#if debug}
          {#each BIG_SAMPLES as [label, url]}
            <button class="chip" onclick={() => openSample(url, label)} disabled={!engine || !!busy}>{label}</button>
          {/each}
        {/if}
      </div>
    </section>
        {:else}
    <div class="openbar" class:hide={mode !== 'photo'}>
      <span class="muted name">{project ? project.name : photoName}</span>
      <label class="btn small" for="photo-input">{t('start.newPhoto')}</label>
      <label class="btn small" for="camera-input" aria-label={t('start.camera')}>📷</label>
    </div>

    <div class="chain" class:low={mode !== 'photo'}>
      <span class="muted">{t('chain.inWork')}: {chain.map((c) => stepLabel(c.label)).join(' → ') || opened.label}</span>
      {#if section !== 'original' && section !== 'palette'}<button class="primary" onclick={commit} disabled={working}>{t('chain.commit')}</button>{/if}
      {#if chain.length > 1}
        <button onclick={() => stepBack()} disabled={working}>{t('chain.back')}</button>
        <button onclick={() => stepBack(true)} disabled={working}>{t('chain.toOriginal')}</button>
      {/if}
      <button onclick={exportView} disabled={!!busy}>⤓ PNG</button>
      {#if section === 'values'}<button onclick={exportTagged} disabled={!!busy}>⤓ {t('png.tags')}</button>{/if}
      <button class:active={grid.on} aria-pressed={grid.on} onclick={() => { grid.on = !grid.on; gridOpen = grid.on; }}># {t('grid.title')}</button>
      {@render i('chain')}
    </div>
    {#if editMsg || editList}<p class="muted">{editMsg || t('edit.applied', { list: editList })} {@render i('edit')}</p>{/if}
    {#if fullInfo}<p class="muted">{fullInfo}</p>{/if}

  {#if section === 'palette' && opened}
  <section class="card controls">
    {#if !IOS_BUILD}<p class="muted">{t('art.steps')} {@render i('artPaints')}</p>
    <div class="row">
      <div class="seg" role="group" aria-label={t('art.paints')} data-testid="art-types">
        <button class:active={!artSet.type} aria-pressed={!artSet.type} onclick={() => chooseArtType('')}>{t('art.none')}</button>
        {#each ART_TYPES as [v, key]}<button data-type={v} class:active={artSet.type === v} aria-pressed={artSet.type === v} onclick={() => chooseArtType(v)}>{t(key)}</button>{/each}
      </div>
    </div>
    {#if artErr}<p class="error">{artErr}</p>{/if}
    {#if artSet.type && !artCat && !artErr}<p class="muted">{t('art.loading')}</p>{/if}
    <div bind:this={artResult}>
      {#if artOn}
        <div class="row">
          <button data-testid="art-back" onclick={toTypes}><span aria-hidden="true">‹&nbsp;</span>{t('art.backToTypes')}</button>
          <b data-testid="art-active">{t(ART_TYPES.find(([v]) => v === artSet.type)![1])}</b>
        </div>
      {/if}
    </div>
    {#if artOn}
      <div class="row">
        <div class="seg scroll" role="group" aria-label={t('pig.brand')} data-testid="art-brands">
          <button class:active={!artSet.brand} aria-pressed={!artSet.brand} onclick={() => (artSet.brand = '')}>{t('common.allBrands')}</button>
          {#each artBrands as b}<button class:active={artSet.brand === b} aria-pressed={artSet.brand === b} onclick={() => (artSet.brand = b)}>{b}</button>{/each}
        </div>
      </div>
    {/if}
    {/if}
    {#if palette}
      <div class="seg">
        {#each KINDS as [k, label]}<button class:active={pkind === k} onclick={() => (pkind = k)}>{label} · {palette[k].length}</button>{/each}
      </div>
      {#if artOn && swatches.length}
        <p class="muted">{t('art.nearestHint')}</p>
        {#each swatches as s, i}
          {@const m = nearestPaints(artCat!, artSet, s.lab, 1)[0]}
          {#if m}{@render paintRow(m.paint, m.dE, `${i + 1}`, s.hex)}{/if}
        {/each}
      {/if}
      <div class="swatches">
        {#each swatches as s, i}
          <button style="background: {s.hex}; color: {s.lab[0] > 55 ? '#000' : '#fff'}" onclick={() => selectSwatch(s, `${pkind} ${i + 1}`)} aria-label={`${pkind} ${i + 1}: ${s.hex}`}>
            {i + 1}<small>{pkind === 'range' ? `L* ${Math.round(s.lab[0])}` : `${num(s.share * 100)}%`}</small>
          </button>
        {/each}
      </div>
      {#if !swatches.length}<p class="muted">{t('pal.noAccents')}</p>{/if}
      <p class="muted">{t('pal.timing', { ms: palette.totalMs })}</p>
    {/if}
    {#if artOn}
      {#if ['oil', 'acrylic', 'watercolor', 'water-mixable-oil'].includes(artSet.type)}
        <div class="row">
          <span>{t('art.compare')} {@render i('artTint')}</span>
          <div class="seg">
            <button class:active={!artSet.tint} onclick={() => (artSet.tint = false)}>{artSet.type === 'watercolor' ? t('art.fullWash') : t('art.masstone')}</button>
            <button class:active={artSet.tint} onclick={() => (artSet.tint = true)}>{artSet.type === 'watercolor' ? t('art.glaze') : t('art.tint')}</button>
          </div>
        </div>
      {/if}
      {#if mixable}
        <div class="row">
          <span>{t('mine.title')} {@render i('mine')}</span>
          <b>{mineIds.length ? t('mine.count', { n: mineIds.length, max: MAX_MINE }) : '—'}</b>
          <button onclick={() => (mineEdit = !mineEdit)}>{mineEdit ? t('mine.done') : t('mine.edit')}</button>
        </div>
        {#if minePaints.length}
          <div class="minedots">{#each minePaints as p}<span class="dot" style="background: {p.hex}" title={p.name}></span>{/each}</div>
        {:else}
          <p class="muted">{t('mine.empty')}</p>
        {/if}
        {#if mineEdit}
          <div class="row">
            <span>{t('mine.presets')}</span>
            <div class="seg">
              {#each Object.keys(PRESETS) as id}<button onclick={() => setMine(palettePreset(artCat!, artSet, id).map((p) => p.id))}>{t(`preset.${id}` as Key)}</button>{/each}
              <button onclick={() => setMine([])}>{t('mine.clear')}</button>
            </div>
          </div>
          <input class="minesearch" type="search" placeholder={t('mine.search')} bind:value={mineQuery} />
          <div class="minelist">
            {#each mineFound.slice(0, MINE_LIST) as p (p.id)}
              {@const on = mineIds.includes(p.id)}
              <label class="check">
                <input type="checkbox" checked={on} disabled={!on && mineIds.length >= MAX_MINE}
                  onchange={() => setMine(on ? mineIds.filter((x) => x !== p.id) : [...mineIds, p.id])} />
                <span class="dot" style="background: {p.hex}"></span>
                <span>{p.name} <span class="muted">· {p.line}{p.pigmentKey ? ` · ${p.pigmentKey}` : ''}{artSet.brand ? '' : ` · ${p.brand}`}</span></span>
              </label>
            {/each}
          </div>
          {#if mineFound.length > MINE_LIST}<p class="muted">{t('mine.more', { n: MINE_LIST })}</p>{/if}
        {/if}
      {/if}
    {/if}
    <p class="muted">{t('pal.hint')}</p>
    <label class="row"><span>Dominant {@render i('pal.dominant')}</span> <b>{pparams.dominant}</b><input type="range" min="3" max="12" bind:value={pparams.dominant} /></label>
    <label class="row"><span>Range {@render i('pal.range')}</span> <b>{pparams.range}</b><input type="range" min="3" max="12" bind:value={pparams.range} /></label>
    <label class="row"><span>Accents {@render i('pal.accents')}</span> <b>{pparams.accents}</b><input type="range" min="0" max="12" bind:value={pparams.accents} /></label>
    <label class="row"><span>{t('pal.merge')} {@render i('pal.merge')}</span> <b>{pparams.mergeDE}</b><input type="range" min="0" max="20" bind:value={pparams.mergeDE} /></label>
    <div class="row">
      <button class="primary" onclick={runPalette} disabled={!opened || !!busy}>{t('pal.extract')}</button>
      {#if palette}<button onclick={exportCsv}>CSV</button>{/if}
      <label class="check"><input type="checkbox" bind:checked={showMarkers} /> {t('pal.markers')} {@render i('pal.markers')}</label>
    </div>
  </section>
  {/if}
  {#if section === 'palette' && opened}{@render tipCard()}{/if}

  <section class="card controls">
    {#if !opened}
      <p class="muted">{t('controls.openFirst')}</p>
    {:else if section === 'original'}
      <p class="muted">{t('orig.hint')}</p>
    {/if}
    {#if opened}
    {#if vs.view === 'values'}
      <label class="row"><span>{t('values.levels')} {@render i('values.levels')}</span> <b>{vs.values.levels}</b><input type="range" min="2" max="20" value={vs.values.levels} oninput={(e) => changeLevels(vs.values, +e.currentTarget.value)} /></label>
      <div class="row">
        <span>{t('values.scale')} {@render i('values.scale')}</span>
        <div class="seg">
          <button class:active={vs.values.scale === 'lstar'} onclick={() => changeScale(vs.values, 'lstar')}>L*</button>
          <button class:active={vs.values.scale === 'luma'} onclick={() => changeScale(vs.values, 'luma')}>luma</button>
        </div>
      </div>
      <div class="row">
        <span>{t('values.method')} {@render i('values.method')}</span>
        <div class="seg">
          <button class:active={vs.values.method === 'kmeans'} onclick={() => (vs.values.method = 'kmeans')}>k-means</button>
          <button class:active={vs.values.method === 'kmeans-sqrt'} onclick={() => (vs.values.method = 'kmeans-sqrt')}>√count</button>
          <button class:active={vs.values.method === 'even'} onclick={() => (vs.values.method = 'even')}>{t('values.even')}</button>
        </div>
      </div>
      <label class="row"><span>{t('values.brightness')} {@render i('values.brightness')}</span> <b>{vs.values.brightness}</b><input type="range" min="-50" max="50" bind:value={vs.values.brightness} /></label>
      <label class="row check"><input type="checkbox" bind:checked={vs.values.showHue} /> {t('values.showHue')} {@render i('values.showHue')}</label>
      <div class="row">
        {#if !IOS_BUILD}<button class="chip" onclick={compat}>{t('values.compat')}</button> {@render i('values.compat')}{/if}
        <span class="muted">{t('values.tapHint')}{vs.values.highlight >= 0 ? ` · ${t('values.levelN', { n: vs.values.highlight + 1 })}` : ''}</span>
      </div>
      {#if engine}<TonePanel values={vs.values} {engine} viewKey={`${photoGen}|${vs.smoothing}`} disabled={!!busy} bind:pins />{/if}
    {:else if vs.view === 'notan'}
      <div class="row">
        <span>{t('notan.mode')} {@render i('notan.mode')}</span>
        <div class="seg">
          {#each [['otsu', 'Otsu'], ['median', t('notan.median')], ['auto', t('notan.auto')]] as [v, label]}
            <button class:active={vs.notan.mode === v} onclick={() => (vs.notan.mode = v as 'otsu')}>{label}</button>
          {/each}
        </div>
      </div>
      <div class="row">
        <span>{t('notan.levels')} {@render i('notan.levels')}</span>
        <div class="seg">
          <button class:active={vs.notan.levels === 2} onclick={() => (vs.notan.levels = 2)}>2</button>
          <button class:active={vs.notan.levels === 3} onclick={() => (vs.notan.levels = 3)}>3</button>
        </div>
      </div>
      <div class="row">
        <span>{t('values.scale')} {@render i('notan.scale')}</span>
        <div class="seg">
          <button class:active={vs.notan.scale === 'lstar'} onclick={() => (vs.notan.scale = 'lstar')}>L*</button>
          <button class:active={vs.notan.scale === 'luma'} onclick={() => (vs.notan.scale = 'luma')}>luma</button>
        </div>
      </div>
      <label class="row"><span>{t('common.balance')} {@render i('notan.balance')}</span> <b>{vs.notan.balance}</b><input type="range" min="-50" max="50" bind:value={vs.notan.balance} /></label>
      <label class="row check"><input type="checkbox" bind:checked={vs.notan.invert} /> {t('common.invert')} {@render i('notan.invert')}</label>
    {:else if vs.view === 'temperature'}
      <div class="row">
        <span>{t('temp.neutralLabel')} {@render i('temp.mode')}</span>
        <div class="seg">
          <button class:active={vs.temperature.mode === 'relative'} onclick={() => (vs.temperature.mode = 'relative')}>{t('temp.relative')}</button>
          <button class:active={vs.temperature.mode === 'absolute'} onclick={() => (vs.temperature.mode = 'absolute')}>{t('temp.absolute')}</button>
        </div>
      </div>
      <div class="row">
        <span>{t('common.view')} {@render i('temp.style')}</span>
        <div class="seg">
          {#each [['map', t('temp.map')], ['shaded', t('temp.shaded')], ['two', t('temp.two')]] as [v, label]}
            <button class:active={vs.temperature.style === v} onclick={() => (vs.temperature.style = v as 'map')}>{label}</button>
          {/each}
        </div>
      </div>
      <label class="row"><span>{t('common.balance')} {@render i('temp.balance')}</span> <b>{vs.temperature.balance}</b><input type="range" min="-30" max="30" bind:value={vs.temperature.balance} /></label>
    {:else if vs.view === 'highlight'}
      {#if vs.highlight.target}
        <div class="row">
          <span>{t('hl.color')}</span>
          <span class="dot" style="background: {hex(labToSrgb(...vs.highlight.target))}"></span>
          <span class="muted">L* {num(vs.highlight.target[0])}, a* {num(vs.highlight.target[1])}, b* {num(vs.highlight.target[2])}</span>
        </div>
        <p class="muted">{t('hl.tapOther')}</p>
      {:else}
        <p class="muted">{t('hl.tapFirst')}</p>
      {/if}
      <label class="row"><span>{t('hl.tolerance')} {@render i('hl.tolerance')}</span> <b>{vs.highlight.tolerance}</b><input type="range" min="0" max="50" step="0.5" bind:value={vs.highlight.tolerance} /></label>
      <div class="row">
        <span>{t('common.view')} {@render i('hl.mode')}</span>
        <div class="seg">
          <button class:active={vs.highlight.mode === 'highlight'} onclick={() => (vs.highlight.mode = 'highlight')}>{t('hl.modeHighlight')}</button>
          <button class:active={vs.highlight.mode === 'outline'} onclick={() => (vs.highlight.mode = 'outline')}>{t('hl.modeOutline')}</button>
        </div>
      </div>
    {:else if vs.view === 'simplify'}
      <div class="row">
        <span>{t('common.style')} {@render i('simp.mode')}</span>
        <div class="seg">
          {#each [['clustering', t('simp.clustering')], ['graph', t('simp.graph')], ['posterize', t('simp.posterize')]] as [v, label]}
            <button class:active={vs.simplify.mode === v} onclick={() => (vs.simplify.mode = v as 'clustering')}>{label}</button>
          {/each}
        </div>
      </div>
      <label class="row"><span>{t('common.details')} {@render i('simp.details')}</span> <b>{vs.simplify.details + 1}</b><input type="range" min="0" max="8" bind:value={vs.simplify.details} /></label>
      <label class="row"><span>{t('common.colorLimit')} {@render i('simp.limit')}</span> <b>{vs.simplify.paletteLimit || t('common.none')}</b><input type="range" min="0" max="16" bind:value={vs.simplify.paletteLimit} /></label>
      <label class="row check"><input type="checkbox" bind:checked={vs.simplify.keepDark} /> {t('simp.keepDark')} {@render i('simp.keepDark')}</label>
      {#if vs.simplify.keepDark}
        <label class="row"><span>{t('simp.darkDelta')} {@render i('simp.darkDelta')}</span> <b>{vs.simplify.darkDelta}</b><input type="range" min="5" max="40" bind:value={vs.simplify.darkDelta} /></label>
      {/if}
    {:else if vs.view === 'drawing'}
      {#if tattooDrawing}
        {@render toolRow('drawing')}
        <div class="row"><button onclick={checkDrawingLines}>{t('tat.checkLines')}</button></div>
      {/if}
      <div class="row">
        <span>{t('common.style')} {@render i('draw.mode')}</span>
        <div class="seg">
          <button class:active={vs.drawing.mode === 'sketch'} onclick={() => (vs.drawing.mode = 'sketch')}>Sketch</button>
          <button class:active={vs.drawing.mode === 'contours'} onclick={() => (vs.drawing.mode = 'contours')}>Contours</button>
        </div>
      </div>
      <label class="row"><span>{t('draw.line')} {@render i('draw.line')}</span> <b>{vs.drawing.line}</b><input type="range" min="0" max="100" bind:value={vs.drawing.line} /></label>
      <label class="row"><span>{t('draw.stroke')} {@render i('draw.stroke')}</span> <b>{vs.drawing.stroke}</b><input type="range" min="1" max="5" bind:value={vs.drawing.stroke} /></label>
      <label class="row check"><input type="checkbox" bind:checked={vs.drawing.invert} /> {t('common.invert')} {@render i('draw.invert')}</label>
      <div class="row">
        <button class="primary" onclick={exportSvg} disabled={!opened}>SVG</button>
        <button onclick={exportInk} disabled={!opened}>{t('draw.pngNoBg')}</button>
        {@render i('draw.export')}
      </div>
      {#if svgInfo}<p class="muted">{t('draw.svgInfo', { loops: svgInfo.loops, points: svgInfo.points, kb: Math.round(svgInfo.bytes / 1024), ms: svgInfo.ms })}</p>{/if}
    {:else if vs.view === 'tattoo'}
      {@const tt = vs.tattoo}
      {@render toolRow(tt.tool)}
      {#if tt.tool !== 'skin' && tt.skin.use}
        <div class="row"><span class="muted">{t('tat.skinVersion', { tone: toneName(tt.skin.tone) })} <span class="dot" style="background: rgb({skinRgb(tt.skin).join(',')})"></span></span><button onclick={() => (vs.tattoo.skin.use = false)}>{t('tat.sourceDesign')}</button></div>
      {/if}
      {#if tt.tool !== 'skin' && tt.tool !== 'pigments' && tt.tool !== 'design'}
        <label class="row"><span>{t('tat.width')} {@render i('tat.width')}</span> <b>{num(tt.widthCm)}</b><input type="range" min="2" max={Math.max(40, vs.tattoo.widthCm)} step="0.5" bind:value={vs.tattoo.widthCm} /></label>
      {/if}
      <div class="row"><span class="muted">{t('tat.allSettings')} {@render i('tat.reset')}</span><button onclick={() => (vs.tattoo = { ...structuredClone(DEFAULT_TATTOO), tool: tt.tool })}>{t('common.reset')}</button></div>
      {#if tt.tool === 'design'}
        <p class="muted">{t('tat.designHint')}</p>
      {:else if tt.tool === 'contrast'}
        <p class="muted">{t('con.hint')}</p>
        <label class="row"><span>{t('con.minDL')} {@render i('con.minDL')}</span> <b>{tt.contrast.minDL}</b><input type="range" min="3" max="40" bind:value={vs.tattoo.contrast.minDL} /></label>
        <label class="row"><span>{t('common.details')} {@render i('con.details')}</span> <b>{tt.contrast.details + 1}</b><input type="range" min="0" max="8" bind:value={vs.tattoo.contrast.details} /></label>
        <label class="row"><span>{t('common.colorLimit')} {@render i('con.levels')}</span> <b>{tt.contrast.levels || t('common.none')}</b><input type="range" min="0" max="5" bind:value={vs.tattoo.contrast.levels} /></label>
        <label class="row"><span>{t('con.sameDE')} {@render i('con.sameDE')}</span> <b>{tt.contrast.sameDE}</b><input type="range" min="0" max="15" bind:value={vs.tattoo.contrast.sameDE} /></label>
        <label class="row check"><input type="checkbox" bind:checked={vs.tattoo.contrast.bw} /> {t('con.bw')} {@render i('con.bw')}</label>
      {:else if tt.tool === 'pigments'}
        {@const pg = tt.pigments}
        <div class="row">
          <span>{t('pig.mode')} {#if !IOS_BUILD}{@render i('pig.mode')}{/if}</span>
          <div class="seg">
            {#if !IOS_BUILD}<button class:active={pg.mode === 'color'} onclick={() => (vs.tattoo.pigments = { ...vs.tattoo.pigments, mode: 'color', focus: -1 })}>{t('pig.color')}</button>{/if}
            <button class:active={pg.mode === 'bg'} onclick={() => (vs.tattoo.pigments = { ...vs.tattoo.pigments, mode: 'bg', focus: -1 })}>Black & Grey</button>
          </div>
        </div>
        <label class="row check"><input type="checkbox" bind:checked={vs.tattoo.pigments.blend} /> {pg.mode === 'color' ? t('pig.blendColor') : t('pig.blendBg')} {#if !IOS_BUILD}{@render i('pig.blend')}{/if}</label>
        {#if !IOS_BUILD && pg.mode === 'color'}
          <label class="row"><span>{t('pig.brand')} {@render i('pig.brand')}</span>
            <select bind:value={vs.tattoo.pigments.brand}>
              {#each INK_BRANDS as b}<option value={b}>{b}</option>{/each}
              <option value="">{t('common.allBrands')}</option>
            </select>
          </label>
          <label class="row"><span>{t('pig.max')} {@render i('pig.max')}</span> <b>{pg.maxInks}</b><input type="range" min="1" max="16" bind:value={vs.tattoo.pigments.maxInks} /></label>
          {#if pg.maxInks === 1 && !forcedInks}
            <div class="row">
              <span>{t('pig.one')}</span>
              <div class="seg" role="group" aria-label={t('pig.one')} data-testid="pig-one">
                <button class:active={pg.keepHue !== false} aria-pressed={pg.keepHue !== false} onclick={() => (vs.tattoo.pigments.keepHue = true)}>{t('pig.oneHue')}</button>
                <button class:active={pg.keepHue === false} aria-pressed={pg.keepHue === false} onclick={() => (vs.tattoo.pigments.keepHue = false)}>{t('pig.oneExact')}</button>
              </div>
            </div>
            {#if !forcedInks && pg.keepHue !== false && pigs && !oneNeutral}<p class="muted">{t('pig.oneNote')}</p>{/if}
          {/if}
          {#if pigs && pigs.inks.length > pg.maxInks}<p class="muted" data-testid="pig-over" role="status">{t('pig.overLimit', { n: pigs.inks.length, m: pg.maxInks })}</p>{/if}
          {#if pigs && pigs.lostColor >= 0.05}
            <p class="muted" data-testid="pig-lost" role="status">{t('pig.lost', { p: inkPct(pigs.lostColor) })} {oneNeutral && pg.keepHue === false ? t('pig.lostOne') : ''} {pg.maxInks < 16 ? t('pig.lostMore') : ''}</p>
          {/if}
          <label class="row"><span>{t('pig.far')} {@render i('pig.far')}</span> <b>{pg.farDE}</b><input type="range" min="3" max="25" bind:value={vs.tattoo.pigments.farDE} /></label>
          {#if pigs}
            <div class="row" data-testid="pig-far">
              <p class="muted" role="status">{pigs.farShare ? t('pig.farCount', { p: inkPct(pigs.farShare) }) : t('pig.farNone')}</p>
              {#if pigs.farShare}
                <button class:active={pg.focus === -3} aria-pressed={pg.focus === -3} onclick={() => focusPigment(-3)}>{t('pig.farShow')}</button>
                {#if pigs.misses.length}<button onclick={() => missList?.scrollIntoView({ block: 'start' })}>{t('pig.farList')}</button>{/if}
              {/if}
            </div>
          {/if}
        {:else}
          {#if !IOS_BUILD}<label class="row"><span>{t('pig.series')} {@render i('pig.series')}</span>
            <select value={pg.series} onchange={(e) => setSeries(+(e.currentTarget as HTMLSelectElement).value)}>
              <option value={-1}>{t('pig.ownTones')}</option>
              {#each GREY_SERIES as g, k}<option value={k}>{g.brand} · {g.series} ({g.names.length})</option>{/each}
            </select>
          </label>{/if}
          {#if pg.series < 0}
            <label class="row"><span>{t('pig.tones')}</span> <b>{pg.tonesL.length}</b><input type="range" min="2" max="6" value={pg.tonesL.length} oninput={(e) => (vs.tattoo.pigments.tonesL = evenTones(+(e.currentTarget as HTMLInputElement).value))} /></label>
          {/if}
          {#each pg.tonesL as L, k}
            <label class="row"><span>{pg.series >= 0 ? GREY_SERIES[pg.series].names[k] : t('pig.toneN', { n: k + 1 })} {#if k === 0}{@render i('pig.tone')}{/if}</span> <b>{L}</b><input type="range" min="0" max="95" bind:value={vs.tattoo.pigments.tonesL[k]} /></label>
          {/each}
        {/if}
        <div class="row">
          <span>{t('pig.source')} {#if !IOS_BUILD}{@render i('pig.source')}{/if}</span>
          <div class="seg">
            <button class:active={pg.source === 'photo'} onclick={() => (vs.tattoo.pigments.source = 'photo')}>{t('pig.sourcePhoto')}</button>
            <button class:active={pg.source === 'patches'} onclick={() => (vs.tattoo.pigments.source = 'patches')}>{t('pig.sourcePatches')}</button>
          </div>
        </div>
        {#if pg.source === 'patches'}
          <label class="row"><span>{t('common.details')} {@render i('simp.details')}</span> <b>{pg.details + 1}</b><input type="range" min="0" max="8" bind:value={vs.tattoo.pigments.details} /></label>
        {/if}
        {#if !IOS_BUILD}<p class="muted">{t('pig.hint')} {@render i('pig.alt')}</p>{/if}
      {:else if tt.tool === 'lines'}
        <p class="muted">{t('lin.hint')}</p>
        <div class="row">
          <span>{t('lin.source')} {@render i('lin.source')}</span>
          <div class="seg">
            <button class:active={tt.lines.source === 'design'} onclick={() => (vs.tattoo.lines.source = 'design')}>{t('lin.fromDesign')}</button>
            <button class:active={tt.lines.source === 'drawing'} onclick={() => (vs.tattoo.lines.source = 'drawing')}>{t('lin.fromDrawing')}</button>
          </div>
        </div>
        {#if tt.lines.source === 'design'}
          <label class="row"><span>{t('lin.inkL')} {@render i('lin.inkL')}</span> <b>{tt.lines.inkL}</b><input type="range" min="5" max="80" bind:value={vs.tattoo.lines.inkL} /></label>
          <p class="muted">{t('lin.inkLHint')}</p>
        {:else}
          <p class="muted">{t('lin.drawingHint')}</p>
        {/if}
        <label class="row"><span>{t('lin.minLine')} {@render i('lin.minLine')}</span> <b>{num(tt.lines.minLineMm, 2)}</b><input type="range" min="0.1" max="2" step="0.05" bind:value={vs.tattoo.lines.minLineMm} /></label>
        <label class="row"><span>{t('lin.minGap')} {@render i('lin.minGap')}</span> <b>{num(tt.lines.minGapMm)}</b><input type="range" min="0.2" max="3" step="0.1" bind:value={vs.tattoo.lines.minGapMm} /></label>
        <p class="muted"><span class="dot" style="background: rgb(230,0,40)"></span> {t('lin.legendThin')} · <span class="dot" style="background: rgb(0,110,255)"></span> {t('lin.legendGap')}</p>
        <div class="row">
          <label class="check"><input type="checkbox" bind:checked={vs.tattoo.lines.mirror} /> {t('lin.mirror')}</label>
          <button class="primary" onclick={exportStencil} disabled={!opened}>{t('lin.pdf')}</button> {@render i('lin.pdf')}
        </div>
        {#if stencilInfo}<p class="muted">{t('lin.pdfInfo', { dw: stencilInfo.designMm[0], dh: stencilInfo.designMm[1], pw: stencilInfo.pageMm[0], ph: stencilInfo.pageMm[1], kb: Math.round(stencilInfo.bytes / 1024) })}</p>{/if}
      {:else if tt.tool === 'distance'}
        <label class="row"><span>{t('dist.m')} {@render i('dist.m')}</span> <b>{num(tt.distance.distanceM)}</b><input type="range" min="0.5" max="10" step="0.5" bind:value={vs.tattoo.distance.distanceM} /></label>
        <label class="row"><span>{t('dist.arcmin')} {@render i('dist.arcmin')}</span> <b>{num(tt.distance.arcmin)}</b><input type="range" min="0.5" max="3" step="0.5" bind:value={vs.tattoo.distance.arcmin} /></label>
      {:else if tt.tool === 'spread'}
        <label class="row"><span>{t('spr.mm')} {@render i('spr.mm')}</span> <b>{num(tt.spread.spreadMm, 2)}</b><input type="range" min="0" max="0.6" step="0.05" bind:value={vs.tattoo.spread.spreadMm} /></label>
        <label class="row"><span>{t('spr.contrast')} {@render i('spr.contrast')}</span> <b>{Math.round(tt.spread.contrast * 100)}%</b><input type="range" min="0.5" max="1" step="0.05" bind:value={vs.tattoo.spread.contrast} /></label>
        <label class="row"><span>{t('spr.blur')} {@render i('spr.blur')}</span> <b>{num(tt.spread.blurMm, 2)}</b><input type="range" min="0" max="0.5" step="0.05" bind:value={vs.tattoo.spread.blurMm} /></label>
        <p class="muted">{t('spr.disclaimer')}</p>
      {:else}
        {@const sk = tt.skin}
        <div class="row">
          <span>{t('skin.tone')} {@render i('skin.tone')}</span>
          <div class="seg">
            {#each SKIN_TONES as c, k}
              <button class="tone" class:active={sk.tone === k} style="background: rgb({c.join(',')}); color: {k < 3 ? '#000' : '#fff'}" onclick={() => (vs.tattoo.skin.tone = k)} aria-label={t('skin.toneN', { n: SKIN_NAMES[k] })}>{SKIN_NAMES[k]}</button>
            {/each}
            <label class="tone" class:active={sk.tone === OWN_TONE} style="background: {hex(sk.own)}">
              <input type="color" value={hex(sk.own).toLowerCase()} oninput={(e) => { const v = parseInt((e.currentTarget as HTMLInputElement).value.slice(1), 16); vs.tattoo.skin = { ...vs.tattoo.skin, own: [v >> 16, (v >> 8) & 255, v & 255], tone: OWN_TONE }; }} />{t('skin.own')}
            </label>
          </div>
        </div>
        <div class="row">
          <span>{t('skin.show')} {@render i('skin.show')}</span>
          <div class="seg">
            {#each [['one', t('skin.showOne')], ['compare', t('skin.showCompare')], ['all', t('skin.showAll')]] as [k, label]}
              <button class:active={sk.show === k} onclick={() => (vs.tattoo.skin.show = k as typeof sk.show)}>{label}</button>
            {/each}
          </div>
        </div>
        {#if sk.show === 'all'}
          <p class="muted">{t('skin.allHint')}</p>
        {:else}
          <p class="muted">{t('skin.calFor', { tone: toneName(sk.tone) })} {@render i('skin.cal')}</p>
          {#each CAL as [k, key, min, max, unit]}
            <label class="row"><span>{t(key)} {@render i(`skin.${k}`)}</span> <b>{sk.cal[sk.tone][k]}{unit}</b><input type="range" {min} {max} bind:value={vs.tattoo.skin.cal[sk.tone][k]} /></label>
          {/each}
          <div class="row">
            <button onclick={() => (vs.tattoo.skin.cal[sk.tone] = { ...NEUTRAL })}>{t('skin.resetCal')}</button>
            <button onclick={exportCalibrated} disabled={!opened}>{t('skin.png')}</button>
            {@render i('skin.png')}
          </div>
          <label class="row check"><input type="checkbox" bind:checked={vs.tattoo.skin.use} /> {t('skin.use')} {@render i('skin.use')}</label>
          {#if sk.use && !IOS_BUILD}
            <div class="row"><button class="primary" onclick={() => (vs.tattoo.tool = 'pigments')}>{t('skin.toPigments')}</button></div>
          {/if}
        {/if}
        <p class="muted">{t('skin.disclaimer')}</p>
      {/if}
    {/if}

    {#if vs.view !== 'original' && vs.view !== 'values' && vs.view !== 'simplify' && vs.view !== 'drawing' && vs.view !== 'tattoo'}<canvas class="hist" bind:this={hcanvas} aria-hidden="true"></canvas>{/if}
    {/if}
    {#if last?.stats.simplify}
      {@const s = last.stats.simplify}
      <p class="muted">{t('simp.stats', { regions: s.regions, colors: s.colors })}{s.inkShare ? ` · ${t('simp.darkShare', { p: num(s.inkShare * 100) })}` : ''} · {s.ms.total} {t('unit.ms')}{last.timings.computeMs ? '' : ` · ${t('common.cached')}`}</p>
    {/if}
    {#if last?.stats.drawing}
      <p class="muted">{t('draw.stats', { p: num(last.stats.drawing.inkShare * 100), ms: last.timings.computeMs })}</p>
    {/if}
    {#if last?.stats.tattoo}
      {@const ts = last.stats.tattoo}
      {#if ts.contrast}
        <p class="muted">{t('con.stats', { colors: ts.contrast.colors, weak: ts.contrast.weakPairs, p: Math.round(ts.contrast.weakShare * 100) })} · {ts.ms} {t('unit.ms')}{last.timings.computeMs ? '' : ` · ${t('common.cached')}`}</p>
        <div class="pairs">
          {#each ts.contrast.pairs as p}
            <div class="row" class:weak={p.weak}>
              <span class="dot" style="background: {p.a}"></span><span class="dot" style="background: {p.b}"></span>
              <span>ΔL* {p.dL} · ΔE {p.dE} · {t('con.border')} {p.border}{p.colorOnColor ? ` · ${t('con.colorOnColor')}` : ''}</span>
            </div>
          {/each}
        </div>
      {:else if ts.pigments && 'inks' in ts.pigments}
        {@const pr = ts.pigments}
        <p class="muted">{t('pig.stats', { de: pr.meanDE, skin: Math.round(pr.skinShare * 100) })} · {ts.ms} {t('unit.ms')}{last.timings.computeMs ? '' : ` · ${t('common.cached')}`}</p>
        <div class="pairs">
          {#each pr.inks as k, j}
            <div class="inkline">
              <button class="inkrow" class:on={vs.tattoo.pigments.focus === j} aria-pressed={vs.tattoo.pigments.focus === j} onclick={() => focusPigment(j)}><span class="dot" style="background: {k.hex}"></span><span>{k.name} <span class="muted">· {k.line} · {k.mixed ? t('pig.pureMix', { pure: inkPct(k.pure), mix: inkPct(k.mixed) }) : inkPct(k.pure)}{k.conf === 'm' ? '' : ` · ${t('pig.fromBottle')}`}{vs.tattoo.pigments.include.includes(k.id) ? ` · ${t('pig.yourChoice')}` : ''}</span></span></button>
              <button class="alt" class:active={altFor === k.id} onclick={() => (altFor = altFor === k.id ? null : k.id)} aria-label={t('pig.alternatives')} title={t('pig.alternatives')}>⇄</button>
            </div>
            {#if vs.tattoo.pigments.focus === j}
              {@const mix = !!vs.tattoo.pigments.focusMix}
              <div class="alts inkmix">
                <div class="inkrow mixrow"><span class="shades"><span class="dot" style="background: {k.hex}"></span></span><span>{t('pig.bottle')}</span></div>
                <div class="inkrow mixrow" data-testid="ink-pure"><span class="shades" role="img" aria-label={t('pig.mixColours', { list: k.pureShades.join(', ') || '—' })}>{#each k.pureShades as c}<span class="dot" style="background: {c}"></span>{/each}</span><span>{t('pig.tonesPure')} <span class="muted">· {k.pure ? t('pig.ofDesign', { p: inkPct(k.pure) }) : t('pig.tonesNone')}</span></span></div>
                <p class="muted">{t('pig.tonesNote')}</p>
                {#if k.mixes.length}
                  <div class="seg">
                    <button class:active={!mix} aria-pressed={!mix} onclick={() => (vs.tattoo.pigments.focusMix = false)}>{t('pig.onlyPure')}</button>
                    <button class:active={mix} aria-pressed={mix} onclick={() => (vs.tattoo.pigments.focusMix = true)}>{t('pig.withMixes')}</button>
                  </div>
                  <p class="muted">{mix ? t('pig.mixShown') : k.pure ? t('pig.pureShown') : t('pig.pureNone')}</p>
                  {#each k.mixes as x}
                    <div class="inkrow mixrow"><span class="shades" role="img" aria-label={t('pig.mixColours', { list: x.shades.join(', ') })}>{#each x.shades as c}<span class="dot" style="background: {c}"></span>{/each}</span><span>+ {pr.inks[x.with]?.name} <span class="muted">· {t('pig.ofDesign', { p: inkPct(x.share) })}</span></span></div>
                  {/each}
                {/if}
              </div>
            {/if}
            {#if altFor === k.id}
              {@const alt = alternatives(k.id)}
              <div class="alts">
                <div class="row"><button onclick={() => replaceInk(k.id, null)}>{t('pig.outOfStock')}</button><span class="muted">{t('pig.outOfStockHint')}</span></div>
                {#each [{ title: t('pig.sameBrand'), list: alt.same }, { title: t('pig.otherBrands'), list: alt.other }] as { title, list }}
                  <p class="muted">{title}:</p>
                  {#each list as a}
                    <button class="inkrow" onclick={() => replaceInk(k.id, a.id)}><span class="dot" style="background: {a.hex}"></span><span>{a.name} <span class="muted">· {a.brand} · {a.line} · ΔE {a.dE}{a.conf === 'm' ? '' : ` · ${t('pig.byPhoto')}`}</span></span></button>
                  {/each}
                {/each}
              </div>
            {/if}
          {/each}
          {#if vs.tattoo.pigments.excluded.length || vs.tattoo.pigments.include.length}
            <div class="chips">
              {#each vs.tattoo.pigments.excluded as id}<button class="chip" onclick={() => (vs.tattoo.pigments.excluded = vs.tattoo.pigments.excluded.filter((x) => x !== id))}>{t('pig.chipNo', { name: inkById(id)?.name ?? id })} ✕</button>{/each}
              {#each vs.tattoo.pigments.include as id}<button class="chip" onclick={() => (vs.tattoo.pigments.include = vs.tattoo.pigments.include.filter((x) => x !== id))}>{t('pig.chipOwn', { name: inkById(id)?.name ?? id })} ✕</button>{/each}
            </div>
          {/if}
          <button class="inkrow" class:on={vs.tattoo.pigments.focus === -2} aria-pressed={vs.tattoo.pigments.focus === -2} onclick={() => focusPigment(-2)}><span class="dot" style="background: {vs.tattoo.skin.use ? `rgb(${skinRgb(vs.tattoo.skin).join(',')})` : '#F5F3EF'}"></span><span>{t('pig.bareSkin')} <span class="muted">· {Math.round(pr.skinShare * 100)}%</span></span></button>
        </div>
        {#if pr.misses.length}
          <p class="muted" bind:this={missList}>{t('pig.missesTitle', { de: vs.tattoo.pigments.farDE })}</p>
          <div class="pairs">
            {#each pr.misses as m}
              <div class="row weak"><span class="dot" style="background: {m.hex}"></span><span class="dot" style="background: {m.nearestHex}"></span><span>{t('pig.miss', { p: inkPct(m.share).replace('%', ''), name: m.nearest, de: m.nearestDE })}{m.usedDE > m.nearestDE + 0.5 ? ` ${t('pig.missAdd', { de: m.usedDE })}` : ''}</span></div>
            {/each}
          </div>
        {/if}
      {:else if ts.pigments && 'tones' in ts.pigments}
        {@const pr = ts.pigments}
        <div class="levels">
          {#each pr.tones as L, k}<button class:on={vs.tattoo.pigments.focus === k} aria-pressed={vs.tattoo.pigments.focus === k} onclick={() => focusPigment(k)} style="background: rgb({labToSrgb(L, 0, 0).join(',')}); color: {L > 55 ? '#000' : '#fff'}">{Math.round(pr.shares[k] * 100)}%</button>{/each}
          <button class:on={vs.tattoo.pigments.focus === -2} aria-pressed={vs.tattoo.pigments.focus === -2} onclick={() => focusPigment(-2)} style="background: #fff; color: #000">{t('pig.skinShort')} {Math.round(pr.skinShare * 100)}%</button>
        </div>
        <p class="muted">{t('pig.bgHint')}</p>
        <p class="muted">{t('pig.bareSkin')} {Math.round(pr.skinShare * 100)}% · {ts.ms} {t('unit.ms')}</p>
      {:else if ts.lines}
        <p class="muted">{t('lin.stats', { ppm: ts.lines.pxPerMm, ink: num(ts.lines.inkShare * 100), thin: num(ts.lines.thinShare * 100), gap: num(ts.lines.gapShare * 100) })} · {ts.ms} {t('unit.ms')}</p>
        {#if ts.lines.inkShare < 0.005}<p class="error">{t('lin.noInk', { p: num(ts.lines.inkShare * 100) })}</p>{/if}
        {#if ts.lines.lowResolution}<p class="error">{t('lin.lowRes')}</p>{/if}
      {:else if ts.distance}
        {@const f = ts.distance.figure}
        <p class="muted">{t('dist.stats', { px: ts.distance.blurPx, iou: Math.round(ts.distance.iou * 100) })} · {ts.ms} {t('unit.ms')}</p>
        <p class="muted">{t('dist.figure', { dark: Math.round(f.darkShare * 100), big: f.bigDark, main: Math.round(f.dominant * 100) })}</p>
      {:else if ts.spread}
        <p class="muted">{t('spr.stats', { s: ts.spread.spreadPx, b: ts.spread.blurPx })} · {ts.ms} {t('unit.ms')}</p>
      {:else}
        <p class="muted">{ts.ms} {t('unit.ms')}</p>
      {/if}
    {/if}
    {#if last?.stats.notan}
      <p class="muted">{t('notan.stats', { mode: last.stats.notan.modeUsed === 'otsu' ? 'Otsu' : t('notan.median'), p: Math.round(last.stats.notan.share[0] * 100) })}</p>
    {/if}
    {#if last?.stats.highlight && vs.highlight.target}
      <p class="muted">{t('hl.stats', { p: num(last.stats.highlight.share * 100) })}</p>
    {/if}
    {#if last?.stats.temperature}
      <p class="muted">{t('temp.stats', { p: Math.round(last.stats.temperature.warmShare * 100), n: num(last.stats.temperature.neutral), s: last.stats.temperature.spread })}</p>
    {/if}

    {#if opened}
      <details class="common" bind:open={gridOpen}>
        <summary>{t('grid.title')}{grid.on ? ` · ${t('grid.on')}` : ''}</summary>
        <label class="row check"><input type="checkbox" bind:checked={grid.on} /> {t('grid.show')} {@render i('grid')}</label>
        <div class="row">
          <span>{t('grid.cells')}</span>
          <div class="seg">
            <button class:active={grid.mode === 'cells' && grid.square} onclick={() => { grid.mode = 'cells'; grid.square = true; }}>{t('grid.square')}</button>
            <button class:active={grid.mode === 'cells' && !grid.square} onclick={() => { grid.mode = 'cells'; grid.square = false; }}>{t('grid.rowsCols')}</button>
            <button class:active={grid.mode === 'cm'} onclick={() => (grid.mode = 'cm')}>{t('grid.cm')}</button>
          </div>
        </div>
        {#if grid.mode === 'cells'}
          <label class="row"><span>{t('grid.cols')}</span> <b>{grid.cols}</b><input type="range" min="2" max="24" bind:value={grid.cols} /></label>
          {#if !grid.square}<label class="row"><span>{t('grid.rows')}</span> <b>{grid.rows}</b><input type="range" min="2" max="24" bind:value={grid.rows} /></label>{/if}
        {:else}
          <label class="row"><span>{t('grid.cellCm')}</span> <b>{num(grid.cellCm)}</b><input type="range" min="0.5" max="5" step="0.5" bind:value={grid.cellCm} /></label>
          <label class="row"><span>{t('tat.width')} {@render i('tat.width')}</span> <b>{num(vs.tattoo.widthCm)}</b><input type="range" min="2" max={Math.max(40, vs.tattoo.widthCm)} step="0.5" bind:value={vs.tattoo.widthCm} /></label>
        {/if}
        <label class="row"><span>{t('grid.sub')}</span> <b>{grid.sub > 1 ? grid.sub : t('common.none')}</b><input type="range" min="1" max="4" bind:value={grid.sub} /></label>
        <label class="row check"><input type="checkbox" bind:checked={grid.diagonals} /> {t('grid.diagonals')}</label>
        <div class="row">
          <span>{t('grid.color')}</span>
          <div class="seg">
            {#each [['white', t('grid.white')], ['black', t('grid.black')], ['accent', t('grid.orange')]] as [c, label]}
              <button class:active={grid.color === c} onclick={() => (grid.color = c as GridColor)}>{label}</button>
            {/each}
          </div>
        </div>
        <label class="row"><span>{t('grid.opacity')}</span> <b>{Math.round(grid.opacity * 100)}%</b><input type="range" min="0.2" max="1" step="0.05" bind:value={grid.opacity} /></label>
        <label class="row check"><input type="checkbox" bind:checked={grid.inExport} /> {t('grid.inExport')}</label>
      </details>
    {/if}
    <details class="common">
      <summary>{t('common.settings')}</summary>
      <div class="row">
        <span>{t('lang.label')}</span>
        <div class="seg lang">
          {#each LANGS as [l, name, short]}
            <button class:active={i18n.lang === l} aria-pressed={i18n.lang === l} title={name} lang={l} onclick={() => setLang(l)}>{short}</button>
          {/each}
        </div>
      </div>
      <label class="row check"><input type="checkbox" checked={!tips.off} onchange={(e) => saveTips({ off: !e.currentTarget.checked, seen: [] })} /> {t('tip.show')}</label>
      <div class="row">
        <span>{t('smoothing.title')} {@render i('smoothing')}</span>
        <div class="seg">
          {#each [[0, t('smoothing.none')], [1, t('smoothing.weak')], [2, t('smoothing.strong')]] as [v, label]}
            <button class:active={vs.smoothing === v} onclick={() => (vs.smoothing = v as 0 | 1 | 2)}>{label}</button>
          {/each}
        </div>
      </div>
      {#if tool === 'pipette'}
        <div class="row">
          <span>{t('sample.size')} {@render i('sampleSize')}</span>
          <div class="seg">
            {#each SIZES as n}<button class:active={sampleSize === n} onclick={() => (sampleSize = n)}>{n === 1 ? '1 px' : `${n}×${n}`}</button>{/each}
          </div>
        </div>
      {/if}
    </details>
  </section>


  {#if current && tool === 'pipette'}
    {@const c = current.info}
    <section class="card" aria-live="polite">
      <h2>{t('card.title')}</h2>
      <div class="colorhead">
        <span class="big" style="background: {c.codes.HEX}"></span>
        <div>
          <b>{colorLabel(c)}</b> · {t(TEMP_KEY[c.temperature.label] ?? 'temp.neutral')}
          <p class="muted">{current.from}</p>
          <p class="muted">{t('card.attrs', { v: num(c.value), h: c.hue, c: num(c.chroma), s: c.saturation, w: num(c.temperature.warmth) })}</p>
        </div>
      </div>
      <div class="codes">
        {#each Object.entries(c.codes) as [k, v]}
          <button onclick={() => copyCode(k, v)}><span>{k}</span>{copiedCode === k ? t('common.copied') : v}</button>
        {/each}
      </div>
      <div class="row">
        <span class="dot" style="background: {hex(c.complementary)}"></span>
        <span class="muted">{t('card.complementary')} {hex(c.complementary)}</span>
      </div>
      <div class="row">
        <button onclick={() => toSlot('A', c)}>{t('card.toA')}</button>
        <button onclick={() => toSlot('B', c)}>{t('card.toB')}</button>
        <button class="primary" onclick={() => findOnPhoto(c)}>{t('card.find')}</button>
      </div>
      {#if inkPipette}
        {@const pg = vs.tattoo.pigments}
        {@const tp = last?.stats.tattoo?.pigments}
        {@const set = tp && 'inks' in tp ? tp.inks : []}
        {#if pg.mode === 'bg'}
          {@const k = pg.tonesL.reduce((b, L, j) => (Math.abs(L - c.lab[0]) < Math.abs(pg.tonesL[b] - c.lab[0]) ? j : b), 0)}
          <p class="muted">{t('card.bgNearest', { L: Math.round(c.lab[0]), tone: pg.series >= 0 ? GREY_SERIES[pg.series].names[k] : t('pig.toneN', { n: k + 1 }).toLowerCase(), tl: pg.tonesL[k] })}</p>
        {:else}
          {@const usePool = inkPool === 'set' && set.length ? 'set' : 'brand'}
          {@const pool = usePool === 'set' ? [...new Set([...set.map((k) => k.id), ...pg.include])] : brandInkIds(pg.brand, pg.excluded)}
          {@const ikey = `${c.codes.HEX}|${pool.join(',')}`}
          <p class="muted">{t('ink.mixTitle')} {@render i('inkMix')}</p>
          <div class="seg">
            <button class:active={usePool === 'set'} disabled={!set.length} onclick={() => (inkPool = 'set')}>{t('ink.fromSet')}</button>
            <button class:active={usePool === 'brand'} onclick={() => (inkPool = 'brand')}>{pg.brand || t('common.allBrands')}</button>
          </div>
          {#if inkMix?.key === ikey}
            {@const R = inkMix.r}
            {@const list = R[mixMode]}
            <div class="seg">
              <button class:active={mixMode === 'precise'} onclick={() => (mixMode = 'precise')}>{t('mix.precise')}</button>
              <button class:active={mixMode === 'simple'} onclick={() => (mixMode = 'simple')}>{t('mix.simple')}</button>
            </div>
            {#each list as r, k}
              {@const white = Math.round(R.white[mixMode][k] * 100)}
              {@const byPhoto = r.parts.filter((p) => inkById(p.id)?.conf !== 'm').map((p) => inkById(p.id)?.name)}
              <div class="recipe">
                <div class="row">
                  <span class="dot" style="background: {c.codes.HEX}" title={t('mix.target')}></span>→<span class="dot" style="background: {r.hex}" title={t('mix.result')}></span>
                  <span>ΔE {num(r.dE)} · {t(`mix.${matchLevel(r.dE)}` as Key)}</span>
                </div>
                {#each r.parts as part}
                  {@const amount = mixMode === 'simple' && part.parts ? t('mix.parts', { n: part.parts }) : `${Math.round(part.frac * 100)}%`}
                    {@const ink = inkById(part.id)}
                    {@const j = set.findIndex((s) => s.id === part.id)}
                    {#if j >= 0}
                      <button class="inkrow" class:on={pg.focus === j} onclick={() => focusPigment(j)} title={t('card.showInk', { name: ink?.name ?? '' })}><span class="dot" style="background: {ink?.hex}"></span><span><b>{amount}</b> {ink?.name} <span class="muted">· {ink?.brand} · {ink?.line}{mixMode === 'simple' ? ` · ${Math.round(part.frac * 100)}%` : ''}</span></span></button>
                    {:else}
                      <div class="inkrow"><span class="dot" style="background: {ink?.hex}"></span><span><b>{amount}</b> {ink?.name} <span class="muted">· {ink?.brand} · {ink?.line}{mixMode === 'simple' ? ` · ${Math.round(part.frac * 100)}%` : ''}</span></span></div>
                    {/if}
                {/each}
                {#if white >= inkWarn.white}<p class="warn">⚠ {t('ink.warnWhite', { p: white })}</p>{/if}
                {#if byPhoto.length}<p class="muted">{t('ink.warnBottle', { names: byPhoto.join(', ') })}</p>{/if}
              </div>
            {/each}
            {#if list[0] && list[0].dE > pg.farDE}<p class="muted">{t('mix.farHint')}</p>{/if}
            <p class="muted">{t('ink.healNote')}</p>
            <details>
              <summary>{t('ink.thresholds')}</summary>
              <label class="row"><span>{t('ink.warnWhiteAt')}</span> <b>{inkWarn.white}%</b><input type="range" min="5" max="100" step="5" bind:value={inkWarn.white} /></label>
            </details>
            <p class="muted">{t('mix.stats', { n: R.considered, ms: R.ms })}</p>
          {:else}
            <button class="primary" disabled={mixBusy} onclick={() => runInkMix(c.lab, pool, ikey)}>{mixBusy ? t('mix.busy') : t('mix.run')}</button>
          {/if}
          <p class="muted">{t('card.nearestInks', { brand: pg.brand || t('common.allBrands') })}</p>
          {#each nearestInks(c.lab, pg.brand, 5, pg.excluded) as a}
            {@const inSet = set.some((k) => k.id === a.id)}
            <div class="inkline">
              <span class="inkrow"><span class="dot" style="background: {a.hex}"></span><span>{a.name} <span class="muted">· {a.line} · ΔE {a.dE}{a.conf === 'm' ? '' : ` · ${t('pig.byPhoto')}`}{inSet ? ` · ${t('card.inSet')}` : ''}</span></span></span>
              {#if !inSet}<button class="alt" onclick={() => (vs.tattoo.pigments = { ...pg, focus: -1, include: [...new Set([...pg.include, a.id])] })} aria-label={t('card.addToSet')} title={t('card.addToSet')}>+</button>{/if}
            </div>
          {/each}
        {/if}
      {:else if !IOS_BUILD && section === 'original'}
        <div data-testid="pick-art">
          {@render pickCard('art', t('pick.art'))}
          {#if pickOpen.art}
            <div id="pick-art-body">
              <div class="pickfilters">
                {@render pickFilter('art', t('pick.type', { m: t(ART_TYPES.find(([v]) => v === pickType)![1]) }), ART_TYPES.map(([v, key]) => [v, t(key)]), pickType, (v) => (pickSet = { ...pickSet, type: v, artBrand: '' }))}
                {#if artCat}{@render pickFilter('art', t('pick.brand', { b: pickBrand || t('common.allBrands') }), brandOptions(pickBrands), pickBrand, (b) => (pickSet = { ...pickSet, artBrand: b }))}{/if}
              </div>
              {#if artErr}<p class="warn">{artErr}</p><button onclick={() => loadArtCat(true)}>{t('pick.retry')}</button>
              {:else if !artCat}<p class="muted">{t('art.loading')}</p>
              {:else}
                {@const list = pickArt(artCat, pickType, pickBrand, c.lab)}
                {#each list as m}{@render pickRow(c.codes.HEX, m)}{/each}
                <p class="muted">{t('pick.artLimit')}</p>
                {#if list[0] && list[0].dE > PICK_CLOSE}
                  {#if MIXABLE_TYPES.includes(pickType)}
                    {@const brand = pickBrand || list[0].brand}
                    {@render mixBlock(c.codes.HEX, brand, list[0].dE, `${c.codes.HEX}|${pickType}|${brand}`, () => artPool(artCat!, pickType, brand), c.lab, (id) => paintById(id))}
                  {:else}<p class="muted">{t('pick.mixNoType')}</p>{/if}
                {/if}
              {/if}
              <p class="muted">{t('pick.hint')} {@render i('pickMatch')}</p>
            </div>
          {/if}
        </div>
        <div data-testid="pick-ink">
          {@render pickCard('ink', t('pick.ink'))}
          {#if pickOpen.ink}
            {@const list = pickInks(pickSet.inkBrand, c.lab)}
            <div id="pick-ink-body">
              <div class="pickfilters">
                {@render pickFilter('ink', t('pick.brand', { b: pickSet.inkBrand || t('common.allBrands') }), brandOptions(INK_BRANDS), pickSet.inkBrand, (b) => (pickSet = { ...pickSet, inkBrand: b }))}
              </div>
              {#each list as m}{@render pickRow(c.codes.HEX, m)}{/each}
              <p class="muted">{t('pick.inkLimit')}</p>
              {#if list[0] && list[0].dE > PICK_CLOSE}
                <p class="muted" data-testid="pick-norecipe">{t('pick.inkNoRecipe')}</p>
              {/if}
              <p class="muted">{t('pick.hint')} {@render i('pickMatch')}</p>
            </div>
          {/if}
        </div>
      {:else if artOn}
        <p class="muted">{t('card.nearestPaints')}</p>
        {#each nearestPaints(artCat!, artSet, c.lab, 3) as m}{@render paintRow(m.paint, m.dE)}{/each}
        {#if mixable}
          {@const key = `${c.codes.HEX}|${setKey(artSet)}|${mineIds.join(',')}`}
          <p class="muted">{minePaints.length ? t('mix.title') : t('mix.fromAll')} {@render i('mix')}</p>
          {#if mix?.key === key}
            {@const list = mix.r[mixMode]}
            <div class="seg">
              <button class:active={mixMode === 'precise'} onclick={() => (mixMode = 'precise')}>{t('mix.precise')}</button>
              <button class:active={mixMode === 'simple'} onclick={() => (mixMode = 'simple')}>{t('mix.simple')}</button>
            </div>
            {#each list as r}
              <div class="recipe">
                <div class="row">
                  <span class="dot" style="background: {c.codes.HEX}" title={t('mix.target')}></span>→<span class="dot" style="background: {r.hex}" title={t('mix.result')}></span>
                  <span>ΔE {num(r.dE)} · {t(`mix.${matchLevel(r.dE)}` as Key)}</span>
                </div>
                {#each r.parts as part}
                  {@const pt = paintById(part.id)}
                  <div class="inkrow"><span class="dot" style="background: {pt?.hex}"></span><span><b>{mixMode === 'simple' && part.parts ? t('mix.parts', { n: part.parts }) : `${Math.round(part.frac * 100)}%`}</b> {pt?.name} <span class="muted">· {pt?.brand} · {pt?.line}{mixMode === 'simple' ? ` · ${Math.round(part.frac * 100)}%` : ''}</span></span></div>
                {/each}
              </div>
            {/each}
            {#if list[0] && list[0].dE > 5}<p class="muted">{t('mix.farHint')}</p>{/if}
            <p class="muted">{t('mix.stats', { n: mix.r.considered, ms: mix.r.ms })}</p>
          {:else}
            <button class="primary" disabled={mixBusy} onclick={() => runMix(c.lab, key)}>{mixBusy ? t('mix.busy') : t('mix.run')}</button>
          {/if}
        {:else if artSet.type}
          <button class="primary" disabled>{t('mix.run')}</button>
          <p class="muted">{t('mix.notOpaque')}</p>
        {/if}
      {:else if !IOS_BUILD}
        <p class="muted">{t('card.choosePaints')}</p>
        <p class="muted">{t('mix.fromAll')} {@render i('mix')}</p>
        <button class="primary" disabled>{t('mix.run')}</button>
        <p class="muted">{t('mix.needPaints')}</p>
      {/if}
    </section>
  {/if}

  {#if compareA || compareB}
    {@const slots = [['A', compareA], ['B', compareB]] as const}
    <section class="card compare" aria-live="polite">
      <div class="row head">
        <h2>{t('cmp.title')}</h2>
        <button class="alt" onclick={() => { compareA = compareB = null; cmpSlot = 'A'; }} aria-label={t('cmp.close')} title={t('cmp.close')}>×</button>
      </div>
      <div class="cmpstage" style="background: {CMP_BG[cmpBg]}">
        {#each slots as [k, c]}
          <button class="cmpslot" class:on={cmpSlot === k} onclick={() => (cmpSlot = k)} aria-pressed={cmpSlot === k} aria-label={t('cmp.slot', { s: k })}>
            <span class="sw" style="background: {c ? c.codes.HEX : 'transparent'}"></span>
            <span class="lbl">{k} · {c ? c.codes.HEX : t('cmp.empty')}</span>
          </button>
        {/each}
      </div>
      <div class="row">
        <span class="muted">{t('cmp.bg')}</span>
        <div class="seg">
          {#each CMP_BGS as b}<button class:active={cmpBg === b} onclick={() => (cmpBg = b)}>{t(`cmp.bg.${b}` as Key)}</button>{/each}
        </div>
      </div>
      {#if compareA && compareB}
        {@const a = compareA}
        {@const b = compareB}
        {@const d = compareColors(a.rgb, b.rgb)}
        {@const v = compareVerdict(a.rgb, b.rgb)}
        {@const sg = (x: number) => (x > 0 ? '+' : '') + num(x)}
        <p class="verdict"><b>{verdictText(v)}</b></p>
        <table class="cmptab">
          <tbody>
            <tr><th>ΔE2000</th><td colspan="2">{num(d.dE2000)} · {t(v.opposite ? 'cmp.r.opposite' : (`cmp.r.${v.dE}` as Key))}</td></tr>
            <tr><th>{t('cmp.value')}</th><td>{num(a.value)} → {num(b.value)} <span class="muted nowrap">({t('cmp.of10', { a: valueOf10(a.value), b: valueOf10(b.value) })})</span></td><td>{sg(d.dValue)}</td></tr>
            <tr><th>{t('cmp.warmth')}</th><td>{num(a.temperature.warmth)} → {num(b.temperature.warmth)}</td><td>{sg(d.dWarmth)}</td></tr>
            <tr><th>{t('cmp.chroma')}</th><td>{num(a.chroma)} → {num(b.chroma)}</td><td>{sg(d.dChroma)}</td></tr>
            <tr><th>{t('cmp.hue')}</th><td>{a.hue}° → {b.hue}°</td><td>{d.dHue > 0 ? '+' : ''}{d.dHue}°</td></tr>
          </tbody>
        </table>
      {:else}
        <p class="muted">{t('cmp.needTwo')}</p>
      {/if}
      <div class="row">
        <button onclick={() => { [compareA, compareB] = [compareB, compareA]; }}>{t('cmp.swap')}</button>
      </div>
      <p class="muted">{t('cmp.how')}</p>
      {#if swatches.length}
        <p class="muted">{t('cmp.fromPalette', { s: cmpSlot })}</p>
        <div class="swatches small">
          {#each swatches as s, i}
            <button style="background: {s.hex}; color: {s.lab[0] > 55 ? '#000' : '#fff'}" onclick={() => toSlot(cmpSlot, colorInfo(s.rgb))} aria-label={`${cmpSlot} ← ${pkind} ${i + 1}: ${s.hex}`}>{i + 1}</button>
          {/each}
        </div>
      {/if}
    </section>
  {/if}

        {/if}
        {#if !opened || mode === 'photo'}
  {#if debug}
  <details class="card diag">
    <summary>{t('diag.title')}</summary>
    <p class="muted">{t('diag.lead')}</p>
  <section>
    <h2>Этап 5: проекты, экспорт, офлайн</h2>
    <ul class="targets">
      <li class={ok(swInfo?.version === VERSION)}>Офлайн: {swInfo ? `Service Worker ${swInfo.version}, в кэше ${swInfo.precached} файлов${swInfo.version === VERSION ? '' : ' (старая версия, перезапусти страницу)'}` : 'Service Worker не активен'}</li>
      <li class={ok(!!storage?.persisted)}>Хранилище: {storage ? `${storage.kind === 'opfs' ? 'OPFS' : 'IndexedDB'}, ${storage.persisted ? 'persist() разрешён' : 'persist() не разрешён'}` : '—'}</li>
      <li class={ok(!!fullLog && !fullLog.notes.length)}>PNG в полном размере: {fullLog ? `${fullLog.width}×${fullLog.height} из ${fullLog.sourceWidth}×${fullLog.sourceHeight}, ${fullLog.tiles} тайлов по ${fullLog.tile}, декод ${fullLog.ms.decode} мс, рендер ${fullLog.ms.render}, сжатие ${fullLog.ms.encode}, всего ${fullLog.ms.total}${fullLog.notes.length ? ' · ' + fullLog.notes.join('; ') : ''}` : 'открой 48 МП и нажми ⤓ PNG в Values'}</li>
      <li class={ok(!!net && !net.external.length && !net.bodies && !net.images.length)}>Сеть: {net ? `${net.total} запросов, к чужим доменам ${net.external.length}, с отправкой данных ${net.bodies}, с фото не из тестовых ${net.images.length}` : 'нажми «Проверить сеть»'}</li>
    </ul>
    <div class="row"><button onclick={auditNetwork}>Проверить сеть</button><button onclick={refreshProjects}>Обновить хранилище</button></div>
    <p class="muted">Приёмка: в авиарежиме приложение с экрана «Домой» открывается и обрабатывает новое фото; трафарет PDF печатается в размер ±1 мм; в сети нет запросов с фото.</p>
  </section>
  <section>
    <h2>Этап 4: тату-инструменты</h2>
    {#if opened}
      <ul class="targets">
        {#each TOOLS.filter(([k]) => k !== 'design') as [k, key]}
          <li class={ok(!!tattooLog[k])}>{t(key)}: {tattooLog[k] ? `${tattooLog[k].ms} мс на ${tattooLog[k].work}` : 'открой во вкладке Тату'}</li>
        {/each}
        <li class={ok(!!stencilInfo)}>Трафарет PDF: {stencilInfo ? `${stencilInfo.designMm[0]}×${stencilInfo.designMm[1]} мм; распечатай в 100 % и сверь линейку` : 'Тату → Линии → «Трафарет PDF 1:1»'}</li>
      </ul>
      <p class="muted">Приёмка этапа: на 10 эскизах студии предупреждения совпадают с оценкой мастера минимум в 8 случаях. Пороги стартовые и настраиваются.</p>
    {:else}
      <p class="muted">Открой эскиз.</p>
    {/if}
  </section>
  <section>
    <h2>Цели этапа 3</h2>
    {#if opened}
      <ul class="targets">
        <li class={ok(!!computeLog.clustering && computeLog.clustering.ms <= TARGET3.clusteringMs)}>
          Clustering: {computeLog.clustering ? `${computeLog.clustering.ms} мс на ${computeLog.clustering.work} (алгоритм ${computeLog.clustering.algoMs}), пятен ${computeLog.clustering.regions}` : 'открой Simplify, стиль «кластеры»'} (цель ≤ {TARGET3.clusteringMs})
        </li>
        <li class={ok(!!computeLog.graph && computeLog.graph.ms <= TARGET3.graphMs && progressEvents > 0)}>
          Graph: {computeLog.graph ? `${computeLog.graph.ms} мс на ${computeLog.graph.work} (алгоритм ${computeLog.graph.algoMs}), пятен ${computeLog.graph.regions}, индикатор ${progressEvents ? 'есть' : 'нет'}` : 'стиль «граф»'} (цель ≤ {TARGET3.graphMs} с индикатором)
        </li>
        <li class={ok(!!computeLog.posterize)}>Posterize: {computeLog.posterize ? `${computeLog.posterize.ms} мс` : 'стиль «постер»'}</li>
        <li class={ok(drawSlider.n > 0 && p95(drawSlider.samples) <= TARGET3.drawSliderMs)}>
          Drawing, слайдер Line: {drawSlider.n ? `p95 ${p95(drawSlider.samples)} мс, макс ${drawSlider.max} мс, кадров ${drawSlider.n}` : 'подвигай Line'} (ориентир ≤ {TARGET3.drawSliderMs})
        </li>
        <li class={ok(!!svgInfo)}>SVG: {svgInfo ? `${svgInfo.loops} контуров, ${(svgInfo.bytes / 1024).toFixed(0)} КБ; открой в Illustrator` : 'нажми SVG во вкладке Drawing'}</li>
      </ul>
      <p class="muted">Время включает первое чтение пикселей из GPU; «алгоритм» — только расчёт на CPU.</p>
      {#if computeLog.sketch || computeLog.contours}
        <p class="muted">Первый расчёт Drawing: Sketch {computeLog.sketch?.ms ?? '—'} мс, Contours {computeLog.contours?.ms ?? '—'} мс (при смене Line пересчитывается только порог).</p>
      {/if}
    {:else}
      <p class="muted">Открой фото: цели считаются на рабочей копии, для честного замера нужен образец 12 МП.</p>
    {/if}
  </section>

  <section>
    <h2>Цели этапа 2</h2>
    {#if opened}
      <ul class="targets">
        <li class={ok(!!palette && palette.totalMs <= TARGET2.paletteMs)}>
          Палитра: {palette ? `${palette.totalMs} мс (Dominant ${palette.dominant.length}, Range ${palette.range.length}, Accents ${palette.accents.length})` : 'нажми «Извлечь палитру»'} (цель ≤ {TARGET2.paletteMs})
        </li>
        <li class={ok(!!markerCheck && markerCheck.maxDE <= TARGET2.markerDE)}>
          Маркеры: {markerCheck ? `пипетка в ${markerCheck.n} маркерах даёт цвет образца, макс ΔE ${markerCheck.maxDE}` : 'проверка идёт после извлечения палитры'} (цель ≤ {TARGET2.markerDE})
        </li>
        <li class={ok(hlSlider.n > 0 && p95(hlSlider.samples) <= TARGET2.highlightMs)}>
          Highlight: {hlSlider.n ? `p95 ${p95(hlSlider.samples)} мс, макс ${hlSlider.max} мс, кадров ${hlSlider.n}` : 'выбери цвет, «Найти на фото» и подвигай допуск'} (цель ≤ {TARGET2.highlightMs})
        </li>
      </ul>
      {#if pickMs.length}<p class="muted">Пипетка: {pickMs.length} проб, p95 {p95(pickMs)} мс туда-обратно.</p>{/if}
    {:else}
      <p class="muted">Открой фото.</p>
    {/if}
  </section>

  <section>
    <h2>Цели этапа 1</h2>
    {#if opened}
      <ul class="targets">
        {#if opened.info.width * opened.info.height > 20e6}
          <li class="pass">48 МП открыто без выгрузки вкладки за {opened.firstFrameMs} мс{opened.step ? `, ступень деградации ${opened.step}` : ''}</li>
        {:else}
          <li class={ok(opened.firstFrameMs <= TARGET.previewMs)}>Превью {opened.firstFrameMs} мс (цель ≤ {TARGET.previewMs} для 12 МП)</li>
        {/if}
        <li class={ok(slider.n === 0 || p95(slider.samples) <= TARGET.sliderMs)}>
          Слайдер: {slider.n ? `p95 ${p95(slider.samples)} мс, макс ${slider.max} мс, кадров ${slider.n}` : 'подвигай любой слайдер'} (цель ≤ {TARGET.sliderMs})
        </li>
        <li class={ok(stall.max <= TARGET.stallMs)}>Пауза главного потока: макс {stall.max} мс (цель ≤ {TARGET.stallMs})</li>
      </ul>
      <p class="muted">
        {opened.label}: {opened.info.format} {opened.info.width}×{opened.info.height} ({(opened.bytes / 1048576).toFixed(1)} МБ) →
        рабочая копия {opened.work.width}×{opened.work.height}, {opened.method}{opened.step ? `, ступень деградации ${opened.step}` : ''}.
        Заголовок {opened.timings.header} мс, декодирование {opened.timings.decode} мс, загрузка в GPU {opened.timings.upload} мс.
      </p>
      {#if last}
        <p class="muted">Кадр: анализ {last.timings.analyzeMs} мс, пороги {last.timings.planMs} мс, рендер {last.timings.renderMs} мс, туда-обратно {last.roundTripMs} мс.</p>
      {/if}
      {#each opened.warnings as w}<p class="error">{w}</p>{/each}
    {:else}
      <p class="muted">Открой фото: для цели «превью ≤ 1,5 с» нужен образец 12 МП.</p>
    {/if}
  </section>

  <section>
    <h2>Сверка GPU и CPU</h2>
    <p class="muted">Рендерит 20 режимов на 4 эталонных фото на GPU и на CPU и сравнивает пиксели (Simplify и Drawing: результат CPU против показа на GPU). Плюс режим «как в оригинале» против порогов Color Study.</p>
    <button class="primary" onclick={runSelftest} disabled={!engine || !!busy}>Запустить сверку</button>
    {#if parity}
      <p class={ok(parity.pass)}>{parity.pass ? 'Совпадает' : 'Есть расхождения'} · {parity.cases.filter((c) => c.pass).length}/{parity.cases.length} · {parity.ms} мс · гистограммы ±{(parity.histogramMaxShareDiff * 100).toFixed(2)}%</p>
      <ul class="compact">
        {#each parity.cases.filter((c) => c.computeMs != null && c.fixture === 'stilllife') as c}
          <li class={ok(c.pass)}>{c.name}: {c.computeMs} мс на 1024×768</li>
        {/each}
        {#each parity.compat as c}
          <li class={ok(c.agreement >= 0.95)}>Как в оригинале, {c.fixture}: {(c.agreement * 100).toFixed(1)}% пикселей</li>
        {/each}
        {#each parity.cases.filter((c) => !c.pass) as c}
          <li class="fail">{c.fixture} · {c.name}: MSE L* {c.mseL}, расхождение {(c.mismatch * 100).toFixed(2)}%, макс {c.maxDiff}</li>
        {/each}
      </ul>
    {/if}
  </section>


  <section class="actions">
    <button class="primary" onclick={shareReport}>Поделиться отчётом</button>
    <button onclick={copyReport}>{copied || 'Копировать JSON'}</button>
    <button onclick={exportPng} disabled={!opened}>PNG рабочей копии</button>
  </section>
  {#if engine}<p class="sub">GPU: {engine.caps.renderer} · MAX_TEXTURE_SIZE {engine.caps.maxTextureSize} · вывод: {engine.caps.present === 'canvas' ? 'canvas в Worker' : 'ImageBitmap'}</p>{/if}
  </details>
  {/if}

  <footer>
    <span>{t('footer.offline')}</span>
    <span>{VERSION}</span>
    {#if !IOS_BUILD}<button class="link" onclick={toggleDebug} aria-pressed={debug}>{debug ? t('diag.hide') : t('diag.show')}</button>{/if}
  </footer>
        {/if}
      </div>
    </div>
  {/if}

  <nav class="modes" aria-label={t('tabs.label')}>
    {#each MODES as [m, key, d]}
      <button data-mode={m} aria-current={(editing ? 'edit' : mode) === m ? 'page' : undefined} aria-haspopup={m === 'edit' ? 'dialog' : undefined}
        disabled={m === 'edit' ? !opened || working || !engine : !opened && m !== 'photo'} onclick={() => goMode(m)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path {d} /></svg>{t(key)}
      </button>
    {/each}
  </nav>

  {#if shelf}
    <div class="shelf" role="dialog" aria-modal="true" aria-label={t('proj.title')}>
      <div class="row head">
        <div class="seg lang" role="group" aria-label={t('lang.label')}>
          {#each LANGS as [l, name, short]}
            <button class:active={i18n.lang === l} aria-pressed={i18n.lang === l} title={name} lang={l} onclick={() => setLang(l)}>{short}</button>
          {/each}
        </div>
        <button class="icon" onclick={() => (shelf = false)} aria-label={t('shelf.close')}>×</button>
      </div>
  <section class="shelfbody">
    <h2>{t('proj.title')}{project ? `: ${project.name}` : ''} {@render i('projects')}</h2>
    {#if project}
      <label class="row"><span>{t('proj.name')}</span><input type="text" value={project.name} onchange={(e) => renameCurrent((e.currentTarget as HTMLInputElement).value)} /></label>
      <p class="muted">{t('proj.autosave')}</p>
    {:else}
      <div class="row"><button class="primary" onclick={newProject} disabled={!opened || !!busy}>{t('proj.save')}</button></div>
      {#if !opened}<p class="muted">{t('proj.openFirst')}</p>{/if}
    {/if}
    {#if projectMsg}<p class="muted">{projectMsg}</p>{/if}
    {#each projects as p (p.id)}
      <div class="project" class:on={project?.id === p.id}>
        {#if p.thumb}<img src={thumbUrl(p)} alt="" />{:else}<span class="nothumb"></span>{/if}
        <button class="inkrow" onclick={async () => { if (await mayReplace()) await openProject(p); }} disabled={!!busy}><span>{p.name} <span class="muted">· {p.steps.length} {stepsWord(p.steps.length)} · {num(p.bytes / 1048576)} {t('unit.mb')} · {new Date(p.updated).toLocaleString(i18n.lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></span></button>
        <button class="alt" onclick={() => shareProject(p)} aria-label={t('proj.file')} title={t('proj.file')}>⤓</button>
        <button class="alt" onclick={() => removeProject(p)} aria-label={t('proj.delete')} title={t('proj.delete')}>✕</button>
      </div>
    {/each}
    <label class="file">{t('proj.openFile')} <input type="file" accept=".vishar,application/octet-stream" onchange={onProjectFile} /></label>
    {#if storage}
      <p class="muted">{t('proj.storage', { kind: storage.kind === 'opfs' ? 'OPFS' : 'IndexedDB', used: storage.usage != null ? num(storage.usage / 1048576) : '?', quota: storage.quota != null ? Math.round(storage.quota / 1048576) : '?' })} · {storage.persisted ? t('proj.persisted') : t('proj.notPersisted')}</p>
    {/if}
  </section>
    </div>
  {/if}
  {#if help}<Help section={mode} {installed} showAbout={helpAbout} onclose={() => { help = false; helpAbout = false; }} />{/if}

  {#if hint && hints[hint]}
    <div class="sheet" role="dialog" aria-label={hints[hint][0]}>
      <b>{hints[hint][0]}</b>
      <p>{hints[hint][1]}</p>
      <button onclick={() => (hint = null)}>{t('common.gotIt')}</button>
    </div>
  {/if}

  {#if editing && engine && opened}
    <Editor {engine} initial={$state.snapshot(topEdits) as PhotoEdits} source={{ width: opened.info.width, height: opened.info.height }}
      onDone={(e) => void applyEdits(e).finally(focusEditorTab)} onCancel={() => { editing = false; void focusEditorTab(); }} />
  {/if}

  {#if ask}
    <dialog class="ask" bind:this={askBox} oncancel={(e) => { e.preventDefault(); reply('cancel'); }} onclick={(e) => { if (e.target === askBox) reply('cancel'); }} aria-labelledby="ask-text">
      <p id="ask-text">{ask.text}</p>
      <div class="row">
        <button class={ask.danger ? 'danger' : 'primary'} onclick={() => reply('ok')}>{ask.ok}</button>
        {#if ask.alt}<button onclick={() => reply('alt')}>{ask.alt}</button>{/if}
        <button onclick={() => reply('cancel')}>{t('ask.cancel')}</button>
      </div>
    </dialog>
  {/if}

</main>

{#snippet paintRow(p: ArtPaint, dE: number, tag = '', from = '')}
  <div class="inkline">
    <div class="inkrow">
      {#if from}<span class="dot" style="background: {from}"></span><span class="muted">{tag}</span>{/if}
      <span class="dot" style="background: {artSet.tint && p.tint ? p.tint.hex : p.hex}"></span>
      <span>{p.name}{p.code ? ` (${p.code})` : ''} <span class="muted">· {p.brand} · {p.line} · ΔE {dE}{p.pigmentKey ? ` · ${p.pigmentKey.replaceAll('+', ', ')}` : ''}</span></span>
    </div>
    <button class="alt" class:active={artAlt === p.id} onclick={() => (artAlt = artAlt === p.id ? null : p.id)} aria-label={t('pig.alternatives')} title={t('pig.alternatives')}>⇄</button>
  </div>
  {#if artAlt === p.id && artCat}
    <div class="alts">
      {#each paintAlternatives(artCat, p, artSet.tint) as a}
        <div class="inkrow"><span class="dot" style="background: {artSet.tint && a.paint.tint ? a.paint.tint.hex : a.paint.hex}"></span><span>{a.paint.name} <span class="muted">· {a.paint.brand} · {a.paint.line} · {a.why && WHY_KEY[a.why] ? t(WHY_KEY[a.why]) : a.why} · ΔE {a.dE}</span></span></div>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet pickCard(k: 'art' | 'ink', title: string)}
  <button class="pickcard" class:open={pickOpen[k]} id="pick-{k}-btn" aria-expanded={pickOpen[k]} aria-controls={pickOpen[k] ? `pick-${k}-body` : undefined} onclick={() => togglePick(k)}>
    <b>{title}</b>
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
  </button>
{/snippet}

{#snippet pickFilter(k: 'art' | 'ink', label: string, options: string[][], chosen: string, choose: (v: string) => void)}
  <details class="pickbrand">
    <summary>{label}</summary>
    <div class="seg" role="group" aria-label={label}>
      {#each options as [v, name]}<button data-type={v} class:active={chosen === v} aria-pressed={chosen === v} onclick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; choose(v); void showPick(k); }}>{name}</button>{/each}
    </div>
  </details>
{/snippet}

{#snippet pickRow(target: string, m: PickMatch)}
  <div class="inkrow" data-testid="pick-row">
    <span class="pickpair"><span style="background: {target}" title={t('mix.target')}></span><span style="background: {m.hex}"></span></span>
    <span>{shadeName(m)} <span class="muted">· {m.brand} · {m.line}{m.byPhoto ? ` · ${t('pig.byPhoto')}` : ''}</span><br><b>{t(`mix.${matchLevel(m.dE)}` as Key)}</b> <span class="muted">· ΔE00 {num(m.dE)}</span></span>
  </div>
{/snippet}

{#snippet mixBlock(target: string, brand: string, single: number, key: string, pool: () => { id: string; lab: [number, number, number] }[], lab: [number, number, number], shade: (id: string) => { name: string; code: string; line: string; hex: string } | undefined)}
  <details class="pickbrand" data-testid="pick-mix">
    <summary>{t('pick.mixes')}</summary>
    <p class="muted">{t('pick.mixFrom', { b: brand })}</p>
    {#if pickMix?.key === key}
      {#each pickMix.list as r}
        <div class="recipe">
          <div class="inkrow pickmixhead"><span class="pickpair"><span style="background: {target}" title={t('mix.target')}></span><span style="background: {r.hex}" title={t('mix.result')}></span></span><span class="muted">ΔE00 {num(r.dE)}</span></div>
          {#each r.parts as part}
            {@const k = shade(part.id)}
            <div class="inkrow"><span class="dot" style="background: {k?.hex}"></span><span><b>{t('mix.parts', { n: part.parts ?? 1 })}</b> {k && shadeName(k)} <span class="muted">· {k?.line}</span></span></div>
          {/each}
        </div>
      {:else}
        <p class="muted">{t('pick.mixNone', { de: num(single) })}</p>
      {/each}
    {:else}
      <button class="primary" disabled={mixBusy} onclick={() => runPickMix(pool, lab, single, key)}>{mixBusy ? t('mix.busy') : t('mix.run')}</button>
    {/if}
  </details>
{/snippet}

{#snippet i(key: string)}
  <span class="i" role="button" tabindex="0" aria-label={hints[key]?.[0] ? `${t('common.whatIs')}: ${hints[key][0]}` : t('common.whatIs')}
    onclick={(e) => { e.preventDefault(); e.stopPropagation(); hint = hint === key ? null : key; }}
    onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hint = hint === key ? null : key; } }}>i</span>
{/snippet}

{#snippet toolRow(current: TattooTool | 'drawing')}
  <div class="seg wrap" role="group" aria-label={t('mode.tattoo')}>
    {#each TOOLS as [k, key]}
      {#if k === 'lines'}<button class:active={current === 'drawing'} aria-pressed={current === 'drawing'} onclick={openTattooDrawing}>{t('tab.drawing')}</button>{/if}
      <button class:active={current === k} aria-pressed={current === k} onclick={() => openTool(k)}>{t(key)}</button>
    {/each}
    {#if !IOS_BUILD}{@render i('tat.tool')}{/if}
  </div>
{/snippet}

{#snippet tipCard()}
  {#if tip}
    <div class="tip" role="note">
      <span>{t(tip)}</span>
      <div>
        <button onclick={() => saveTips({ off: false, seen: [...tips.seen, tip!] })}>{t('common.gotIt')}</button>
        <button class="link" onclick={() => saveTips({ off: true, seen: tips.seen })}>{t('tip.off')}</button>
      </div>
    </div>
  {/if}
{/snippet}

<style>
  :global(:root) {
    --bg: #e4e4e4;
    --fg: #1d1d1f;
    --muted: #6e6e73;
    --card: #fafafa;
    --line: #e3e3e0;
    --accent: #1d1d1f;
    --on-accent: #fff;
    --warn: #a14a06;
    --ok: #15803d;
    --bad: #b91c1c;
    --stage: #cccccc;
    color-scheme: light dark;
  }
  @media (prefers-color-scheme: dark) {
    :global(:root) {
      --bg: #121212;
      --fg: #f2f2f2;
      --muted: #9a9aa0;
      --card: #242424;
      --line: #2c2c30;
      --accent: #f2f2f2;
      --on-accent: #111;
      --ok: #4ade80;
      --bad: #f87171;
      --warn: #fbbf24;
      --stage: #1c1c1c;
    }
  }
  :global(body) {
    margin: 0;
    background: var(--bg);
    color: var(--fg);
    font: 15px/1.45 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    -webkit-text-size-adjust: 100%;
  }
  h1 { font-size: 20px; margin: 0; }
  h2 { font-size: 16px; margin: 0 0 6px; }
  .sub, .muted { color: var(--muted); font-size: 13px; margin: 4px 0; }
  .card {
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 12px;
    margin: 12px 0;
  }
  .chain { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
  .chain .muted { flex: 1 1 100%; margin: 0; }
  .chain button { font-size: 13px; padding: 4px 10px; }
  .stage {
    position: relative;
    height: 100%;
    background: var(--stage);
    overflow: hidden;
    touch-action: none;
  }
  .stage canvas { width: 100%; height: 100%; display: block; }
  .zoom { position: absolute; inset: 0; transform-origin: 0 0; }
  .stage.full {
    position: fixed; inset: 0; z-index: 40; height: auto; border-radius: 0;
    touch-action: none;
  }
  .fsbtn {
    position: absolute; top: 8px; right: 8px; z-index: 2;
    width: 36px; height: 36px; padding: 0; font-size: 18px; line-height: 1;
    background: rgba(0, 0, 0, 0.45); color: #fff; border-color: rgba(255, 255, 255, 0.35);
  }
  .fsbar {
    position: absolute; z-index: 2; display: flex; align-items: center; gap: 6px;
    top: calc(8px + env(safe-area-inset-top)); left: calc(8px + env(safe-area-inset-left)); right: calc(8px + env(safe-area-inset-right));
  }
  .fsbar button { min-width: 40px; height: 40px; background: rgba(0, 0, 0, 0.5); color: #fff; border-color: rgba(255, 255, 255, 0.35); }
  .fsbar button.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
  .fsname { flex: 1; min-width: 0; color: #fff; font-weight: 600; text-shadow: 0 1px 2px #000; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fshint { position: absolute; z-index: 2; left: 50%; transform: translateX(-50%); width: max-content; max-width: calc(100% - 24px); bottom: calc(64px + env(safe-area-inset-bottom)); margin: 0; padding: 4px 10px; border-radius: 12px; text-align: center; font-size: 12px; color: #fff; background: rgba(0, 0, 0, 0.55); pointer-events: none; }
  :global(body.noscroll) { overflow: hidden; }
  .hint { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; color: var(--muted); pointer-events: none; }
  .project { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
  .project img, .project .nothumb { width: 44px; height: 44px; object-fit: cover; border-radius: 6px; background: var(--line, #ddd); flex: none; }
  .project .inkrow { flex: 1; min-width: 0; }
  .project.on .inkrow { outline: 2px solid var(--accent); }
  .file { display: inline-block; font-weight: 600; color: var(--accent); cursor: pointer; }
  .file input { display: block; margin-top: 6px; font-size: 13px; max-width: 100%; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
  button {
    font: inherit;
    font-size: 14px;
    border: 1px solid var(--line);
    background: var(--card);
    color: var(--fg);
    border-radius: 8px;
    padding: 6px 10px;
    cursor: pointer;
  }
  button:disabled { opacity: 0.5; }
  .chip { font-size: 13px; padding: 4px 9px; }
  .primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 600; }
  .danger { color: var(--bad); border-color: var(--bad); font-weight: 600; }
  .ask { width: min(360px, calc(100% - 32px)); background: var(--card); color: var(--fg); border: 1px solid var(--line); border-radius: 12px; padding: 16px; }
  .ask::backdrop { background: rgba(0, 0, 0, 0.45); }
  .ask .row { flex-wrap: wrap; }
  .ask button { min-height: 44px; }
  .progress { position: absolute; left: 12px; right: 12px; bottom: 12px; height: 6px; border-radius: 3px; background: rgba(0, 0, 0, 0.25); overflow: hidden; }
  .progress span { display: block; height: 100%; background: var(--accent); transition: width 0.1s; }
  .overlay { position: absolute; inset: 0; pointer-events: none; }
  .overlay line { stroke: #fff; stroke-width: 1.5; opacity: 0.85; filter: drop-shadow(0 0 1px #000); }
  .overlay circle { stroke: #fff; stroke-width: 2; filter: drop-shadow(0 0 1px #000); }
  .overlay text { font-size: 11px; font-weight: 700; text-anchor: middle; }
  .overlay .sw { pointer-events: auto; stroke: #fff; stroke-width: 1.5; cursor: pointer; }
  .loupe { position: absolute; width: 120px; height: 120px; border-radius: 50%; overflow: hidden; border: 3px solid #fff; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.5); pointer-events: none; }
  .loupe canvas { width: 120px; height: 120px; display: block; }
  .loupe span { position: absolute; left: 0; right: 0; bottom: 0; height: 16px; }
  .swatches { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
  .swatches button { width: 54px; height: 54px; padding: 2px; display: flex; flex-direction: column; justify-content: space-between; align-items: flex-start; font-weight: 700; }
  .swatches small { font-weight: 400; font-size: 10px; }
  .colorhead { display: flex; gap: 12px; align-items: flex-start; }
  .big { width: 64px; height: 64px; border-radius: 10px; border: 1px solid var(--line); flex: none; }
  .tone { min-width: 40px; padding: 6px 8px; border: 2px solid transparent; border-radius: 8px; font-size: 13px; display: inline-flex; align-items: center; gap: 4px; }
  .tone.active { border-color: var(--fg); }
  .tone input[type='color'] { width: 22px; height: 22px; padding: 0; border: none; background: none; }
  .compare .row { display: flex; align-items: center; gap: 8px; margin: 8px 0; flex-wrap: wrap; }
  .compare .head { justify-content: space-between; flex-wrap: nowrap; align-items: center; }
  .compare .head h2 { margin: 0; }
  .cmpstage { display: flex; gap: 12px; padding: 16px; border-radius: 12px; border: 1px solid var(--line); margin: 6px 0 10px; }
  .cmpslot { flex: 1; display: flex; flex-direction: column; gap: 6px; padding: 6px; background: transparent; border: 2px solid transparent; }
  .cmpslot.on { border-color: var(--accent, #2f6fed); }
  .cmpslot .sw { display: block; height: 72px; border-radius: 10px; border: 1px dashed rgba(127, 127, 127, 0.7); }
  .cmpslot .lbl { font-size: 13px; background: var(--card); color: var(--fg); border-radius: 6px; padding: 2px 6px; align-self: flex-start; }
  .verdict { margin: 4px 0 8px; }
  .nowrap { white-space: nowrap; }
  .cmptab { width: 100%; border-collapse: collapse; font-size: 14px; margin-bottom: 8px; }
  .cmptab th { text-align: left; font-weight: 500; padding: 4px 6px 4px 0; }
  .cmptab td { padding: 4px 0; }
  .cmptab td:last-child { text-align: right; font-variant-numeric: tabular-nums; }
  .swatches.small button { width: 40px; height: 40px; justify-content: center; align-items: center; }
  .dot { width: 20px; height: 20px; border-radius: 50%; border: 1px solid var(--line); display: inline-block; flex: none; }
  .codes { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 4px; margin: 8px 0; }
  .codes button { text-align: left; font-size: 12px; font-family: ui-monospace, Menlo, monospace; }
  .codes span { display: block; color: var(--muted); font-family: -apple-system, sans-serif; font-size: 11px; }
  .seg button { padding: 6px 8px; }
  .seg.scroll { flex-wrap: nowrap; overflow-x: auto; overscroll-behavior-x: contain; max-width: 100%; }
  .seg.scroll button { flex: none; white-space: nowrap; }
  .active { background: var(--fg); color: var(--bg); border-color: var(--fg); }
  .controls .row { display: flex; align-items: center; gap: 10px; margin: 8px 0; flex-wrap: wrap; }
  .controls .row > span:first-child:not(.dot) { min-width: 92px; color: var(--muted); font-size: 14px; }
  .controls label.row { color: var(--muted); font-size: 14px; }
  .controls label.row b { color: var(--fg); min-width: 26px; }
  .controls input[type='range'] { flex: 1; min-width: 160px; }
  .inkline { display: flex; gap: 6px; align-items: stretch; }
  .inkline .inkrow { flex: 1; }
  .inkmix .muted { margin: 6px 0; }
  .mixrow { box-sizing: border-box; }
  div[data-testid='pick-row'], [data-testid='pick-mix'] .inkrow { box-sizing: border-box; }
  /* A plain full-width row: 44px to tap, a thin line above, no frame or margins of its own. */
  .pickcard { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; min-height: 44px; margin: 0; padding: 4px 2px; text-align: left; color: var(--fg); background: none; border: 0; border-top: 1px solid var(--line); border-radius: 0; }
  .pickcard b { font-size: 16px; }
  .pickcard svg { flex: none; }
  .pickcard.open svg { transform: rotate(180deg); }
  /* One row while closed, so the list starts right under the card button even in a low panel. */
  .pickfilters { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 0; }
  .pickbrand { margin: 0; flex: 1 1 0; min-width: 0; }
  .pickbrand[open] { flex-basis: 100%; }
  .pickbrand summary { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pickbrand summary { display: list-item; min-height: 44px; box-sizing: border-box; padding: 11px 12px; border: 1px solid var(--line); border-radius: 10px; color: var(--fg); }
  [data-testid='pick-mix'] { margin: 8px 0; }
  .pickpair { display: flex; flex: none; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
  .pickpair span { width: 26px; height: 36px; }
  .shades { display: flex; flex: none; }
  .shades .dot + .dot { margin-left: -8px; }
  .alt { margin: 4px 0; padding: 0 12px; font-size: 16px; }
  .alts { margin: 0 0 8px 16px; padding-left: 8px; border-left: 2px solid var(--line); }
  .inkrow { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; margin: 4px 0; padding: 6px 8px; font-size: 13px; }
  .inkrow.on, .levels button.on { outline: 2px solid var(--accent); outline-offset: 1px; }
  .levels button { flex: 1; border: 1px solid var(--line); border-radius: 4px; padding: 4px 0; font-size: 12px; }
  .check { gap: 6px !important; color: var(--fg) !important; }
  .i {
    display: inline-grid; place-items: center; width: 18px; height: 18px; margin-left: 4px; vertical-align: 1px;
    border: 1px solid var(--muted); border-radius: 50%; color: var(--muted); font: italic 600 11px/1 Georgia, serif; cursor: pointer;
  }
  .sheet {
    position: fixed; left: 12px; right: 12px; bottom: calc(12px + env(safe-area-inset-bottom)); z-index: 30;
    max-width: 640px; margin: 0 auto; padding: 14px; border-radius: 14px;
    background: var(--card); border: 1px solid var(--line); box-shadow: 0 8px 30px rgba(0, 0, 0, 0.25);
  }
  .sheet p { margin: 6px 0 10px; }
  details.common { margin-top: 10px; border-top: 1px solid var(--line); padding-top: 8px; }
  details summary { cursor: pointer; color: var(--muted); font-size: 14px; }
  .diag > section { border-top: 1px solid var(--line); padding: 10px 0 2px; margin-top: 10px; }
  /* 16px: iOS zooms into a focused field with smaller text and stays zoomed. */
  input[type='text'], input[type='search'] { font-size: 16px; }
  select { font: inherit; font-size: 16px; flex: 1; min-width: 160px; padding: 5px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--fg); }
  .seg { display: flex; gap: 4px; flex-wrap: wrap; }
  .minedots { display: flex; gap: 4px; flex-wrap: wrap; margin: 4px 0; }
  .minesearch { width: 100%; margin: 6px 0; }
  .minelist { max-height: 280px; overflow-y: auto; border: 1px solid var(--line); border-radius: 8px; padding: 4px 8px; }
  .minelist .check { display: flex; align-items: center; margin: 4px 0; font-size: 13px; }
  .warn { color: var(--warn); font-size: 13px; margin: 2px 0; }
  .recipe { border-top: 1px solid var(--line); margin-top: 6px; padding-top: 4px; }
  .pairs .row { font-size: 13px; }
  .pairs .weak { color: var(--accent); }
  .hist { width: 100%; height: 64px; display: block; margin-top: 8px; }
  .levels { display: flex; gap: 2px; margin-top: 6px; }
  .levels span { flex: 1; text-align: center; font-size: 11px; padding: 3px 0; border-radius: 4px; border: 1px solid var(--line); }
  .targets, .compact { list-style: none; padding: 0; margin: 6px 0; }
  .targets li, .compact li { padding: 3px 0 3px 22px; position: relative; font-size: 14px; }
  .targets li::before, .compact li::before { position: absolute; left: 0; }
  .pass { color: var(--ok); }
  .fail { color: var(--bad); }
  li.pass::before { content: '✓'; }
  li.fail::before { content: '✕'; }
  .error { color: var(--bad); font-size: 13px; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; border-top: 1px solid var(--line); padding-top: 10px; margin-top: 10px; }
  .cover { position: absolute; inset: 0; background: var(--stage); pointer-events: none; }
  .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .top { display: flex; align-items: center; gap: 8px; }
  .brand { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
  .brand img { border-radius: 7px; flex: none; }
  .title { min-width: 0; display: flex; flex-direction: column; }
  .beta-note { margin: 6px 0; color: var(--muted); font-size: 12px; line-height: 1.4; }
  .beta-about { font-size: inherit; min-height: 24px; }
  .brand h1 { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 18px; }
  .lang button { font-size: 12px; padding: 4px 8px; }
  .round { width: 32px; height: 32px; border-radius: 50%; padding: 0; font-weight: 700; flex: none; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 44px; padding: 0 16px;
    border: 1px solid var(--line); border-radius: 10px; background: var(--card); color: var(--fg); font-weight: 600; cursor: pointer;
  }
  .btn.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
  .btn.small { min-height: 34px; padding: 0 12px; font-size: 14px; }
  .btn:focus-within, label.btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .start .row { display: flex; gap: 8px; flex-wrap: wrap; margin: 10px 0; }
  .start h2 { font-size: 18px; }
  .label { font-size: 13px; font-weight: 600; margin: 12px 0 0; }
  .openbar { display: flex; align-items: center; gap: 8px; margin: 10px 0; }
  .openbar .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin: 0; }
  footer { display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; color: var(--muted); font-size: 12px; margin-top: 16px; }
  .link { border: none; background: none; color: var(--accent); padding: 0; font-size: 12px; text-decoration: underline; }
  .overlay.grid line { filter: none; opacity: 1; }
  .chain button.active { background: var(--fg); color: var(--bg); }
  button:focus-visible, .i:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

  /* Shell (B4): the photo fills the screen; only the panel scrolls. */
  :global(html), :global(body) { height: 100%; overflow: hidden; }
  .app {
    /* border-box: the safe-area padding is part of the screen height, not added to it. */
    display: grid; box-sizing: border-box; height: 100vh; height: 100dvh; overflow: hidden;
    grid-template: 'top' auto 'stage' minmax(0, 1fr) 'strip' auto 'panel' auto 'nav' auto / minmax(0, 1fr);
    padding: env(safe-area-inset-top) env(safe-area-inset-right) 0 env(safe-area-inset-left);
  }
  .app.empty { grid-template-rows: auto 0 0 minmax(0, 1fr) auto; }
  .app.empty:has(.stage [role='status']) { grid-template-rows: auto 120px 0 minmax(0, 1fr) auto; }
  .app.empty .stagebox { overflow: visible; z-index: 3; }
  button, .btn, select { min-height: 44px; min-width: 44px; }
  .top { grid-area: top; padding: 2px 8px; background: var(--card); gap: 2px; }
  .top h1 { font-size: 15px; }
  .brand picture, .brand img { display: block; }
  .start { max-width: 640px; margin-inline: auto; }
  .hero { display: flex; flex-direction: column; align-items: center; background: #0d0d0e; color: #ece8e1; border-radius: 12px; padding: 8px 0 14px; }
  .hero img { width: min(260px, 70%); height: auto; }
  .hero span { font-size: 17px; letter-spacing: 0.08em; }
  .tri { margin: 10px 0; }
  .tri img { display: block; width: 100%; max-height: 30dvh; object-fit: cover; border-radius: 12px; }
  .tri figcaption { display: grid; grid-template-columns: repeat(3, 1fr); text-align: center; font-size: 12px; color: var(--muted); padding-top: 4px; }
  .tip { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 4px 0; padding: 8px 8px 8px 12px; border: 1px solid var(--line); border-radius: 12px; font-size: 13px; }
  .tip span { flex: 1 1 200px; }
  .tip div { display: flex; gap: 4px; margin-left: auto; align-items: center; }
  .langs { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; }
  @media (orientation: portrait) and (min-width: 700px) {
    .panel > .body { width: 100%; max-width: 640px; margin-inline: auto; box-sizing: border-box; }
  }
  .icon { padding: 0 8px; border-color: transparent; background: transparent; font-size: 20px; }
  .icon.wide { font-size: 14px; }
  .editor-about { display: grid; place-items: center; flex: none; width: 40px; height: 40px; padding: 0; }
  .stagebox { grid-area: stage; position: relative; min-height: 0; }
  .stage.off { visibility: hidden; }
  .floating { position: absolute; left: 8px; right: 8px; top: 8px; margin: 0; padding: 0 0 0 10px; display: flex; align-items: center; gap: 8px; background: var(--card); border-radius: 8px; z-index: 3; }
  .floating span { flex: 1; min-width: 0; padding: 8px 0; overflow-wrap: anywhere; }
  .floating button { flex: none; border-color: transparent; background: transparent; }
  .hud { position: absolute; left: 8px; right: 8px; bottom: 8px; z-index: 2; display: flex; gap: 6px; flex-wrap: wrap; pointer-events: none; }
  .hud button { pointer-events: auto; background: color-mix(in srgb, var(--card) 90%, transparent); border-radius: 22px; padding: 0 14px; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: none; }
  .hud button[aria-pressed='true'] { background: var(--fg); color: var(--bg); }
  .fsbtn { width: 44px; height: 44px; }
  .wipe { position: absolute; top: 0; bottom: 0; width: 44px; margin-left: -22px; z-index: 2; display: grid; place-items: center; cursor: ew-resize; touch-action: none; }
  .wipe::before { content: ''; position: absolute; top: 0; bottom: 0; left: 21px; width: 2px; background: #fff; box-shadow: 0 0 3px #000; }
  .wipe span { position: relative; width: 34px; height: 34px; border-radius: 50%; background: #fff; color: #000; display: grid; place-items: center; box-shadow: 0 0 4px #000; }
  .strip { grid-area: strip; display: flex; gap: 6px; overflow-x: auto; padding: 6px 8px; background: var(--card); scrollbar-width: none; }
  .strip button { flex: none; min-width: 76px; display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 3px 6px; font-size: 13px; border-color: transparent; background: transparent; color: var(--muted); }
  .strip small { font-size: 11px; line-height: 1.15; max-width: 110px; text-align: center; }
  .strip canvas { width: 72px; height: 50px; object-fit: cover; border-radius: 6px; }
  [data-testid='art-types'] button { scroll-margin-block: 8px; }
  .paintentry { width: 100%; min-height: 48px; font-weight: 600; margin-top: 10px; border-color: var(--fg); }
  .palthumb { display: flex; width: 72px; height: 50px; border-radius: 6px; overflow: hidden; }
  .palthumb i { flex: 1; }
  .strip button.on { color: var(--fg); font-weight: 600; border-color: var(--accent); }
  .panel { grid-area: panel; display: flex; flex-direction: column; min-height: 0; background: var(--card); border-top: 1px solid var(--line); }
  .grab { display: flex; align-items: center; gap: 10px; width: 100%; border: none; border-radius: 0; background: transparent; padding: 0 14px; text-align: left; touch-action: none; }
  .grab span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
  .grab i { font-style: normal; color: var(--muted); }
  .body { display: flex; flex-direction: column; overflow: hidden auto; touch-action: pan-y pinch-zoom; overscroll-behavior: contain; padding: 0 12px; height: min(232px, 30dvh); }
  .body > * { flex: none; }
  /* Scroll anchoring would hold what is below an opening list and push its start out of view. */
  .body.noanchor { overflow-anchor: none; }
  .p-min .body { height: 0; }
  .p-full .body { height: 54dvh; }
  .app.empty .body { height: auto; flex: 1; }
  .app.empty .strip { display: none; }
  .body .card { border: none; border-top: 1px solid var(--line); border-radius: 0; background: transparent; margin: 8px 0 0; padding: 10px 0; }
  .body .card.controls { border-top: none; margin-top: 0; padding-top: 0; }
  /* The colour card comes first: it answers the tap just made. */
  .body .card[aria-live]:not(.compare) { order: -1; }
  .openbar.hide { display: none; }
  .chain.low { order: 1; margin-bottom: 8px; }
  .btn.small { min-height: 44px; }
  .modes { grid-area: nav; display: flex; background: var(--card); border-top: 1px solid var(--line); padding: 2px 4px max(4px, env(safe-area-inset-bottom)); }
  .modes button { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 4px 0; border: none; background: transparent; font-size: 12px; color: var(--muted); }
  .modes button[aria-current='page'] { color: var(--accent); font-weight: 600; }
  /* Six tabs on the narrowest phones: smaller labels instead of cut ones. */
  @media (max-width: 370px) { .modes { padding-left: 0; padding-right: 0; } .modes button { font-size: 11px; padding-left: 0; padding-right: 0; } }
  .modes svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
  .shelf { position: fixed; inset: 0; z-index: 20; overflow-y: auto; background: var(--bg); padding: calc(8px + env(safe-area-inset-top)) 16px calc(24px + env(safe-area-inset-bottom)); }
  .shelf .head { display: flex; justify-content: space-between; align-items: center; }
  /* «Печать»: the component's two elements take the stage and the panel. */
  .app.printing > :global(.print-stage) { grid-area: stage; z-index: 1; background: var(--stage); min-height: 0; }
  .app.printing > :global(.print-panel) { grid-area: panel; max-height: 46dvh; background: var(--card); border-top: 1px solid var(--line); }
  .app.printing.p-full > :global(.print-panel) { max-height: 58dvh; }

  /* The photo and the chrome around it are not text. The panel, fields and messages stay selectable. */
  .top, .stage, .strip, .grab, .modes, .app.printing > :global(.print-stage) { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  .top a { -webkit-touch-callout: default; }

  /* Wide and landscape: sections on the left, settings on the right. */
  @media (orientation: landscape) and (min-width: 700px) {
    .app {
      grid-template: 'top top top' auto 'nav stage panel' minmax(0, 1fr) 'nav strip panel' auto / 76px minmax(0, 1fr) clamp(272px, 30vw, 360px);
    }
    .app.empty { grid-template-rows: auto minmax(0, 1fr) 0; }
    /* Side by side the strip and the panel reach the bottom too: keep all three above the home indicator. */
    .app { padding-bottom: env(safe-area-inset-bottom); }
    .modes { flex-direction: column; justify-content: flex-start; padding-bottom: 4px; border-top: none; border-right: 1px solid var(--line); overflow-y: auto; }
    .modes button { flex: none; padding: 8px 0; }
    .panel { border-top: none; border-left: 1px solid var(--line); }
    .grab { pointer-events: none; }
    .grab i { display: none; }
    .body, .p-min .body, .p-full .body { height: auto; flex: 1; }
    .app.printing > :global(.print-panel), .app.printing.p-full > :global(.print-panel) { max-height: none; border-top: none; border-left: 1px solid var(--line); }
  }
  @media (orientation: landscape) and (min-width: 700px) and (max-height: 520px) {
    .modes button { padding: 2px 0; }
    .strip canvas, .palthumb { height: 32px; }
  }
</style>
