// Main-thread side of the engine. Owns no pixels: it forwards view states to the
// Worker and coalesces slider input so the Worker never builds a backlog.

import type { PhotoEdits } from './core/edit';
import * as Comlink from 'comlink';
import type { GridParams } from './core/grid';
import type { ViewState } from './core/view';
import type { PaletteParams } from './core/palette';
import type { Caps, FullExport, FullExportOptions, LevelMap, OpenOptions, OpenResult, PaletteResult, ParityReport, PickResult, StencilExport, SvgExport, ViewResult } from './types';
import type { EngineApi } from './worker/engine.worker';

type PreviewWaiter = { ok: (r: EditPreview | null) => void; fail: (e: unknown) => void };
type Resolver = { ok: (r: ViewResult) => void; fail: (e: unknown) => void };

export type EditPreview = Awaited<ReturnType<EngineApi['editPreview']>>;

export class EngineClient {
  private inflight = false;
  private pending: { state: ViewState; waiters: Resolver[] } | null = null;
  private bitmapCtx: ImageBitmapRenderingContext | null = null;
  private idleWaiters: Array<() => void> = [];

  private constructor(
    private readonly worker: Worker,
    private readonly api: Comlink.Remote<EngineApi>,
    readonly caps: Caps,
  ) {}

  static async create(canvas: HTMLCanvasElement): Promise<EngineClient> {
    const worker = new Worker(new URL('./worker/engine.worker.ts', import.meta.url), { type: 'module' });
    const api = Comlink.wrap<EngineApi>(worker);
    let caps: Caps;
    let ctx: ImageBitmapRenderingContext | null = null;
    if ('transferControlToOffscreen' in canvas) {
      const off = canvas.transferControlToOffscreen();
      caps = await api.init(Comlink.transfer(off, [off]));
    } else {
      ctx = (canvas as HTMLCanvasElement).getContext('bitmaprenderer');
      caps = await api.init();
    }
    const c = new EngineClient(worker, api, caps);
    c.bitmapCtx = ctx;
    return c;
  }

  open(blob: Blob, opts?: OpenOptions): Promise<OpenResult> {
    this.thumbRun++;
    return this.api.open(blob, opts);
  }

  private previewBusy = false;
  private previewNext: { edits: PhotoEdits; long: number; waiters: PreviewWaiter[] } | null = null;

  /**
   * Editor preview (the whole photo, turned and colour-corrected). Latest wins: while one is
   * being made, newer requests replace the queued one and the replaced ones get null.
   */
  editPreview(edits: PhotoEdits, long = 1200): Promise<EditPreview | null> {
    return new Promise((ok, fail) => {
      if (this.previewBusy) {
        for (const w of this.previewNext?.waiters ?? []) w.ok(null);
        this.previewNext = { edits, long, waiters: [{ ok, fail }] };
        return;
      }
      void this.runPreview(edits, long, [{ ok, fail }]);
    });
  }

  private async runPreview(edits: PhotoEdits, long: number, waiters: PreviewWaiter[]) {
    this.previewBusy = true;
    try {
      const res = await this.api.editPreview(edits, long);
      for (const w of waiters) w.ok(res);
    } catch (e) {
      for (const w of waiters) w.fail(e);
    } finally {
      this.previewBusy = false;
    }
    const next = this.previewNext;
    this.previewNext = null;
    if (next) void this.runPreview(next.edits, next.long, next.waiters);
  }

  async resize(cssW: number, cssH: number, dpr: number, bg?: [number, number, number]): Promise<void> {
    const r = await this.api.resize(cssW, cssH, dpr, bg);
    if (r?.frame) this.bitmapCtx?.transferFromImageBitmap(r.frame);
  }

  /** Latest state wins: while a frame renders, newer states replace the queued one. */
  setView(state: ViewState): Promise<ViewResult> {
    return new Promise((ok, fail) => {
      if (this.inflight) {
        this.pending = { state, waiters: [...(this.pending?.waiters ?? []), { ok, fail }] };
        return;
      }
      void this.run(state, [{ ok, fail }]);
    });
  }

  private async run(state: ViewState, waiters: Resolver[]) {
    this.inflight = true;
    const t0 = performance.now();
    try {
      const r = await this.api.setView(state);
      r.roundTripMs = Math.round((performance.now() - t0) * 10) / 10;
      if (r.frame) this.bitmapCtx?.transferFromImageBitmap(r.frame);
      waiters.forEach((w) => w.ok(r));
    } catch (e) {
      waiters.forEach((w) => w.fail(e));
    } finally {
      this.inflight = false;
      const next = this.pending;
      this.pending = null;
      if (next) void this.run(next.state, next.waiters);
      else {
        const w = this.idleWaiters;
        this.idleWaiters = [];
        w.forEach((f) => f());
      }
    }
  }

  /** Resolves once the frame in flight and any queued state have rendered. */
  private settled(): Promise<void> {
    return this.inflight ? new Promise((ok) => this.idleWaiters.push(ok)) : Promise.resolve();
  }

  private thumbRun = 0;

  /**
   * Small previews of the photo in each view with the settings of `state`, in the order asked.
   * Views without a cheap preview (tattoo, Highlight with no target) are left out. One Worker
   * call per view, each only while no frame is pending, so setView waits for one thumbnail at
   * most. A newer call or a new photo cancels this one, which then resolves to [].
   * The caller owns the bitmaps and closes them.
   */
  async thumbnails(state: ViewState, views: Array<ViewState['view']>, maxSide = 160): Promise<Array<{ view: ViewState['view']; bitmap: ImageBitmap }>> {
    const run = ++this.thumbRun;
    // Plain views first; the computed ones are the slow ones.
    const slow = (v: ViewState['view']) => Number(v === 'simplify' || v === 'drawing');
    const made = new Map<ViewState['view'], ImageBitmap>();
    for (const view of [...new Set(views)].sort((a, b) => slow(a) - slow(b))) {
      while (this.inflight) await this.settled();
      if (run !== this.thumbRun) break;
      const bitmap = await this.api.thumbnail({ ...state, view }, maxSide);
      if (bitmap) made.set(view, bitmap);
    }
    if (run !== this.thumbRun) {
      made.forEach((b) => b.close());
      return [];
    }
    return views.flatMap((view) => {
      const bitmap = made.get(view);
      made.delete(view);
      return bitmap ? [{ view, bitmap }] : [];
    });
  }

  private wipeX: number | null = null;
  private wipeDirty = false;
  private wipeJob: Promise<void> | null = null;

  /**
   * Before/after wipe: x = fraction of the image width (left of it the edited photo), null = off.
   * Screen only, exports never carry it; a new photo switches it off. Latest value wins.
   */
  setWipe(x: number | null): Promise<void> {
    this.wipeX = x;
    this.wipeDirty = true;
    return (this.wipeJob ??= this.runWipe());
  }

  private async runWipe() {
    try {
      while (this.wipeDirty) {
        this.wipeDirty = false;
        const r = await this.api.setWipe(this.wipeX);
        if (r?.frame) this.bitmapCtx?.transferFromImageBitmap(r.frame);
      }
    } finally {
      this.wipeJob = null;
    }
  }

  /** Levels of the current Values settings on a small grid, with per-level numbers. */
  async levelMap(maxSide = 384): Promise<LevelMap> {
    await this.settled();
    return this.api.levelMap(maxSide);
  }

  pick(x: number, y: number): Promise<number> {
    return this.api.pick(x, y);
  }

  palette(params?: PaletteParams): Promise<PaletteResult> {
    return this.api.palette(params);
  }

  /** Pigment or tone under (u, v) in Тату → Пигменты: index, −2 = skin, null = none. */
  pickPigment(u: number, v: number): Promise<number | null> {
    return this.api.pickPigment(u, v);
  }

  /** Pipette at (u, v), 0..1 of the working copy. */
  pickColor(u: number, v: number, size: number): Promise<PickResult | null> {
    return this.api.pickColor(u, v, size);
  }

  /** Simplify / Graph progress, 0..1, while a long computation runs in the Worker. */
  onProgress(cb: (share: number, stage: string) => void): Promise<void> {
    return this.api.setProgress(Comlink.proxy(cb));
  }

  /** Current Drawing as SVG (the view must be 'drawing'). */
  async exportSvg(): Promise<SvgExport> {
    // Exports read the Worker's current view: let the latest queued state land first.
    await this.settled();
    return this.api.exportSvg();
  }

  /** Current Drawing as a transparent PNG (for Procreate, which has no SVG import). */
  async exportInkPng(): Promise<Blob> {
    await this.settled();
    return this.api.exportInkPng();
  }

  /** Stencil PDF 1:1 from Тату → Линии. */
  async exportStencil(): Promise<StencilExport> {
    await this.settled();
    return this.api.exportStencil();
  }

  /** Design calibrated for the chosen skin tone, without the skin. */
  async exportCalibrated(): Promise<Blob> {
    await this.settled();
    return this.api.exportCalibrated();
  }

  /** Current view at the source's full resolution, tiled (Оригинал, Values, Notan, Temp, Highlight). */
  async exportFull(opts?: FullExportOptions): Promise<FullExport> {
    await this.settled();
    return this.api.exportFull(opts);
  }

  /** Current view at work size; with `grid`, the drawing grid is painted in (export only). */
  async exportWork(grid?: GridParams | null): Promise<Blob> {
    await this.settled();
    return this.api.exportWork(grid ?? null);
  }

  selftest(fixtures: Record<string, string>): Promise<ParityReport> {
    return this.api.selftest(fixtures);
  }

  terminate() {
    this.worker.terminate();
  }
}
