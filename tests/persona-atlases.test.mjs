import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'vite';
import { checkHeader, checkPixels, files, inventory, localMotion, posterPixels, posters, sha } from '../scripts/persona-atlases.mjs';

// Header bytes only. These test inputs cannot be decoded and never enter the source or release tree.
function header(id = 0) {
  const bytes = Buffer.alloc(30);
  bytes.write('RIFF');
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WEBPVP8X', 8);
  bytes.writeUInt32LE(10, 16);
  bytes[20] = 0x10;
  bytes[21] = id;
  bytes.writeUIntLE(1535, 24, 3);
  bytes.writeUIntLE(1279, 27, 3);
  return bytes;
}

test('the release source includes every pinned atlas', async () => {
  const pins = await localMotion();
  assert.equal(files.length, 30);
  assert.ok(pins);
  assert.deepEqual(Object.keys(pins.sha256).sort(), [...files].sort());
  assert.equal(new Set(Object.values(pins.sha256)).size, 30);
  assert.equal(Object.keys(pins.posters).length, 30);
});

test('check both WebP headers, reject animation, missing alpha, bad dimensions and truncation', () => {
  checkHeader(header(), 'extended');
  const lossless = header();
  lossless.write('VP8L', 12);
  lossless[20] = 0x2f;
  lossless.writeUInt32LE((1 << 28) | (1279 << 14) | 1535, 21);
  checkHeader(lossless, 'lossless');
  for (const [index, value] of [[20, 0x12], [20, 0], [24, 0], [27, 0], [4, 0]]) {
    const invalid = header();
    invalid[index] = value;
    assert.throws(() => checkHeader(invalid, 'invalid'));
  }
});

test('outcome posters hold the entire last cell, other states use the first cell', () => {
  const rgba = Buffer.alloc(1536 * 1280 * 4);
  for (let y = 0; y < 128; y++) {
    const first = y * 1536 * 4;
    const last = ((1152 + y) * 1536 + 1408) * 4;
    rgba.fill(y, first, first + 512);
    rgba.fill(255 - y, last, last + 512);
  }
  for (const file of files) {
    const outcome = /\/(success|failed)\.webp$/.test(file);
    const pixels = posterPixels(rgba, file);
    assert.equal(pixels.length, 128 * 128 * 4);
    for (let y = 0; y < 128; y++) {
      assert.ok(pixels.subarray(y * 512, y * 512 + 512).every(byte => byte === (outcome ? 255 - y : y)), file);
    }
  }
});

test('inspect transparency and visible pixels through the last cell and detect a repeated still', () => {
  const rgba = Buffer.alloc(1536 * 1280 * 4);
  const alpha = i => (i % 12 + Math.floor(i / 12) * 1536) * 512 + 1536 * 4 + 7;
  for (let i = 0; i < 120; i++) rgba[alpha(i)] = 255;
  assert.throws(() => checkPixels(rgba, 'same'), /repeats/);
  for (let i = 0; i < 120; i++) rgba[alpha(i)] = i + 1;
  checkPixels(rgba, 'moving');
  for (const index of [3, 511, 1536 * 4 * 127 + 7, 1536 * 4 + 511]) {
    rgba[index] = 1;
    assert.throws(() => checkPixels(rgba, 'bleed'), /edge/);
    rgba[index] = 0;
  }
  rgba[alpha(119)] = 0;
  assert.throws(() => checkPixels(rgba, 'empty'), /cell 119/);
  assert.throws(() => checkPixels(rgba.fill(255), 'opaque'), /cell 0/);
});

test('offline fixture exercises local pins, Vite URL resolution and the single active Assistant slot', async t => {
  const parent = resolve('.test-build');
  const dir = await mkdtemp(join(parent, 'atlas-'));
  t.after(async () => {
    assert.ok(resolve(dir).startsWith(parent + sep + 'atlas-'));
    await rm(dir, {recursive: true});
  });
  const art = join(dir, 'motion');
  assert.equal(await localMotion(art), undefined);
  for (const [i, file] of files.entries()) {
    await mkdir(dirname(join(art, file)), {recursive: true});
    await writeFile(join(art, file), header(i));
  }
  await assert.rejects(localMotion(art), /inventory/);
  const pins = await inventory(art, '0.2.0-rc.1');
  pins.posters = {};
  for (const file of posters) {
    const bytes = Buffer.from(file);
    await writeFile(join(art, file), bytes);
    pins.posters[file] = sha(bytes);
  }
  await writeFile(join(art, 'manifest.json'), JSON.stringify(pins));
  assert.deepEqual(await localMotion(art), pins);

  const resolver = join(dir, 'motion.ts');
  await copyFile('src/brand/motion.ts', resolver);
  const outDir = join(dir, 'ssr');
  await build({
    configFile: false, logLevel: 'error', base: '/assistant/', publicDir: false,
    resolve: {alias: {'./brand/motion.js': resolver.replaceAll('\\', '/')}},
    build: {ssr: true, outDir, rollupOptions: {input: {Assistant: 'src/Assistant.tsx', motion: resolver}}},
  });
  const {motionFor} = await import(pathToFileURL(join(outDir, 'motion.js')));
  const urls = files.map(file => motionFor(...file.slice(0, -5).split('/')));
  assert.equal(new Set(urls).size, 30);
  for (const url of urls) assert.match(url, /^\/assistant\/assets\/[\w.-]+\.webp$/);
  const {Assistant} = await import(pathToFileURL(join(outDir, 'Assistant.js')));
  const render = patch => {
    const view = {connected: true, instanceId: 'host', agent: {id: 'voxy.x'},
      sessions: [{id: 'chat', agent_id: 'voxy.x'}], sessionId: 'chat', messages: [], ...patch};
    const client = {instanceId: 'host', getSnapshot: () => view, subscribe: () => () => {}};
    return renderToStaticMarkup(h(Assistant, {client}));
  };
  for (const patch of [{}, {outcome: 'success'}, {pending: {key: 'run', input: '', text: '',
    publicDetails: [{kind: 'tool', protocol: 'mcp', name: 'inspect', status: 'running'}]}}]) {
    const html = render(patch);
    assert.equal(html.match(/<canvas/g)?.length, 1);
    assert.match(html, /class="cm-conversation-identity"[^]*?<canvas[^]*?<\/header>/);
    assert.doesNotMatch(html.replace(/<header[^]*?<\/header>/g, ''), /<canvas|data-state="mcp"/);
    assert.ok(urls.every(url => !html.includes(url)));
  }
  assert.doesNotMatch(render({sessionId: 'other'}), /<canvas/);
  assert.doesNotMatch(render({connected: false}), /<canvas/);
  await writeFile(join(art, files[0]), header(99));
  await assert.rejects(localMotion(art), /digest drift/);
});
