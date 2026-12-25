// The «Editor» tab: six tabs fit on compact phones, portrait and wide, with safe-area insets, in all
// ten languages; the tab opens the one editor over the current section, and «Cancel» and «Done»
// come back to it with the photo, work chain and view kept, also after a reload.
//   npm run build && node scripts/editor-tab-check.mjs [OUT]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const OUT = process.argv[2] || 'ui-shots/editor-tab';
const PORT = 4186;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
let failed = false;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed = true; };

const LABELS = { ru: 'Редактор', en: 'Editor', es: 'Editor', tr: 'Düzenle', de: 'Editor', pt: 'Editor', ko: '편집', ja: '編集', fr: 'Éditeur', it: 'Editor' };
const SAMPLE = { ru: 'Флэш', en: 'Flash', es: 'Flash', tr: 'Flash', de: 'Flash', pt: 'Flash', ko: '플래시', ja: 'フラッシュ', fr: 'Flash', it: 'Flash' };
const SCREENS = [
  ['se', 320, 568, {}],
  ['phone', 390, 844, { top: 47, bottom: 34 }],
  ['wide', 844, 390, { left: 47, right: 47, bottom: 21 }],
  ['se-wide', 568, 320, {}],
];

try {
  mkdirSync(OUT, { recursive: true });
  for (const [lang, label] of Object.entries(LABELS)) {
    for (const [name, width, height, insets] of SCREENS) {
      const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', hasTouch: true });
      await ctx.addInitScript((l) => { try { localStorage.setItem('vishar.lang', l); } catch {} }, lang);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
      await page.goto(`http://localhost:${PORT}/`);
      await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
      const settle = async () => {
        await page.waitForFunction(() => !document.querySelector('.stage .hint[role=status]') && !document.querySelector('.progress'), null, { timeout: 60000 });
        await page.waitForTimeout(900);
      };
      const tab = (m) => page.locator(`[data-mode=${m}]`);
      check(await tab('edit').isDisabled(), `${lang} ${name}: no photo, the Editor tab is off`);
      await page.getByRole('button', { name: SAMPLE[lang], exact: true }).click();
      await settle();

      const nav = await page.evaluate(() => [...document.querySelectorAll('.modes button')].map((b) => {
        const box = b.getBoundingClientRect(), range = document.createRange();
        range.selectNodeContents(b.lastChild);
        const text = range.getBoundingClientRect();
        return {
          id: b.dataset.mode, label: b.textContent.trim(), h: box.height, l: box.left, r: box.right, b: box.bottom,
          fits: text.left >= box.left - 0.5 && text.right <= box.right + 0.5 && text.bottom <= box.bottom + 0.5,
          hit: b.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
        };
      }));
      const bad = nav.filter((b) => !(b.fits && b.hit && b.h >= 40 && b.l >= (insets.left ?? 0) - 0.5 && b.r <= width - (insets.right ?? 0) + 0.5 && b.b <= height - (insets.bottom ?? 0) + 0.5));
      check(nav.map((b) => b.id).join() === 'photo,edit,study,color,tattoo,print' && nav[1].label === label && !bad.length
        && nav.every((a, i) => !i || a.l >= nav[i - 1].r - 0.5 || width > height),
      `${lang} ${name}: six tabs, «${label}» second, nothing cut or overlapping${bad.length ? ' ' + JSON.stringify(bad) : ''}`);
      await page.screenshot({ path: `${OUT}/${lang}-${name}-nav.png` });

      // From «Study»: the editor lies over it, «Cancel» comes back with nothing changed.
      await tab('study').click();
      await settle();
      const size = () => page.evaluate(async () => { const w = (await window.__engineDev.set({})).open.work; return `${w.width}x${w.height}`; });
      const section = () => page.evaluate(() => ({ tab: document.querySelector('.modes [aria-current=page]')?.dataset.mode, view: document.querySelector('.strip button.active, .strip [aria-pressed=true]')?.textContent.trim() ?? '' }));
      const before = await section(), was = await size();
      const open = async () => { await tab('edit').click(); await page.locator('.editor .handle').first().waitFor(); await page.waitForTimeout(500); };
      const inside = () => page.evaluate(() => [...document.querySelectorAll('.editor .bar button')].every((b) => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }));
      await open();
      check(await inside() && await tab('edit').getAttribute('aria-current') === 'page', `${lang} ${name}: the tab opens the editor, «Cancel» and «Done» are reachable`);
      await page.screenshot({ path: `${OUT}/${lang}-${name}-editor.png` });
      // The colour sliders, with their values, fit the panel without sideways scrolling.
      await page.locator('.editor .tabs button').nth(1).click();
      const over = await page.evaluate(() => {
        const p = document.querySelector('.editor .panel'), r = p.getBoundingClientRect();
        return Math.max(p.scrollWidth - p.clientWidth, ...[...p.querySelectorAll('.slider .val, .slider input')].map((n) => n.getBoundingClientRect().right - r.right));
      });
      check(over <= 0.5, `${lang} ${name}: adjustment sliders fit the panel (overflow ${over})`);
      await page.screenshot({ path: `${OUT}/${lang}-${name}-adjust.png` });
      await page.locator('.editor .tabs button').nth(0).click();
      await page.locator('.editor .row button').nth(1).click(); // turn, then throw it away
      await page.locator('.editor .bar button').first().click();
      await settle();
      check(await page.locator('.editor').count() === 0 && JSON.stringify(await section()) === JSON.stringify(before) && await size() === was,
        `${lang} ${name}: «Cancel» returns to Study, photo untouched (${was})`);
      await open();
      await page.locator('.editor .row button').nth(1).click();
      await page.locator('.editor .bar button.primary').click();
      await page.locator('.editor').waitFor({ state: 'detached' });
      await settle();
      const turned = was.split('x').reverse().join('x');
      check(JSON.stringify(await section()) === JSON.stringify(before) && await size() === turned,
        `${lang} ${name}: «Done» applies (${turned}) and returns to Study`);
      // The edit is part of the saved work: still there after a reload.
      if (name === 'phone') {
        await page.waitForTimeout(1200);
        await page.reload();
        await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
        await page.locator('.modes [data-mode=edit]:enabled').waitFor({ timeout: 30000 });
        await settle();
        check(await size() === turned, `${lang} ${name}: after a reload the edit is still applied`);
        await open();
        await page.locator('.editor .row button').nth(0).click(); // turn back
        await page.locator('.editor .bar button.primary').click();
        await page.locator('.editor').waitFor({ state: 'detached' });
        await settle();
        check(await size() === was, `${lang} ${name}: the editor reopens with the saved settings and turns back (${was})`);
      }
      check(!errors.length, `${lang} ${name}: no page errors ${errors.join('; ')}`);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
