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
  await page.locator('.modes button').nth(4).click();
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
  const spread = async (from, to) => {
    await touch('touchStart', [cx - from / 2, 1]);
    await touch('touchStart', [cx - from / 2, 1], [cx + from / 2, 2]);
    for (let k = 1; k <= 8; k++) {
      const d = from + ((to - from) * k) / 8;
      await touch('touchMove', [cx - d / 2, 1], [cx + d / 2, 2]);
    }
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
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
