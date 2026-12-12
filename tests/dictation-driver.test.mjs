import assert from 'node:assert/strict';
import test from 'node:test';
import { mock } from 'node:test';
import { startDictation } from '../.test-build/cuemesh/dictation-driver.js';

const ID = '11111111-2222-4333-a444-555555555555';
const OTHER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const SESSION = 'session-1';

function harness(options = {}) {
  const calls = [];
  const updates = [];
  const replies = options.replies ?? new Map();
  const gates = options.gates ?? new Map();
  const pending = new Set();
  const transport = async (intent) => {
    await Promise.resolve();
    calls.push(intent);
    if (options.maxConcurrent === 1) {
      assert.equal(pending.size, 0, `concurrent ${intent.action}`);
    }
    let release;
    const wait = new Promise(resolve => { release = resolve; });
    pending.add(intent.action);
    gates.get(intent.action)?.(release, intent);
    if (!gates.has(intent.action)) release();
    try {
      await wait;
      const reply = replies.get(intent.action) ?? {
        recordingId: intent.recordingId,
        state: intent.action === 'start' ? 'listening' : 'listening',
        text: '',
        partial: '',
      };
      return typeof reply === 'function' ? reply(intent, calls) : reply;
    } finally {
      pending.delete(intent.action);
    }
  };
  const driver = startDictation(transport, SESSION, ID, 'zh-CN', value => updates.push(value));
  const actions = () => calls.map(call => call.action);
  return {calls, updates, driver, actions, transport, pending};
}

async function settle() {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

function result(state, text = '', partial = '', recordingId = ID, error) {
  return {recordingId, state, text, partial, ...(error ? {error} : {})};
}

test('start, reads, live text, finish, ended and idle update', async t => {
  mock.timers.reset();
  mock.timers.enable({apis: ['setTimeout']});
  t.after(() => mock.timers.reset());
  const replies = new Map([
    ['start', result('listening')],
    ['read', (intent, calls) => result(
      'listening',
      calls.filter(call => call.action === 'read').length === 1 ? '你好' : '',
      calls.filter(call => call.action === 'read').length === 1 ? '世界' : '',
    )],
    ['finish', result('finishing')],
  ]);
  const h = harness({replies, maxConcurrent: 1});
  await settle();
  assert.deepEqual(h.actions(), ['start']);
  assert.deepEqual(h.updates[0], {phase: 'starting', live: ''});
  mock.timers.tick(140);
  await settle();
  assert.deepEqual(h.actions(), ['start', 'read']);
  assert.equal(h.updates.at(-1).live, '你好世界');
  mock.timers.tick(140);
  await settle();
  h.driver.finish();
  await settle();
  assert.equal(h.updates.at(-1).phase, 'finishing');
  h.replies = replies;
  replies.set('read', result('ended', '最终文本', '过期片段'));
  mock.timers.tick(140);
  await Promise.resolve();
  await settle();
  assert.deepEqual(h.updates.at(-1), {phase: 'idle', live: '', error: undefined, final: '最终文本'});
  assert.equal(h.actions().filter(action => action === 'finish').length, 1);
});

test('cancel during startup discards ending text and releases active state', async t => {
  mock.timers.reset();
  mock.timers.enable({apis: ['setTimeout']});
  t.after(() => mock.timers.reset());
  let releaseStart;
  const gates = new Map([['start', resolve => { releaseStart = resolve; }]]);
  const replies = new Map([
    ['start', result('listening')],
    ['cancel', result('ended', '必须丢弃', '必须丢弃')],
  ]);
  const h = harness({gates, replies, maxConcurrent: 1});
  await Promise.resolve();
  h.driver.cancel();
  assert.equal(h.updates.at(-1).phase, 'cancelling');
  releaseStart();
  await Promise.resolve();
  await Promise.resolve();
  mock.timers.tick(140);
  await settle();
  assert.deepEqual(h.updates.at(-1), {phase: 'idle', live: '', error: undefined, final: undefined});
  assert.deepEqual(h.actions(), ['start', 'cancel']);
});

test('unmount cancels once and ignores later cross-recording fragments', async t => {
  mock.timers.reset();
  mock.timers.enable({apis: ['setTimeout']});
  t.after(() => mock.timers.reset());
  const replies = new Map([
    ['start', () => result('listening', '', '', OTHER)],
    ['cancel', () => result('cancelled', '', '', ID)],
  ]);
  const h = harness({replies, maxConcurrent: 1});
  await settle();
  assert.equal(h.updates.at(-1).phase, 'idle');
  assert.equal(h.updates.at(-1).error, 'invalid_response');
  assert.deepEqual(h.actions(), ['start', 'cancel']);
  mock.timers.tick(1000);
  assert.deepEqual(h.actions(), ['start', 'cancel']);
});

test('transport errors cancel and surface a bounded notice without final text', async t => {
  mock.timers.reset();
  mock.timers.enable({apis: ['setTimeout']});
  t.after(() => mock.timers.reset());
  const replies = new Map([
    ['start', () => { throw new Error('offline'); }],
    ['cancel', () => result('cancelled', '', 'ignored')],
  ]);
  const h = harness({replies, maxConcurrent: 1});
  await Promise.resolve();
  await settle();
  assert.deepEqual(h.actions(), ['start', 'cancel']);
  assert.deepEqual(h.updates.at(-1), {phase: 'idle', live: '', error: 'unavailable', final: undefined});
});

test('invalid result and error state are terminal, with no read timers left', async t => {
  mock.timers.reset();
  mock.timers.enable({apis: ['setTimeout']});
  t.after(() => mock.timers.reset());
  const malformed = harness({replies: new Map([['start', () => ({recordingId: OTHER, state: 'listening'})]]), maxConcurrent: 1});
  await settle();
  await settle();
  mock.timers.tick(1000);
  await settle();
  assert.deepEqual(malformed.actions(), ['start', 'cancel']);
  assert.equal(malformed.updates.at(-1).error, 'invalid_response');
  const failed = harness({replies: new Map([
    ['start', () => result('listening')],
    ['read', () => result('error', '', '', ID, 'permission_denied')],
  ]), maxConcurrent: 1});
  await settle();
  await settle();
  mock.timers.tick(140);
  await settle();
  await settle();
  assert.equal(failed.updates.at(-1).error, 'permission_denied');
  assert.equal(failed.updates.at(-1).final, undefined);
});

test('reads are serialized even when a timer fires during an active request', async t => {
  mock.timers.reset();
  mock.timers.enable({apis: ['setTimeout']});
  t.after(() => mock.timers.reset());
  let releaseRead;
  const gates = new Map([
    ['start', resolve => resolve()],
    ['read', resolve => { releaseRead = resolve; }],
  ]);
  const h = harness({gates, maxConcurrent: 1});
  await settle();
  await settle();
  mock.timers.tick(140);
  await settle();
  assert.deepEqual(h.actions(), ['start', 'read']);
  mock.timers.tick(280);
  await settle();
  assert.deepEqual(h.actions(), ['start', 'read']);
  releaseRead();
  await settle();
  await settle();
  mock.timers.tick(140);
  await settle();
  await settle();
  assert.equal(h.actions().filter(action => action === 'read').length, 2);
});
