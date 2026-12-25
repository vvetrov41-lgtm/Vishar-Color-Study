// The shell on a device with a status bar and a home indicator: with non-zero safe-area insets
// (as in the iOS app) the bottom bar, its icons, labels and hit areas stay on screen, in portrait
// and wide. The insets are set through Chromium's DevTools; Safari itself is not covered.
//   npm run build && node scripts/safearea-check.mjs [OUT]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const OUT = process.argv[2] || 'ui-shots/safe-area';
const PORT = 4182;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
let failed = false;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed = true; };

const DEVICES = [
  ['iphone', 402, 874, { top: 62, bottom: 34 }],
  ['iphone-wide', 874, 402, { left: 62, right: 62, bottom: 21 }],
  ['ipad', 834, 1210, { top: 32, bottom: 20 }],
  ['ipad-wide', 1210, 834, { top: 32, bottom: 20 }],
  ['web', 390, 844, {}],
];

try {
  mkdirSync(OUT, { recursive: true });
  for (const [name, width, height, insets] of DEVICES) {
    const ctx = await browser.newContext({ viewport: { width, height }, locale: 'en-US', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });

    const shell = async (where) => {
      await page.waitForTimeout(1000);
      const r = await page.evaluate(() => {
        const app = document.querySelector('.app');
        const probe = app.getBoundingClientRect();
        const style = getComputedStyle(app);
        const buttons = [...document.querySelectorAll('.modes button')].map((b) => {
          const box = b.getBoundingClientRect();
          const inside = [...b.querySelectorAll('svg, span'), b].map((n) => n.getBoundingClientRect());
          const hit = document.elementFromPoint(box.x + box.width / 2, box.bottom - 2);
          return {
            height: box.height,
            bottom: Math.max(...inside.map((x) => x.bottom)),
            left: box.left, right: box.right,
            hit: b.contains(hit),
          };
        });
        return { h: probe.height, top: parseFloat(style.paddingTop), buttons, sideways: document.documentElement.scrollWidth - innerWidth };
      });
      const floor = height - (insets.bottom ?? 0);
      check(r.top === (insets.top ?? 0), `${name} ${where}: top inset applied (${r.top})`);
      check(Math.abs(r.h - height) < 1, `${name} ${where}: shell is as tall as the screen (${r.h} of ${height})`);
      check(r.buttons.length === 5 && r.buttons.every((b) => b.bottom <= floor + 0.5 && b.height >= 44 && b.hit
        && b.left >= (insets.left ?? 0) - 0.5 && b.right <= width - (insets.right ?? 0) + 0.5) && r.sideways <= 0,
      `${name} ${where}: icons, labels and hit areas of the bottom bar are on screen (lowest ${Math.max(...r.buttons.map((b) => b.bottom)).toFixed(1)}, limit ${floor})`);
      await page.screenshot({ path: `${OUT}/${name}-${where}.png` });
    };

    await page.goto(`http://localhost:${PORT}/`);
    await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
    await shell('first-run');
    await page.locator('.langstep button', { hasText: 'English' }).click();
    await page.getByRole('button', { name: 'Flash', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.stage .hint[role=status]') && !document.querySelector('.progress'), null, { timeout: 60000 });
    await shell('photo');
    await page.locator('.modes button').nth(1).click();
    await page.locator('.strip button').first().waitFor();
    await shell('study');
    const strip = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.strip button')].map((b) => b.getBoundingClientRect().bottom)));
    check(strip <= height - (insets.bottom ?? 0) + 0.5, `${name} study: the view strip is above the home indicator (${strip.toFixed(1)})`);
    await page.locator('.modes button').last().click();
    await page.locator('.print-panel').waitFor();
    await page.waitForFunction(() => !document.querySelector('.print-stage .hintline'), null, { timeout: 60000 });
    await shell('print');
    const scroll = await page.evaluate(() => {
      const el = [...document.querySelectorAll('.print-panel, .body')].find((n) => n.scrollHeight > n.clientHeight + 4 && getComputedStyle(n).overflowY === 'auto');
      if (!el) return null;
      el.scrollTop = el.scrollHeight;
      const nav = document.querySelector('.modes').getBoundingClientRect();
      const bottom = el.getBoundingClientRect().bottom;
      // Upright the bar is under the panel; side by side it is a column on the left.
      return { end: el.scrollTop + el.clientHeight >= el.scrollHeight - 1, bottom, underBar: nav.width > nav.height ? nav.top : Infinity };
    });
    check(!!scroll && scroll.end && scroll.bottom <= Math.min(scroll.underBar, height - (insets.bottom ?? 0)) + 0.5,
      `${name} print: the panel scrolls to its end, clear of the bottom bar and the home indicator`);
    check(errors.length === 0, `${name}: no page errors ${errors.join(' | ')}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
