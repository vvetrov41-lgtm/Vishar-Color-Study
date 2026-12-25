// The App Store build (`vite build --mode ios`) must not expose window.__engineDev, even with
// ?debug=1; the web build keeps it for the other check scripts.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';

const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const out = mkdtempSync(join(tmpdir(), 'vishar-ios-'));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed++; };
const bundle = (dir) => readdirSync(join(dir, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(dir, 'assets', f), 'utf8')).join('');

let server, browser;
try {
  for (const mode of ['ios', 'production']) execFileSync('npx', ['vite', 'build', '--mode', mode, '--outDir', join(out, mode), '--emptyOutDir'], { stdio: 'ignore' });
  check(!bundle(join(out, 'ios')).includes('__engineDev'), 'iOS bundle does not mention __engineDev');
  check(bundle(join(out, 'production')).includes('__engineDev'), 'web bundle keeps __engineDev');

  server = createServer((q, r) => {
    const path = decodeURIComponent(q.url.split('?')[0]);
    try {
      const body = readFileSync(join(out, 'ios', path === '/' ? 'index.html' : path));
      r.writeHead(200, { 'content-type': MIME[extname(path) || '.html'] ?? 'application/octet-stream' });
      r.end(body);
    } catch { r.writeHead(404); r.end(); }
  });
  await new Promise((done) => server.listen(0, done));
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const page = await browser.newPage();
  await page.goto(`http://localhost:${server.address().port}/?lang=en&intro=0&debug=1`);
  // An opened example means the engine is up, which is when the web build installs the hooks.
  await page.getByRole('button', { name: 'Flash', exact: true }).click({ timeout: 60000 });
  await page.locator('[data-mode=study]:enabled').waitFor({ timeout: 60000 });
  check(await page.evaluate(() => !('__engineDev' in window)), 'running iOS build has no window.__engineDev');
} finally {
  await browser?.close();
  server?.close();
  rmSync(out, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
