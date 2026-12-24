<script lang="ts">
  // Tone panel (T4), under the Values view. Levels, scale, method, brightness and hue stay in App.
  import { untrack } from 'svelte';
  import type { EngineClient } from '../src/client';
  import { MAP_PRESETS, TONE_ANCHORS } from '../src/core/tonemap';
  import { moveThreshold, validManual } from '../src/core/values';
  import type { ViewState } from '../src/core/view';
  import type { LevelMap } from '../src/types';
  import { i18n, num } from './i18n.svelte';
  import { toneText, type ToneKey } from './locales/tone';
  import { buildScene, cleanTag, keyThreshold, TAG_MAX, type TagPin } from './tone';

  interface Props {
    values: ViewState['values'];
    engine: EngineClient;
    viewKey: string;
    disabled?: boolean;
    pins?: TagPin[];
  }
  let { values, engine, viewKey, disabled = false, pins = $bindable([]) }: Props = $props();

  const tt = (key: ToneKey, p?: Record<string, string | number>) => toneText(i18n.lang, key, p);

  let map = $state.raw<LevelMap | null>(null);
  const mapKey = $derived(JSON.stringify([viewKey, values.levels, values.scale, values.method, values.brightness, values.manual ?? null]));
  $effect(() => {
    void mapKey;
    const e = engine;
    let stale = false;
    // A timeout lets the page's setView for this change go to the worker first.
    const timer = setTimeout(() => {
      untrack(() => e.levelMap()).then((m) => { if (!stale) map = m; }, () => { if (!stale) map = null; });
    });
    return () => { stale = true; clearTimeout(timer); };
  });

  const scene = $derived(map ? buildScene(map, values, i18n.lang, [], []) : null);
  const sel = $derived(scene && values.highlight >= 0 && values.highlight < scene.k ? values.highlight : -1);
  const pct = (share: number) => num(share * 100, share < 0.095 ? 1 : 0);

  function select(l: number) {
    values.highlight = values.highlight === l ? -1 : l;
  }
  function perLevel<T>(old: (T | null)[] | undefined, l: number, v: T | null): (T | null)[] {
    return Array.from({ length: scene!.k }, (_, i) => (i === l ? v : (old?.[i] ?? null)));
  }

  // --- boundaries

  const thr = $derived(validManual(values.manual, values.levels) ? values.manual : (map?.thresholds ?? []));
  const bars = $derived.by(() => {
    if (!map) return '';
    const max = Math.sqrt(Math.max(1, ...map.hist));
    return 'M0 100' + map.hist.map((n, i) => `V${(100 - (Math.sqrt(n) / max) * 92).toFixed(1)}H${i + 1}`).join('') + 'V100Z';
  });
  const shown = (t: number) => Math.round(values.scale === 'lstar' ? t / 2.55 : t);

  let drag: { i: number; id: number; x: number; moved: boolean } | null = null;
  function down(e: PointerEvent) {
    if (disabled || e.button > 0 || !thr.length || drag) return;
    const el = e.currentTarget as HTMLElement, r = el.getBoundingClientRect();
    const v = ((e.clientX - r.left) / r.width) * 255;
    let i = 0;
    for (let n = 1; n < thr.length; n++) if (Math.abs(thr[n] - v) < Math.abs(thr[i] - v)) i = n;
    drag = { i, id: e.pointerId, x: e.clientX, moved: false };
    el.setPointerCapture(e.pointerId);
    (el.querySelectorAll('[role="slider"]')[i] as HTMLElement | undefined)?.focus({ preventScroll: true });
  }
  function motion(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x) < 4) return;
    drag.moved = true;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const next = moveThreshold(thr, drag.i, ((e.clientX - r.left) / r.width) * 255);
    if (next.some((t, n) => t !== thr[n])) values.manual = next;
  }
  function up(e: PointerEvent) {
    if (drag?.id === e.pointerId) drag = null;
  }
  function key(e: KeyboardEvent, i: number) {
    if (disabled) return;
    const next = keyThreshold(thr, i, e.key, e.shiftKey);
    if (!next) return;
    e.preventDefault();
    values.manual = next;
  }
</script>

<div class="tone-panel">
  {#if !scene}
    <p class="muted" role="status">{tt('loading')}</p>
  {:else}
    <fieldset {disabled}>
      <div class="scale" role="group" aria-label={tt('scaleGroup')}>
        {#each scene.colors as color, l}
          <button class="swatch" aria-pressed={sel === l} aria-label={tt('swatch', { n: l + 1, tag: scene.tags[l], share: pct(scene.share[l]) })} onclick={() => select(l)}>
            <span class="chip" style:background={color}></span>
            <span class="name">{scene.tags[l]}</span>
          </button>
        {/each}
      </div>

      {#if sel >= 0}
        {@const own = values.mapColors?.[sel] ?? null}
        <div class="card" data-testid="tone-card">
          <span class="big" style:background={scene.colors[sel]}></span>
          <div class="facts">
            <strong>{tt('card', { n: sel + 1, k: scene.k })}</strong>
            <span data-testid="range">{tt('range', { lo: num(scene.range[sel][0], 0), hi: num(scene.range[sel][1], 0) })}</span>
            <span data-testid="area">{tt('area', { share: pct(scene.share[sel]) })}</span>
          </div>
          <label class="field">
            <span>{tt('tag')}</span>
            <input type="text" maxlength={TAG_MAX} value={scene.tags[sel]} autocomplete="off"
              onchange={(e) => { values.tags = perLevel(values.tags, sel, cleanTag(e.currentTarget.value)); e.currentTarget.value = scene.tags[sel]; }} />
          </label>
          <p class="muted note">{tt('tagNote')}</p>
          {#if values.paint === 'map'}
            <label class="field">
              <span>{tt('color')}</span>
              <input type="color" value={scene.colors[sel]} oninput={(e) => (values.mapColors = perLevel(values.mapColors, sel, e.currentTarget.value))} />
            </label>
            {#if own}<button class="wide" onclick={() => (values.mapColors = perLevel(values.mapColors, sel, null))}>{tt('colorReset')}</button>{/if}
          {/if}
        </div>
      {:else}
        <p class="muted">{tt('hint')}</p>
      {/if}

      <div class="seg" role="group" aria-label={tt('paint')}>
        <button aria-pressed={values.paint !== 'map'} onclick={() => (values.paint = 'tone')}>{tt('tone')}</button>
        <button aria-pressed={values.paint === 'map'} onclick={() => (values.paint = 'map')}>{tt('map')}</button>
      </div>
      {#if values.paint === 'map'}
        <div class="seg" role="group" aria-label={tt('preset')}>
          {#each MAP_PRESETS as p}
            <button aria-pressed={(values.mapPreset ?? 'gray') === p} onclick={() => (values.mapPreset = p)}>
              <span class="ramp" style:background="linear-gradient(90deg, {(p === 'gray' ? ['#111111', '#eeeeee'] : TONE_ANCHORS[p]).join(', ')})"></span>
              {tt(p)}
            </button>
          {/each}
        </div>
      {/if}

      <div class="bounds">
        <div class="head">
          <span>{tt('bounds')}</span>
          <button disabled={!values.manual} onclick={() => delete values.manual}>{tt('auto')}</button>
        </div>
        <div class="hist" role="group" aria-label={tt('bounds')} onpointerdown={down} onpointermove={motion} onpointerup={up} onpointercancel={up}>
          <svg viewBox="0 0 256 100" preserveAspectRatio="none" aria-hidden="true">
            {#each scene.colors as color, l}
              <rect x={l ? thr[l - 1] : 0} y="0" width={Math.max(0, (l < thr.length ? thr[l] : 256) - (l ? thr[l - 1] : 0))} height="100" fill={color} opacity="0.45" />
            {/each}
            <path d={bars} />
          </svg>
          {#each thr as t, i}
            <span class="handle" role="slider" tabindex={disabled ? -1 : 0} style:left="{(t / 255) * 100}%"
              aria-label={tt('boundary', { a: i + 1, b: i + 2 })} aria-valuemin="0" aria-valuemax={shown(255)} aria-valuenow={shown(t)}
              onkeydown={(e) => key(e, i)}></span>
          {/each}
        </div>
        <p class="muted">{tt('boundsHint')}</p>
      </div>
      {#if pins.length}<button class="wide" onclick={() => (pins = [])}>{tt('unpin')}</button>{/if}
    </fieldset>
  {/if}
</div>

<style>
  .tone-panel { color: var(--fg); min-width: 0; }
  fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
  button, input { font: inherit; box-sizing: border-box; }
  button { min-width: 44px; min-height: 44px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--fg); cursor: pointer; }
  button:disabled { opacity: 0.5; cursor: default; }
  button[aria-pressed='true'] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); font-weight: 600; }
  button:focus-visible, input:focus-visible, .handle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .scale { display: grid; grid-template-columns: repeat(auto-fill, minmax(48px, 1fr)); gap: 4px; }
  .swatch { display: flex; flex-direction: column; align-items: stretch; gap: 2px; padding: 3px; font-size: 11px; }
  .chip { height: 28px; border-radius: 5px; border: 1px solid var(--line); }
  .name { white-space: nowrap; overflow: hidden; text-align: center; }
  .card { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 12px; margin: 10px 0; padding: 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); }
  .card .field, .card .note, .card .wide { grid-column: 1 / -1; }
  .big { width: 56px; height: 56px; border-radius: 8px; border: 1px solid var(--line); }
  .facts { display: flex; flex-direction: column; font-size: 14px; }
  .field { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .field span { min-width: 0; }
  input[type='text'] { width: 110px; min-height: 44px; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--fg); font-size: 16px; }
  input[type='color'] { width: 64px; height: 44px; padding: 2px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); }
  .seg { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
  .seg button { flex: 1 1 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; }
  .ramp { width: 100%; min-width: 40px; height: 8px; border-radius: 4px; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 8px 0 4px; }
  .hist { position: relative; height: 96px; margin: 0 2px; touch-action: pan-y; cursor: ew-resize; user-select: none; -webkit-user-select: none; }
  .hist svg { width: 100%; height: 100%; display: block; }
  .hist path { fill: var(--fg); opacity: 0.6; }
  .handle { position: absolute; top: 0; bottom: 0; width: 12px; margin-left: -6px; pointer-events: none; }
  .handle::before { content: ''; position: absolute; top: 0; bottom: 0; left: 5px; width: 2px; background: var(--accent); }
  .handle::after { content: ''; position: absolute; bottom: -2px; left: 0; width: 12px; height: 12px; border-radius: 50%; background: var(--accent); }
  .wide { width: 100%; margin: 4px 0; }
  .muted { color: var(--muted); font-size: 13px; margin: 6px 0; }
  .note { margin: 0; }
</style>
