// Print on A4 and US Legal, both orientations, through the real buttons: the downloaded PNG has
// the paper's 300 dpi pixels and the PDF pages its size in points. A4 is the default.
//   npm run build && node scripts/paper-check.mjs [folder for the exported files]
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const PORT = 4187;
const keep = process.argv[2];
if (keep) mkdirSync(keep, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
let failed = false;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed = true; };

try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${PORT}/?lang=en&intro=0`);
  await page.getByRole('button', { name: 'Flash', exact: true }).click({ timeout: 60000 });
  await page.locator('[data-mode=study]:enabled').waitFor({ timeout: 60000 });
  await page.locator('[data-mode=print]').click();
  await page.locator('.print-stage > svg').waitFor({ timeout: 30000 });
  const paper = (name) => page.getByRole('button', { name: new RegExp(`^Paper size: ${name},`) });
  check(await paper('A4').getAttribute('aria-pressed') === 'true', 'A4 is selected by default');

  const save = async (button) => {
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), button.click()]);
    const file = await download.path();
    if (keep) copyFileSync(file, `${keep}/${download.suggestedFilename()}`);
    await page.getByTestId('message').waitFor({ timeout: 60000 });
    return { name: download.suggestedFilename(), bytes: readFileSync(file) };
  };
  const cases = [
    ['A4', 'Portrait', 2480, 3508, '595.276 841.890'],
    ['A4', 'Landscape', 3508, 2480, '841.890 595.276'],
    ['US Legal', 'Portrait', 2550, 4200, '612.000 1008.000'],
    ['US Legal', 'Landscape', 4200, 2550, '1008.000 612.000'],
  ];
  for (const [name, orient, w, h, box] of cases) {
    await paper(name).click();
    await page.getByRole('button', { name: orient, exact: true }).click();
    await page.waitForTimeout(500);
    const tag = await page.locator('.print-stage .sheet.on text').textContent();
    const png = await save(page.getByRole('button', { name: 'PNG of sheet A1' }));
    const size = [png.bytes.readUInt32BE(16), png.bytes.readUInt32BE(20)];
    const phys = png.bytes.indexOf('pHYs');
    check(size[0] === w && size[1] === h && png.bytes.readUInt32BE(phys + 4) === 11811, `${name} ${orient}: PNG ${size.join('×')} at 300 dpi (${png.name}, frame «${tag}»)`);
    const pdf = await save(page.getByRole('button', { name: /^Save PDF 1:1/ }));
    const boxes = [...pdf.bytes.toString('latin1').matchAll(/\/MediaBox \[0 0 ([\d.]+ [\d.]+)\]/g)].map((m) => m[1]);
    // Page 1 is the sheet map (portrait), then one page per sheet.
    const map = box.split(' ').sort((a, b) => a - b).join(' ');
    check(boxes.length > 1 && boxes.includes(map) && boxes.filter((b) => b === box).length >= boxes.length - 1, `${name} ${orient}: PDF pages ${[...new Set(boxes)].join(' | ')} pt (${pdf.name})`);
  }
  check(errors.length === 0, `no page errors ${errors.join('; ')}`);
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
