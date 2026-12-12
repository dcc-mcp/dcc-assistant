import assert from 'node:assert/strict';
import test from 'node:test';
import { assistantProfile, personaState } from '../.test-build/brand/portrait.js';

const call = {kind: 'tool', name: 'mcp__studio__inspect', status: 'running'};
const pending = {key: 'run', input: 'Request', text: ''};
const mcp = {...call, protocol:'mcp'};
const live = {...pending, publicDetails: [mcp]};
const stateOf = (...publicDetails) => personaState({pending: {...pending, publicDetails}});
const isPet = state => state === 'mcp' || state === 'cua';

test('explicit profile overrides exact identity and unsupported names fall back without substring guessing', () => {
  for (const [identity, profile] of [
    [{}, 'classic'], [{id: 'voxy.x'}, 'fold'], [{name: ' 小X '}, 'fold'], [{name: 'Xiao X'}, 'fold'],
    [{name: '折角团'}, 'fold'], [{id: 'fold'}, 'fold'], [{id: 'voxy.c'}, 'chick'], [{name: '小C'}, 'chick'],
    [{id: 'voxy.l', name: '小X'}, 'classic'], [{name: 'Workflow X (fold)'}, 'classic'],
    [{id: 'voxy.x', profile: 'classic'}, 'classic'], [{id: 'voxy.l', profile: 'chick'}, 'chick'],
  ]) assert.equal(assistantProfile(identity), profile);
});

test('active tool and host phases drive the model without inferring run completion', () => {
  assert.equal(stateOf({...call, status: 'pending'}), 'waiting');
  assert.equal(stateOf({...call, status: 'failed'}), 'failed');
  assert.equal(stateOf({...call, status: 'cancelled'}), 'thinking');
  assert.equal(stateOf({...call, status: 'completed'}), 'thinking');
  assert.equal(stateOf({...call, name: 'Generic'}), 'executing');
  assert.equal(stateOf({...call, name: 'Generic', category: 'search'}), 'searching');
  assert.equal(stateOf({kind: 'command', command: call.name, status: 'running'}), 'executing');
  assert.equal(stateOf(mcp, {...call, status: 'completed'}), 'thinking');
  assert.equal(stateOf(mcp, {...call, name: 'other', status: 'completed'}), 'mcp');
  assert.equal(stateOf({...call, status: 'completed'}, mcp), 'mcp');
  for (const phase of ['thinking','speaking','searching','executing','waiting']) {
    assert.equal(personaState({pending: {...pending, phase}}), phase);
  }
  assert.equal(personaState({pending: {...live, phase: 'waiting'}}), 'waiting');
  assert.equal(personaState({pending, outcome: 'success'}), 'thinking');
  assert.equal(personaState({outcome: 'failed'}), 'failed');
});

test('native transport, parallel calls and retry boundaries use identifiers instead of tool labels', () => {
  assert.equal(stateOf({...call,protocol:'native'}),'executing');
  assert.equal(stateOf({...call,tool_transport:'native'}),'executing');
  assert.equal(stateOf({...call,category:'command'}),'executing');
  assert.equal(stateOf({...call,category:'file'}),'executing');
  assert.equal(stateOf({...call,category:'search'}),'searching');
  assert.equal(stateOf({...call,name:'mcp__dcc-cua__ui_control',protocol:'cua'}),'cua');
  assert.equal(stateOf({...call,name:'opaque',tool_transport:'mcp',tool_id:'call',category:'cua'}),'cua');
  assert.equal(stateOf({...call,name:'ordinary',tool_transport:'mcp'}),'executing');
  assert.equal(stateOf({...mcp,callId:'a'},{...call,callId:'b',status:'completed'}),'mcp');
  assert.equal(stateOf({...mcp,callId:'a'},{...call,name:'relabelled',callId:'a',status:'completed'}),'thinking');
  assert.equal(stateOf({...call,callId:''}),'thinking');
  assert.equal(stateOf(Object.assign(Object.create({protocol:'mcp'}), {...call,name:'generic'})), 'executing');
  assert.equal(stateOf({...call,sessionId:'foreign'}),'thinking');
  const turn = {key:'run',attempt:2,publicDetails:[{...mcp,attempt:1}]};
  assert.equal(personaState({pending:turn}),'thinking');
  assert.equal(personaState({pending:{...turn,attempt:1}}),'mcp');
});

test('stale and malformed details never activate a work pet', () => {
  for (const detail of [null, call.name, [], Object.create(call), {...call, status: 'executing'},
    {...mcp, endedAt: 'terminal'}, {...call, protocol: 'other'}, {...call, name: 'search for mcp__studio__inspect'},
    {...call, name: 'cua'}, {...call, name: 'mcp__studio'}, {...call, name: call.name + ' '},
    {...call, name: call.name + 'x'.repeat(512)}, {...call, name: {value: call.name}}]) {
    assert.equal(isPet(stateOf(detail)), false);
  }
  assert.equal(stateOf(...Array(32).fill(null), mcp), 'thinking');
  for (const phase of ['mcp', 'cua', 'failed', 'success']) {
    assert.equal(personaState({pending: {...pending, phase}}), 'thinking');
  }
  assert.equal(personaState({pending: Object.create(live)}), 'idle');
  assert.equal(personaState({pending: {...live, publicDetails: Object.create([call])}}), 'thinking');
  assert.equal(personaState({pending: {...live, publicDetails: [{...call, runKey: 'old'}]}}), 'thinking');
});
