// Interface check in headless Chromium, once per language (RU, EN, ES): the device language
// picks the interface, the intro and every section open without errors, the English and
// Spanish screens carry no Russian, every button has a name, and screenshots of the key
// screens go to OUT (default ./ui-shots). Chromium only: Safari on iPhone is not covered.
//   npm run build && node scripts/ui-check.mjs [OUT]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const OUT = process.argv[2] || 'ui-shots';
const PORT = 4181;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
let failed = false;
// The first run asks for a language; every context but the one that checks that step starts
// with the answer already given.
const newContext = browser.newContext.bind(browser);
browser.newContext = async ({ firstRun, ...options } = {}) => {
  const ctx = await newContext(options);
  const lang = (options.locale ?? 'en-US').slice(0, 2);
  if (!firstRun) await ctx.addInitScript((l) => { try { if (!localStorage.getItem('vishar.lang')) localStorage.setItem('vishar.lang', l); } catch {} }, lang);
  return ctx;
};
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed = true; };
const CYRILLIC = /[А-Яа-яЁё]/;
// Words of the data, not of the interface, that may stay as they are in any language.
const LOCALES = { ru: 'ru-RU', en: 'en-US', es: 'es-ES', tr: 'tr-TR', de: 'de-DE' };
const SAMPLE = { ru: 'Флэш', en: 'Flash', es: 'Flash', tr: 'Flash', de: 'Flash' };
const TOOLS = ['design', 'contrast', 'pigments', 'lines', 'distance', 'spread', 'skin'];

try {
  for (const [lang, locale] of Object.entries(LOCALES)) {
    const dir = `${OUT}/${lang}`;
    mkdirSync(dir, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 2, locale, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    let shot = 0;
    const snap = async (name) => page.screenshot({ path: `${dir}/${String(++shot).padStart(2, '0')}-${name}.png` });
    const settle = async () => {
      await page.waitForFunction(() => !document.querySelector('.stage .hint[role=status]') && !document.querySelector('.progress'), null, { timeout: 60000 });
      await page.waitForTimeout(400);
    };
    const leaks = new Set();
    const scan = async (where) => {
      if (lang === 'ru') return;
      const text = await page.evaluate(() => {
        // Hidden «i» sheets and the diagnostics panel are not part of the screen.
        const clone = document.querySelector('main').cloneNode(true);
        clone.querySelectorAll('.diag').forEach((n) => n.remove());
        return clone.innerText + '\n' + [...document.querySelectorAll('[aria-label], [title]')].map((n) => `${n.getAttribute('aria-label') ?? ''} ${n.getAttribute('title') ?? ''}`).join('\n');
      });
      for (const line of text.split('\n')) if (CYRILLIC.test(line.replaceAll('Русский', ''))) leaks.add(`${where}: ${line.trim().slice(0, 120)}`);
    };

    await page.goto(`http://localhost:${PORT}/`);
    await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
    const htmlLang = await page.evaluate(() => document.documentElement.lang);
    check(htmlLang === lang, `${lang}: device locale ${locale} → interface ${htmlLang}`);

    // No forced introduction: the help is optional and opens from «?» (H1).
    check(await page.locator('dialog[open]').count() === 0, `${lang}: nothing covers the start screen`);
    await snap('start');
    await scan('start');
    await page.locator('.top button').last().click();
    await page.locator('dialog[open] details').first().waitFor();
    check(await page.locator('dialog[open] details').count() === 5, `${lang}: help has five sections`);
    await snap('help');
    await scan('help');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check(await page.locator('dialog[open]').count() === 0, `${lang}: Escape closes the help`);

    await page.getByRole('button', { name: SAMPLE[lang], exact: true }).click();
    await page.waitForFunction(() => window.__engineDev.report().open, null, { timeout: 30000 });
    await settle();

    // Pipette on the original: the colour card.
    const box = await page.locator('.stage canvas').first().boundingBox();
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.42);
    await page.locator('section.card h2').filter({ hasText: /Цвет|Colour|Color|Renk|Farbe/ }).waitFor({ timeout: 10000 });
    await page.mouse.click(box.x + 2, box.y + 2); // lifts the loupe
    await snap('original');
    await page.locator('section.card h2').filter({ hasText: /Цвет|Colour|Color|Renk|Farbe/ }).scrollIntoViewIfNeeded();
    await snap('color-card');
    await scan('color card');

    // Photo editor: the sheet opens, its three tabs are translated, «Cancel» leaves the photo as it was.
    await page.locator('[data-mode=edit]').click();
    await page.locator('.editor .handle').first().waitFor();
    await snap('editor-crop');
    await scan('editor crop');
    await page.locator('.editor .tabs button').nth(1).click();
    await snap('editor-adjust');
    await scan('editor adjust');
    await page.locator('.editor .tabs button').nth(2).click();
    await page.waitForTimeout(1500);
    await snap('editor-filters');
    await scan('editor filters');
    await page.locator('.editor .bar button').first().click();
    check(await page.locator('.editor').count() === 0, `${lang}: editor closes on Cancel`);

    // Compare A/B: the card puts colours into A and B, the sheet gives a one-line verdict.
    {
      const card = page.locator('section.card').filter({ has: page.locator('h2', { hasText: /Цвет|Colour|Color|Renk|Farbe/ }) });
      await card.getByRole('button', { name: /^(В A|To A|Como A|A’ya|Zu A)$/ }).click();
      await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.8);
      await page.waitForTimeout(600);
      await page.mouse.click(box.x + 2, box.y + 2);
      await card.getByRole('button', { name: /^(В B|To B|Como B|B’ye|Zu B)$/ }).click();
      const cmp = page.locator('section.card.compare');
      await cmp.locator('.verdict').waitFor({ timeout: 5000 });
      const verdict = (await cmp.locator('.verdict').innerText()).trim();
      check(/\.$/.test(verdict) && verdict.length > 10, `${lang}: A/B verdict «${verdict}»`);
      check(await cmp.locator('.cmptab tr').count() === 5, `${lang}: A/B table has ΔE, lightness, warmth, saturation, hue`);
      const hexes = await cmp.locator('.cmpslot .lbl').allInnerTexts();
      await cmp.getByRole('button', { name: /⇄/ }).click();
      const swapped = await cmp.locator('.cmpslot .lbl').allInnerTexts();
      check(swapped[0].slice(4) === hexes[1].slice(4) && swapped[1].slice(4) === hexes[0].slice(4), `${lang}: ⇄ swaps A and B`);
      await cmp.locator('.cmpstage + .row .seg button').nth(2).click();
      await cmp.scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await snap('compare');
      await scan('compare');
    }

    // Full screen over the photo: the stage covers the window, zoom keeps a tap on the same pixel.
    {
      const at = { u: 0.5, v: 0.42 };
      await page.locator('.fsbtn').click();
      await page.waitForTimeout(500);
      const fb = await page.locator('.stage').boundingBox();
      check(fb.width >= 439 && fb.height >= 955, `${lang}: full screen covers the window (${Math.round(fb.width)}×${Math.round(fb.height)})`);
      const c = await page.locator('.stage canvas').first().boundingBox();
      const target = { x: c.x + c.width * at.u, y: c.y + c.height * at.v };
      for (let k = 0; k < 2; k++) await page.locator('.fsbar button[aria-label]').nth(1).click();
      await page.mouse.move(target.x, target.y);
      await page.mouse.wheel(0, -300);
      await page.waitForTimeout(300);
      const z = await page.evaluate(() => window.__engineDev.report().viewer.zoom);
      await snap('fullscreen-zoom');
      await scan('full screen');
      // The image point that was under target is now at: zoom maps p → p·s + t (stage px).
      const sb = await page.locator('.stage').boundingBox();
      const zx = sb.x + (target.x - sb.x) * z.s + z.x, zy = sb.y + (target.y - sb.y) * z.s + z.y;
      await page.mouse.click(zx, zy);
      await page.waitForTimeout(500);
      const zoomed = await page.evaluate(() => window.__engineDev.report().viewer.picked);
      // Unzoomed pick at the same image point, in full screen, for the reference.
      await page.locator('.fsbar button', { hasText: /Вписать|Fit|Ajustar|Sığdır|Einpassen/ }).click();
      await page.mouse.click(target.x, target.y);
      await page.waitForTimeout(500);
      const ref = await page.evaluate(() => window.__engineDev.report().viewer.picked);
      check(z.s > 2 && zoomed && ref && Math.abs(zoomed.x - ref.x) <= 2 && Math.abs(zoomed.y - ref.y) <= 2,
        `${lang}: zoom ${z.s.toFixed(2)}× keeps the pipette on the same pixel (${zoomed?.x},${zoomed?.y} vs ${ref?.x},${ref?.y})`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const after = await page.evaluate(() => window.__engineDev.report().viewer);
      check(!after.full && (await page.locator('.stage').boundingBox()).height < 600, `${lang}: Escape leaves full screen`);
    }

    // Five modes; inside them the same views as before.
    check(await page.locator('nav.modes button').count() === 6, `${lang}: six tabs`);
    const SECTIONS = ['original', 'palette', 'values', 'notan', 'temperature', 'highlight', 'simplify', 'drawing', 'tattoo'];
    const MODE = { original: 'photo', palette: 'color', highlight: 'color', tattoo: 'tattoo' };
    const go = async (name) => {
      await page.locator(`[data-mode=${MODE[name] ?? 'study'}]`).click();
      if (!['original', 'tattoo'].includes(name)) await page.locator(`[data-section=${name}]`).click();
    };
    for (let k = 1; k < SECTIONS.length; k++) {
      await go(SECTIONS[k]);
      await settle();
      const view = await page.evaluate(() => window.__engineDev.report().view.view);
      if (k === 1) {
        await page.locator('section.card.controls .primary', { hasText: /палитр|palette|paleta|palet/i }).click();
        await settle();
        await page.waitForFunction(() => window.__engineDev.report().stage2.palette, null, { timeout: 30000 });
        // A palette swatch goes straight into the selected compare slot.
        const cmp = page.locator('section.card.compare');
        await cmp.locator('.cmpslot').first().click();
        await cmp.locator('.swatches.small button').first().click();
        const first = (await cmp.locator('.cmpslot .lbl').first().innerText()).slice(4);
        const want = (await page.locator('section.card.controls .swatches button').first().getAttribute('aria-label')).split(': ')[1];
        check(first === want, `${lang}: palette swatch fills compare slot A (${first} = ${want})`);
        // Art paints: oil, one brand, the split-primary preset, then a mixing recipe for a picked colour.
        // Paints are plain buttons (a native menu did not keep the choice on the owner's iPhone).
        await page.locator('[data-testid=art-types] [data-type=oil]').click();
        const brand = page.locator('[data-testid=art-brands] button', { hasText: 'Winsor & Newton' });
        await brand.waitFor({ timeout: 30000 });
        await brand.click();
        check(await brand.getAttribute('aria-pressed') === 'true' && await page.locator('[data-testid=art-types] [data-type=oil]').getAttribute('aria-pressed') === 'true', `${lang}: the paint type and brand stay chosen`);
        check(await page.locator('[data-testid=palette-thumb] i').count() >= 5, `${lang}: the palette tile has a colour preview`);
        await page.locator('section.card.controls button', { hasText: /^(Выбрать|Choose|Elegir|Seç|Auswählen)$/ }).click();
        await page.locator('section.card.controls button', { hasText: /Тёплый и холодный|Split primary|Cálido y frío|Ayrık ana renkler|Geteilte Primärfarben/ }).click();
        const nMine = await page.locator('.minedots .dot').count();
        check(nMine >= 7, `${lang}: split-primary preset puts ${nMine} oil paints in «my paints»`);
        await page.locator('.minelist').scrollIntoViewIfNeeded();
        await snap('my-paints');
        await scan('my paints');
        await page.locator('section.card.controls button', { hasText: /^(Готово|Done|Listo|Tamam|Fertig)$/ }).click();
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.42);
        await page.mouse.click(box.x + 2, box.y + 2);
        await page.getByRole('button', { name: /Подобрать смесь|Find a mix|Buscar mezcla|Karışım bul|Mischung finden/ }).click();
        await page.locator('.recipe').first().waitFor({ timeout: 15000 });
        const nRec = await page.locator('.recipe').count();
        check(nRec >= 1, `${lang}: mixing gives ${nRec} recipes`);
        await page.locator('.recipe').first().scrollIntoViewIfNeeded();
        await snap('mix-recipe');
        await scan('mix recipe');
        await page.getByRole('button', { name: /^(просто|simple|sencilla|basit|einfach)$/ }).click();
        await snap('mix-simple');
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      if (view === 'highlight') {
        await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.42);
        await settle();
      }
      if (view === 'tattoo') {
        for (const tool of TOOLS) {
          await page.evaluate((t) => window.__engineDev.tattoo(t), tool);
          await settle();
          await page.locator('section.card.controls').last().scrollIntoViewIfNeeded();
          await snap(`tattoo-${tool}`);
          await scan(`tattoo ${tool}`);
          if (tool === 'pigments') {
            // Pipette on the design: a tattoo ink mix with thinner and the healing note.
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.42);
            await page.mouse.click(box.x + 2, box.y + 2);
            await page.getByRole('button', { name: /Подобрать смесь|Find a mix|Buscar mezcla|Karışım bul|Mischung finden/ }).click();
            await page.locator('.recipe').first().waitFor({ timeout: 20000 });
            check(await page.locator('.recipe').count() >= 1, `${lang}: tattoo ink mix gives recipes`);
            await page.locator('.recipe').first().scrollIntoViewIfNeeded();
            await snap('tattoo-ink-mix');
            await scan('tattoo ink mix');
            await page.evaluate(() => window.scrollTo(0, 0));
          }
        }
        continue;
      }
      await page.locator('section.card.controls').last().scrollIntoViewIfNeeded();
      await snap(`${String(k).padStart(2, '0')}-${view}${k === 1 ? '-palette' : ''}`);
      await scan(SECTIONS[k]);
    }

    // Grid over the photo, then an «i» explanation sheet.
    await go('values');
    await settle();
    await page.locator('.chain button', { hasText: '#' }).click();
    await page.locator('details.common[open]').first().scrollIntoViewIfNeeded();
    const gridLines = await page.locator('svg.grid line').count();
    check(gridLines > 0, `${lang}: grid draws ${gridLines} lines over the photo`);
    await snap('grid');
    await scan('grid');
    await page.locator('.body .i').first().click();
    await page.locator('.sheet').waitFor();
    await snap('hint');
    await scan('hint');

    await page.locator('.sheet button').click();
    // Before/after wipe, undo, and print: A4 sheets with a real PDF.
    await page.locator('.hud button', { hasText: /Было|Before|Antes|Önce|Vorher/ }).click();
    check(await page.locator('.wipe').count() === 1, `${lang}: before/after handle appears`);
    await page.locator('.wipe').focus();
    await page.keyboard.press('ArrowLeft');
    check(await page.locator('.wipe').getAttribute('aria-valuenow') === '48', `${lang}: arrow moves the divider by 2 %`);
    await page.locator('.hud button', { hasText: /Было|Before|Antes|Önce|Vorher/ }).click();
    const levels = () => page.evaluate(() => window.__engineDev.report().view.values.levels);
    const before = await levels();
    await page.waitForTimeout(600);
    await page.evaluate(() => window.__engineDev.set({ values: { ...window.__engineDev.report().view.values, levels: 4, highlight: -1 } }));
    await page.waitForTimeout(700);
    await page.locator('.top button[aria-label]').first().click();
    await settle();
    check(await levels() === before, `${lang}: undo returns ${before} levels`);
    await page.locator('[data-mode=print]').click();
    await page.locator('.print-stage svg').first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
    await snap('print');
    await scan('print');
    const pdf = page.waitForEvent('download', { timeout: 60000 }).catch(() => null);
    await page.locator('.print-panel button', { hasText: /PDF/ }).first().click();
    const file = await pdf;
    check(file?.suggestedFilename().endsWith('.pdf'), `${lang}: print saves ${file?.suggestedFilename()}`);
    // A reload brings the work back without «Save».
    await page.locator('[data-mode=study]').click();
    await page.waitForTimeout(1500);
    await page.reload();
    await page.waitForFunction(() => window.__engineDev?.report().open, null, { timeout: 30000 }).catch(() => {});
    await settle();
    const back = await page.evaluate(() => window.__engineDev.report());
    check(!!back.open && back.view.view === 'values' && back.view.values.levels === before, `${lang}: the draft comes back after a reload`);

    const unnamed = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => !(b.textContent.trim() || b.getAttribute('aria-label'))).map((b) => b.outerHTML.slice(0, 160)));
    check(unnamed.length === 0, `${lang}: every button has a name${unnamed.length ? ': ' + unnamed.join(' | ') : ''}`);
    check(!leaks.size, `${lang}: no Russian on English/Spanish screens${leaks.size ? '\n  ' + [...leaks].slice(0, 20).join('\n  ') : ''}`);
    check(!errors.length, `${lang}: no page errors${errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''}`);
    console.log(`  ${shot} screenshots in ${dir}`);
    await ctx.close();
  }
  // B1 regressions: what a new photo, a deleted project, a replaced chain and the accent text do.
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, locale: 'en-US', colorScheme: scheme, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const report = () => page.evaluate(() => window.__engineDev.report());
    const settle = () => page.waitForFunction(() => !document.querySelector('.stage .hint[role=status]') && !document.querySelector('.progress'), null, { timeout: 60000 }).then(() => page.waitForTimeout(400));
    await page.goto(`http://localhost:${PORT}/?intro=0`);
    await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
    const sample = async (name) => { await page.getByRole('button', { name, exact: true }).click(); await page.waitForTimeout(300); };
    await sample('Flash');
    await page.waitForFunction(() => window.__engineDev.report().open, null, { timeout: 30000 });
    await settle();
    check((await report()).view.view === 'original', `B1 ${scheme}: a new photo opens Original in the engine too`);
    await page.locator('[data-mode=study]').click();
    const contrast = await page.evaluate(() => {
      const el = document.querySelector('button.primary, label.btn.primary');
      const rgb = (v) => v.match(/[\d.]+/g).slice(0, 3).map(Number), lum = (a) => a.map((x) => (x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4).reduce((n, x, i) => n + x * [0.2126, 0.7152, 0.0722][i], 0);
      const st = getComputedStyle(el), [a, b] = [lum(rgb(st.color)), lum(rgb(st.backgroundColor))].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    });
    check(contrast >= 4.5, `B1 ${scheme}: accent button text contrast ${contrast.toFixed(2)}:1`);
    await page.locator('[data-mode=photo]').click();
    // Save, delete the open project, export must still work.
    const shelf = () => page.locator('.top button', { hasText: 'Projects' }).click();
    await shelf();
    await page.getByRole('button', { name: 'Save as project' }).click();
    await page.locator('.project.on').waitFor({ timeout: 30000 });
    await page.locator('.project.on button[aria-label=Delete]').click();
    await page.locator('dialog.ask[open]').waitFor();
    await page.keyboard.press('Escape');
    check(await page.locator('dialog.ask').count() === 0 && await page.locator('.project').count() === 1, `B1 ${scheme}: Esc cancels the delete`);
    await page.locator('.project.on button[aria-label=Delete]').click();
    await page.locator('dialog.ask .danger').click();
    await page.waitForFunction(() => !document.querySelector('.project'), null, { timeout: 30000 });
    await page.locator('.shelf .head button[aria-label]').click();
    await settle();
    const dl = page.waitForEvent('download', { timeout: 30000 }).catch(() => null);
    await page.locator('.chain button', { hasText: 'PNG' }).click();
    check(!!(await dl) && await page.locator('p.error').count() === 0, `B1 ${scheme}: full export works after deleting the open project`);
    // An unsaved edit is not replaced without asking.
    await page.locator('[data-mode=edit]').click();
    await page.locator('.editor .handle').first().waitFor();
    await page.locator('.editor .tabs button').nth(0).click();
    await page.locator('.editor').getByRole('button', { name: /Rotate|turn/i }).first().click();
    await page.locator('.editor .bar button').last().click();
    await settle();
    await page.locator('#photo-input').setInputFiles(new URL('../test/fixtures/portrait_1k.png', import.meta.url).pathname);
    await page.waitForTimeout(500);
    check(await page.locator('dialog.ask[open]').count() === 1, `B1 ${scheme}: opening another photo asks first`);
    await page.keyboard.press('Escape');
    check((await report()).chain?.[0]?.edits !== undefined || await page.locator('dialog.ask').count() === 0, `B1 ${scheme}: cancel keeps the photo`);
    check(!errors.length, `B1 ${scheme}: no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
  // W1–W4 of the usability audit: errors, work that must not be lost, moving a zoomed picture.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US', serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://localhost:${PORT}/?draft=0`);
    await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
    await page.locator('#photo-input').setInputFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a photo') });
    await page.locator('.floating[role=alert]').waitFor({ timeout: 30000 });
    const message = await page.locator('.floating span').innerText();
    check(/could not read|couldn.t read|JPEG/i.test(message) && !/decod/i.test(message), `W1: a broken photo is explained in the interface language (${message})`);
    await page.locator('.floating button').click();
    check(await page.locator('.floating').count() === 0, 'W1: the error closes');
    const settle = async () => {
      await page.waitForFunction(() => !document.querySelector('.stage .hint[role=status]') && !document.querySelector('.progress'), null, { timeout: 60000 });
      await page.waitForTimeout(500);
    };
    await page.getByRole('button', { name: 'Flash', exact: true }).click();
    await page.waitForFunction(() => window.__engineDev.report().open, null, { timeout: 30000 });
    await settle();
    const box = await page.locator('.stage').boundingBox();
    const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const transform = () => page.locator('.zoom').evaluate((n) => n.style.transform);
    await page.mouse.move(mid.x, mid.y);
    await page.mouse.wheel(0, -600);
    await page.waitForTimeout(200);
    let was = await transform();
    check(was.includes('scale'), 'W4: the wheel zooms');
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(mid.x + 80, mid.y + 40, { steps: 4 });
    await page.mouse.up({ button: 'middle' });
    check((await transform()) !== was && !(await page.evaluate(() => !!window.__engineDev.report().viewer.picked)), 'W4: the middle button moves the picture and picks nothing');
    was = await transform();
    await page.keyboard.down('Space');
    await page.mouse.down();
    await page.mouse.move(mid.x - 40, mid.y - 30, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    check((await transform()) !== was && !(await page.evaluate(() => !!window.__engineDev.report().viewer.picked)), 'W4: Space and drag move it and pick nothing');
    was = await transform();
    await page.keyboard.press('ArrowRight');
    check((await transform()) !== was, 'W4: the arrows move it');
    was = await transform();
    await page.keyboard.down('Shift');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Shift');
    await page.waitForTimeout(200);
    check((await transform()) !== was && (await transform()).split('scale')[1] === was.split('scale')[1], 'W4: Shift and wheel move it sideways');
    await page.locator('.hud button[aria-label="Zoom out"]').click();
    await page.locator('.hud button', { hasText: 'Fit' }).click();
    check((await transform()) === '', 'W4: the zoom buttons work outside full screen');
    await page.mouse.click(mid.x, mid.y);
    await page.getByRole('button', { name: 'Find on photo' }).click();
    await page.waitForTimeout(500);
    check((await page.evaluate(() => window.__engineDev.report().view.view)) === 'highlight' && await page.locator('[data-section=highlight][aria-current=page]').count() === 1
      && await page.getByRole('button', { name: 'Find on photo' }).count() === 1, 'W1: «Find on photo» opens Highlight and keeps the colour card');
    // W2: hand-moved tone bounds count as work.
    await page.locator('[data-mode=study]').click();
    await page.locator('[data-section=values]').click();
    await page.locator('.tone-panel .handle').first().waitFor();
    await page.locator('.tone-panel .handle').first().focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
    await page.locator('#photo-input').setInputFiles(new URL('../test/fixtures/portrait_1k.png', import.meta.url).pathname);
    await page.locator('dialog.ask[open]').waitFor({ timeout: 10000 }).catch(() => {});
    check(await page.locator('dialog.ask[open]').count() === 1, 'W2: moved tone bounds are not dropped without asking');
    check(!errors.length, `W1–W4: no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
  // W1: on a short phone a tap opens the panel that holds the colour card.
  {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, locale: 'en-US', hasTouch: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.goto(`http://localhost:${PORT}/?draft=0`);
    await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
    await page.getByRole('button', { name: 'Flash', exact: true }).click();
    await page.waitForFunction(() => window.__engineDev.report().open, null, { timeout: 30000 });
    await page.waitForTimeout(1000);
    check(await page.locator('.app.p-min').count() === 1, 'W1: a short screen starts with the panel closed');
    const c = await page.locator('.stage canvas').first().boundingBox();
    await page.touchscreen.tap(c.x + c.width / 2, c.y + c.height / 2);
    await page.locator('.app.p-half .big').waitFor({ timeout: 10000 }).catch(() => {});
    check(await page.locator('.app.p-half .big').isVisible(), 'W1: a tap shows the colour card');
    await ctx.close();
  }
  // Paint matching from the start screen on a small phone: photo → type → brand → back → reload.
  {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://localhost:${PORT}/`);
    await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
    const entry = page.getByTestId('start-paints'), at = await entry.boundingBox();
    check(!!at && at.y + at.height < 600, 'paints: the start screen offers paint matching without scrolling');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), entry.tap()]);
    await chooser.setFiles('test/fixtures/flash_1k.png');
    const acrylic = page.locator('[data-type=acrylic]');
    await acrylic.waitFor({ timeout: 30000 });
    const chip = await acrylic.boundingBox();
    check(!!chip && chip.y + chip.height < 600 && await page.locator('.modes [data-mode=color]').getAttribute('aria-current') === 'page', 'paints: the photo lands on the paint types, in view');
    await acrylic.tap();
    const golden = page.locator('[data-testid=art-brands] button', { hasText: 'Golden' });
    await golden.waitFor({ timeout: 30000 });
    await golden.tap();
    await page.waitForTimeout(500);
    check(await page.getByTestId('art-active').isVisible() && await page.locator('.body').getByText('· Golden ·').first().isVisible(), 'paints: the results name the chosen type and brand');
    await page.getByTestId('art-back').tap();
    check(await acrylic.evaluate((n) => n === document.activeElement) && (await acrylic.boundingBox()).y < 600, 'paints: back returns to the current type');
    // A type from the lower rows: the way back must show it whole, not only focus it.
    for (const [lang, type] of [['ru', 'colored-pencil'], ['de', 'alcohol-marker']]) {
      if (lang === 'de') { await page.evaluate(() => localStorage.setItem('vishar.lang', 'de')); await page.reload(); await page.locator('.modes [data-mode=color]:enabled').tap({ timeout: 30000 }); }
      const low = page.locator(`[data-type=${type}]`);
      await low.tap();
      await page.locator(`[data-testid=art-brands] button`).first().waitFor({ timeout: 30000 });
      await page.waitForTimeout(500);
      await page.getByTestId('art-back').tap();
      const seen = await low.evaluate((n) => {
        const r = n.getBoundingClientRect(), v = n.closest('.body').getBoundingClientRect();
        const hit = (y) => n.contains(document.elementFromPoint(r.x + r.width / 2, y));
        return { focus: n === document.activeElement, inside: r.top >= v.top - 1 && r.bottom <= v.bottom + 1, hit: hit(r.top + 2) && hit(r.bottom - 2), bottom: Math.round(r.bottom), panel: Math.round(v.bottom) };
      });
      check(seen.focus && seen.inside && seen.hit, `paints: ${lang} ${type} is whole after back ${JSON.stringify(seen)}`);
    }
    await page.evaluate(() => localStorage.setItem('vishar.lang', 'ru'));
    await page.reload();
    await page.locator('.modes [data-mode=color]:enabled').tap({ timeout: 30000 });
    await golden.waitFor({ timeout: 30000 }).catch(() => {});
    await acrylic.tap();
    await golden.waitFor({ timeout: 30000 });
    await golden.tap();
    await page.waitForTimeout(1500);
    await page.reload();
    await page.locator('.modes [data-mode=color]:enabled').tap({ timeout: 30000 });
    await golden.waitFor({ timeout: 30000 });
    check(await golden.getAttribute('aria-pressed') === 'true' && await acrylic.getAttribute('aria-pressed') === 'true', 'paints: the choice survives a reload');
    check(errors.length === 0, `paints: no page errors ${errors.join(' | ')}`);
    await ctx.close();
  }
  // Brand and first run: language first, wordmark, tips per section, about.
  for (const [device, viewport] of [['iPhone', { width: 390, height: 844 }], ['iPad', { width: 834, height: 1194 }]]) {
    const ctx = await browser.newContext({ viewport, locale: 'en-US', serviceWorkers: 'block', firstRun: true });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://localhost:${PORT}/?draft=0`);
    await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
    check(await page.locator('.langstep button').count() === 10 && await page.locator('.tri').count() === 0, `first run ${device}: the language is asked first`);
    mkdirSync(`${OUT}/first-run`, { recursive: true });
    await page.screenshot({ path: `${OUT}/first-run/${device}-language.png` });
    await page.getByRole('button', { name: 'Türkçe' }).click();
    check(await page.locator('.langstep').count() === 0 && await page.getByText('Fotoğraf aç').count() > 0 && await page.getByText('Dosya aç').isVisible(), `first run ${device}: Turkish start screen with the wordmark`);
    await page.screenshot({ path: `${OUT}/first-run/${device}-start.png` });
    await page.getByRole('button', { name: 'Flash', exact: true }).click();
    await page.locator('.tip').waitFor({ timeout: 30000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}/first-run/${device}-tip.png` });
    const stage = await page.locator('.stage').boundingBox(), card = await page.locator('.tip').boundingBox();
    check(card.y >= stage.y + stage.height - 1 || card.x >= stage.x + stage.width - 1, `tips ${device}: the tip does not cover the working area`);
    check(await page.locator('.body').evaluate((n) => n.scrollTop === 0), `tips ${device}: a new photo shows the panel from its top`);
    const first = await page.locator('.tip span').innerText();
    await page.locator('.tip button').first().click();
    check((await page.locator('.tip span').innerText()) !== first, `tips ${device}: the next tip follows a dismissed one`);
    await page.locator('[data-mode=study]').click();
    await page.locator('[data-section=values]').click();
    check(/Tonlar koyudan açığa/.test(await page.locator('.tip span').innerText()), `tips ${device}: the tone map is explained where it is used`);
    await page.locator('[data-mode=print]').click();
    check(/%100/.test(await page.locator('.print-panel .tip span').innerText()), `tips ${device}: A4 printing is explained where it is used`);
    await page.locator('.tip button.link').click();
    check(await page.locator('.tip').count() === 0, `tips ${device}: tips can be turned off`);
    await page.reload();
    await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
    check(await page.locator('.langstep').count() === 0 && await page.evaluate(() => localStorage.getItem('vishar.lang')) === 'tr'
      && await page.evaluate(() => JSON.parse(localStorage.getItem('vishar.tips')).off) === true, `first run ${device}: the choice survives a restart`);
    await page.getByRole('button', { name: 'Nasıl kullanılır' }).click();
    check(await page.locator('dialog.help .about img[alt=Vishar]').count() === 1, `brand ${device}: help ends with the about block`);
    check(!errors.length, `first run ${device}: no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
  // Tap and hold on the photo must not select text (iPhone report). Chromium touch only: WebKit
  // draws the selection handles, so the real check is on the phone.
  {
    const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, locale: 'ru-RU', hasTouch: true, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const hold = async (x, y) => { await touch('touchStart', x, y); await page.waitForTimeout(800); await touch('touchEnd'); await page.waitForTimeout(300); };
    await page.goto(`http://localhost:${PORT}/?draft=0`);
    await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
    await page.evaluate(() => window.__engineDev.open('fixtures/portrait_1k.png'));
    await page.waitForTimeout(800);
    const style = (sel) => page.evaluate((q) => getComputedStyle(document.querySelector(q)).userSelect, sel);
    const locked = [];
    for (const sel of ['.stage', '.stage canvas', '.top', '.grab', '.modes']) if ((await style(sel)) !== 'none') locked.push(sel);
    check(!locked.length, `touch: the photo and its controls are not selectable ${locked.join(' ')}`);
    // touchstart is cancelled on the photo only, never on a button.
    await page.evaluate(() => { window.__starts = []; window.addEventListener('touchstart', (e) => window.__starts.push(e.defaultPrevented), { passive: true }); });
    const c = await page.locator('.stage canvas').first().boundingBox();
    await hold(c.x + c.width / 2, c.y + c.height * 0.45);
    const picked = await page.evaluate(() => !!window.__engineDev.report().viewer.picked);
    const sel = await page.evaluate(() => String(window.getSelection()));
    check(picked && sel === '', `touch: tap and hold picks a colour and selects nothing`);
    await page.locator('[data-mode=study]').tap();
    await page.waitForTimeout(800);
    const tags = page.locator('.hud button[aria-pressed]').last();
    const was = await tags.getAttribute('aria-pressed');
    await tags.tap();
    check((await tags.getAttribute('aria-pressed')) !== was, 'touch: buttons over the photo still work');
    const h = await page.locator('.hud button').first().boundingBox();
    await hold(h.x + h.width / 2, h.y + h.height / 2);
    await hold(c.x + c.width / 2, c.y + c.height / 3);
    const starts = await page.evaluate(() => window.__starts);
    check(starts.at(-1) === true && starts.includes(false), 'touch: the photo cancels the long press, buttons do not');
    check((await page.evaluate(() => String(window.getSelection()))) === '', 'touch: still no selection after holding the buttons and the photo');
    await page.locator('[data-mode=print]').tap();
    await page.locator('.print-panel input[type=number]').first().waitFor({ timeout: 30000 });
    check((await style('.print-panel input[type=number]')) !== 'none' && (await style('.print-panel')) !== 'none', 'touch: fields and panel text stay selectable');
    check(!errors.length, `touch: no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
