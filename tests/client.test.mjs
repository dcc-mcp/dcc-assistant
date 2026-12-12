import assert from 'node:assert/strict';
import test from 'node:test';
import {act, currentSession, offline, scoped} from '../.test-build/client.js';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import Markdown from '../.test-build/Markdown.js';
import {Assistant} from '../.test-build/Assistant.js';
import {parseReadingScale, readingScales} from '../.test-build/reading-scale.js';
import {createHostClient} from '../.test-build/host-client.js';

function fixture() {
  const calls = [];
  const render = {instanceId:'host-a',connected:true,agent:{id:'agent'},sessionId:'one',
    sessions:[{id:'one',agent_id:'agent'}, {id:'two',agent_id:'agent'}, {id:'other',agent_id:'else'}],messages:[],canSend:true,canCreate:true,canCancel:false};
  const client = {instanceId:'host-a', getSnapshot:()=>render, subscribe:()=>()=>{}};
  for (const method of ['send','createSession','openSession','cancel']) client[method]=async (...args)=>calls.push([method,...args]);
  return {calls,render,client};
}
test('reading scale is independent of skills and rejects corrupt saved values', () => {
  for (const scale of readingScales) assert.equal(parseReadingScale(String(scale)), scale);
  for (const invalid of [null, '', '0', '250', '1.25', '150%']) assert.equal(parseReadingScale(invalid), 100);
  const {client} = fixture();
  const html = renderToStaticMarkup(createElement(Assistant, {client, surface:'unreal'}));
  assert.match(html, /aria-label="对话字号"/);
  assert.match(html, /data-reading-scale="100"/);
  for (const value of readingScales) assert.ok(html.includes('>' + value + '%</option>'));
});
test('no client, mismatched instance or missing active agent is offline', () => {
  const {render, client}=fixture();
  for (const [host,snapshot] of [[undefined,render],[client,{...render,connected:false}],[client,{...render,instanceId:'else'}],[client,{...render,agent:undefined}]]) assert.equal(scoped(host,snapshot),offline());
});
test('a focused session routes only scoped operations',async()=>{
  const {calls,render,client}=fixture();
  await act(client,render,{kind:'send',text:'  hello  '}); await act(client,render,{kind:'open',id:'two'}); await act(client,render,{kind:'create'});
  assert.deepEqual(calls,[['send','host-a','one','hello'],['openSession','host-a','two'],['createSession','host-a','agent']]);
  assert.equal(currentSession({...render,sessionId:'other'}),undefined);
  await assert.rejects(act(client,render,{kind:'open',id:'other'}));
});
test('stale session or capability never routes a send; cancel requires the current run',async()=>{
  const {calls,render,client}=fixture();
  for(const patch of [{sessionId:'two'}, {instanceId:'host-b'}, {agent:{id:'different'}},{connected:false},{canSend:false}]) {
    client.getSnapshot=()=>({...render,...patch}); await assert.rejects(act(client,render,{kind:'send',text:'test'}));
  }
  const running={...render,pending:{key:'run'},canCancel:true}; client.getSnapshot=()=>running;
  await assert.rejects(act(client,{...running,pending:{key:'old'}},{kind:'cancel'}));
  await assert.rejects(act(client,running,{kind:'send',text:'test'})); await act(client,running,{kind:'cancel'});
  assert.deepEqual(calls,[['cancel','host-a','one','run']]);
});
test('assistant Markdown preserves readable formatting without links, image requests, or raw HTML',()=>{
  const result=renderToStaticMarkup(createElement(Markdown,{content:'**Strong** [visit](https://example.invalid) ![photo](https://example.invalid/image.png) <iframe src="https://example.invalid" />'}));
  assert.match(result,/<strong>Strong<\/strong>/); assert.doesNotMatch(result,/<(?:a |img|iframe)|https?:/);
});

test('host transport dispatches to the fixed instance and disconnects on disposal', async t => {
  const {render} = fixture();
  const calls = [];
  const connection = createHostClient(render.instanceId, {
    read: async () => render,
    dispatch: async intent => calls.push(intent),
  });
  t.after(connection.dispose);
  await Promise.resolve();
  const {client} = connection;
  assert.equal(client.getSnapshot(), render);
  await assert.rejects(client.send('host-b', 'one', 'read scene'));
  await client.send('host-a', 'one', 'read scene');
  assert.deepEqual(calls, [{type: 'send', sessionId: 'one', text: 'read scene'}]);
  connection.dispose();
  assert.equal(client.getSnapshot(), offline());
  await assert.rejects(client.send('host-a', 'one', 'read scene'));
});

test('host snapshots for another instance cannot enable the composer', async t => {
  const {render} = fixture();
  const connection = createHostClient('host-a', {
    read: async () => ({...render, instanceId: 'host-b'}),
    dispatch: async () => assert.fail('unbound host call'),
  });
  t.after(connection.dispose);
  await Promise.resolve();
  assert.equal(connection.client.getSnapshot(), offline());
  await assert.rejects(connection.client.send('host-a', 'one', 'read scene'));
});

test('unchanged host JSON keeps the snapshot and a completed edit refreshes immediately', async t => {
  const {render} = fixture();
  let next = render, updates = 0, reads = 0;
  const connection = createHostClient(render.instanceId, {
    read: async () => { reads++; return structuredClone(next); },
    dispatch: async () => {},
  });
  t.after(connection.dispose);
  await Promise.resolve();
  const {client} = connection;
  const initial = client.getSnapshot();
  client.subscribe(() => { updates++; });
  await client.openSession('host-a', 'one');
  assert.equal(reads, 2);
  assert.equal(updates, 0);
  assert.equal(client.getSnapshot(), initial);
  next = {...render, sessions: render.sessions.map(s => ({...s, title:'changed'}))};
  await client.openSession('host-a', 'one');
  assert.equal(updates, 1);
  assert.equal(client.getSnapshot().sessions[0].title, 'changed');
  next = {...next, instanceId:'host-b'};
  await client.openSession('host-a', 'one');
  assert.equal(client.getSnapshot(), offline());
});

test('a read racing a dispatch is discarded and never creates parallel polling loops', async t => {
  const {render} = fixture();
  let release, reads = 0;
  const connection = createHostClient('host-a', {
    read: async () => {
      if (++reads === 2) return new Promise(resolve => { release = resolve; });
      return {...render, sessionId: reads === 1 ? 'one' : 'two'};
    },
    dispatch: async () => {},
  });
  t.after(connection.dispose);
  await Promise.resolve();
  await connection.client.openSession('host-a', 'one');
  await connection.client.openSession('host-a', 'two');
  assert.equal(reads, 2);
  release({...render, instanceId: 'other'});
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(reads, 3);
  assert.equal(connection.client.getSnapshot().sessionId, 'two');
});
