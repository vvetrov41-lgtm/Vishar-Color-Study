// Photo editor check in headless Chromium (Chromium only, not Safari):
// 1. a 1K photo opened with edits (turn, mirror, crop, colour) gives exactly the working copy
//    a reference computed in Node from the same file gives (±1 level, PNG decoders agree);
// 2. the tiled full-size export of the edited photo matches the working copy;
// 3. the palette is recomputed after an edit and every marker still hits its swatch;
// 4. the edits survive a project save / open and a .vishar file round trip;
// 5. the editor sheet opens, turns, crops to 1:1 and applies; screenshots go to OUT.
//   npm run build && node scripts/edit-check.mjs [OUT]
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';

const OUT = process.argv[2] || 'edit-shots';
mkdirSync(OUT, { recursive: true });
// The editor maths, bundled from the TypeScript source for Node.
execFileSync('npx', ['esbuild', 'src/core/edit.ts', '--format=esm', '--outfile=node_modules/.cache/edit-check/edit.mjs', '--log-level=warning']);
const E = await import(new URL('../node_modules/.cache/edit-check/edit.mjs', import.meta.url).href);

const PORT = 4183;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
let failed = false;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed = true; };
const decode = (bytes) => PNG.sync.read(Buffer.from(bytes));

/** Node reference: rotate, mirror, crop pixel by pixel, then the same colour tables. */
function reference(png, e) {
  let px = new Uint8Array(png.data), w = png.width, h = png.height;
  for (let k = 0; k < e.rotate / 90; k++) {
    const out = new Uint8Array(px.length), nw = h;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (x * nw + (h - 1 - y)) * 4);
    px = out; [w, h] = [h, w];
  }
  if (e.flipH) {
    const out = new Uint8Array(px.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (y * w + w - 1 - x) * 4);
    px = out;
  }
  const c = E.cropPixels(png.width, png.height, e), out = new Uint8Array(c.w * c.h * 4);
  for (let y = 0; y < c.h; y++) out.set(px.subarray(((y + c.y) * w + c.x) * 4, ((y + c.y) * w + c.x + c.w) * 4), y * c.w * 4);
  E.applyColor(out, E.colorAdjust(e));
  return { data: out, width: c.w, height: c.h };
}

function diff(a, b) {
  if (a.width !== b.width || a.height !== b.height) return { size: false, max: 255, bad: 1 };
  let max = 0, bad = 0;
  for (let i = 0; i < a.width * a.height; i++) {
    const d = Math.max(...[0, 1, 2].map((k) => Math.abs(a.data[i * 4 + k] - b.data[i * 4 + k])));
    max = Math.max(max, d);
    if (d > 1) bad++;
  }
  return { size: true, max, bad: bad / (a.width * a.height) };
}

try {
  const page = await browser.newPage({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 1, locale: 'ru-RU' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`http://localhost:${PORT}/?intro=0`);
  await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
  const src = PNG.sync.read(readFileSync('test/fixtures/stilllife_1k.png'));
  await page.evaluate(() => window.__engineDev.open('fixtures/stilllife_1k.png'));

  const cases = [
    ['поворот 90 + обрезка', { rotate: 90, crop: { x: 0.1, y: 0.15, w: 0.6, h: 0.5 } }],
    ['180 + зеркало + цвет', { rotate: 180, flipH: true, exposure: 0.5, warmth: 40, contrast: 20 }],
    ['270 + обрезка + Драма', { rotate: 270, crop: { x: 0.3, y: 0, w: 0.7, h: 0.8 }, filter: 'dramatic', shadows: 30, highlights: -40, tint: -20, saturation: 15 }],
  ];
  for (const [name, e0] of cases) {
    const e = { ...E.NO_EDITS, ...e0 };
    const r = await page.evaluate((x) => window.__engineDev.edit(x), e);
    check(!r.error, `${name}: правки применены ${r.error || ''}`);
    await page.evaluate(() => window.__engineDev.set({ view: 'original', smoothing: 0 }));
    const work = decode(await page.evaluate(() => window.__engineDev.work()));
    const ref = reference(src, e), d = diff(work, ref);
    check(d.size && d.max <= 1, `${name}: рабочая копия ${work.width}×${work.height} = эталон Node (макс. ${d.max}, >1: ${(d.bad * 100).toFixed(3)} %)`);
    const full = await page.evaluate(() => window.__engineDev.full({ tile: 256 }));
    const fd = diff(decode(full.bytes), work);
    check(fd.size && fd.max <= 1 && full.sourceWidth === ref.width && full.sourceHeight === ref.height,
      `${name}: тайловый экспорт ${full.width}×${full.height} (тайлов ${full.tiles}) = рабочая копия (макс. ${fd.max})`);
    await page.evaluate(() => window.__engineDev.set({ view: 'values' }));
    const vfull = decode((await page.evaluate(() => window.__engineDev.full({ tile: 256 }))).bytes), vwork = decode(await page.evaluate(() => window.__engineDev.work()));
    const vd = diff(vfull, vwork);
    // Values: a pixel right on a threshold may land one level off (as in full-export-check).
    check(vd.size && vd.bad <= 1e-4, `${name}: Values в полном размере = рабочая копия (макс. ${vd.max}, >1: ${(vd.bad * 100).toFixed(4)} %)`);
    await page.evaluate(() => window.__engineDev.set({ view: 'original' }));
  }

  // Palette before and after an edit: recomputed, markers on their swatches.
  await page.evaluate(() => window.__engineDev.edit(null));
  const p0 = await page.evaluate(() => window.__engineDev.palette());
  const er = await page.evaluate(() => window.__engineDev.edit({ crop: { x: 0, y: 0, w: 0.5, h: 0.5 }, warmth: 60 }));
  const p1 = await page.evaluate(() => window.__engineDev.palette());
  check(er.msg.includes('Палитра'), `палитра пересчитана после правки: «${er.msg}»`);
  check(p1.markers.n > 0 && p1.markers.maxDE <= 0.5, `маркеры после правки: ${p1.markers.n} шт., макс. ΔE ${p1.markers.maxDE}`);
  check(JSON.stringify(p0.palette.dominant.map((s) => s.hex)) !== JSON.stringify(p1.palette.dominant.map((s) => s.hex)), 'палитра изменилась вместе с фото');
  check(p1.palette.dominant.every((s) => s.marker.x < 1 && s.marker.y < 1), 'маркеры внутри обрезанного фото');

  // Projects: save with edits, open again, .vishar round trip.
  const want = { ...E.NO_EDITS, rotate: 90, crop: { x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, exposure: -0.5, filter: 'cool' };
  await page.evaluate((x) => window.__engineDev.edit(x), want);
  const saved = await page.evaluate(() => window.__engineDev.projects.save());
  check(!!saved.project, `проект сохранён: ${saved.msg}`);
  const workSaved = await page.evaluate(() => window.__engineDev.work());
  // Another photo closes the project (an edit here would autosave into it).
  await page.evaluate(() => window.__engineDev.open('fixtures/flash_1k.png'));
  const list = await page.evaluate(() => window.__engineDev.projects.list());
  const k = list.list.findIndex((p) => p.id === saved.project.id);
  await page.evaluate((i) => window.__engineDev.projects.open(i), k);
  const workOpened = await page.evaluate(() => window.__engineDev.work());
  const od = diff(decode(workOpened), decode(workSaved));
  check(od.size && od.max === 0, `проект открылся с правками (рабочая копия та же, макс. ${od.max})`);
  const bytes = await page.evaluate((i) => window.__engineDev.projects.fileBytes(i), k);
  const head = Buffer.from(bytes);
  const len = head.readUInt32LE(6), header = JSON.parse(head.subarray(10, 10 + len).toString());
  check(header.steps[0].edits?.rotate === 90 && header.steps[0].edits?.filter === 'cool', 'правки записаны в файл .vishar');
  await page.evaluate((b) => window.__engineDev.projects.importBytes(b), bytes);
  const list2 = await page.evaluate(() => window.__engineDev.projects.list());
  await page.evaluate(() => window.__engineDev.projects.open(0));
  const workImported = await page.evaluate(() => window.__engineDev.work());
  const id = diff(decode(workImported), decode(workSaved));
  check(list2.list.length === list.list.length + 1 && id.size && id.max === 0, `файл .vishar импортирован с правками (макс. ${id.max})`);
  for (let n = (await page.evaluate(() => window.__engineDev.projects.list())).list.length; n > 0; n--) await page.evaluate(() => window.__engineDev.projects.remove(0));

  // The editor sheet itself (on a fresh photo: the projects behind the last one are deleted).
  await page.evaluate(() => window.__engineDev.open('fixtures/stilllife_1k.png'));
  await page.getByRole('button', { name: '✎ Редактор' }).click();
  await page.locator('.editor .handle').first().waitFor();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/01-editor-crop.png` });
  await page.getByRole('button', { name: 'Повернуть вправо' }).click();
  await page.getByRole('button', { name: '1:1', exact: true }).click();
  await page.waitForTimeout(800);
  // Drag the south-east handle inwards.
  const h = await page.locator('.editor .handle').nth(4).boundingBox();
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x - 60, h.y - 60, { steps: 5 });
  await page.mouse.up();
  await page.screenshot({ path: `${OUT}/02-editor-rotated-square.png` });
  await page.getByRole('button', { name: 'Коррекция' }).click();
  await page.locator('.editor input[type=range]').nth(4).fill('50');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/03-editor-adjust.png` });
  await page.getByRole('button', { name: 'Фильтры' }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Ч/Б' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/04-editor-filters.png` });
  await page.getByRole('button', { name: 'Готово' }).click();
  await page.waitForFunction(() => !document.querySelector('.editor') && !document.querySelector('.stage .hint[role=status]'), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  const rep = await page.evaluate(() => window.__engineDev.set({}));
  const square = Math.abs(rep.open.work.width - rep.open.work.height) <= 1;
  check(square, `после «Готово» рабочая копия квадратная: ${rep.open.work.width}×${rep.open.work.height}`);
  await page.screenshot({ path: `${OUT}/05-after-done.png` });
  check(errors.length === 0, `без ошибок в консоли ${errors.slice(0, 3).join(' | ')}`);
} catch (e) {
  console.error(e);
  failed = true;
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
