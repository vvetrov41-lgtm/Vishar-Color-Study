<script lang="ts">
  // Tags and leaders over the stage (T5). Place it inside .stage, outside .zoom: it applies the
  // camera itself, so tags keep their size. Only the tags take pointer events.
  import { untrack } from 'svelte';
  import type { EngineClient } from '../src/client';
  import type { ViewState } from '../src/core/view';
  import type { LevelMap } from '../src/types';
  import { i18n, num } from './i18n.svelte';
  import { toneText } from './locales/tone';
  import { anchorsOf, buildScene, inkOn, layoutTags, zoomsOf, type TagPin } from './tone';

  interface Props {
    engine: EngineClient;
    values: ViewState['values'];
    viewKey: string;
    rect: { x: number; y: number; w: number; h: number };
    stageW: number;
    stageH: number;
    zoom: { s: number; x: number; y: number };
    visible: boolean;
    pins?: TagPin[];
    /** Top of the legend, px: room for the full-screen toolbar. */
    top?: number;
  }
  let { engine, values, viewKey, rect, stageW, stageH, zoom, visible, pins = $bindable([]), top = 0 }: Props = $props();

  let map = $state.raw<LevelMap | null>(null);
  let mapFor = '';
  const mapKey = $derived(JSON.stringify([viewKey, values.levels, values.scale, values.method, values.brightness, values.manual ?? null]));
  $effect(() => {
    const key = mapKey, e = engine;
    if (!visible || key === mapFor) return;
    let stale = false;
    // A timeout lets the page's setView for this change go to the worker first.
    const timer = setTimeout(() => {
      untrack(() => e.levelMap()).then((m) => { if (!stale) { map = m; mapFor = key; } }, () => { if (!stale) map = null; });
    });
    return () => { stale = true; clearTimeout(timer); };
  });

  let drag = $state<{ i: number; id: number; x: number; y: number; sx: number; sy: number; moved: boolean } | null>(null);

  const anchors = $derived(map ? anchorsOf(map) : []);
  const scene = $derived(map ? buildScene(map, values, i18n.lang, pins, anchors) : null);
  const zooms = $derived(scene ? zoomsOf(scene) : []);
  const layout = $derived(
    scene && visible && stageW > 0 && stageH > 0
      ? layoutTags(scene, zooms, { rect, stageW, stageH, zoom, top, right: 48 }, values.highlight)
      : null,
  );

  function toggle(l: number) {
    values.highlight = values.highlight === l ? -1 : l;
  }

  /** Puts point i of the scene at (u, v) of the frame. */
  function pin(i: number, u: number, v: number) {
    const p = scene?.points[i];
    if (!p) return;
    const at = { u: Math.min(0.999, Math.max(0, u)), v: Math.min(0.999, Math.max(0, v)) };
    if (p.pin != null) pins = pins.map((q, n) => (n === p.pin ? { ...q, ...at } : q));
    else pins = [...pins, { ...at, fu: p.u, fv: p.v }];
  }
  function unpin(i: number) {
    const p = scene?.points[i];
    if (p?.pin != null) pins = pins.filter((_, n) => n !== p.pin);
  }

  /** A second finger means a pinch: the tag goes back and the camera takes over. */
  function second(e: PointerEvent) {
    if (drag && e.pointerId !== drag.id) { drag = null; offset = { x: 0, y: 0 }; }
  }
  function down(e: PointerEvent, i: number, x: number, y: number) {
    if (e.button > 0 || drag) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { i, id: e.pointerId, x: e.clientX, y: e.clientY, sx: x, sy: y, moved: false };
  }
  let offset = $state({ x: 0, y: 0 });
  function motion(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 8) return;
    drag.moved = true;
    offset = { x: dx, y: dy };
  }
  function up(e: PointerEvent, l: number) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    offset = { x: 0, y: 0 };
    if (!d.moved) toggle(l);
    else if (layout) {
      const img = layout.image;
      pin(d.i, (d.sx + e.clientX - d.x - img.x) / img.w, (d.sy + e.clientY - d.y - img.y) / img.h);
    }
  }
  function cancel() {
    drag = null;
    offset = { x: 0, y: 0 };
  }
  /** A second finger means a pinch: the tag in hand neither moves nor selects. */
  function other(e: PointerEvent) {
    if (drag && e.pointerId !== drag.id) cancel();
  }
  function key(e: KeyboardEvent, i: number) {
    const p = scene?.points[i];
    if (!p) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>)[e.key];
    if (d) {
      e.preventDefault();
      pin(i, p.u + d[0], p.v + d[1]);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      unpin(i);
    }
  }
</script>

<svelte:window onpointerdowncapture={(e) => { second(e); other(e); }} />

{#if layout && scene}
  <div class="tags-layer" role="group" aria-label={toneText(i18n.lang, 'layer')}>
    <svg width={stageW} height={stageH} aria-hidden="true">
      {#each layout.lines as q}
        <line class="under" x1={q.x1} y1={q.y1} x2={q.x2} y2={q.y2} />
        <line class="over" x1={q.x1} y1={q.y1} x2={q.x2} y2={q.y2} />
        <circle cx={q.x2} cy={q.y2} r="3" />
      {/each}
    </svg>
    {#each layout.legend as b (b.l)}
      <span class="plate legend" style:left="{b.x}px" style:top="{b.y}px" style:width="{b.w}px" style:background={scene.colors[b.l]} style:color={inkOn(scene.colors[b.l])} aria-hidden="true">{scene.tags[b.l]}</span>
    {/each}
    {#each layout.tags as t (t.i)}
      {@const moving = drag?.i === t.i}
      <button class="tag" style:left="{t.x + (moving ? offset.x : 0)}px" style:top="{t.y + (moving ? offset.y : 0)}px"
        aria-pressed={values.highlight === t.l}
        aria-label={toneText(i18n.lang, 'label', { tag: t.text, n: t.l + 1, share: num(scene.share[t.l] * 100, 0) })}
        onpointerdown={(e) => down(e, t.i, t.x, t.y)} onpointermove={motion} onpointerup={(e) => up(e, t.l)} onpointercancel={cancel}
        onclick={(e) => { if (e.detail === 0) toggle(t.l); }} onkeydown={(e) => key(e, t.i)}>
        <span class="plate" style:width="{t.w}px" style:background={scene.colors[t.l]} style:color={inkOn(scene.colors[t.l])}>{t.text}</span>
      </button>
    {/each}
  </div>
{/if}

<style>
  .tags-layer { position: absolute; inset: 0; z-index: 1; overflow: hidden; pointer-events: none; }
  svg { position: absolute; inset: 0; }
  line.under { stroke: #000; stroke-width: 3px; }
  line.over { stroke: #fff; stroke-width: 1.25px; }
  circle { fill: #fff; stroke: #000; stroke-width: 1px; }
  .tag { position: absolute; transform: translate(-50%, -50%); width: auto; min-width: 44px; height: 44px; padding: 0; margin: 0; border: 0; background: none; display: grid; place-items: center; pointer-events: auto; touch-action: none; cursor: grab; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
  .plate { display: block; box-sizing: border-box; height: 24px; border-radius: 6px; border: 1.5px solid currentColor; font: 600 13px/21px system-ui, sans-serif; text-align: center; white-space: nowrap; overflow: hidden; }
  .tag[aria-pressed='true'] .plate { outline: 3px solid var(--accent); }
  .tag:focus-visible { outline: none; }
  .tag:focus-visible .plate { outline: 3px solid var(--accent); outline-offset: 2px; }
  .legend { position: absolute; transform: translate(-50%, -50%); }
</style>
