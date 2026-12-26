// The bottom panel on a narrow phone: it scrolls up and down only, nothing in it is wider than
// it, and each section keeps its place until another photo is opened. Chromium touch emulation;
// Safari on iPhone is not covered.
//   npm run build && node scripts/panel-check.mjs
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const PORT = 4183;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
let failed = false;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed = true; };

try {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 667 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { localStorage.setItem('vishar.lang', 'de'); localStorage.setItem('vishar.intro', '1'); });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${PORT}/`);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('start-paints').tap()]);
  await chooser.setFiles('test/fixtures/flash_1k.png');
  await page.locator('[data-type=acrylic]').tap();
  await page.locator('[data-testid=art-brands] button').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(800);

  const body = page.locator('.panel .body');
  const top = () => body.evaluate((n) => Math.round(n.scrollTop));
  const scrollTo = (y) => body.evaluate((n, v) => { n.scrollTop = v; }, y);
  const tab = async (m) => { await page.locator(`.modes [data-mode=${m}]`).tap(); await page.waitForTimeout(700); };

  // A finger moving sideways, then up, over a panel holding something too wide for it.
  await scrollTo(0);
  await body.evaluate((n) => { const d = document.createElement('div'); d.id = 'too-wide'; d.style.cssText = 'width:600px;height:4px;flex:none'; n.prepend(d); });
  const box = await body.boundingBox(), cdp = await ctx.newCDPSession(page);
  const swipe = async (dx, dy) => {
    const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height - 20);
    const touch = (type, i = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x - dx * i, y: y - dy * i }] });
    await touch('touchStart');
    for (let i = 1; i <= 12; i++) { await touch('touchMove', i); await page.waitForTimeout(16); }
    await touch('touchEnd');
    await page.waitForTimeout(600);
    return body.evaluate((n) => [Math.round(n.scrollLeft), Math.round(n.scrollTop)]);
  };
  const side = await swipe(12, 1), up = await swipe(8, 11);
  check(side[0] === 0 && up[0] === 0, `the panel cannot be dragged sideways (left ${side[0]}, ${up[0]})`);
  check(up[1] > 40, `it still scrolls up and down (top ${up[1]})`);
  await page.locator('#too-wide').evaluate((n) => n.remove());

  await page.locator('.panel .body button', { hasText: 'Auswählen' }).tap();
  await page.locator('.minesearch').waitFor({ timeout: 5000 });
  check(await page.locator('.minesearch, .panel select').evaluateAll((l) => l.every((n) => parseFloat(getComputedStyle(n).fontSize) >= 16)), 'fields in the panel do not make iOS zoom the page');

  const wide = () => page.evaluate(() => {
    const n = document.querySelector('.panel .body, .print-panel');
    return Math.max(n.scrollWidth - n.clientWidth, document.documentElement.scrollWidth - innerWidth);
  });
  const over = [];
  for (const m of ['photo', 'study', 'color', 'tattoo', 'print']) {
    await tab(m);
    const n = await page.locator('.strip button').count();
    for (let i = 0; i < Math.max(n, 1); i++) {
      if (n) { await page.locator('.strip button').nth(i).tap(); await page.waitForTimeout(700); }
      if (await wide() > 0) over.push(`${m}:${i}`);
    }
  }
  check(!over.length, `no section is wider than the screen ${over.join(' ')}`);

  await tab('color');
  await page.locator('[data-section=palette]').tap();
  await page.waitForTimeout(500);
  await scrollTo(240);
  await tab('study');
  await scrollTo(120);
  const study = await top();
  await tab('color');
  check(await top() === 240, `Color is where it was after Study (${await top()})`);
  await tab('study');
  check(study > 0 && await top() === study, `Study is where it was (${await top()} of ${study})`);
  await tab('color');
  await tab('print');
  await tab('color');
  check(await top() === 240, `Color is where it was after Print (${await top()})`);

  await page.locator('#paint-input').setInputFiles('test/fixtures/portrait_1k.png');
  await page.waitForTimeout(2500);
  await tab('study');
  check(await top() === 0, `another photo starts each section at the top (${await top()})`);
  check(!errors.length, `no page errors ${errors.join(' | ')}`);
} finally {
  await browser.close();
  try { process.kill(-server.pid); } catch { /* already gone */ }
}
process.exit(failed ? 1 : 0);
