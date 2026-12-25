// Drawing from two places: «Разбор» and the «Тату» tool row are the same view, settings and
// exports; from there to «Линии» and «Печать» and back, in every language.
//   npm run build && node scripts/drawing-tattoo-check.mjs
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const PORT = 4184;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
let failed = false;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed = true; };

const WORDS = {
  ru: { sample: 'Флэш', drawing: 'Drawing', check: 'Проверить эти линии' },
  en: { sample: 'Flash', drawing: 'Drawing', check: 'Check these lines' },
  es: { sample: 'Flash', check: 'Comprobar estas líneas' },
  tr: { sample: 'Flash', check: 'Bu çizgileri kontrol et' },
  de: { sample: 'Flash', drawing: 'Zeichnung', check: 'Diese Linien prüfen' },
};

try {
  for (const [lang, w] of Object.entries(WORDS)) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 844 }, serviceWorkers: 'block', acceptDownloads: true });
    await ctx.addInitScript((l) => { try { localStorage.setItem('vishar.lang', l); } catch {} }, lang);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://localhost:${PORT}/`);
    await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
    await page.getByRole('button', { name: w.sample, exact: true }).click();
    const settle = async () => {
      await page.waitForFunction(() => !document.querySelector('.stage .hint[role=status]') && !document.querySelector('.progress'), null, { timeout: 60000 });
      await page.waitForTimeout(900);
    };
    await settle();
    const mode = (n) => page.locator('.modes button').nth(n);
    const current = () => page.evaluate(() => [...document.querySelectorAll('.modes button')].findIndex((b) => b.getAttribute('aria-current') === 'page'));
    const STUDY = 2, TATTOO = 4, PRINT = 5;
    const sliders = () => page.locator('.body .controls input[type=range]').evaluateAll((n) => n.map((x) => x.value));
    const style = () => page.locator('.body .controls .seg:not(.wrap) button.active').first().innerText();
    const setRange = (k, v) => page.locator('.body .controls input[type=range]').nth(k).evaluate((el, x) => { el.value = x; el.dispatchEvent(new Event('input', { bubbles: true })); }, String(v));
    const tool = () => page.locator('.body .controls .seg.wrap');
    const active = () => tool().locator('button.active').innerText();
    // The buttons over the picture are translucent and keep a pressed look: not part of it.
    const picture = () => page.locator('.stage canvas').first().screenshot({ style: '.hud { visibility: hidden }' });
    const file = async (name) => {
      const [d] = await Promise.all([page.waitForEvent('download'), page.locator('.body .controls button', { hasText: name }).click()]);
      return { name: d.suggestedFilename(), bytes: readFileSync(await d.path()) };
    };

    await mode(STUDY).click();
    await page.locator('.strip button[data-section=drawing]').click();
    await settle();
    await page.locator('.body .controls .seg button', { hasText: 'Contours' }).click();
    await setRange(0, 70);
    await setRange(1, 3);
    await page.locator('.body .controls input[type=checkbox]').first().check();
    await settle();
    const before = { sliders: await sliders(), svg: await file('SVG'), png: await file(/PNG/) };

    await mode(TATTOO).click();
    await settle();
    const drawingName = (await page.locator('.strip').count()) === 0 && w.drawing ? w.drawing : null;
    // The new entry sits just before «Линии».
    const entry = tool().locator('button').nth(3);
    if (drawingName) check((await entry.innerText()) === drawingName, `${lang}: «${drawingName}» is in the Tattoo tools`);
    await entry.click();
    await settle();
    check(await current() === TATTOO && (await entry.getAttribute('aria-pressed')) === 'true', `${lang}: Drawing opened from Tattoo keeps the Tattoo mode and marks the tool`);
    check(JSON.stringify(await sliders()) === JSON.stringify(before.sliders) && (await style()) === 'Contours'
      && await page.locator('.body .controls input[type=checkbox]').first().isChecked(), `${lang}: style, Line, Stroke and Invert are the ones set in Study`);
    const svg = await file('SVG'), png = await file(/PNG/);
    check(svg.name === before.svg.name && svg.bytes.equals(before.svg.bytes) && png.name === before.png.name && png.bytes.equals(before.png.bytes),
      `${lang}: SVG and transparent PNG are identical from both places`);
    const fits = await page.evaluate(() => [...document.querySelectorAll('.body .controls button')].every((b) => b.scrollWidth <= b.clientWidth + 2 && b.getBoundingClientRect().right <= innerWidth));
    check(fits, `${lang}: the buttons fit a 375 px screen`);

    await setRange(0, 40);
    await settle();
    await page.getByRole('button', { name: w.check, exact: true }).click();
    await settle();
    check(await current() === TATTOO && await tool().locator('button').nth(4).getAttribute('aria-pressed') === 'true', `${lang}: «${w.check}» opens Lines`);
    const source = page.locator('.body .controls .row .seg:not(.wrap) button').nth(1);
    check(/active/.test(await source.getAttribute('class')), `${lang}: Lines reads the drawing`);
    const lines = await picture(), linesTool = await active();

    await mode(PRINT).click();
    await page.locator('.print-panel').waitFor();
    await settle();
    await mode(TATTOO).click();
    await settle();
    const back = { tool: await active(), same: (await picture()).equals(lines), source: /active/.test(await source.getAttribute('class')) };
    check(back.tool === linesTool && back.same && back.source, `${lang}: back from Print to Lines, unchanged ${JSON.stringify(back)}`);

    await entry.click();
    await settle();
    check((await sliders())[0] === '40' && (await style()) === 'Contours', `${lang}: back to Drawing with the settings kept`);
    await mode(PRINT).click();
    await page.locator('.print-panel').waitFor();
    await mode(TATTOO).click();
    await settle();
    check(await current() === TATTOO && (await entry.getAttribute('aria-pressed')) === 'true', `${lang}: back from Print to Tattoo Drawing`);
    await mode(0).click();
    await mode(TATTOO).click();
    await settle();
    check((await entry.getAttribute('aria-pressed')) === 'true', `${lang}: the Tattoo mode remembers Drawing`);
    await mode(STUDY).click();
    await settle();
    check(await current() === STUDY && await tool().count() === 0 && (await sliders())[0] === '40', `${lang}: Study Drawing shows what was changed in Tattoo, without the tool row`);
    check(errors.length === 0, `${lang}: no page errors ${errors.join(' | ')}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
