import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { unzipSync, strToU8 } from 'fflate';
import { coverModes, inspectBaseline } from './mode-coverage.mjs';

// Always test the built ZIP over loopback at a non-root prefix, never a dev build,
// operator browser profile, native host, live model, or arbitrary browser target.
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const name = `dcc-assistant-web-${version}.zip`, archive = resolve('artifacts', name);
const bytes = await readFile(archive), digest = createHash('sha256').update(bytes).digest('hex');
assert.equal((await readFile(archive + '.sha256', 'utf8')).trim(), `${digest}  ${name}`);
const output = unzipSync(bytes), prefix = '/dock/shared/', paths = [];
assert.ok(!Object.keys(output).some(p => /fixture|\.test\.|mode-coverage/u.test(p)));
// Optional evidence from the pinned pre-change ZIP. CI needs only the current artifact.
const baselinePath = process.env.ASSISTANT_TEST_BASELINE_ZIP;
let baseline, baselineDigest;
if (baselinePath) {
  const prior = await readFile(baselinePath);
  baselineDigest = createHash('sha256').update(prior).digest('hex');
  assert.equal(baselineDigest, '98b6794677e1442b1f14270bee9381bea2dfbb1079ffea70f81bec2285f896fc', 'Unexpected pre-change ZIP');
  baseline = unzipSync(prior);
}
const index = Buffer.from(output['index.html']).toString();
const fixtureHtml = index.replace(/<script type="module"[^>]*><\/script>/u, '<script type="module" src="./fixture.js"></script>');
assert.notEqual(fixtureHtml, index);
const fixture = await readFile(new URL('../tests/fixture-host.mjs', import.meta.url));
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  paths.push({ method: req.method, path });
  const relative = path.startsWith(prefix) ? path.slice(prefix.length) : undefined;
  const historical = baseline && relative?.startsWith('baseline/') ? relative.slice('baseline/'.length) : undefined;
  const body = historical && Object.hasOwn(baseline, historical) ? baseline[historical]
    : relative === 'fixture.html' ? strToU8(fixtureHtml) : relative === 'fixture.js' ? fixture
    : Object.hasOwn(output, relative) ? output[relative] : null;
  if (req.method !== 'GET' || !body) { res.writeHead(404); res.end(); return; }
  const mime = relative.endsWith('.html') ? 'text/html' : relative.endsWith('.js') ? 'text/javascript' : relative.endsWith('.css') ? 'text/css'
    : relative.endsWith('.svg') ? 'image/svg+xml' : relative.endsWith('.webp') ? 'image/webp'
    : relative.endsWith('.png') ? 'image/png' : 'application/octet-stream';
  res.writeHead(200, { 'content-type': mime + '; charset=utf-8' }); res.end(Buffer.from(body));
});
const dir = resolve('artifacts', 'cdp-smoke', new Date().toISOString().replace(/[:.]/gu, '-'));
await mkdir(dir, { recursive: true });
const report = { status: 'running', archive, sha256: digest, dir,
  scope: 'Isolated headless Chromium; exact ZIP and test-only fixture. No native integration, real clipboard, credentials or live requests.',
  states: [], actions: [], keyboard: [], errors: [], blocked: [], gaps: [], requests: paths };
const save = (filename, value) => writeFile(resolve(dir, filename), JSON.stringify(value, null, 2) + '\n');
let browser;
try {
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: process.env.ASSISTANT_TEST_BROWSER || undefined });
  const context = await browser.newContext({ viewport: { width: 1100, height: 720 }, serviceWorkers: 'block' });
  await context.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin !== origin || !u.pathname.startsWith(prefix) || route.request().method() !== 'GET') {
      report.blocked.push(route.request().url()); return route.abort();
    }
    return route.continue();
  });
  await context.routeWebSocket('**/*', socket => { report.blocked.push(socket.url()); socket.close(); });
  const page = await context.newPage(), cdp = await context.newCDPSession(page);
  report.browser = await cdp.send('Browser.getVersion');
  page.on('pageerror', err => report.errors.push(String(err)));
  page.setDefaultTimeout(5000);
  if (baseline) {
    report.baseline = { sha256: baselineDigest, archive: resolve(baselinePath) };
    await inspectBaseline({ page, cdp, base: origin + prefix, report, save });
  }
  await coverModes({ page, cdp, base: origin + prefix, report, save });
  assert.deepEqual(report.errors, []); assert.deepEqual(report.blocked, []);
  assert.ok(paths.every(p => p.method === 'GET' && (p.path.startsWith(prefix) || p.path === '/favicon.ico')));
  report.status = 'pass';
} catch (err) {
  report.status = 'fail'; report.failure = String(err?.stack ?? err); throw err;
} finally {
  await browser?.close(); if (server.listening) await new Promise(ok => server.close(ok));
  await save('report.json', report);
  console.log(`Archive CDP smoke ${report.status}: ${dir} (${report.states.length} states, ${report.actions.length} actions).`);
}
