import assert from 'node:assert/strict';
import test from 'node:test';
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

test('blocks always win, including an empty array, and streaming never alters evidence', () => {
  const blocks = [{kind:'activity', detail:{kind:'command', command:'render --frame 42', status:'running', exitCode:0}}];
  const html = renderToStaticMarkup(React.createElement(ConversationReply, {
    text: 'streamed prose', running: true, waiting: '', copy: 'copy', blocks, showDetails: false,
  }));
  assert.match(html, /正在运行命令/);
  assert.doesNotMatch(html, /render --frame 42|streamed prose/);
  const empty = renderToStaticMarkup(React.createElement(ConversationReply, {
    text: 'ignored prose', running: true, waiting: '', copy: 'copy', blocks: [],
  }));
  assert.doesNotMatch(empty, /ignored prose/);
});

test('ordered blocks keep their identity, activity order and only smooth the live tail', () => {
  const blocks = [
    {kind:'text', text:'completed paragraph'},
    {kind:'activity', detail:{kind:'command', command:'inspect', status:'completed'}},
    {kind:'text', text:'live tail'},
  ];
  const html = renderToStaticMarkup(React.createElement(ConversationReply, {
    text: 'ignored', running: true, waiting: '', copy: 'copy', blocks, showDetails: false,
  }));
  assert.ok(html.indexOf('completed paragraph') < html.indexOf('运行了命令'));
  assert.ok(html.indexOf('运行了命令') < html.indexOf('live tail'));
  assert.doesNotMatch(html, /inspect|ignored/);
});

test('settled text and empty transcript snapshots stay exact', () => {
  const settled = renderToStaticMarkup(React.createElement(ConversationReply, {
    text: 'settled body', running: false, waiting: '', copy: 'copy', blocks: [],
  }));
  assert.doesNotMatch(settled, /settled body/);
  const plain = renderToStaticMarkup(React.createElement(ConversationReply, {
    text: 'settled body', running: false, waiting: '', copy: 'copy',
  }));
  assert.match(plain, /settled body/);
});

test('plain text uses the real first fragment and exact terminal frame', () => {
  const first = renderToStaticMarkup(React.createElement(ConversationReply, {
    text: 'first', running: true, waiting: 'working', copy: 'copy',
  }));
  assert.match(first, /first/);
  assert.match(first, /working/);
  const final = renderToStaticMarkup(React.createElement(ConversationReply, {
    text: 'first then final', running: false, waiting: '', copy: 'copy',
  }));
  assert.match(final, /first then final/);
  assert.match(final, /aria-label="copy"/);
});

test('successive single-character updates share a presentation slot even when the queue drains', () => {
  for (const pace of [undefined, {drainWindowSeconds: 0.08, maxCharsPerSecond: 8000}]) {
    const state = createSmoothRevealState();
    let published = 0;
    const times = [];
    for (let frame = 0; frame < 125; frame++) {
      const now = 8 * frame;
      const step = stepSmoothReveal(state, now, '字'.repeat(frame + 1), published, pace);
      if (step.emitCount === null) continue;
      times.push(now);
      published = step.emitCount;
    }
    assert.equal(times[0], 0);
    assert.ok(times.length <= 20);
    const final = stepSmoothReveal(state, 1100, '字'.repeat(125), published, pace);
    assert.deepEqual(final, {emitCount: 125, done: true});
  }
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
  assert.deepEqual(planThrottledCommit(0, 500, 48), {immediate: true});
  assert.deepEqual(planThrottledCommit(500, 524, 48), {immediate: false, delayMs: 24});
  assert.deepEqual(planThrottledCommit(500, 548, 48), {immediate: true});
  assert.deepEqual(planThrottledCommit(500, 548, 80), {immediate: false, delayMs: 32});
});
