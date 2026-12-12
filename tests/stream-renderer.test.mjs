import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {
  MIN_EMIT_INTERVAL_MS,
  STALE_FRAME_MS,
  alignRevealBoundary,
  createSmoothRevealState,
  planThrottledCommit,
  stepSmoothReveal,
} from '../.test-build/conversation/streamReveal.js';
import {ConversationReply} from '../.test-build/conversation/Reply.js';

test('small live deltas and exact final text are shown immediately', () => {
  const state = createSmoothRevealState(0);
  const step = stepSmoothReveal(state, 100, 'Hello world!', 0);
  assert.equal(step.emitCount, 'Hello world!'.length);
  assert.equal(step.done, true);
  const settled = renderToStaticMarkup(React.createElement(ConversationReply, {
    text: 'final **answer**', running: false, waiting: '', copy: 'copy',
  }));
  assert.match(settled, /final/);
  assert.match(settled, /final \*\*answer\*\*/);
  assert.match(settled, /aria-label="copy"/);
});

test('large bursts pace React commits and never exceed the delivered text', () => {
  const text = 'Maya scene inspection verified topology, shading and render layers. '.repeat(6);
  const state = createSmoothRevealState(0);
  let now = 1000, emitted = 0;
  const times = [], counts = [];
  for (let i = 0; i < 240; i++) {
    now += 8;
    const step = stepSmoothReveal(state, now, text, emitted);
    if (step.emitCount !== null) {
      times.push(now);
      counts.push(step.emitCount);
      emitted = step.emitCount;
    }
    assert.ok(emitted <= text.length);
    if (step.done) break;
  }
  assert.equal(emitted, text.length);
  assert.ok(counts.length > 2 && counts.length < 40, String(counts.length));
  for (let i = 1; i < times.length - 1; i++) {
    assert.ok(times[i] - times[i - 1] >= MIN_EMIT_INTERVAL_MS);
  }
});

test('background gaps flush the full real text, not a replay', () => {
  const text = 'A'.repeat(200);
  const state = createSmoothRevealState(10);
  state.lastFrameAt = 1000;
  const step = stepSmoothReveal(state, 1000 + STALE_FRAME_MS + 50, text, 10);
  assert.equal(step.emitCount, text.length);
  assert.equal(step.done, true);
});

test('unicode boundaries and throttling schedule follow the Desktop contract', () => {
  assert.equal(alignRevealBoundary('Hi 😀 world', 4, 11, false), 5);
  assert.equal(alignRevealBoundary('Render pipeline verified', 10, 24, true), 16);
  const astral = `a\u{1D165}bcdef`;
  assert.equal(alignRevealBoundary(astral, 1, astral.length, false), 3);
  assert.deepEqual(planThrottledCommit(0, 500, 160), {immediate: true});
  assert.deepEqual(planThrottledCommit(500, 540, 160), {immediate: false, delayMs: 120});
  assert.deepEqual(planThrottledCommit(500, 660, 160), {immediate: true});
});

test('streaming hooks only reveal appended text and respect reduced motion or SSR', async () => {
  const smooth = await readFile(new URL('../src/conversation/useSmoothStreamedText.ts', import.meta.url), 'utf8');
  const throttle = await readFile(new URL('../src/conversation/useThrottledStreamingValue.ts', import.meta.url), 'utf8');
  const reply = await readFile(new URL('../src/conversation/Reply.tsx', import.meta.url), 'utf8');
  assert.match(smooth, /prefers-reduced-motion: reduce/);
  assert.match(smooth, /document\.hidden/);
  assert.match(smooth, /text\.length < emittedRef\.current/);
  assert.match(smooth, /!text\.startsWith\(targetTextRef\.current\.slice\(0, emittedRef\.current\)\)/);
  assert.match(throttle, /planThrottledCommit/);
  assert.match(reply, /appending \? markdownText : visible/);
  assert.match(reply, /useSmoothStreamedText\(settled, running\)/);
});
