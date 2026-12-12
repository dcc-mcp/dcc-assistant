import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { playPersona } from '../.test-build/conversation/persona-motion.js';

// No browser. Decode completion, visibility, power and presentation timestamps are independent.
function fixture(t, options = {}) {
  const ownerDocument = Object.assign(new EventTarget(), {hidden: false});
  const media = Object.assign(new EventTarget(), {matches: false});
  const battery = Object.assign(new EventTarget(), {charging: false, level: 1});
  const callbacks = new Map();
  const images = [];
  const draws = [];
  const dataset = {};
  let next = 0;
  let intersect;
  let cleared = false;
  const previous = globalThis.Image;
  globalThis.Image = class {
    naturalWidth = 1536;
    naturalHeight = 1280;
    decoded = Promise.withResolvers();
    decode() {
      images.push(this);
      return this.decoded.promise;
    }
  };
  t.after(() => {
    if (previous) globalThis.Image = previous;
    else delete globalThis.Image;
  });
  ownerDocument.defaultView = {
    navigator: options.navigator ?? {getBattery: async () => battery},
    matchMedia: () => media,
    IntersectionObserver: class {
      constructor(fn) { intersect = fn; }
      observe() {}
      disconnect() { intersect = undefined; }
    },
    requestAnimationFrame(fn) { callbacks.set(next, fn); return next++; },
    cancelAnimationFrame(id) { callbacks.delete(id); },
  };
  const context = {
    clearRect() { cleared = true; },
    drawImage(image, ...crop) {
      draws.push({url: image.src, crop, cleared});
      cleared = false;
    },
  };
  const canvas = {ownerDocument, dataset, getContext: () => context};
  return {
    canvas, images, draws, dataset, battery, media, ownerDocument, callbacks,
    show(on = true) { intersect?.([{isIntersecting: on, intersectionRatio: Number(on)}]); },
    tick(time) {
      assert.equal(callbacks.size, 1);
      const [id, fn] = callbacks.entries().next().value;
      callbacks.delete(id);
      fn(time);
    },
    start(state = 'speaking', url = t.name, preference) {
      const stop = playPersona(canvas, url, state, preference);
      if (stop) t.after(stop);
      return stop;
    },
    get cleared() { return cleared; },
  };
}

async function playing(t) {
  const f = fixture(t);
  f.start();
  f.show();
  await settle();
  f.images[0].decoded.resolve();
  await settle();
  return f;
}

function cell(draw) {
  const [x, y] = draw.crop;
  return (y * 12 + x) / 128;
}

for (const rate of [60, 120, 59.94]) {
  test(`continuous ${rate} Hz callbacks rounded to 0.1 ms follow the nearest 60 Hz cell`, async t => {
    const f = await playing(t);
    let previous = -1;
    for (let i = 0; i < Math.round(rate * 60); i++) {
      const tenths = Math.round(i * 10000 / rate);
      f.tick(1234.6 + tenths / 10);
      const phase = tenths % 20000;
      // Independent integer reference: one cell every 500/3 tenths of a millisecond.
      const expected = Math.min(119, Math.floor((phase * 3 + 250) / 500));
      const actual = cell(f.draws.at(-1));
      assert.equal(actual, expected, 'callback ' + i);
      if (rate === 60) assert.equal(actual, i % 120);
      if (rate === 59.94) assert.ok((actual - previous + 120) % 120 <= 2);
      previous = actual;
    }
    if (rate !== 59.94) {
      assert.equal(f.draws.length, 3600);
      f.draws.forEach((draw, i) => assert.equal(cell(draw), i % 120));
    }
  });
}

test('a partial final cell stays at 119 until the boundary, including after days of playback', async t => {
  const f = await playing(t);
  const origin = 112.4;
  f.tick(origin);
  for (const base of [0, 2000, 86400000 * 7]) {
    for (const [offset, expected] of [[8.3, 0], [8.4, 1], [1983.3, 119], [1991.7, 119],
      [1999.999, 119], [2000, 0]]) {
      f.tick(origin + base + offset);
      assert.equal(cell(f.draws.at(-1)), expected);
    }
  }
});

test('off never observes visibility, decodes or schedules a frame', async t => {
  const f = fixture(t);
  f.start('idle', t.name, 'off');
  f.show();
  await settle();
  assert.equal(f.images.length, 0);
  assert.equal(f.callbacks.size, 0);
});

test('explicit on bypasses reduced motion only, including during a battery or visibility change', async t => {
  const f = fixture(t);
  f.media.matches = true;
  f.battery.level = 0.1;
  f.start('idle', t.name, 'on');
  f.show();
  await settle();
  assert.equal(f.images.length, 0);
  f.battery.charging = true;
  f.battery.dispatchEvent(new Event('chargingchange'));
  assert.equal(f.images.length, 1);
  f.images[0].decoded.resolve();
  await settle();
  f.tick(42);
  assert.equal(f.dataset.ready, '');
  f.show(false);
  assert.equal(f.callbacks.size, 0);
  f.show();
  f.ownerDocument.hidden = true;
  f.ownerDocument.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.callbacks.size, 0);
  f.ownerDocument.hidden = false;
  f.ownerDocument.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.callbacks.size, 1);
  f.battery.charging = false;
  f.battery.dispatchEvent(new Event('chargingchange'));
  assert.deepEqual(f.dataset, {});
  assert.equal(f.callbacks.size, 0);
});

test('initial reduced motion requests no image and switching it on during decode keeps the fallback', async t => {
  const f = fixture(t);
  f.media.matches = true;
  f.start('idle');
  f.show();
  await settle();
  assert.equal(f.images.length, 0);
  assert.equal(f.callbacks.size, 0);
  f.media.matches = false;
  f.media.dispatchEvent(new Event('change'));
  assert.equal(f.images.length, 1);
  f.media.matches = true;
  f.media.dispatchEvent(new Event('change'));
  f.images[0].decoded.resolve();
  await settle();
  assert.deepEqual(f.dataset, {});
  assert.equal(f.callbacks.size, 0);
  f.media.matches = false;
  f.media.dispatchEvent(new Event('change'));
  f.tick(5000);
  assert.deepEqual(f.draws[0].crop.slice(0, 2), [0, 0]);
  assert.equal(f.dataset.ready, '');
});

test('decode precedes the first paint, high refresh skips duplicate cells and slow refresh catches up', async t => {
  const f = fixture(t, {navigator: {}});
  f.start();
  await settle();
  assert.equal(f.images.length, 0);
  f.show();
  assert.equal(f.images.length, 1);
  assert.equal(f.callbacks.size, 0);
  f.images[0].decoded.resolve();
  await settle();
  assert.deepEqual(f.dataset, {});
  for (const ms of [0, 8, 17, 183, 192, 200, 1999, 2000, 4400]) f.tick(900 + ms);
  assert.deepEqual(f.draws.map(draw => draw.crop), [0, 1, 11, 12, 119, 0, 24].map(i =>
    [i % 12 * 128, Math.floor(i / 12) * 128, 128, 128, 0, 0, 128, 128]));
  assert.ok(f.draws.every(draw => draw.cleared));
  assert.equal(f.dataset.ready, '');
});

for (const state of ['success', 'failed']) {
  test(state + ' holds frame 119 without scheduling another callback or replaying on resume', async t => {
    const f = fixture(t);
    f.start(state);
    f.show();
    await settle();
    f.images[0].decoded.resolve();
    await settle();
    f.tick(300);
    f.tick(2600);
    assert.deepEqual(f.draws.at(-1).crop.slice(0, 2), [1408, 1152]);
    assert.equal(f.callbacks.size, 0);
    f.show(false);
    f.show();
    assert.equal(f.callbacks.size, 0);
    assert.equal(f.dataset.ready, '');
  });
}

test('background, reduced motion, offscreen and discharging at 20% suspend the clock and gate loading', async t => {
  const f = fixture(t);
  f.battery.level = 0.2;
  f.media.matches = true;
  f.ownerDocument.hidden = true;
  f.start();
  f.show();
  await settle();
  f.media.matches = false;
  f.media.dispatchEvent(new Event('change'));
  f.ownerDocument.hidden = false;
  f.ownerDocument.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.images.length, 0);
  f.battery.charging = true;
  f.battery.dispatchEvent(new Event('chargingchange'));
  f.show(false);
  f.images[0].decoded.resolve();
  await settle();
  assert.equal(f.callbacks.size, 0);
  f.show();
  f.tick(0);
  f.tick(200);
  for (const [target, field, event, pause] of [
    [f.media, 'matches', 'change', true], [f.battery, 'charging', 'chargingchange', false],
    [f.ownerDocument, 'hidden', 'visibilitychange', true],
  ]) {
    target[field] = pause;
    target.dispatchEvent(new Event(event));
    assert.equal(f.callbacks.size, 0);
    if (target !== f.ownerDocument) assert.deepEqual(f.dataset, {});
    target[field] = !pause;
    target.dispatchEvent(new Event(event));
    assert.equal(f.callbacks.size, 1);
  }
  f.tick(10000);
  f.tick(10017);
  assert.deepEqual(f.draws.at(-1).crop.slice(0, 2), [128, 128]);
  assert.equal(f.images.length, 1);
});

test('a retired MCP decode cannot overwrite the next pose, and disposal clears a painted pet', async t => {
  const f = fixture(t);
  const stop = f.start('mcp', '/mcp.webp');
  f.show();
  await settle();
  stop();
  const end = f.start('speaking', '/speaking.webp');
  f.show();
  await settle();
  f.images[1].decoded.resolve();
  await settle();
  f.tick(0);
  f.images[0].decoded.resolve();
  await settle();
  f.tick(33);
  assert.ok(f.draws.every(d => d.url === '/speaking.webp'));
  end();
  const finish = f.start('mcp', '/mcp.webp');
  f.show();
  await settle();
  assert.equal(f.images.length, 2);
  f.tick(50);
  assert.equal(f.draws.at(-1).url, '/mcp.webp');
  finish();
  assert.equal(f.cleared, true);
  assert.deepEqual(f.dataset, {});
  assert.equal(f.callbacks.size, 0);
});

test('in-flight requests are shared, failures retry on remount and invalid dimensions stay static', async t => {
  const f = fixture(t, {navigator: {getBattery: () => { throw new Error('denied'); }}});
  const stop = f.start();
  f.show();
  await settle();
  stop();
  f.start();
  f.show();
  await settle();
  assert.equal(f.images.length, 1);
  f.images[0].decoded.reject(new Error('missing WebP'));
  await settle();
  f.start();
  f.show();
  await settle();
  f.images[1].naturalWidth = 128;
  f.images[1].decoded.resolve();
  await settle();
  assert.equal(f.callbacks.size, 0);
  assert.deepEqual(f.dataset, {});
  assert.deepEqual(f.draws, []);
});
