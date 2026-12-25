<script lang="ts">
  import type { Snippet } from 'svelte';
  // Print section (B11): two siblings, the artwork with draggable sheet frames and the controls.
  import { untrack } from 'svelte';
  import { editedSize, type PhotoEdits } from '../src/core/edit';
  import { sheetSize } from '../src/core/printpdf';
  import { paperMm, PAPERS, type PaperSize, type SheetRect } from '../src/core/sheets';
  import type { PrintSettings } from '../src/core/view';
  import { i18n, num } from './i18n.svelte';
  import { PRINT_STRINGS, type PrintKey } from './locales/print';
  import { toneText, type ToneKey } from './locales/tone';
  import type { TagScene } from './tone';
  import {
    basisOf, DEFAULT_PRINT, exportPdf, exportSheetPng, exportToneMapPng, followEdits, tagsForSheets, LOW_PPI, MAX_PPI, moveSheetTo, planSheets,
    positions, RULER_KEY, sourcePpi, validRuler, type ExportJob,
  } from './print';

  interface Props {
    /** Holds the photo for one export; call the result when it is over. */
    lock(): () => void;
    /** Something else is working on the photo: no export now. */
    locked: boolean;
    preview(): Promise<Blob>;
    full(): Promise<Blob>;
    widthCm: number;
    onwidth(cm: number): void;
    edits: PhotoEdits;
    sourceW: number;
    sourceH: number;
    viewKey: string;
    settings: PrintSettings | undefined;
    onsettings(s: PrintSettings): void;
    save(blob: Blob, name: string): Promise<void>;
    /** Expected width of full() in px when it is smaller than the edited photo (CPU views). */
    fullWidth?: number;
    /**
     * Tone tags (T7): the scene of the current Values settings, e.g.
     * () => loadScene(engine, $state.snapshot(vs.values), { lang: i18n.lang, pins }).
     * Absent = no «Tone tags» choice. null or a rejection = print without tags, with a message.
     */
    tagScene?: () => Promise<TagScene | null>;
    /** A short tip shown above the print settings. */
    tip?: Snippet;
  }
  let { lock, locked, preview, full, widthCm, onwidth, edits, sourceW, sourceH, viewKey, settings, onsettings, save, fullWidth, tagScene, tip }: Props = $props();

  const tp = (key: PrintKey, p: Record<string, string | number> = {}) =>
    PRINT_STRINGS[i18n.lang][key].replace(/\{(\w+)\}/g, (m, k) => (p[k] != null ? String(p[k]) : m));

  const s = $derived(settings ?? DEFAULT_PRINT);
  const paperKey = $derived<PaperSize>(s.paper ?? 'a4');
  /** Two fingers on the sheets size the print: the width under the fingers, stored when they lift. */
  let pinch = $state<{ cm: number; from: number } | null>(null);
  const shownCm = $derived(pinch?.cm ?? widthCm);
  const widthMm = $derived(shownCm * 10);
  const frame = $derived(editedSize(sourceW, sourceH, edits));
  const heightMm = $derived((widthMm * frame[1]) / frame[0]);

  function readRuler() {
    try { return validRuler(Number(localStorage.getItem(RULER_KEY) ?? 100)); } catch { return 100; }
  }
  let ruler = $state(readRuler());
  function setRuler(input: HTMLInputElement) {
    ruler = validRuler(input.valueAsNumber);
    input.value = String(ruler);
    try { localStorage.setItem(RULER_KEY, String(ruler)); } catch {}
  }

  // Per device, not part of PrintSettings; old saved settings stay as they were.
  const TAGS_KEY = 'vishar.print.tags';
  type TagMode = 'none' | 'sheets' | 'map';
  const TAG_MODES: [TagMode, ToneKey][] = [['none', 'printNone'], ['sheets', 'printSheets'], ['map', 'printMap']];
  function readTags(): TagMode {
    try {
      const v = localStorage.getItem(TAGS_KEY);
      return v === 'sheets' || v === 'map' ? v : 'none';
    } catch { return 'none'; }
  }
  let tagMode = $state<TagMode>(readTags());
  function setTags(v: TagMode) {
    tagMode = v;
    try { localStorage.setItem(TAGS_KEY, v); } catch {}
  }

  function commit(patch: Partial<PrintSettings>) {
    onsettings({ ...$state.snapshot(s), ...patch, basis: basisOf($state.snapshot(edits) as PhotoEdits, sourceW, sourceH, widthMm) } as PrintSettings);
  }

  // Crop or turn since the positions were stored: keep the scale and the places.
  $effect(() => {
    const stored = widthCm * 10;
    if (!(sourceW > 0 && sourceH > 0 && stored > 0)) return;
    const next = followEdits($state.snapshot(s) as PrintSettings, $state.snapshot(edits) as PhotoEdits, sourceW, sourceH, stored, ruler);
    if (!next) return;
    untrack(() => {
      onsettings(next.settings);
      if (Math.abs(next.widthMm - stored) > 1e-6) onwidth(next.widthMm / 10);
    });
  });

  // --- preview picture

  let url = $state('');
  let previewError = $state('');
  $effect(() => {
    void viewKey;
    let stale = false, made = '';
    untrack(() => preview()).then(
      (blob) => { if (!stale) { made = url = URL.createObjectURL(blob); previewError = ''; } },
      (e) => { if (!stale) previewError = tp('failed', { e: String((e as Error)?.message ?? e) }); },
    );
    return () => { stale = true; if (made) setTimeout(() => URL.revokeObjectURL(made), 1000); };
  });

  // --- sheets

  let drag = $state<{ i: number; x: number; y: number } | null>(null);
  let selected = $state(0);
  const planned = $derived.by((): SheetRect[] | null => {
    if (!(widthMm > 0 && heightMm > 0)) return null;
    try { return planSheets(s, widthMm, heightMm, ruler); } catch { return null; }
  });
  const sheets = $derived((planned ?? []).map((q, i) => (drag?.i === i ? { ...q, x: drag.x, y: drag.y } : q)));
  const sel = $derived(Math.min(selected, Math.max(0, sheets.length - 1)));
  /** Margin in artwork mm (the printer correction shrinks it like everything else). */
  const m = $derived((s.marginMm * ruler) / 100);

  function move(i: number, x: number, y: number) {
    if (planned?.[i]) commit(moveSheetTo($state.snapshot(s) as PrintSettings, planned, i, x, y, widthMm, heightMm));
  }
  function nudge(dx: number, dy: number, i = sel) {
    const q = sheets[i];
    if (q) move(i, q.x + dx, q.y + dy);
  }
  function arrows(e: KeyboardEvent, i = sel) {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (!d) return;
    e.preventDefault();
    selected = i;
    const step = e.shiftKey ? 10 : 1;
    nudge(d[0] * step, d[1] * step, i);
  }

  function setMode(mode: 'one' | 'auto') {
    if (mode === 'auto') { commit({ mode: 'auto', sheets: [] }); selected = 0; return; }
    if (s.mode === 'one') return;
    // The sheet in hand becomes the single one.
    commit({ mode: 'one', sheets: sheets[sel] ? positions([sheets[sel]]) : [] });
    selected = 0;
  }
  /** Orientation, margin or overlap: many sheets are laid out again, a single one keeps its centre. */
  function relayout(patch: Partial<PrintSettings>) {
    if (s.mode !== 'one') { commit({ ...patch, mode: 'auto', sheets: [] }); return; }
    const q = sheets[0], orient = patch.orient;
    if (!q || !orient) { commit(patch); return; }
    if (orient === 'auto') { commit({ ...patch, sheets: [] }); return; }
    const d = q.orient === orient ? 0 : (q.w - q.h) / 2;
    commit({ ...patch, sheets: [{ x: q.x + d, y: q.y - d, orient }] });
  }
  /** Another paper: many sheets are laid out again, a single one keeps its centre. */
  function setPaper(next: PaperSize) {
    if (next === paperKey) return;
    const paper = next === 'legal' ? ('legal' as const) : undefined;
    const q = sheets[0];
    if (s.mode !== 'one' || !q) { commit({ paper, mode: s.mode === 'one' ? 'one' : 'auto', sheets: [] }); selected = 0; return; }
    const size = sheetSize(q.orient, s.marginMm, ruler, next);
    commit({ paper, sheets: [{ x: q.x + (q.w - size.w) / 2, y: q.y + (q.h - size.h) / 2, orient: q.orient }] });
  }
  function numberField(input: HTMLInputElement, lo: number, hi: number, current: number, set: (v: number) => void) {
    const v = input.valueAsNumber;
    if (!Number.isFinite(v)) { input.value = String(current); return; }
    const c = Math.min(hi, Math.max(lo, v));
    input.value = String(c);
    if (c !== current) set(c);
  }

  // --- stage: the wheel and a one-finger drag move the view; two fingers change the printed width

  let cw = $state(0), ch = $state(0);
  let cam = $state({ z: 1, dx: 0, dy: 0 });
  let svg = $state<SVGSVGElement>();
  function bounds() {
    let x0 = 0, y0 = 0, x1 = widthMm, y1 = heightMm;
    for (const q of planned ?? []) {
      x0 = Math.min(x0, q.x - m); y0 = Math.min(y0, q.y - m);
      x1 = Math.max(x1, q.x + q.w + m); y1 = Math.max(y1, q.y + q.h + m);
    }
    const pad = Math.max(x1 - x0, y1 - y0) * 0.03;
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
  }
  /** Held still while a finger is down, so the picture does not run away under it. */
  let frozen = $state<ReturnType<typeof bounds> | null>(null);
  const box = $derived.by(() => {
    const b = frozen ?? bounds();
    // While sizing, the view stays put around the middle of the artwork, so it is the picture that grows.
    const grow = pinch ? (pinch.cm - pinch.from) * 5 : 0;
    return { x: b.x + (b.w * (1 - 1 / cam.z)) / 2 + cam.dx + grow, y: b.y + (b.h * (1 - 1 / cam.z)) / 2 + cam.dy + (grow * frame[1]) / frame[0], w: b.w / cam.z, h: b.h / cam.z };
  });
  /** CSS px per artwork mm. */
  const scale = $derived(cw > 0 && ch > 0 ? Math.min(cw / box.w, ch / box.h) : 1);

  const pointers = new Map<number, [number, number]>();
  type Gesture =
    | { t: 'sheet'; i: number; x: number; y: number; sx: number; sy: number; moved: boolean }
    | { t: 'pan'; x: number; y: number; dx: number; dy: number }
    // cm: the width when the second finger landed; raw: the width the fingers stand at now,
    // unrounded; d: the distance between them at the last step.
    | { t: 'size'; d: number; cm: number; raw: number; moved: boolean };
  let gesture: Gesture | null = null;

  const apart = () => {
    const [a, b] = [...pointers.values()];
    // Fingers almost touching would turn a small move into a huge ratio.
    return Math.max(24, Math.hypot(a[0] - b[0], a[1] - b[1]));
  };
  function fits(cm: number) {
    try { planSheets(s, cm * 10, (cm * 10 * frame[1]) / frame[0], ruler); return true; } catch { return false; }
  }
  /** Forgets every finger and whatever they were doing; nothing is stored. */
  function release() {
    pointers.clear();
    gesture = null;
    drag = null;
    pinch = null;
    frozen = null;
  }
  /** A capture taken away without pointerup: treated as a cancel. */
  function lost(e: PointerEvent) {
    // Touch first captures the shape under the finger; only the picture's own loss counts.
    if (e.target === svg && pointers.has(e.pointerId)) release();
  }
  function down(e: PointerEvent) {
    if (e.button > 0 || !svg) return;
    // A first finger starts afresh: one whose lift never arrived would count as the second,
    // and the width would follow the distance to a spot nobody is touching.
    if (e.isPrimary && pointers.size) release();
    // Two fingers make the gesture. A third is not tracked, so it cannot move, end or cancel it.
    if (pointers.size >= 2) return;
    svg.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    frozen ??= bounds();
    if (pointers.size === 2) {
      // A sheet being dragged by the first finger goes back: this is a resize now.
      drag = null;
      gesture = busy ? null : { t: 'size', d: apart(), cm: widthCm, raw: widthCm, moved: false };
      return;
    }
    const matrix = svg.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    const i = [sel, ...sheets.keys()].find((n) => {
      const q = sheets[n];
      return q && p.x >= q.x - m && p.x <= q.x + q.w + m && p.y >= q.y - m && p.y <= q.y + q.h + m;
    });
    if (i === undefined) gesture = { t: 'pan', x: e.clientX, y: e.clientY, dx: cam.dx, dy: cam.dy };
    else {
      selected = i;
      gesture = { t: 'sheet', i, x: e.clientX, y: e.clientY, sx: sheets[i].x, sy: sheets[i].y, moved: false };
    }
  }
  function motion(e: PointerEvent) {
    if (!pointers.has(e.pointerId) || !gesture) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    const g = gesture;
    if (g.t === 'size') {
      if (pointers.size < 2) return;
      const d = apart();
      // Two fingers resting do not round a typed width. Sizing counts from where the fingers
      // left the dead zone, so it starts without a jump.
      if (!g.moved) {
        if (Math.abs(d - g.d) < 8) return;
        g.moved = true;
        g.d = d;
        return;
      }
      // Step by step, not from the first distance: at a limit the fingers can turn back and the
      // width follows at once, with no travel to undo first.
      const raw = Math.min(200, Math.max(1, (g.raw * d) / g.d));
      g.d = d;
      const cm = Math.round(raw * 2) / 2;
      // A size with more sheets than the layout allows is not taken: the last one that fits stays.
      if (!fits(cm)) return;
      g.raw = raw;
      pinch = { cm, from: g.cm };
    } else if (g.t === 'pan') {
      cam = { z: cam.z, dx: g.dx - (e.clientX - g.x) / scale, dy: g.dy - (e.clientY - g.y) / scale };
    } else {
      const ex = e.clientX - g.x, ey = e.clientY - g.y;
      if (!g.moved && Math.hypot(ex, ey) < 6) return;
      g.moved = true;
      const q = planned?.[g.i];
      if (!q) return;
      const at = moveSheetTo(s, planned!, g.i, g.sx + ex / scale, g.sy + ey / scale, widthMm, heightMm).sheets[g.i];
      drag = { i: g.i, x: at.x, y: at.y };
    }
  }
  function up(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return;
    if (gesture?.t === 'sheet' && drag && e.type === 'pointerup') move(drag.i, drag.x, drag.y);
    // Lifting either finger keeps the size; a cancelled touch drops it.
    if (gesture?.t === 'size') {
      if (pinch && e.type === 'pointerup' && pinch.cm !== widthCm) onwidth(pinch.cm);
      pinch = null;
    }
    drag = null;
    gesture = null;
    if (!pointers.size) frozen = null;
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    cam = { ...cam, z: Math.min(8, Math.max(1, cam.z * Math.exp(-e.deltaY / 500))) };
  }
  $effect(() => {
    const el = svg;
    if (!el) return;
    el.addEventListener('wheel', wheel, { passive: false });
    // Safari's own page zoom gesture must not start over the picture.
    const noZoom = (e: Event) => e.preventDefault();
    el.addEventListener('gesturestart', noZoom);
    // If the picture goes away under the fingers, their up events never arrive.
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('gesturestart', noZoom); untrack(release); };
  });

  // --- export

  const sourceFrameW = $derived(Math.min(frame[0], fullWidth ?? frame[0]));
  const ppi = $derived(Math.min(MAX_PPI, sourcePpi(sourceFrameW, widthMm)));
  let busy = $state<{ text: string; done: number; total: number } | null>(null);
  let message = $state('');
  let last = $state.raw<{ blob: Blob; name: string }[]>([]);
  let abort: AbortController | null = null;
  $effect(() => () => abort?.abort());

  async function run(kind: 'pdf' | 'one' | 'all') {
    if (busy || locked || !planned) return;
    const release = lock();
    const ctl = (abort = new AbortController());
    // Everything is taken now: later taps do not change a running export.
    const job: ExportJob = {
      sheets: planned.map((q) => ({ ...q })), widthMm, settings: $state.snapshot(s) as PrintSettings, measuredMm: ruler, signal: ctl.signal,
      progress: (done, total) => { busy = { text: tp('progress', { i: Math.min(done + 1, total), n: total }), done, total }; },
    };
    const one = sel, cm = Math.round(widthMm) / 10, paperFile = job.settings.paper ?? 'a4';
    let bm: ImageBitmap | null = null;
    message = '';
    last = [];
    busy = { text: tp('preparing'), done: 0, total: job.sheets.length };
    const mode = tagScene ? tagMode : 'none', lang = i18n.lang;
    let note = '';
    try {
      if (mode !== 'none') {
        const scene = await tagScene!().catch(() => null);
        if (scene) job.tags = { mode, scene, lang };
        else note = toneText(lang, 'noTags');
      }
      const blob = await full();
      if (ctl.signal.aborted) throw new DOMException('cancelled', 'AbortError');
      bm = await createImageBitmap(blob);
      const made: { blob: Blob; name: string }[] = [];
      if (kind === 'pdf') made.push({ blob: await exportPdf(bm, job), name: `vishar-${paperFile}-${cm}cm${job.settings.mirror ? '-mirror' : ''}.pdf` });
      else {
        const which = kind === 'one' ? [one] : [...job.sheets.keys()];
        for (const [n, i] of which.entries()) {
          job.progress(n, which.length);
          made.push({ blob: await exportSheetPng(bm, job, i), name: `vishar-${paperFile}-${cm}cm-${job.sheets[i].id}.png` });
        }
        if (kind === 'all' && job.tags?.mode === 'map') made.push({ blob: await exportToneMapPng(bm, job), name: `vishar-${paperFile}-${cm}cm-tones.png` });
      }
      const all = tagsForSheets(job);
      // PNG of one sheet: only what was lost on the whole layout is worth telling.
      if (all.skipped) note = toneText(lang, 'skipped', { n: all.skipped });
      for (const f of made) {
        if (ctl.signal.aborted) throw new DOMException('cancelled', 'AbortError');
        await save(f.blob, f.name);
      }
      last = made;
      message = [tp('done', { ppi: Math.round(Math.min(MAX_PPI, sourcePpi(bm.width, job.widthMm))) }), note].filter(Boolean).join(' ');
    } catch (e) {
      message = (e as Error)?.name === 'AbortError' ? tp('cancelled') : tp('failed', { e: String((e as Error)?.message ?? e) });
    } finally {
      bm?.close();
      busy = null;
      abort = null;
      release();
    }
  }
  async function again() {
    try {
      for (const f of last) await save(f.blob, f.name);
    } catch (e) {
      message = tp('failed', { e: String((e as Error)?.message ?? e) });
    }
  }

  const paper = (q: SheetRect) => ({ x: q.x - m, y: q.y - m, w: q.w + 2 * m, h: q.h + 2 * m });
  const mmSize = (q: SheetRect) => paperMm(q.orient, paperKey).map((v) => num(v)).join('×');
  const paperName = $derived(PAPERS[paperKey].name);
  const uid = $props.id();
</script>

<div class="print-stage" bind:clientWidth={cw} bind:clientHeight={ch}>
  {#if url && planned}
    <!-- The frames inside are the focusable controls; the pointer handlers sit on the whole picture. -->
    <svg bind:this={svg} viewBox="{box.x} {box.y} {box.w} {box.h}" role="group" aria-label={tp('stage')}
      onpointerdown={down} onpointermove={motion} onpointerup={up} onpointercancel={up} onlostpointercapture={lost}>
      <image href={url} x="0" y="0" width={widthMm} height={heightMm} preserveAspectRatio="none" />
      <mask id="{uid}-dim" maskUnits="userSpaceOnUse" x={box.x - box.w} y={box.y - box.h} width={box.w * 3} height={box.h * 3}>
        <rect x={box.x - box.w} y={box.y - box.h} width={box.w * 3} height={box.h * 3} fill="#fff" />
        {#each sheets as q}<rect x={q.x} y={q.y} width={q.w} height={q.h} fill="#000" />{/each}
      </mask>
      <rect x={box.x - box.w} y={box.y - box.h} width={box.w * 3} height={box.h * 3} fill="#000" opacity="0.55" mask="url(#{uid}-dim)" />
      {#each sheets as q, i}
        {@const p = paper(q)}
        {@const label = i !== sel ? q.id : paperKey === 'a4' ? `${q.id} · ${paperName} · ${mmSize(q)}` : `${q.id} · ${paperName}`}
        <g class="sheet" class:on={i === sel} role="button" tabindex="0" aria-pressed={i === sel} aria-label={tp('sheet', { id: q.id })}
          data-sheet={q.id} onfocus={() => (selected = i)} onkeydown={(e) => arrows(e, i)}>
          <rect class="under" x={p.x} y={p.y} width={p.w} height={p.h} />
          <rect class="edge" x={p.x} y={p.y} width={p.w} height={p.h} />
          <rect class="tag" x={q.x + 4 / scale} y={q.y + 4 / scale} width={(label.length * 8 + 12) / scale} height={22 / scale} rx={5 / scale} />
          <text x={q.x + 10 / scale} y={q.y + 20 / scale} font-size={13 / scale}>{label}</text>
        </g>
      {/each}
    </svg>
    {#if cam.z !== 1 || cam.dx !== 0 || cam.dy !== 0}
      <button class="fit" onclick={() => (cam = { z: 1, dx: 0, dy: 0 })}>{tp('fit')}</button>
    {/if}
    {#if pinch}
      <p class="sizing" role="status">{tp('size', { w: num(shownCm), h: num(heightMm / 10), n: planned ? planned.length : '—', paper: paperName })}</p>
    {/if}
  {:else}
    <p class="hintline" role="status">{previewError || (planned ? tp('loading') : tp('tooMany'))}</p>
  {/if}
</div>

<div class="print-panel">
  {@render tip?.()}
  <h2>{tp('title')}</h2>
  <label class="field">
    <span>{tp('width')}</span>
    <input type="number" inputmode="decimal" min="1" max="200" step="0.5" value={Math.round(shownCm * 100) / 100} disabled={!!busy}
      onchange={(e) => numberField(e.currentTarget, 1, 200, widthCm, onwidth)} />
  </label>
  <p class="muted" data-testid="size">{tp('size', { w: num(shownCm), h: num(heightMm / 10), n: planned ? planned.length : '—', paper: paperName })}</p>
  <p class="muted">{tp('pinch')}</p>
  {#if !planned}<p class="warn" role="alert">{tp('tooMany')}</p>{/if}

  <fieldset disabled={!!busy}>
    <div class="seg" role="group" aria-label={tp('paper')}>
      {#each Object.keys(PAPERS) as PaperSize[] as key}
        <button aria-pressed={paperKey === key} aria-label="{tp('paper')}: {PAPERS[key].name}, {paperMm('portrait', key).map((v) => num(v)).join(' × ')} mm" onclick={() => setPaper(key)}>{PAPERS[key].name}</button>
      {/each}
    </div>
    <div class="seg" role="group" aria-label={tp('layout')}>
      <button aria-pressed={s.mode === 'one'} onclick={() => setMode('one')}>{tp('one')}</button>
      <button aria-pressed={s.mode !== 'one'} onclick={() => setMode('auto')}>{tp('all')}</button>
    </div>
    {#if s.mode === 'manual'}<button class="wide" onclick={() => setMode('auto')}>{tp('reset')}</button>{/if}
    <div class="seg" role="group" aria-label={tp('orient')}>
      {#each ['auto', 'portrait', 'landscape'] as const as o}
        <button aria-pressed={s.orient === o} onclick={() => relayout({ orient: o })}>{tp(o)}</button>
      {/each}
    </div>
    {#if s.mode !== 'one'}
      <label class="field">
        <span>{tp('overlap')}</span>
        <input type="number" inputmode="numeric" min="0" max="30" step="1" value={s.overlapMm}
          onchange={(e) => numberField(e.currentTarget, 0, 30, s.overlapMm, (v) => relayout({ overlapMm: v }))} />
      </label>
    {/if}
    {#if tagScene}
      <p class="muted">{toneText(i18n.lang, 'printTags')}</p>
      <div class="seg" role="group" aria-label={toneText(i18n.lang, 'printTags')}>
        {#each TAG_MODES as [v, key]}
          <button aria-pressed={tagMode === v} onclick={() => setTags(v)}>{toneText(i18n.lang, key)}</button>
        {/each}
      </div>
    {/if}
    <label class="check"><input type="checkbox" checked={s.mirror} onchange={(e) => commit({ mirror: e.currentTarget.checked })} /> {tp('mirror')}</label>

    {#if sheets[sel]}
      <div class="nudge" role="group" aria-label={tp('nudge', { id: sheets[sel].id })}>
        <p class="muted">{tp('nudge', { id: sheets[sel].id })}</p>
        {#each [['←', 'left', -1, 0], ['↑', 'up', 0, -1], ['↓', 'down', 0, 1], ['→', 'right', 1, 0]] as const as [sign, name, dx, dy]}
          <button aria-label="{sheets[sel].id} {tp(name)} 1 mm" onclick={(e) => nudge(dx * (e.shiftKey ? 10 : 1), dy * (e.shiftKey ? 10 : 1))} onkeydown={(e) => arrows(e)}>{sign}</button>
        {/each}
      </div>
    {/if}

    <details>
      <summary>{tp('more')}</summary>
      <label class="field">
        <span>{tp('margin')}</span>
        <input type="number" inputmode="decimal" min="0" max="25" step="1" value={s.marginMm}
          onchange={(e) => numberField(e.currentTarget, 0, 25, s.marginMm, (v) => relayout({ marginMm: v }))} />
      </label>
      <label class="field">
        <span>{tp('ruler')}</span>
        <input type="number" inputmode="decimal" min="80" max="120" step="0.5" value={ruler} onchange={(e) => setRuler(e.currentTarget)} />
      </label>
      <p class="muted">{tp('rulerNote')}</p>
    </details>
  </fieldset>

  <p class="muted" data-testid="ppi">{tp('ppi', { n: Math.round(ppi) })}</p>
  {#if ppi < LOW_PPI}<p class="warn" role="alert">{tp('low')}</p>{/if}

  <button class="wide primary" disabled={!!busy || locked || !planned} onclick={() => run('pdf')}>{tp('pdf')}{planned ? ` · ${planned.length}` : ''}</button>
  <div class="seg">
    <button disabled={!!busy || locked || !sheets[sel]} onclick={() => run('one')}>{tp('pngOne', { id: sheets[sel]?.id ?? '' })}</button>
    <button disabled={!!busy || locked || !planned} onclick={() => run('all')}>{tp('pngAll')}</button>
  </div>
  {#if busy}
    <div class="busy">
      <progress max={busy.total} value={busy.done}></progress>
      <p role="status">{busy.text}</p>
      <button class="wide" onclick={() => abort?.abort()}>{tp('cancel')}</button>
    </div>
  {:else if message}
    <p role="status" data-testid="message">{message}</p>
    {#if last.length}<button class="wide" onclick={again}>{tp('again')}</button>{/if}
  {/if}
  <p class="muted">{tp('note')}</p>
  <p class="muted">{tp('pngNote')}</p>

  {#if url && sheets.length}
    <h3>{tp('sheets')}</h3>
    <ul>
      {#each sheets as q, i}
        {@const p = paper(q)}
        <li>
          <button aria-pressed={i === sel} onclick={() => (selected = i)} onkeydown={(e) => arrows(e, i)}>
            <svg viewBox="{p.x} {p.y} {p.w} {p.h}" aria-hidden="true">
              <rect x={p.x} y={p.y} width={p.w} height={p.h} fill="#fff" />
              <g transform={s.mirror ? `translate(${2 * p.x + p.w} 0) scale(-1 1)` : undefined}>
                <svg x={q.x} y={q.y} width={q.w} height={q.h} viewBox="{q.x} {q.y} {q.w} {q.h}">
                  <image href={url} x="0" y="0" width={widthMm} height={heightMm} preserveAspectRatio="none" />
                </svg>
              </g>
            </svg>
            <span>{tp('sheet', { id: q.id })} · {mmSize(q)} mm</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .print-stage { position: relative; flex: 1; min-width: 0; min-height: 320px; height: 100%; overflow: hidden; display: grid; place-items: center; touch-action: none; }
  .print-stage > svg { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; user-select: none; -webkit-user-select: none; cursor: grab; }
  .sheet { outline: none; }
  .sheet rect.under, .sheet rect.edge { fill: none; vector-effect: non-scaling-stroke; }
  .sheet rect.under { stroke: #fff; stroke-width: 3.5px; }
  .sheet rect.edge { stroke: #0a56b8; stroke-width: 1.5px; stroke-dasharray: 6 4; }
  .sheet.on rect.under { stroke-width: 6px; }
  .sheet.on rect.edge { stroke-width: 3px; stroke-dasharray: none; }
  .sheet:focus-visible rect.under { stroke: var(--accent); stroke-width: 9px; }
  .sheet rect.tag { fill: #fff; }
  .sheet.on rect.tag { fill: #0a56b8; }
  .sheet text { fill: #111; font-weight: 600; font-family: system-ui, sans-serif; }
  .sheet.on text { fill: #fff; }
  .fit { position: absolute; right: 8px; bottom: 8px; }
  .sizing { position: absolute; top: 8px; left: 50%; transform: translateX(-50%); width: max-content; max-width: calc(100% - 16px); margin: 0; padding: 8px 14px; border-radius: 16px; background: rgba(0, 0, 0, 0.75); color: #fff; font-weight: 600; text-align: center; pointer-events: none; }
  .hintline { color: var(--muted); padding: 16px; text-align: center; }
  .print-panel { box-sizing: border-box; min-width: 0; padding: 12px; color: var(--fg); overflow-y: auto; overflow-wrap: anywhere; }
  .print-panel h2 { font-size: 17px; margin: 0 0 8px; }
  .print-panel h3 { font-size: 15px; margin: 16px 0 8px; }
  fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
  button, input[type='number'], summary { min-height: 44px; box-sizing: border-box; font: inherit; }
  button { min-width: 44px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--fg); cursor: pointer; }
  button:disabled { opacity: 0.5; cursor: default; }
  button[aria-pressed='true'] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); font-weight: 600; }
  button.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 600; }
  button:focus-visible, input:focus-visible, summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  input[type='number'] { width: 96px; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--fg); font-size: 16px; }
  summary { display: flex; align-items: center; cursor: pointer; }
  .field { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 8px 0; }
  .field span { min-width: 0; }
  .check { display: flex; align-items: center; gap: 8px; min-height: 44px; }
  .check input { width: 22px; height: 22px; accent-color: var(--accent); }
  .seg { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
  .seg button { flex: 1 1 auto; }
  .wide { width: 100%; margin: 4px 0; }
  .nudge { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
  .nudge p { grid-column: 1 / -1; margin: 8px 0 0; }
  .muted { color: var(--muted); font-size: 13px; margin: 6px 0; }
  .warn { color: var(--warn, var(--accent)); font-weight: 600; margin: 6px 0; }
  progress { width: 100%; accent-color: var(--accent); }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; }
  li button { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px; font-size: 12px; }
  li svg { width: 100%; height: 96px; }
</style>
