import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement as h, useState} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createActivityClock, useActivityClock} from '../.test-build/conversation/useActivityClock.js';

const options = {active:true, sessionId:'chat', runKey:'a', attempt:0, durationSec:'3.2'};

function timeline(t) {
  let now = 100;
  const document = Object.assign(new EventTarget(), {hidden:false});
  const old = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {configurable:true, value:document});
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'document', old);
    else delete globalThis.document;
  });
  const timers = new Set();
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'setInterval', callback => { timers.add(callback); return callback; });
  t.mock.method(globalThis, 'clearInterval', handle => timers.delete(handle));
  return {
    timers,
    advance(ms) { now += ms; },
    tick() { for (const callback of timers) callback(); },
    hide(hidden) {
      document.hidden = hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

test('hidden intervals pause even between ticks, resume without a jump and clean up', t => {
  const time = timeline(t);
  const clock = createActivityClock(options);
  const stop = clock.subscribe(() => {});
  assert.deepEqual(clock.read(), {busy:true,elapsedSec:3.2});
  time.advance(1000);
  time.tick();
  assert.equal(clock.read().elapsedSec, 4.2);
  time.advance(75);
  time.hide(true);
  assert.deepEqual(clock.read(), {busy:false,elapsedSec:4.275});
  assert.equal(time.timers.size, 0);
  time.advance(60000);
  time.hide(true);
  time.tick();
  assert.equal(clock.read().elapsedSec, 4.275);
  time.hide(false);
  time.hide(false);
  assert.equal(time.timers.size, 1);
  assert.deepEqual(clock.read(), {busy:true,elapsedSec:4.275});
  time.advance(925);
  time.tick();
  assert.equal(clock.read().elapsedSec, 5.2);
  stop();
  assert.equal(time.timers.size, 0);
  time.hide(true);
  time.hide(false);
  assert.equal(time.timers.size, 0);
});

test('initially hidden clocks and inactive subscriptions keep time across strict-mode resubscription', t => {
  const time = timeline(t);
  time.hide(true);
  const clock = createActivityClock(options);
  let stop = clock.subscribe(() => {});
  assert.deepEqual(clock.read(), {busy:false,elapsedSec:3.2});
  assert.equal(time.timers.size,0);
  time.advance(5000);
  time.hide(false);
  time.advance(850);
  stop();
  time.advance(42000);
  stop = clock.subscribe(() => {});
  assert.deepEqual(clock.read(), {busy:true,elapsedSec:4.05});
  assert.equal(time.timers.size,1);
  for (const durationSec of [3.2,'3.20',undefined,'']) {
    assert.ok(clock.matches({...options,durationSec,active:false}));
  }
  assert.ok(clock.matches({...options,active:false,attempt:undefined}));
  for (const change of [{attempt:1},{runKey:'b'},{sessionId:'other'},{durationSec:0},{durationSec:7}]) {
    assert.equal(clock.matches({...options,...change}),false);
  }
  stop();
});

test('a new measurement while hidden becomes the baseline for the next visible segment', t => {
  const time = timeline(t);
  const original = createActivityClock(options);
  const stop = original.subscribe(() => {});
  time.advance(1000);
  time.hide(true);
  assert.equal(original.read().elapsedSec,4.2);
  const measured = {...options, durationSec:2.5};
  assert.equal(original.matches(measured),false);
  stop();
  const updated = createActivityClock(measured);
  const cleanup = updated.subscribe(() => {});
  time.advance(30000);
  assert.equal(time.timers.size,0);
  time.hide(false);
  time.advance(500);
  time.tick();
  assert.deepEqual(updated.read(),{busy:true,elapsedSec:3});
  cleanup();
});

test('the React hook reconciles host measurements, including resets while hidden', t => {
  const time = timeline(t);
  time.hide(true);
  const changes = [options, {...options,durationSec:'12.5'}, {...options,durationSec:undefined},
    {...options,attempt:1,durationSec:undefined}, {...options,runKey:'b',durationSec:2}];
  const results = [];
  function Series() {
    const [index,setIndex] = useState(0);
    results[index] = useActivityClock(changes[index]);
    if (index+1 < changes.length) setIndex(index+1);
    return null;
  }
  renderToStaticMarkup(h(Series));
  assert.deepEqual(results.map(x=>x.elapsedSec),[3.2,12.5,12.5,0,2]);
  assert.ok(results.every(x=>!x.busy));
  assert.equal(time.timers.size,0);
});

test('a non-DOM preview can read the initial duration without a timer', () => {
  const clock = createActivityClock({...options, durationSec:2.75});
  const stop = clock.subscribe(() => assert.fail('no driver in a non-DOM renderer'));
  assert.deepEqual(clock.read(), {busy:true,elapsedSec:2.75});
  stop();
});
