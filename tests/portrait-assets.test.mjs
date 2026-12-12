import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const text = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('every Studio portrait and work pet is pinned, transparent and local', async () => {
  const pins = new Map((await text('src/brand/personas.sha256')).trim().split(/\r?\n/).map(line => {
    const [hash, path] = line.split('  ');
    return [path, hash];
  }));
  assert.equal(pins.size, 30);
  const seen = new Set();
  for (const profile of ['classic', 'fold', 'chick']) {
    for (const pose of ['idle', 'blink', 'thinking', 'searching', 'executing', 'waiting', 'success', 'failed', 'speaking', 'work']) {
      const path = pose === 'work' ? `pets/${profile}/work.svg` :
        `portraits/${profile}${pose === 'idle' ? '' : '-' + pose}.webp`;
      const bytes = await readFile(new URL('../src/brand/' + path, import.meta.url));
      const hash = createHash('sha256').update(bytes).digest('hex');
      assert.equal(hash, pins.get(path), path);
      assert.ok(!seen.has(hash), 'Duplicate pose: ' + path);
      seen.add(hash);
      if (pose === 'work') {
        assert.match(bytes.toString(), /viewBox="0 0 128 128"/);
        assert.doesNotMatch(bytes.toString(), /<(?:script|image|foreignObject)\b|href=|\bon\w+=|url\(/i);
      } else {
        assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8X');
        assert.equal(bytes.readUIntLE(24, 3) + 1, 256);
        assert.equal(bytes.readUIntLE(27, 3) + 1, 256);
        assert.ok(bytes[20] & 16, 'Expected WebP alpha channel in ' + path);
      }
    }
  }
});

test('DCC Buddy marks match the pinned Studio sources for each theme, print and favicon', async () => {
  const css = await text('src/brand.css');
  const html = await text('index.html');
  const lines = (await text('src/brand/dcc-buddy.sha256')).trim().split(/\r?\n/);
  assert.equal(lines.length, 7);
  for (const line of lines) {
    const [digest, file] = line.split('  ');
    const bytes = await readFile(new URL('../src/brand/' + file, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, file);
    assert.ok(css.includes('/' + file) || html.includes('/' + file), file);
    if (file.endsWith('.svg')) assert.match(bytes.toString(), /<title>DCC Buddy<\/title>/);
  }
  assert.match(css, /\.dcc-buddy-lockup \{\s*width: 192px/);
  assert.match(css, /@container \(max-width: 640px\)\s*\{\s*\.dcc-buddy-lockup \{ display: none/);
});

test('DCC Buddy captions retain the established package and storage identifiers', async () => {
  const html = await text('index.html');
  assert.match(html, /<title>DCC Buddy<\/title>/);
  assert.match(await text('README.md'), /^# DCC Buddy\r?\n/);
  const root = JSON.parse(await text('package.json'));
  const workbench = JSON.parse(await text('personal-workbench/package.json'));
  assert.equal(root.name, '@dcc-mcp/dcc-assistant');
  assert.equal(workbench.name, '@dcc-mcp/personal-workbench');
  for (const {description} of [root, workbench]) assert.match(description, /^DCC Buddy /);
  assert.match(await text('src/presentation.ts'), /dcc-assistant:conversation-mode:v1/);
});
