import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as flush} from 'node:timers/promises';
import {createHostClient} from '../.test-build/native-client.js';
import {act, canManageWorkspace} from '../.test-build/client.js';
import {checkedTurn} from '../.test-build/composer.js';
import {checkedWorkspace, workspaceCapability} from '../.test-build/workspace.js';
import {createElement} from 'react';
import {build} from 'vite';
import {renderToStaticMarkup} from 'react-dom/server';

const instance = '11111111-2222-4333-8444-555555555555';
const workspace = {id:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', label:'背包工程'};
const first = {id:'one', agent_id:'agent', updated_at:''};

function snapshot(patch = {}) {
  return {instanceId:instance, connected:true, agent:{id:'agent'}, sessions:[first], sessionId:first.id,
    messages:[], canSend:true, canCreate:true, canCancel:false, ...patch};
}

test('coding mode survives both dispatch checks, while simple mode cannot send a workspace', async t => {
  const dispatched = [];
  const api = createHostClient(instance, {
    read: async () => snapshot({
      workspace: {supported:true,selected:workspace},
      composer: {skills:[{id:'maya-scene-context',label:'场景大纲与字段',inspection:'structure'}],
        imageBytes:1024,attachmentBytes:1024},
    }),
    dispatch: async intent => dispatched.push(intent),
    chooseWorkspace: async () => {},
    clearWorkspace: async () => {},
  }, {surface:'maya'});
  t.after(api.dispose);
  api.client.subscribe(()=>{});
  await flush();
  const view=api.client.getSnapshot();
  const context={referenceSessionIds:[],skillIds:['maya-scene-context'],attachments:[],
    workspaceId:workspace.id,inspection:{nodeName:'|Props|char:道具',attribute:'clearance'}};
  await assert.rejects(act(api.client,view,{kind:'send',text:'read',context,mode:'simple'}));
  await act(api.client,view,{kind:'send',text:'read',context,mode:'coding'});
  assert.deepEqual(dispatched,[{type:'send',mode:'coding',sessionId:'one',text:'read',context}]);
  assert.ok(!JSON.stringify(dispatched).includes(workspace.label));
});

test('a workspace-only turn passes checkedTurn even when the host exposes no composer', async t => {
  // `workspace` and `composer` are independent capabilities: a workspace-capable host
  // need not supply a composer source. A selected workspace must still be sendable.
  const dispatched = [];
  const api = createHostClient(instance, {
    read: async () => snapshot({workspace: {supported:true, selected:workspace}}),
    dispatch: async intent => dispatched.push(intent),
    chooseWorkspace: async () => {},
    clearWorkspace: async () => {},
  }, {surface:'maya'});
  t.after(api.dispose);
  api.client.subscribe(()=>{});
  await flush();
  const view = api.client.getSnapshot();
  const context = {referenceSessionIds:[], skillIds:[], attachments:[], workspaceId:workspace.id};
  await act(api.client, view, {kind:'send', text:'read', context, mode:'coding'});
  assert.deepEqual(dispatched, [{type:'send', mode:'coding', sessionId:'one', text:'read', context}]);

  // Direct check of the dispatch boundary with no composer source at all. Extra fields
  // are not forwarded: the return value is rebuilt as a clean context record.
  const preserved = {referenceSessionIds:[], skillIds:[], attachments:[], workspaceId:workspace.id};
  const clean = {attachments:[], skillIds:[], referenceSessionIds:[], workspaceId:workspace.id};
  assert.deepEqual(checkedTurn('read', {...preserved, extra:'untrusted'}, undefined, undefined), clean);
  // A workspace id entering through a composer context is still validated as a UUID.
  assert.throws(() => checkedTurn('read', {...preserved, workspaceId:'not-a-uuid'}, undefined, undefined), /工作区/);
});

test('any workspace-capable host isolates live mode changes, including clear-only hosts', () => {
  const base = {instanceId:instance, getSnapshot:() => snapshot(), subscribe:() => () => {},
    send:async()=>{}, cancel:async()=>{}, createSession:async()=>{}, openSession:async()=>{}};
  assert.equal(canManageWorkspace(undefined), false);
  assert.equal(canManageWorkspace(base), false);
  assert.equal(canManageWorkspace({...base, chooseWorkspace:async()=>{}}), true);
  assert.equal(canManageWorkspace({...base, clearWorkspace:async()=>{}}), true);
  assert.equal(canManageWorkspace({...base, chooseWorkspace:async()=>{}, clearWorkspace:async()=>{}}), true);
});

test('workspace advertisement is strict and only a valid selected directory is exposed', () => {
  assert.deepEqual(workspaceCapability({supported:true}), {supported:true});
  assert.deepEqual(workspaceCapability({supported:true, selected:workspace}), {supported:true, selected:workspace});
  for (const value of [undefined, null, {supported:false}, {supported:'true'},
    {supported:true, selected:{id:'UPPER', label:'x'}},
    {supported:true, selected:{id:workspace.id, label:'C:/private'}},
    {supported:true, selected:{id:workspace.id, label:'..\\private'}},
    {supported:true, selected:{id:workspace.id, label:'x'.repeat(97)}},
    {supported:true, selected:{id:workspace.id, label:'bad\nname'}}]) {
    assert.equal(workspaceCapability(value), undefined);
  }
});

test('coding turns require a fresh matching workspace and other modes never carry it', () => {
  const current = {supported:true, selected:workspace};
  assert.equal(checkedWorkspace(workspace.id, 'coding', current, current), workspace.id);
  assert.equal(checkedWorkspace(undefined, 'coding', current, current), undefined);
  assert.throws(() => checkedWorkspace(workspace.id, 'simple', current, current), /工作区/);
  assert.throws(() => checkedWorkspace(workspace.id, 'coding', current, {supported:true}), /工作区/);
  assert.throws(() => checkedWorkspace(workspace.id, 'coding', {supported:true}, current), /工作区/);
  assert.throws(() => checkedWorkspace('random', 'coding', current, current), /工作区/);
});

test('native workspace actions are narrow, serialized, never writes through dispatch and refresh', async () => {
  let value = snapshot({workspace:{supported:true, selected:workspace}});
  const calls = [];
  const live = createHostClient(instance, {
    read: async () => value,
    dispatch: async intent => calls.push(intent),
    chooseWorkspace: async session => assert.equal(session, first.id),
    clearWorkspace: async (session, id) => {
      assert.equal(session, first.id); assert.equal(id, workspace.id);
      value = snapshot({workspace:{supported:true}});
    },
  }, {surface:'maya'});
  live.client.subscribe(() => {});
  await flush();
  assert.deepEqual(live.client.getSnapshot().workspace, {supported:true, selected:workspace});
  await live.client.chooseWorkspace(instance, first.id);
  await live.client.clearWorkspace(instance, first.id, workspace.id);
  assert.deepEqual(live.client.getSnapshot().workspace, {supported:true});
  assert.deepEqual(calls, []);
  await assert.rejects(live.client.clearWorkspace(instance, first.id, workspace.id));
  await assert.rejects(live.client.chooseWorkspace('wrong', first.id));
  live.dispose();
  await assert.rejects(live.client.chooseWorkspace(instance, first.id));
});

test('workspace intent cannot run while generating or without a host capability', async () => {
  const intents = [];
  const client = {
    instanceId:instance,
    getSnapshot:() => snapshot({workspace:{supported:true, selected:workspace},
      pending:{key:'run', input:'x', text:''}, canCancel:true}),
    subscribe:() => () => {},
  };
  client.chooseWorkspace = async (...args) => intents.push(['choose', ...args]);
  client.clearWorkspace = async (...args) => intents.push(['clear', ...args]);
  const running = client.getSnapshot();
  await assert.rejects(act(client, running, {kind:'chooseWorkspace'}));
  const idle = snapshot({workspace:{supported:true, selected:workspace}});
  client.getSnapshot = () => idle;
  await act(client, idle, {kind:'chooseWorkspace'});
  await act(client, idle, {kind:'clearWorkspace', workspaceId:workspace.id});
  assert.deepEqual(intents, [['choose',instance,first.id],['clear',instance,first.id,workspace.id]]);
  client.getSnapshot = () => snapshot();
  await assert.rejects(act(client, idle, {kind:'chooseWorkspace'}));
});

test('attempt-aware progress passes and verifies generation; legacy hosts keep two arguments', async t => {
  t.mock.timers.enable({apis:['Date','setTimeout'], now:1000});
  const args = [];
  const pending = {key:'run', input:'x', text:'', attempt:2};
  const handle = createHostClient(instance, {
    read: async () => snapshot({pending, canSend:false, canCancel:true}),
    readProgress: async (...values) => { args.push(values); return {
      instanceId:instance, sessionId:first.id, runKey:'run', attempt:2, text:'stream',
    }; },
    dispatch: async () => {},
    progressAttempts:true,
  }, {surface:'maya'});
  const {client, dispose} = handle;
  client.subscribe(() => {});
  await flush();
  t.mock.timers.tick(32);
  await flush();
  assert.equal(client.getSnapshot().pending.text, 'stream');
  assert.deepEqual(args, [[first.id, 'run', 2]]);
  dispose();

  const legacy = [];
  const old = createHostClient(instance, {
    read: async () => snapshot({pending, canSend:false, canCancel:true}),
    readProgress: async (...values) => {
      legacy.push(values);
      return {instanceId:instance, sessionId:first.id, runKey:'run', text:'legacy'};
    },
    dispatch: async () => {},
  }, {surface:'maya'});
  old.client.subscribe(() => {});
  await flush();
  t.mock.timers.tick(32);
  await flush();
  assert.deepEqual(legacy, []); // attempt-bearing runs stay on full snapshots
  old.dispose();
});

test('a capable host offers the project picker but only coding mode displays the selected workspace', async () => {
  // Node runs test files concurrently. Never load a stale or half-built portrait fixture.
  await build({
    configFile:false, logLevel:'error', base:'/assistant/', publicDir:false,
    build:{ssr:true, outDir:'.test-build/workspace-ssr', emptyOutDir:true,
      rollupOptions:{input:{Assistant:'src/Assistant.tsx'}}},
  });
  const {Assistant} = await import('../.test-build/workspace-ssr/Assistant.js');
  const storage = new Map([['dcc-buddy:conversation-mode:v1', 'coding']]);
  const store = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  globalThis.localStorage = store;
  globalThis.window = {localStorage: store, addEventListener() {}, removeEventListener() {}};
  globalThis.document = {documentElement:{dataset:{}}, visibilityState:'visible'};
  const client = {
    instanceId:instance,
    getSnapshot:() => snapshot({host:{id:'maya'}, workspace:{supported:true, selected:workspace}}),
    subscribe:() => () => {},
    send:async () => {}, cancel:async () => {}, createSession:async () => {}, openSession:async () => {},
    chooseWorkspace:async () => {}, clearWorkspace:async () => {},
  };
  const coding = renderToStaticMarkup(createElement(Assistant, {client}));
  assert.match(coding, /aria-label="更换工作区"/);
  assert.match(coding, /aria-label="移除工作区"/);
  assert.match(coding, /av-agent-project-label[^>]*>背包工程<\/span>/);
  storage.set('dcc-buddy:conversation-mode:v1', 'simple');
  const simple = renderToStaticMarkup(createElement(Assistant, {client}));
  assert.match(simple, /aria-label="选择项目"/);
  assert.doesNotMatch(simple, /背包工程|更换工作区|移除工作区/);
  storage.set('dcc-buddy:conversation-mode:v1', 'coding');
  client.getSnapshot = () => snapshot({host:{id:'maya'}});
  assert.doesNotMatch(renderToStaticMarkup(createElement(Assistant, {client})), /av-agent-project/);
  client.getSnapshot = () => snapshot({host:{id:'maya'}, workspace:{supported:true, selected:workspace},
    pending:{key:'run', input:'x', text:''}, canSend:false, canCancel:true});
  assert.match(renderToStaticMarkup(createElement(Assistant, {client})), /aria-label="更换工作区"[^>]*disabled/);
});

test('a late retry frame is discarded without disabling incremental replies', async t => {
  t.mock.timers.enable({apis:['Date','setTimeout'], now:1000});
  const pending = {key:'run', input:'x', text:'', attempt:2};
  let reads = 0, polls = 0;
  const live = createHostClient(instance, {
    read: async () => {reads++; return snapshot({pending});},
    progressAttempts:true,
    readProgress: async () => ({instanceId:instance, sessionId:first.id, runKey:pending.key,
      attempt:++polls === 1 ? 1 : 2, text:polls===1 ? 'stale' : 'fresh'}),
    dispatch:async()=>{},
  }, {surface:'maya'});
  t.after(live.dispose);
  live.client.subscribe(()=>{});
  await flush();
  t.mock.timers.tick(32); await flush();
  assert.equal(reads, 2);
  assert.equal(live.client.getSnapshot().pending.text, '');
  t.mock.timers.tick(48); await flush();
  assert.equal(live.client.getSnapshot().pending.text, 'fresh');
});

test('lost picker response rechecks the selection instead of exposing the old project', async t => {
  let state = snapshot({workspace:{supported:true, selected:workspace}});
  const live = createHostClient(instance, {
    read:async () => state, dispatch:async()=>{},
    clearWorkspace:async () => {
      state = snapshot({workspace:{supported:true}});
      throw new Error('lost response');
    },
  }, {surface:'maya'});
  t.after(live.dispose);
  live.client.subscribe(()=>{});
  await flush();
  await assert.rejects(live.client.clearWorkspace(instance, first.id, workspace.id));
  assert.deepEqual(live.client.getSnapshot().workspace, {supported:true});
});
