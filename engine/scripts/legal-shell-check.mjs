// Focused regression: standalone legal pages cannot poison the offline app shell.
// No provider calls, browser credentials or user projects.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const root = 'https://example.test/';
const shell = new Map([[root, new Response('editor build 1')]]);
const listeners = {};
let offline = false;
const fetch = async (req) => {
  if (offline) throw new Error('offline');
  return new Response(new URL(req.url).pathname.startsWith('/privacy') ? 'privacy' :
    new URL(req.url).pathname.startsWith('/support') ? 'support' : 'editor build 2');
};
const source = readFileSync(new URL('../dev/sw.js', import.meta.url), 'utf8')
  .replace('__ENGINE_VERSION__', 'fixture').replace('self.__PRECACHE__', '[]');
runInNewContext(source, {
  URL, Request, Response, fetch,
  location: { origin: new URL(root).origin },
  self: { registration: { scope: root }, addEventListener: (name, fn) => { listeners[name] = fn; } },
  caches: { open: async () => ({
    match: async (request) => shell.get(request.url)?.clone(),
    put: async (url, res) => { shell.set(url, res.clone()); },
  }) },
});

function navigate(path) {
  const req = { url: new URL(path, root).href, method: 'GET', mode: 'navigate' };
  let response;
  listeners.fetch({ request: req, respondWith: (promise) => { response = promise; } });
  return response;
}
for (const path of ['/privacy', '/privacy/', '/privacy/index.html', '/support', '/support/', '/support/index.html', '/unknown']) {
  assert.equal(navigate(path), undefined, path + ' must use normal network navigation');
}
assert.equal(await shell.get(root).clone().text(), 'editor build 1');
assert.equal(await (await navigate('/?lang=en')).text(), 'editor build 2');
assert.equal(await (await navigate('/index.html')).text(), 'editor build 2');
offline = true;
assert.equal(await (await navigate('/?lang=ru')).text(), 'editor build 2');
assert.equal(navigate('/privacy/'), undefined, 'offline legal page must not return editor shell');
assert.equal(navigate('/support/'), undefined, 'offline support page must not return editor shell');
console.log('PASS standalone navigations never write/read the app shell; root and explicit index still work offline');
