<script lang="ts">
  // Photo editor sheet: crop with aspect presets, 90° turns and mirror, colour sliders and
  // filters. Shows the whole photo (turned and corrected by the engine) with the crop frame
  // on top; nothing is applied until «Done», and the file itself is never changed.
  import { onDestroy, onMount, untrack } from 'svelte';
  import type { EngineClient, EditPreview } from '../src/client';
  import {
    ADJUSTMENTS, ASPECTS, aspectRatio, dragCrop, editedSize, FILTERS, fitAspect, flipEdits, NO_EDITS, normalizeEdits, rotateEdits,
    type Adjustment, type AspectName, type CropRect, type FilterName, type PhotoEdits,
  } from '../src/core/edit';
  import { num, t, type Key } from './i18n.svelte';

  let { engine, initial, source, onDone, onCancel }: {
    engine: EngineClient;
    initial: PhotoEdits;
    /** Full size of the photo, for the result size. */
    source: { width: number; height: number };
    onDone: (e: PhotoEdits) => void;
    onCancel: () => void;
  } = $props();

  let e = $state<PhotoEdits>(normalizeEdits(untrack(() => structuredClone(initial))));
  let tab = $state<'crop' | 'adjust' | 'filter'>('crop');
  let before = $state(false);
  let areaW = $state(0), areaH = $state(0);
  let canvas: HTMLCanvasElement | undefined = $state();
  let frame = $state<EditPreview | null>(null);
  let error = $state('');
  // Landscape or portrait version of a fixed aspect (4:5 ↔ 5:4).
  let landscape = $state(false);

  const geoKey = $derived(JSON.stringify([e.rotate, e.flipH]));
  const colorKey = $derived(JSON.stringify([...ADJUSTMENTS.map((k) => e[k]), e.filter, before]));

  /** Preview of the whole photo with the current turn and colour (crop drawn on top). */
  $effect(() => {
    void geoKey; void colorKey;
    const snap = untrack(() => $state.snapshot(e)), req = before ? { ...snap, ...colorless } : snap;
    void engine.editPreview(req as PhotoEdits, 1400).then((f) => {
      if (!f) return;
      frame?.frame.close();
      frame = f;
    }).catch((err) => (error = (err as Error)?.message ?? String(err)));
  });
  const colorless = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, warmth: 0, tint: 0, saturation: 0, filter: 'none' as FilterName };

  /** Where the photo sits inside the area, CSS px. */
  const rect = $derived.by(() => {
    if (!frame || !areaW || !areaH) return { x: 0, y: 0, w: 0, h: 0 };
    const pad = 18, s = Math.min((areaW - 2 * pad) / frame.width, (areaH - 2 * pad) / frame.height);
    const w = frame.width * s, h = frame.height * s;
    return { x: (areaW - w) / 2, y: (areaH - h) / 2, w, h };
  });

  $effect(() => {
    if (!canvas || !frame) return;
    const dpr = devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(areaW * dpr));
    canvas.height = Math.max(1, Math.round(areaH * dpr));
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(frame.frame, rect.x * dpr, rect.y * dpr, rect.w * dpr, rect.h * dpr);
  });

  onDestroy(() => frame?.frame.close());

  // Frame size in px of the turned photo, for aspect maths (the preview is proportional).
  const fw = $derived(frame?.width ?? 1), fh = $derived(frame?.height ?? 1);
  const ratio = $derived.by(() => {
    const r = aspectRatio(e.aspect, fw, fh, 0);
    if (r === null || e.aspect === 'original') return r;
    return landscape === r >= 1 ? r : 1 / r;
  });
  const crop = $derived<CropRect>(e.crop ?? { x: 0, y: 0, w: 1, h: 1 });

  // A saved crop with a fixed aspect reopens in its own orientation (5:4 stays 5:4), once the
  // turned frame size is known.
  let oriented = false;
  $effect(() => {
    if (oriented || !frame) return;
    oriented = true;
    const c = untrack(() => e.crop);
    if (c) landscape = c.w * frame.width >= c.h * frame.height;
  });

  function setAspect(a: AspectName) {
    e.aspect = a;
    const r = aspectRatio(a, fw, fh, 0);
    if (r !== null && a !== 'original' && a !== '1:1') {
      // Start in the photo's own orientation.
      landscape = fw >= fh;
    }
    applyRatio();
  }
  function applyRatio() {
    // fitAspect works in the turned frame; pass its size with no extra turn.
    e.crop = fitAspect({ ...e, rotate: 0 }, ratio, fw, fh);
  }
  function swap() { landscape = !landscape; e.crop = null; applyRatio(); }
  function turn(dir: 1 | -1) { e = rotateEdits(e, dir); landscape = !landscape; }
  function mirror() { e = flipEdits(e); }

  // Dragging the frame: one pointer at a time, in fractions of the photo.
  let drag: { id: number; handle: string; x: number; y: number; c0: CropRect } | null = null;
  function down(ev: PointerEvent, handle: string) {
    ev.preventDefault();
    ev.stopPropagation();
    (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId);
    drag = { id: ev.pointerId, handle, x: ev.clientX, y: ev.clientY, c0: { ...crop } };
  }
  function moveDrag(ev: PointerEvent) {
    if (!drag || ev.pointerId !== drag.id || !rect.w) return;
    const dx = (ev.clientX - drag.x) / rect.w, dy = (ev.clientY - drag.y) / rect.h;
    e.crop = dragCrop(drag.c0, drag.handle, dx, dy, ratio, fw, fh);
  }
  function up(ev: PointerEvent) { if (drag?.id === ev.pointerId) drag = null; }

  const HANDLES: Array<[string, number, number]> = [['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5]];
  const box = $derived({ x: rect.x + crop.x * rect.w, y: rect.y + crop.y * rect.h, w: crop.w * rect.w, h: crop.h * rect.h });

  const result = $derived(editedSize(source.width, source.height, normalizeEdits($state.snapshot(e))));

  const RANGE: Record<Adjustment, [number, number, number]> = {
    exposure: [-2, 2, 0.05], contrast: [-100, 100, 1], highlights: [-100, 100, 1], shadows: [-100, 100, 1],
    warmth: [-100, 100, 1], tint: [-100, 100, 1], saturation: [-100, 100, 1],
  };
  const show = (k: Adjustment, v: number) => (k === 'exposure' ? `${v > 0 ? '+' : ''}${num(v, 2)} EV` : `${v > 0 ? '+' : ''}${Math.round(v)}`);

  // Filter thumbnails: small previews, made when the tab opens and after a turn.
  let thumbs = $state<Partial<Record<FilterName, string>>>({});
  let thumbKey = '';
  $effect(() => {
    if (tab !== 'filter') return;
    const key = JSON.stringify([geoKey, ...ADJUSTMENTS.map((k) => e[k])]);
    if (key === thumbKey) return;
    thumbKey = key;
    const base = untrack(() => $state.snapshot(e)) as PhotoEdits;
    void (async () => {
      for (const f of FILTERS) {
        const p = await engine.editPreview({ ...base, filter: f }, 120).catch(() => null);
        if (!p || key !== thumbKey) { p?.frame.close(); continue; }
        const c = document.createElement('canvas');
        c.width = p.width; c.height = p.height;
        c.getContext('2d')!.drawImage(p.frame, 0, 0);
        p.frame.close();
        thumbs = { ...thumbs, [f]: c.toDataURL('image/jpeg', 0.7) };
      }
    })();
  });

  // A modal sheet: the focus moves in, and the app behind it cannot be reached until it closes.
  let sheet: HTMLDivElement;
  onMount(() => {
    // Everything beside the sheet and beside its parents: the file inputs live outside the app's box.
    const behind: HTMLElement[] = [];
    for (let el: HTMLElement = sheet; el !== document.body && el.parentElement; el = el.parentElement) {
      for (const n of el.parentElement.children) if (n !== el && n instanceof HTMLElement && !n.inert) behind.push(n);
    }
    for (const n of behind) n.inert = true;
    sheet.focus({ preventScroll: true });
    return () => { for (const n of behind) n.inert = false; };
  });

  function done() { onDone(normalizeEdits($state.snapshot(e))); }
  function key(ev: KeyboardEvent) { if (ev.key === 'Escape') onCancel(); }
</script>

<svelte:window onkeydown={key} />

<div class="editor" bind:this={sheet} tabindex="-1" role="dialog" aria-modal="true" aria-label={t('edit.title')}>
  <div class="bar">
    <button onclick={onCancel}>{t('edit.cancel')}</button>
    <span class="title">{t('edit.title')}</span>
    <button class="primary" onclick={done}>{t('edit.done')}</button>
  </div>

  <div class="area" role="presentation" bind:clientWidth={areaW} bind:clientHeight={areaH} onpointermove={moveDrag} onpointerup={up} onpointercancel={up}>
    <canvas bind:this={canvas} aria-label={t('edit.title')}></canvas>
    {#if frame && tab === 'crop'}
      <svg class="frame" width={areaW} height={areaH}>
        <path class="dim" fill-rule="evenodd"
          d={`M${rect.x},${rect.y}h${rect.w}v${rect.h}h${-rect.w}z M${box.x},${box.y}v${box.h}h${box.w}v${-box.h}z`} />
        {#each [1, 2] as k}
          <line x1={box.x + (box.w * k) / 3} y1={box.y} x2={box.x + (box.w * k) / 3} y2={box.y + box.h} />
          <line x1={box.x} y1={box.y + (box.h * k) / 3} x2={box.x + box.w} y2={box.y + (box.h * k) / 3} />
        {/each}
        <rect class="box" x={box.x} y={box.y} width={box.w} height={box.h} role="presentation" onpointerdown={(ev) => down(ev, 'move')} />
        {#each HANDLES as [h, u, v]}
          <rect class="handle" x={box.x + u * box.w - 11} y={box.y + v * box.h - 11} width="22" height="22" rx="4"
            role="button" tabindex="-1" aria-label={`${t('edit.handle')} ${h}`} onpointerdown={(ev) => down(ev, h)} />
        {/each}
      </svg>
    {/if}
    {#if !frame && !error}<p class="wait">…</p>{/if}
    {#if error}<p class="err">{error}</p>{/if}
  </div>

  <div class="panel">
    <div class="seg tabs">
      <button class:active={tab === 'crop'} onclick={() => (tab = 'crop')}>{t('edit.tab.crop')}</button>
      <button class:active={tab === 'adjust'} onclick={() => (tab = 'adjust')}>{t('edit.tab.adjust')}</button>
      <button class:active={tab === 'filter'} onclick={() => (tab = 'filter')}>{t('edit.tab.filter')}</button>
    </div>

    {#if tab === 'crop'}
      <div class="row">
        <button onclick={() => turn(-1)} aria-label={t('edit.rotL')} title={t('edit.rotL')}>⟲</button>
        <button onclick={() => turn(1)} aria-label={t('edit.rotR')} title={t('edit.rotR')}>⟳</button>
        <button class:active={e.flipH} aria-pressed={e.flipH} onclick={mirror} aria-label={t('edit.flip')} title={t('edit.flip')}>⇋</button>
        <button onclick={() => { e.crop = null; e.aspect = 'free'; }} disabled={!e.crop}>{t('edit.noCrop')}</button>
      </div>
      <p class="label">{t('edit.aspect')}</p>
      <div class="chips">
        {#each ASPECTS as a}
          <button class="chip" class:active={e.aspect === a} aria-pressed={e.aspect === a} onclick={() => setAspect(a)}>
            {a === 'free' ? t('edit.aspect.free') : a === 'original' ? t('edit.aspect.original') : ratio !== null && e.aspect === a && a !== '1:1' && landscape !== (Number(a.split(':')[0]) >= Number(a.split(':')[1])) ? a.split(':').reverse().join(':') : a}
          </button>
        {/each}
        {#if e.aspect !== 'free' && e.aspect !== 'original' && e.aspect !== '1:1'}
          <button class="chip" onclick={swap} aria-label={t('edit.swap')} title={t('edit.swap')}>⇄</button>
        {/if}
      </div>
    {:else if tab === 'adjust'}
      {#each ADJUSTMENTS as k}
        {@const [lo, hi, step] = RANGE[k]}
        <label class="slider">
          <span>{t(`edit.${k}` as Key)}</span>
          <input type="range" min={lo} max={hi} {step} bind:value={e[k]} />
          <button class="val" onclick={(ev) => { ev.preventDefault(); e[k] = 0; }} aria-label={t('edit.resetValue', { name: t(`edit.${k}` as Key) })}>{show(k, e[k])}</button>
        </label>
      {/each}
    {:else}
      <div class="filters">
        {#each FILTERS as f}
          <button class="filter" class:active={e.filter === f} aria-pressed={e.filter === f} onclick={() => (e.filter = f)}>
            {#if thumbs[f]}<img src={thumbs[f]} alt="" />{:else}<span class="ph"></span>{/if}
            <span>{t(`edit.filter.${f}` as Key)}</span>
          </button>
        {/each}
      </div>
    {/if}

    <div class="row foot">
      <button class="before" class:active={before}
        onpointerdown={() => (before = true)} onpointerup={() => (before = false)} onpointerleave={() => (before = false)} onpointercancel={() => (before = false)}
        onkeydown={(ev) => { if (ev.key === ' ') before = true; }} onkeyup={() => (before = false)}>{t('edit.before')}</button>
      <button onclick={() => { e = { ...NO_EDITS }; landscape = false; }}>{t('edit.reset')}</button>
      <span class="muted">{t('edit.size', { w: result[0], h: result[1] })}</span>
    </div>
    <p class="muted">{t('edit.beforeHint')} {t('edit.note')}</p>
  </div>
</div>

<style>
  .editor {
    position: fixed; inset: 0; z-index: 50; display: flex; flex-direction: column;
    background: #0e0e10; color: #f2f2f2;
    -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  }
  .editor:focus { outline: none; }
  .bar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; }
  .title { flex: 1; text-align: center; font-weight: 600; }
  .area { position: relative; flex: 1 1 auto; min-height: 200px; touch-action: none; }
  .area canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .frame { position: absolute; inset: 0; }
  .frame .dim { fill: rgba(0, 0, 0, 0.55); pointer-events: none; }
  .frame line { stroke: rgba(255, 255, 255, 0.45); stroke-width: 1; pointer-events: none; }
  .frame .box { fill: transparent; stroke: #fff; stroke-width: 1.5; cursor: move; }
  .frame .handle { fill: #fff; stroke: rgba(0, 0, 0, 0.5); stroke-width: 1; cursor: pointer; }
  .wait, .err { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; }
  .err { color: #f87171; padding: 12px; }
  .panel { max-height: 46vh; overflow-y: auto; padding: 8px 14px 12px; background: #17171a; border-top: 1px solid #2c2c30; }
  .panel .muted { color: #9a9aa0; font-size: 12px; margin: 6px 0 0; }
  .label { font-size: 13px; color: #9a9aa0; margin: 10px 0 4px; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  button {
    font: inherit; font-size: 14px; color: inherit; background: #26262a; border: 1px solid #3a3a40;
    border-radius: 8px; padding: 6px 12px; cursor: pointer; min-height: 36px;
  }
  button:disabled { opacity: 0.45; }
  button.active { border-color: #f2f2f2; color: #f2f2f2; }
  .primary { background: #f2f2f2; border-color: #f2f2f2; color: #111; font-weight: 600; }
  .chip { font-size: 13px; padding: 4px 10px; }
  .seg.tabs { display: flex; gap: 4px; }
  .seg.tabs button { flex: 1; }
  .slider { display: grid; grid-template-columns: 7.5em 1fr 5.5em; align-items: center; gap: 8px; margin-top: 6px; font-size: 14px; }
  .slider input { width: 100%; accent-color: #f2f2f2; }
  .val { font-size: 12px; padding: 2px 6px; min-height: 28px; font-variant-numeric: tabular-nums; }
  .filters { display: flex; gap: 8px; overflow-x: auto; padding: 8px 0 4px; }
  .filter { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 4px; flex: none; font-size: 12px; }
  .filter img, .filter .ph { width: 64px; height: 64px; object-fit: cover; border-radius: 6px; background: #2c2c30; display: block; }
  .before { touch-action: none; user-select: none; -webkit-user-select: none; }
  .foot .muted { margin: 0 0 0 auto; }
  /* A phone on its side: photo left, controls right, so neither is squeezed into a strip. */
  @media (orientation: landscape) and (max-height: 520px) {
    .editor { display: grid; grid-template: 'bar bar' auto 'area panel' minmax(0, 1fr) / minmax(0, 1fr) min(46%, 340px); }
    .bar { grid-area: bar; padding-block: 4px; }
    .area { grid-area: area; min-height: 0; }
    .panel { grid-area: panel; max-height: none; min-height: 0; border-top: none; border-left: 1px solid #2c2c30; }
    /* The column is narrow: let the range shrink instead of pushing the value off screen. */
    .slider { grid-template-columns: minmax(0, 7.8em) minmax(0, 1fr) 4.8em; gap: 6px; font-size: 13px; }
    .slider span { overflow-wrap: anywhere; }
    .slider input { min-width: 0; }
    .seg.tabs button { flex: 1 1 auto; min-width: 0; padding-inline: 4px; font-size: 13px; }
  }
</style>
