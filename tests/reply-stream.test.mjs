import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as flush} from 'node:timers/promises';
import {createHostClient} from '../.test-build/native-client.js';
import {ReplyStream} from '../.test-build/reply-stream.js';
import {offline} from '../.test-build/client.js';

const instanceId = 'ec9939ea-048b-46c0-8aa5-0908480ea785';
const sessionId = 'thread-a';
const runKey = 'run-a';
const frame = {instanceId, sessionId, runKey};
const current = (patch = {}) => ({
  connected: true, instanceId, sessionId, agent: {id:'dcc-assistant'},
  sessions: [{id:sessionId,agent_id:'dcc-assistant',updated_at:''}],
  messages: [{role:'user', id:'user', content:'test'}],
  pending:{key:runKey, input:'test', text:'', userMessageId:'user'},
  canSend:false, canCreate:false, canCancel:true, ...patch,
});

async function start(t, bridge) {
  t.mock.timers.enable({apis:['Date','setTimeout'], now:1000});
  const handle = createHostClient(instanceId,bridge,{surface:'maya'});
  t.after(handle.dispose);
  const seen = [];
  const stop = handle.client.subscribe(() => seen.push(handle.client.getSnapshot()));
  await flush();
  return {...handle, seen, stop, tick:async ms=>{ t.mock.timers.tick(ms); await flush(); }};
}

test('first offline reads recover promptly, back off at idle and never send', async t => {
  let reads = 0, writes = 0;
  const {client, tick, stop} = await start(t, {
    async read() {
      reads++;
      if (reads === 8 || reads === 10) return current({pending:undefined});
      if (reads % 2 === 0) return offline();
      throw new Error('Desktop is starting');
    },
    async dispatch() { writes++; },
  });
  for (const delay of [120,240,480,960,1600,3000,3000]) {
    const before = reads;
    await tick(delay - 1);
    assert.equal(reads, before);
    await tick(1);
    assert.equal(reads, before + 1);
  }
  assert.equal(client.getSnapshot().connected,true);
  await tick(1600);
  assert.equal(client.getSnapshot().connected,false);
  await tick(120);
  assert.equal(client.getSnapshot().connected,true);
  assert.equal(writes,0);
  stop();
  await tick(5000);
  assert.equal(reads,10);
});

test('hidden offline panels are quiet and rediscover on reveal without parallel reads', async t => {
  const doc = Object.assign(new EventTarget(), {visibilityState:'hidden'});
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis,'document',{value:doc,configurable:true});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis,'document',previous);
    else delete globalThis.document;
  });
  let reads = 0;
  const {tick,stop} = await start(t, {
    async read() { reads++; throw new Error('not running'); }, async dispatch() {},
  });
  const show = () => { doc.visibilityState='visible'; doc.dispatchEvent(new Event('visibilitychange')); };
  await tick(30000);
  assert.equal(reads,0);
  show(); show(); await flush();
  assert.equal(reads,1);
  doc.visibilityState='hidden'; doc.dispatchEvent(new Event('visibilitychange'));
  await tick(30000);
  assert.equal(reads,1);
  show(); await flush();
  assert.equal(reads,2);
  stop();
  show(); await tick(30000);
  assert.equal(reads,2);
});

test('hidden active turns resume with one full read and no replay or catch-up burst', async t => {
  const doc = Object.assign(new EventTarget(), {visibilityState:'visible'});
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis,'document',{value:doc,configurable:true});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis,'document',previous);
    else delete globalThis.document;
  });
  let full=0, partial=0, writes=0;
  const {client, tick, stop} = await start(t, {
    async read() { return ++full===1 ? current() : current({pending:undefined,canSend:true,canCancel:false}); },
    async readProgress() { partial++; return frame; },
    async dispatch() { writes++; },
  });
  doc.visibilityState='hidden'; doc.dispatchEvent(new Event('visibilitychange'));
  await tick(60000);
  assert.deepEqual([full,partial,writes],[1,0,0]);
  doc.visibilityState='visible'; doc.dispatchEvent(new Event('visibilitychange'));
  await flush();
  assert.equal(client.getSnapshot().pending,undefined);
  assert.deepEqual([full,partial,writes],[2,0,0]);
  stop();
});

test('reveal during an in-flight progress read queues one full read without parallel requests', async t => {
  const doc = Object.assign(new EventTarget(), {visibilityState:'visible'});
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis,'document',{value:doc,configurable:true});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis,'document',previous);
    else delete globalThis.document;
  });
  const gate = Promise.withResolvers();
  let full = 0, partial = 0, active = 0, maxActive = 0;
  const {client, tick, stop} = await start(t, {
    async read() {
      active++;
      maxActive = Math.max(maxActive, active);
      try {
        return ++full === 1 ? current() : current({pending:undefined, canSend:true, canCancel:false});
      } finally {
        active--;
      }
    },
    async readProgress() {
      partial++;
      active++;
      maxActive = Math.max(maxActive, active);
      try {
        return await gate.promise;
      } finally {
        active--;
      }
    },
    async dispatch() {},
  });
  await tick(32);
  assert.deepEqual([full, partial], [1, 1]);
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  await flush();
  assert.deepEqual([full, partial], [1, 1]);
  gate.resolve({...frame, text:'partial'});
  await flush();
  assert.deepEqual([full, partial, maxActive], [2, 1, 1]);
  assert.equal(client.getSnapshot().pending, undefined);
  stop();
});

test('streams the real cumulative text before final history, with one read for quiet ticks', async t => {
  let full = 0;
  const values = [{text:'蓝'}, {}, {text:'蓝色△'}, {text:'蓝色△。',refresh:true}];
  const {client,seen,tick,stop} = await start(t,{
    async read() {
      if (++full === 1) return current();
      return current({pending:undefined,canSend:true,canCancel:false,
        messages:[{id:'done',role:'assistant',content:'蓝色△。'}]});
    },
    async readProgress(id,key) {
      assert.equal(id,sessionId); assert.equal(key,runKey);
      return {...frame,...values.shift(),canSend:true,agent:{id:'not-the-owner'}};
    },async dispatch() {},
  });
  await tick(32);
  assert.equal(client.getSnapshot().pending.text,'蓝');
  assert.equal(client.getSnapshot().canSend,false);
  assert.equal(client.getSnapshot().agent.id,'dcc-assistant');
  assert.equal(seen[0].messages,seen[1].messages);
  await tick(32);
  assert.equal(seen.length,2);
  await tick(48);
  assert.equal(client.getSnapshot().pending.text,'蓝色△');
  assert.equal(full,1);
  await tick(32);
  assert.deepEqual(seen.map(s=>s.pending?.text),['','蓝','蓝色△','蓝色△。',undefined]);
  assert.equal(client.getSnapshot().messages[0].id,'done');
  assert.equal(full,2);
  stop(); await tick(4000); assert.equal(full,2);
});

test('ignores foreign, malformed and unsupported frames, then recovers authoritatively', async t => {
  let reads = 0, polls = 0;
  const {client,tick,seen} = await start(t,{
    async read(){ reads++; return current(); },
    async readProgress(){ polls++; return {...frame,instanceId:'wrong',text:'foreign'}; },
    async dispatch() {},
  });
  await tick(32);
  assert.equal(reads,2); assert.equal(polls,1);
  assert.equal(client.getSnapshot().pending.text,'');
  assert.equal(seen.length,1);
  await tick(300); assert.equal(polls,1);
  for (const bad of [null, {...frame,sessionId:'wrong'}, {...frame,runKey:'wrong'},
                     {...frame,text:'x'.repeat(65537)}, {...frame,refresh:1}, {...frame,text:12}]) {
    const flow = new ReplyStream();
    flow.observe(offline(),current());
    assert.equal(flow.accept(current(),bad),null);
    assert.equal(flow.canRead(current()),false);
  }
});

test('a full read reconciles stalled and missed terminal events without an unbounded poll loop', async t => {
  let full=0,polls=0;
  const {client,tick}=await start(t,{
    async read(){return ++full===1 ? current() : current({pending:undefined,canSend:true});},
    async readProgress(){polls++; return frame;}, async dispatch(){},
  });
  for(let i=0;i<120;i++) await tick(10);
  assert.ok(polls>=8 && polls<=14, String(polls));
  assert.equal(full,2);
  assert.equal(client.getSnapshot().pending,undefined);
  await tick(1000); assert.equal(full,2);
});

test('late progress cannot overwrite a closed panel or queue additional reads', async t => {
  let requests=0;
  const gate=Promise.withResolvers();
  const {client,dispose,tick,seen}=await start(t,{
    async read(){return current();},
    readProgress(){ requests++; return gate.promise; }, async dispatch(){},
  });
  await tick(32); await tick(2000); assert.equal(requests,1);
  dispose(); gate.resolve({...frame,text:'late'}); await flush();
  assert.equal(seen.length,1);
  assert.equal(client.getSnapshot(),offline());
});

test('legacy transports use bounded busy polling and attempt-aware runs use complete snapshots', async t => {
  let full=0;
  const {client,tick}=await start(t,{
    async read(){full++; return current({pending:{key:runKey,text:String(full),input:'test',attempt:1}});},
    async readProgress(){assert.fail('legacy frame cannot identify the retry attempt');},
    async dispatch(){},
  });
  await tick(79); assert.equal(full,1);
  await tick(1); assert.equal(full,2);
  assert.equal(client.getSnapshot().pending.text,'2');
  assert.equal(new ReplyStream().delay(current(),false),80);
});

test('a rejected progress read does not lose the active session or resend the prompt', async t => {
  let reads=0;
  const {client,tick}=await start(t,{
    async read(){reads++; return current();},
    async readProgress(){throw new Error('transport not supported');},
    async dispatch(){assert.fail('no writes during recovery');},
  });
  await tick(32);
  assert.equal(reads,2);
  assert.equal(client.getSnapshot().connected,true);
});

test('ordered snapshots take over from cumulative progress through withdrawal and settlement', async t => {
  const text = value => ({kind:'text', text:value});
  const image = {kind:'images', images:[{name:'reference.png', mimeType:'image/png', data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}]};
  const command = {kind:'activity',detail:{kind:'command',command:'inspect',status:'completed'}};
  const blocks = [text('Start'), image, command, text('End')];
  const ordered = items => current({pending:{...current().pending, assistantMessageId:'answer', text:'legacy', blocks:items}});
  const snapshots = [current(), ordered(blocks.slice(0,3)), ordered(blocks), ordered([]),
    current({pending:undefined, messages:[{id:'answer',role:'assistant',content:'legacy',blocks:[text('Final')]}]})];
  let full = 0, polls = 0;
  const {client,tick} = await start(t,{
    async read(){ return snapshots[full++]; },
    async readProgress(){ polls++; return {...frame,text:'Start',refresh:true}; },
    async dispatch(){ assert.fail('reads only'); },
  });
  await tick(32);
  assert.deepEqual(client.getSnapshot().pending.blocks, blocks.slice(0,3));
  for (const expected of [blocks, []]) {
    await tick(210);
    assert.deepEqual(client.getSnapshot().pending.blocks, expected);
    assert.equal(client.getSnapshot().pending.text,'legacy');
  }
  await tick(210);
  assert.equal(client.getSnapshot().pending,undefined);
  assert.deepEqual(client.getSnapshot().messages, snapshots.at(-1).messages);
  assert.equal(polls,1);
  assert.equal(full,5);
});

test('cumulative replacement and explicit withdrawal never append to prior text', () => {
  const stream = new ReplyStream();
  let view = current();
  stream.observe(offline(),view);
  for (const text of ['first','first image','corrected','']) {
    const next = stream.accept(view,{...frame,text});
    assert.equal(next.pending.text,text);
    assert.equal(next.messages,view.messages);
    assert.equal(stream.accept(next,frame),next);
    view = next;
  }
});
