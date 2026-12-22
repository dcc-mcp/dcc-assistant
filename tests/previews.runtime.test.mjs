import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from '@playwright/test';

// Real Chromium DOM checks for Gallery/ImageReference modal lifecycle and PreviewGuard mounting.
// Uses only the compiled test build and an isolated loopback server with stub image responses.
const vendor = {
  '/vendor/react.js': ['react', ['createContext','lazy','Suspense','useContext','useEffect','useLayoutEffect','useRef','useState','createElement','act']],
  '/vendor/jsx-runtime.js': ['jsx', ['jsx','jsxs','Fragment']],
  '/vendor/react-dom.js': ['dom', ['createPortal']],
  '/vendor/react-dom-client.js': ['client', ['createRoot']],
};
const shared = 'globalThis.__sharedInternals = globalThis.__sharedInternals || {H:null,A:null,T:null,S:null,actQueue:null,asyncTransitions:0,isBatchingLegacy:false,didScheduleLegacyUpdate:false,didUsePromise:false,thrownErrors:[],getCurrentStack:null,recentlyCreatedOwnerStacks:0}; globalThis.__reactSharedInternals = globalThis.__sharedInternals; globalThis.IS_REACT_ACT_ENVIRONMENT = true;';
function wrap(name, src, deps = {}) {
  const entries = Object.entries(deps).map(([k, v]) => JSON.stringify(k) + ':' + v).join(',');
  return `var __mod_${name} = {exports:{}}; { const module = __mod_${name}, exports = module.exports, process = {env:{NODE_ENV:"development"}}, __require = (id) => ({${entries}})[id] || {}; var require = __require;\n${src}\n }`;
}
const sources = {
  scheduler: await readFile(new URL('../node_modules/scheduler/cjs/scheduler.development.js', import.meta.url), 'utf8'),
  react: (await readFile(new URL('../node_modules/react/cjs/react.development.js', import.meta.url), 'utf8'))
    .replace('ReactSharedInternals = {', 'ReactSharedInternals = globalThis.__reactSharedInternals || {'),
  jsx: await readFile(new URL('../node_modules/react/cjs/react-jsx-runtime.development.js', import.meta.url), 'utf8'),
  dom: (await readFile(new URL('../node_modules/react-dom/cjs/react-dom.development.js', import.meta.url), 'utf8'))
    .replace('React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;', 'globalThis.__reactSharedInternals;'),
  client: (await readFile(new URL('../node_modules/react-dom/cjs/react-dom-client.development.js', import.meta.url), 'utf8'))
    .replace('React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE', 'globalThis.__reactSharedInternals'),
};
const prelude = [
  shared,
  wrap('scheduler', sources.scheduler),
  wrap('react', sources.react),
  wrap('dom', sources.dom, {react: '__mod_react.exports', scheduler: '__mod_scheduler.exports'}),
  wrap('client', sources.client, {react: '__mod_react.exports', scheduler: '__mod_scheduler.exports', 'react-dom': '__mod_dom.exports'}),
  wrap('jsx', sources.jsx, {react: '__mod_react.exports'}),
].join('\n');
const html = '<!doctype html><html><body><div id="root"></div><script type="importmap">' +
  JSON.stringify({imports:{'react':'/vendor/react.js','react/jsx-runtime':'/vendor/jsx-runtime.js','react-dom':'/vendor/react-dom.js','react-dom/client':'/vendor/react-dom-client.js','lucide-react':'/vendor/lucide.js'}}) +
  '</script><script type="module" src="/harness.js"></script></body></html>';
const harness = await readFile(new URL('./fixtures/preview-guard-harness.mjs', import.meta.url), 'utf8');
const server = createServer(async (req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  let body, type = 'text/javascript';
  if (p === '/') { body = html; type = 'text/html'; }
  else if (Object.hasOwn(vendor, p)) {
    const [name, names] = vendor[p];
    body = prelude + '\n' + names.map(n => `export const ${n} = __mod_${name}.exports.${n};`).join('\n') + `\nexport default __mod_${name}.exports;`;
  }
  else if (p === '/vendor/lucide.js') body = 'export const Image = () => null;';
  else if (p === '/harness.js') body = harness;
  else if (p.startsWith('/signed/')) { body = 'stub'; type = 'image/png'; }
  else {
    try { body = await readFile(new URL('..' + p, import.meta.url), 'utf8'); }
    catch { res.writeHead(404); res.end(); return; }
  }
  res.writeHead(200, {'content-type': type + '; charset=utf-8'}); res.end(body);
});

test('Gallery and ImageReference mount and release PreviewGuard across live snapshot updates', { timeout: 30000 }, async () => {
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.__harnessDone === true, null, { timeout: 15000 });
    const results = await page.evaluate(() => window.__harnessResult);
    assert.deepEqual(errors, []);
    const failures = results.filter(r => !r.ok);
    assert.deepEqual(failures, [], 'DOM checks failed: ' + failures.map(f => f.name + ': ' + f.error).join('; '));
    assert.ok(results.length >= 13);
  } finally {
    await browser?.close();
    await new Promise(ok => server.close(ok));
  }
});
