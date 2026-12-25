// The editor and a print export never work on the photo at once, and the editor keeps the focus
// while it is open and hands it back to its tab.
//   npm run build && node scripts/editor-lock-check.mjs
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const PORT = 4187;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
let failed = false;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed = true; };

try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('vishar.lang', 'en'); } catch {}
    // Lets the test hold a print export half way, after it has taken the picture from the engine.
    const make = window.createImageBitmap.bind(window);
    window.createImageBitmap = async (...a) => { if (window.__hold) { window.__held = true; await window.__hold; } return make(...a); };
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForFunction(() => window.__engineDev, null, { timeout: 30000 });
  await page.getByRole('button', { name: 'Flash', exact: true }).click();
  const settle = async () => {
    await page.waitForFunction(() => !document.querySelector('.stage .hint[role=status]') && !document.querySelector('.progress'), null, { timeout: 60000 });
    await page.waitForTimeout(900);
  };
  await settle();
  const tab = (m) => page.locator(`[data-mode=${m}]`);
  const pdf = page.locator('.print-panel button.primary');
  const editor = page.locator('.editor');

  await tab('print').click();
  await page.locator('.print-stage svg').waitFor();
  await page.evaluate(() => { window.__hold = new Promise((r) => (window.__release = r)); });
  await pdf.click();
  await page.waitForFunction(() => window.__held, null, { timeout: 60000 });
  await tab('edit').click({ force: true });
  check(await tab('edit').isDisabled() && await editor.count() === 0 && await pdf.isDisabled(), 'while the PDF is made the Editor tab is off and no editor opens');
  // Leaving «Print» cancels the export, but it still holds the photo until it has stopped.
  await tab('photo').click();
  await page.waitForTimeout(300);
  check(await tab('edit').isDisabled(), 'left «Print» mid-export: the Editor stays off until it has stopped');
  await tab('print').click();
  check(await pdf.isDisabled(), 'back on «Print»: no second export on top of the first');
  await page.evaluate(() => { window.__release(); window.__hold = null; });
  await page.locator('[data-mode=edit]:enabled').waitFor({ timeout: 30000 });
  const [file] = await Promise.all([page.waitForEvent('download'), pdf.click()]);
  await page.locator('.print-panel .busy').waitFor({ state: 'detached' });
  check(file.suggestedFilename().endsWith('.pdf') && await tab('edit').isEnabled(), 'afterwards the PDF saves and the Editor is back');

  const focus = () => page.evaluate(() => ({ inside: !!document.activeElement?.closest('.editor'), tab: document.activeElement?.dataset?.mode ?? '' }));
  const open = async () => { await tab('edit').focus(); await page.keyboard.press('Enter'); await editor.locator('.handle').first().waitFor(); };
  await open();
  check((await focus()).inside, 'opening moves the focus into the editor');
  let out = 0;
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press(i < 30 ? 'Tab' : 'Shift+Tab');
    // Past either end the focus leaves the page (the browser's own bar), never the app behind.
    if (await page.evaluate(() => { const a = document.activeElement; return !!a && a !== document.body && !a.closest('.editor'); })) out++;
  }
  check(out === 0, `40 presses of Tab never reach the app behind the editor (${out})`);
  await editor.focus();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  check(await editor.count() === 0 && (await focus()).tab === 'edit', '«Escape» closes it and the focus is back on the Editor tab');
  await open();
  await editor.locator('.row button').nth(1).click();
  await editor.locator('.bar button.primary').click();
  await editor.waitFor({ state: 'detached' });
  await settle();
  check((await focus()).tab === 'edit' && await page.locator('[inert]').count() === 0, 'after «Done» the focus is back on the tab and nothing is left blocked');
  check(!errors.length, `no page errors ${errors.join('; ')}`);
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
