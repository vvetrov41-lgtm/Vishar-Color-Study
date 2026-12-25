// Print: a real two-finger gesture (Chromium touch events) sets the printed width in cm, one
// finger still drags a sheet, a cancelled gesture changes nothing, and the PDF has that size.
//   npm run build && node scripts/pinch-check.mjs
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const PORT = 4186;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
let failed = false;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed = true; };

try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', acceptDownloads: true });
  await ctx.addInitScript(() => { try { localStorage.setItem('vishar.lang', 'en'); } catch {} });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
  await page.getByRole('button', { name: 'Flash', exact: true }).click();
  await page.waitForTimeout(2000);
  await page.locator('[data-mode=print]').click();
  const stage = page.locator('.print-stage > svg');
  await stage.waitFor({ timeout: 30000 });
  await page.waitForTimeout(500);

  const input = page.locator('.print-panel input[type=number]').first();
  const width = async () => Number(await input.inputValue());
  const box = await stage.boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const cdp = await ctx.newCDPSession(page);
  const touch = async (type, ...xs) => {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map(([x, id]) => ({ x, y: cy, id })) });
    await page.waitForTimeout(60);
  };
  /** Two fingers from `from` px apart to `to` px apart, left down. */
  // The first 8 px of a pinch are a dead zone: start that much short of «from».
  const at2 = (d) => touch('touchMove', [cx - d / 2, 1], [cx + d / 2, 2]);
  const spread = async (from, to) => {
    const lead = 8 * Math.sign(to - from), begin = from - lead;
    await touch('touchStart', [cx - begin / 2, 1]);
    await touch('touchStart', [cx - begin / 2, 1], [cx + begin / 2, 2]);
    await at2(from);
    for (let k = 1; k <= 8; k++) await at2(from + ((to - from) * k) / 8);
  };
  const sheetAt = () => page.locator('.print-stage .sheet rect.edge').first().evaluate((r) => `${r.getAttribute('x')},${r.getAttribute('y')}`);
  const badge = page.locator('.print-stage .sizing');
  const imageWidth = () => page.locator('.print-stage svg image').getAttribute('width').then(Number);

  const start = await width();
  await spread(100, 200);
  check(await width() === start * 2 && await imageWidth() === start * 20 && (await badge.innerText()).includes(`${start * 2} ×`),
    `spreading to twice the distance shows ${start * 2} cm while the fingers are down (input ${await width()})`);
  await touch('touchEnd');
  await page.waitForTimeout(400);
  check(await width() === start * 2 && await badge.count() === 0, `the width stays ${start * 2} cm after the fingers lift`);

  await spread(200, 150);
  await touch('touchEnd');
  await page.waitForTimeout(400);
  const set = start * 1.5;
  check(await width() === set, `pinching to three quarters gives ${set} cm (${await width()})`);

  await spread(100, 220);
  await touch('touchCancel');
  await page.waitForTimeout(400);
  check(await width() === set && await badge.count() === 0, 'a cancelled gesture puts the width back');

  // Fingers turn back without lifting: the width follows the new direction at once.
  await spread(100, 200);
  const top = await width();
  await at2(180);
  const back = await width();
  await at2(130);
  const lower = await width();
  await at2(160);
  check(back < top && lower < back && await width() > lower, `turning back follows at once ${set} → ${top} → ${back} → ${lower} → ${await width()} cm`);
  await touch('touchCancel');
  await page.waitForTimeout(400);

  // A third finger comes, moves and goes: the pinch of the first two carries on.
  await spread(100, 200);
  const two = await width(), pair = [[cx - 100, 1], [cx + 100, 2]];
  await touch('touchStart', ...pair, [cx, 3]);
  await touch('touchMove', ...pair, [cx + 80, 3]);
  await touch('touchEnd', [cx + 80, 3]);
  check(await width() === two && await badge.count() === 1, `a third finger changes nothing (${await width()} cm)`);
  await at2(150);
  const carried = await width();
  await touch('touchEnd');
  await page.waitForTimeout(400);
  check(carried < two && await width() === carried && await badge.count() === 0, `the two fingers go on resizing afterwards (${two} → ${carried} cm)`);
  await input.fill(String(set));
  await input.press('Enter');
  await page.waitForTimeout(400);

  // A lift that never arrives must not leave a ghost finger behind.
  await page.evaluate(() => {
    window.__eat = (e) => e.stopPropagation();
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) window.addEventListener(t, window.__eat, true);
  });
  await touch('touchStart', [cx - 60, 1]);
  await touch('touchEnd');
  await page.evaluate(() => { for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) window.removeEventListener(t, window.__eat, true); });
  await touch('touchStart', [cx + 20, 3]);
  for (let k = 1; k <= 5; k++) await touch('touchMove', [cx + 20 + k * 14, 3]);
  const ghost = await page.locator('.print-stage .sizing').count();
  await touch('touchEnd');
  await page.waitForTimeout(400);
  check(ghost === 0 && await width() === set, `after a lost lift one finger does not resize (${await width()} cm)`);

  // One finger of the two lifts: the other one, still down and moving, does nothing.
  await spread(120, 120);
  await touch('touchEnd', [cx + 60, 2]);
  const before = await sheetAt(), view = await stage.getAttribute('viewBox');
  await touch('touchMove', [cx - 150, 1]);
  check(await width() === set && await sheetAt() === before && await stage.getAttribute('viewBox') === view,
    'resting fingers and the finger left behind change nothing');
  await touch('touchEnd');
  await page.waitForTimeout(300);

  await page.getByRole('button', { name: 'One sheet', exact: true }).click();
  await page.waitForTimeout(400);
  const at = await sheetAt();
  await touch('touchStart', [cx, 1]);
  for (let k = 1; k <= 5; k++) await touch('touchMove', [cx + k * 12, 1]);
  await touch('touchEnd');
  await page.waitForTimeout(400);
  check(await sheetAt() !== at && await width() === set, 'one finger still drags the sheet and leaves the width');
  check(await page.evaluate(() => visualViewport.scale) === 1, 'the page itself did not zoom');

  await page.getByRole('button', { name: 'All sheets', exact: true }).click();
  await page.waitForTimeout(400);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /PDF/ }).click()]);
  const pdf = readFileSync(await download.path()).toString('latin1');
  // Images are placed by «w 0 0 h x y cm»; at 1:1 the width in points is the artwork it covers.
  // The first one is the sheet page; the map picture comes after it in the file.
  const sheet = [...pdf.matchAll(/([\d.]+) 0 0 ([\d.]+) -?[\d.]+ -?[\d.]+ cm\s*\/\w+ Do/g)]
    .map((m) => ({ w: (Number(m[1]) * 25.4) / 72, h: (Number(m[2]) * 25.4) / 72 }))[0];
  check(download.suggestedFilename() === `vishar-a4-${set}cm.pdf`, `PDF is named for ${set} cm (${download.suggestedFilename()})`);
  check(!!sheet && Math.abs(sheet.w - set * 10) < 0.6 && Math.abs(sheet.h - set * 7.5) < 0.6,
    `the artwork in the PDF measures ${sheet?.w.toFixed(1)} × ${sheet?.h.toFixed(1)} mm (wanted ${set * 10} × ${set * 7.5})`);
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await ctx.close();

  // A pinch past the sheet limit (MAX_SHEETS): a 1:20 artwork reaches 200 sheets well before 200 cm.
  const long = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', acceptDownloads: true });
  await long.addInitScript(() => { try { localStorage.setItem('vishar.lang', 'en'); } catch {} });
  const p = await long.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://localhost:${PORT}/`);
  await p.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
  const png = await p.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 200, height: 4000 }), g = c.getContext('2d');
    g.fillStyle = '#e8e0d0'; g.fillRect(0, 0, 200, 4000); g.fillStyle = '#222';
    for (let y = 0; y < 4000; y += 200) g.fillRect(20, y + 20, 160, 100);
    return c.toDataURL('image/png').split(',')[1];
  });
  await p.locator('#photo-input').setInputFiles({ name: 'long.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await p.waitForTimeout(2000);
  await p.locator('[data-mode=print]').click();
  const s = p.locator('.print-stage > svg');
  await s.waitFor({ timeout: 30000 });
  await p.waitForTimeout(500);
  const field = p.locator('.print-panel input[type=number]').first();
  const cm = async () => Number(await field.inputValue());
  const count = () => p.locator('.print-stage .sheet').count();
  const b = await s.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  const c2 = await long.newCDPSession(p);
  const fingers = async (type, ...xs) => {
    await c2.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map(([px, id]) => ({ x: px, y, id })) });
    await p.waitForTimeout(80);
  };
  const huge = async () => {
    await fingers('touchStart', [x - 10, 1]);
    await fingers('touchStart', [x - 10, 1], [x + 10, 2]);
    for (const d of [60, 100, 140, 200, 260, 340]) await fingers('touchMove', [x - d / 2, 1], [x + d / 2, 2]);
  };
  const first = await cm();

  await huge();
  const held = { mounted: await s.count(), sheets: await count(), cm: await cm() };
  // Still down past the limit: the first step inwards already makes it smaller.
  await fingers('touchMove', [x - 140, 1], [x + 140, 2]);
  const turned = await cm();
  check(turned < held.cm, `past the limit, turning back shrinks at once (${held.cm} → ${turned} cm)`);
  await fingers('touchMove', [x - 170, 1], [x + 170, 2]);
  held.cm = await cm();
  check(held.mounted === 1 && held.sheets > 0 && held.sheets <= 200 && held.cm > first && held.cm < 170,
    `past the limit the picture stays with the last width that fits ${JSON.stringify(held)}`);
  if (held.mounted) {
    await fingers('touchEnd');
    await p.waitForTimeout(400);
    check(await cm() === held.cm && await p.locator('.print-stage .sizing').count() === 0, `lifting keeps ${held.cm} cm`);

    const type = async (v) => { await field.fill(String(v)); await field.press('Enter'); await p.waitForTimeout(500); };
    await type(10);
    await huge();
    await fingers('touchCancel');
    await p.waitForTimeout(400);
    check(await cm() === 10 && await p.locator('.print-stage .sizing').count() === 0, 'a cancel after the limit returns to the typed width');

    // The capture is taken away mid-gesture: same as a cancel, nothing left behind.
    await fingers('touchStart', [x - 30, 1]);
    await fingers('touchStart', [x - 30, 1], [x + 30, 2]);
    await s.evaluate((el) => {
      window.__ids = [];
      el.addEventListener('pointermove', (e) => window.__ids.push(e.pointerId));
    });
    await fingers('touchMove', [x - 60, 1], [x + 60, 2]);
    await s.evaluate((el) => { for (const id of new Set(window.__ids)) if (el.hasPointerCapture(id)) el.releasePointerCapture(id); });
    await fingers('touchMove', [x - 70, 1], [x + 70, 2]);
    check(await cm() === 10 && await p.locator('.print-stage .sizing').count() === 0, `losing the capture drops the pinch (${await cm()} cm)`);
    await fingers('touchEnd');
    await p.waitForTimeout(400);

    await p.getByRole('button', { name: 'One sheet', exact: true }).click();
    await p.waitForTimeout(400);
    const pos = () => p.locator('.print-stage .sheet rect.edge').first().evaluate((r) => `${r.getAttribute('x')},${r.getAttribute('y')}`);
    const at = await pos();
    await fingers('touchStart', [x, 1]);
    for (let k = 1; k <= 5; k++) {
      await c2.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + k * 14, id: 1 }] });
      await p.waitForTimeout(60);
    }
    await fingers('touchEnd');
    await p.waitForTimeout(400);
    check(await pos() !== at && await cm() === 10, 'afterwards one finger drags the sheet');

    await p.getByRole('button', { name: 'All sheets', exact: true }).click();
    await p.waitForTimeout(400);
    const [file] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /PDF/ }).click()]);
    const widths = [...readFileSync(await file.path()).toString('latin1').matchAll(/([\d.]+) 0 0 [\d.]+ -?[\d.]+ -?[\d.]+ cm\s*\/\w+ Do/g)].map((m) => (Number(m[1]) * 25.4) / 72);
    check(file.suggestedFilename() === 'vishar-a4-10cm.pdf' && widths.length > 1 && Math.abs(widths[0] - 100) < 0.6,
      `then the PDF is 10 cm wide (${file.suggestedFilename()}, ${widths[0]?.toFixed(1)} mm)`);
  }
  check(errors.length === 0, `long artwork: no page errors ${errors.join(' | ')}`);
  await long.close();
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
