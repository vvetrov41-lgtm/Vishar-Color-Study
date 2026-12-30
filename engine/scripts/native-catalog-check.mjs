// Distribution gate for the catalog-free native mode, using actual paired Vite builds.
// A local Chromium fixture checks core UI and reopening an older catalogue-based project;
// this is not iPhone/Capacitor device acceptance or content-rights clearance.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { chromium } from 'playwright-core';

const out = mkdtempSync(join(tmpdir(), 'vishar-catalog-check-'));
const ios = join(out, 'ios'), web = join(out, 'web');
const bundle = (dir) => readdirSync(join(dir, 'assets')).filter((n) => n.endsWith('.js')).map((n) => readFileSync(join(dir, 'assets', n), 'utf8')).join('\n');
const inkIds = JSON.parse(readFileSync('src/core/inks.json', 'utf8')).inks.map((row) => row[0]);
const absent = ['art-paints.json', 'fixtures/stilllife_1k.png', 'fixtures/landscape_1k.png', 'fixtures/portrait_1k.png', 'samples', 'sw.js', '_headers'];
let server, browser;

try {
  for (const [mode, dir] of [['ios', ios], ['production', web]]) {
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', mode, '--outDir', dir, '--emptyOutDir'], { stdio: 'ignore' });
  }
  assert.deepEqual(absent.filter((n) => existsSync(join(ios, n))), [], 'native output must physically omit catalog and unused development/example files');
  const iosJs = bundle(ios);
  assert.ok(!iosJs.includes('__engineDev'));
  assert.equal(inkIds.filter((id) => iosJs.includes(id)).length, 0, 'no ink record id embedded in any native JS, including Worker');
  const webJs = bundle(web);
  assert.ok(webJs.includes('__engineDev'));
  assert.equal(inkIds.filter((id) => webJs.includes(id)).length, inkIds.length, 'all original ink records remain in web output');
  assert.deepEqual(readFileSync(join(web,'art-paints.json')), readFileSync('public/art-paints.json'));
  for (const n of ['stilllife','landscape','flash','portrait']) assert.deepEqual(readFileSync(join(web, 'fixtures', n+'_1k.png')), readFileSync(join('test/fixtures',n+'_1k.png')));
  assert.deepEqual(readFileSync(join(ios,'fixtures/flash_1k.png')), readFileSync('test/fixtures/flash_1k.png'));
  assert.deepEqual(readFileSync(join(ios,'start-sample.webp')), readFileSync('public/start-sample.webp'));
  assert.ok(existsSync(join(web,'sw.js')), 'web offline support remains');
  console.log('PASS paired native/web build inventory, exact catalogue and fixture content');

  const mime = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.json':'application/json', '.png':'image/png', '.webp':'image/webp', '.webmanifest':'application/manifest+json' };
  server = createServer((req,res) => {
    try {
      const path = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
      const root = path.startsWith('/web/') ? web : ios;
      const rel = root === web ? path.slice(4) : path;
      const file = resolve(root, '.'+(rel === '/' ? '/index.html' : rel));
      assert.ok(file.startsWith(root+sep));
      const body = readFileSync(file);
      res.writeHead(200, {'content-type':mime[extname(file)] ?? 'application/octet-stream'});
      res.end(body);
    } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || undefined, headless:true, args:['--enable-unsafe-swiftshader','--use-angle=swiftshader'] });
  const ctx = await browser.newContext({ viewport:{width:390,height:844}, serviceWorkers:'block', acceptDownloads:true });
  await ctx.route('**/*', (r) => (r.request().url().startsWith(origin+'/') || r.request().url().startsWith('blob:'+origin+'/')) ? r.continue() : r.abort());
  await ctx.addInitScript(() => {
    // Exercise the ordinary local PDF download path, not the OS share-sheet.
    Object.defineProperty(navigator, 'canShare', {value:() => false});
    localStorage.setItem('vishar.lang', 'en');
    localStorage.setItem('vishar.intro', '1');
    // Leftover preference from the earlier dev/beta builds must not fetch a removed catalog.
    localStorage.setItem('vishar.artSet', JSON.stringify({ type:'acrylic', brand:'old', tint:true }));
  });
  const page = await ctx.newPage(), errors = [], requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(origin+'/?lang=en&intro=0&debug=1');
  console.log('native loaded');
  await page.getByRole('button', {name:'Flash',exact:true}).waitFor({ timeout:60000 });
  assert.equal(await page.getByTestId('start-paints').count(), 0);
  console.log('native start verified');
  assert.equal(await page.getByRole('button',{name:'Portrait',exact:true}).count(), 0);
  // Construct an ordinary .vishar fixture with a catalogue-based legacy view, not a real project.
  const img = readFileSync('test/fixtures/flash_1k.png');
  const view = {view:'tattoo', tattoo:{tool:'pigments', pigments:{mode:'color',brand:'old',include:['old-id'],series:2}}};
  const header = Buffer.from(JSON.stringify({app:'vishar-engine',name:'Synthetic migration check',view,steps:[{label:'Flash',type:'image/png',size:img.length}]}));
  const len = Buffer.alloc(4); len.writeUInt32LE(header.length);
  await page.locator('#project-input').setInputFiles({name:'synthetic.vishar',mimeType:'application/octet-stream',buffer:Buffer.concat([Buffer.from('VSHR1\n'),len,header,img])});
  await page.locator('[data-mode=tattoo]:enabled').waitFor({timeout:60000});
  const toolrow = page.getByRole('group',{name:'Tattoo',exact:true});
  await toolrow.getByRole('button',{name:'Design',exact:true}).waitFor({timeout:60000});
  assert.equal(await toolrow.getByRole('button',{name:'Design',exact:true}).getAttribute('aria-pressed'),'true','old colour catalog view reopens as Design');
  assert.equal(await page.evaluate(() => '__engineDev' in window),false);
  console.log('native old project reopened as Design');
  await toolrow.getByRole('button',{name:'Pigments',exact:true}).click();
  await page.getByRole('button',{name:'Black & Grey',exact:true}).waitFor({timeout:30000});
  assert.equal(await page.locator('.panel .body').getByRole('button',{name:'Colour',exact:true}).count(),0,'no colour pigment catalogue mode');
  await page.locator('.panel .body .levels button').first().waitFor({timeout:30000});
  console.log('native manual grey tones verified');
  await page.locator('[data-mode=color]').click();
  await page.getByRole('button',{name:'Extract palette',exact:true}).click();
  await page.locator('.swatches button').first().waitFor({timeout:30000});
  assert.equal(await page.getByTestId('art-types').count(),0);
  await page.locator('.swatches button').first().click();
  assert.equal(await page.getByTestId('pick-art').count(),0);
  assert.equal(await page.getByTestId('pick-ink').count(),0);
  console.log('native palette verified');
  await page.locator('[data-mode=print]').click();
  await page.locator('.print-stage > svg').waitFor({timeout:30000});
  const downloadWait = page.waitForEvent('download',{timeout:90000});
  void downloadWait.catch(() => {});
  try {
    await page.getByRole('button',{name:/^Save PDF 1:1/}).click();
    await page.getByTestId('message').waitFor({timeout:90000});
    console.log('native print message:',await page.getByTestId('message').textContent());
  } catch(e) { await downloadWait.catch(() => {}); throw e; }
  const download = await downloadWait;
  assert.ok(readFileSync(await download.path()).subarray(0,5).equals(Buffer.from('%PDF-')));
  assert.ok(!requests.some((u) => u.includes('art-paints.json')));
  assert.deepEqual(errors,[]);
  console.log('PASS native project fallback, generic tones, palette, photo card and actual local PDF; no catalogue request or page error');
  await ctx.close();
  const webCtx = await browser.newContext({viewport:{width:390,height:844}, serviceWorkers:'block'});
  await webCtx.route('**/*', r => r.request().url().startsWith(origin+'/web/') ? r.continue() : r.abort());
  const webPage = await webCtx.newPage();
  await webPage.goto(origin+'/web/?lang=en&intro=0');
  await webPage.getByTestId('start-paints').waitFor({timeout:60000});
  await webPage.getByRole('button',{name:'Flash',exact:true}).click({timeout:60000});
  await webPage.locator('[data-mode=color]:enabled').click();
  const [catalogue] = await Promise.all([webPage.waitForResponse(r => r.url() === origin+'/web/art-paints.json',{timeout:30000}),webPage.locator('[data-testid=art-types] [data-type=acrylic]').click()]);
  assert.equal(catalogue.status(),200);
  await webPage.getByTestId('art-brands').getByRole('button').nth(1).waitFor({timeout:30000});
  console.log('PASS web catalogue UI and actual catalogue fetch retained');

} finally {
  await browser?.close();
  server?.close();
  rmSync(out,{recursive:true,force:true});
}
