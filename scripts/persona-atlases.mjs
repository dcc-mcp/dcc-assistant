import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const destination = fileURLToPath(new URL('../src/brand/motion/', import.meta.url));
export const source = 'studio/portraits/motion';
const profiles = ['classic', 'fold', 'chick'];
const states = ['idle', 'thinking', 'searching', 'executing', 'waiting', 'success', 'failed', 'speaking', 'mcp', 'cua'];
const oneShot = ['success', 'failed'];
export const files = profiles.flatMap(id => states.map(state => id + '/' + state + '.webp'));
export const posters = files.map(file => file.replace('.webp', '.png'));
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');

export function verifyStudio(manifest, version) {
  const {actors} = manifest;
  const expectedLayout = {
    product: 'DCC Buddy', parent: version, format: 'webp', cell: 128, columns: 12, rows: 10,
    frames: 120, fps: 60, durationMs: 2000, layout: 'row-major', oneShot,
    dispatch: ['mcp', 'cua'],
  };
  for (const [key, value] of Object.entries(expectedLayout)) {
    assert.deepEqual(manifest[key], value, 'Unexpected Studio motion field: ' + key);
  }
  assert.deepEqual(Object.keys(actors).sort(), [...profiles].sort());
  const expected = new Map();
  for (const profile of profiles) {
    assert.deepEqual(Object.keys(actors[profile]).sort(), [...states].sort());
    for (const state of states) {
      const file = profile + '/' + state + '.webp';
      expected.set(file, actors[profile][state]);
    }
  }
  return (bytes, file) => {
    const record = expected.get(file);
    assert.equal(record.bytes, bytes.length, file);
    assert.equal(record.sha256, sha(bytes), 'Studio SHA-256 mismatch: ' + file);
    assert.equal(record.unique, 120, 'Incomplete Studio motion: ' + file);
  };
}

// Accept transparent extended WebP and simple lossless WebP. Reject animated containers.
export function checkHeader(bytes, name) {
  assert.ok(bytes.length >= 25 && bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.readUInt32LE(4) === bytes.length - 8 && bytes.toString('ascii', 8, 12) === 'WEBP',
    'Invalid WebP: ' + name);
  const chunk = bytes.toString('ascii', 12, 16);
  if (chunk === 'VP8L') {
    assert.equal(bytes[20], 0x2f, name);
    const bits = bytes.readUInt32LE(21);
    assert.equal(bits >>> 28, 1, 'Expected lossless WebP alpha: ' + name);
    assert.equal((bits & 0x3fff) + 1, 1536, name);
    assert.equal(((bits >>> 14) & 0x3fff) + 1, 1280, name);
  } else {
    assert.equal(chunk, 'VP8X', name);
    assert.equal(bytes[20] & 0x12, 0x10, 'Expected still WebP with alpha: ' + name);
    assert.equal(bytes.readUIntLE(24, 3) + 1, 1536, name);
    assert.equal(bytes.readUIntLE(27, 3) + 1, 1280, name);
  }
}

export async function inventory(root, version, validate) {
  assert.match(version, /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/);
  const hashes = {};
  for (const file of files) {
    const bytes = await readFile(join(root, file));
    checkHeader(bytes, file);
    validate?.(bytes, file);
    hashes[file] = sha(bytes);
  }
  return {version, source, sha256: hashes};
}

// A checkout may have no motion art yet. A partial or unpinned distribution must fail.
export async function localMotion(root = destination) {
  let entries;
  try {
    entries = await readdir(root, {recursive: true});
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const names = entries.map(name => name.replaceAll('\\', '/')).sort();
  assert.deepEqual(names, [...profiles, ...files, ...posters, 'manifest.json'].sort(), 'Unexpected motion inventory');
  const pins = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  const actual = await inventory(root, pins.version);
  actual.posters = {};
  for (const file of posters) actual.posters[file] = sha(await readFile(join(root, file)));
  assert.deepEqual(pins, actual, 'Motion digest drift');
  return pins;
}

/** The still must convey a confirmed outcome even if the animation never starts. */
export function posterPixels(rgba, file) {
  const state = file.split('/')[1].replace(/\.webp$/, '');
  const cell = oneShot.includes(state) ? 119 : 0;
  const rowBytes = 128 * 4;
  const stride = 12 * rowBytes;
  const origin = Math.floor(cell / 12) * 128 * stride + (cell % 12) * rowBytes;
  const pixels = Buffer.alloc(128 * rowBytes);
  for (let y = 0; y < 128; y++) {
    const start = origin + y * stride;
    rgba.copy(pixels, y * rowBytes, start, start + rowBytes);
  }
  return pixels;
}

export function checkPixels(rgba, file) {
  assert.equal(rgba.length, 1536 * 1280 * 4, file);
  const cells = new Set();
  for (let index = 0; index < 120; index++) {
    const offset = ((index % 12) + Math.floor(index / 12) * 1536) * 128 * 4;
    const hash = createHash('sha256');
    let edge = 0;
    let visible = false;
    for (let y = 0; y < 128; y++) {
      const start = offset + y * 1536 * 4;
      hash.update(rgba.subarray(start, start + 512));
      edge |= rgba[start + 3] | rgba[start + 511];
      for (let i = start + 3; i < start + 512; i += 4) {
        if (y === 0 || y === 127) edge |= rgba[i];
        if (rgba[i]) visible = true;
      }
    }
    assert.equal(edge, 0, `${file} cell ${index} has ink at its edge`);
    assert.ok(visible, `${file} cell ${index} is empty`);
    cells.add(hash.digest('hex'));
  }
  assert.equal(cells.size, 120, file + ' repeats frames');
}
