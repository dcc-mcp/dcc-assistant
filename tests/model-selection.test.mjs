import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as flush} from 'node:timers/promises';
import {createHostClient} from '../.test-build/native-client.js';
import {act} from '../.test-build/client.js';
import {modelSelection} from '../.test-build/model-selection.js';
import {createElement} from 'react';
import {build} from 'vite';
import {renderToStaticMarkup} from 'react-dom/server';

const instance = '11111111-2222-4333-8444-555555555555';
const session = {id: 'one', agent_id: 'agent', updated_at: ''};
const menu = {current:'first', models:['first','second']};
const intent = {kind:'selectModel', expectedModelId:'first', modelId:'second'};

function view(selection = menu, patch = {}) {
  return {instanceId:instance, connected:true, agent:{id:'agent'}, sessions:[session], sessionId:session.id,
    messages:[{id:'msg',role:'user',content:'test'}], canSend:true, canCreate:true, canCancel:false,
    ...(selection ? {modelSelection:selection} : {}), ...patch};
}

async function fixture(t, change) {
  let current = view();
  const writes = [];
  const client = createHostClient(instance, {
    read: async () => current,
    dispatch: async () => { throw new Error('model changes may not use generic dispatch'); },
    ...(change ? {selectModel: async (...args) => {
      writes.push(args);
      current = change(current, ...args);
    }} : {}),
  }, {surface:'blender'});
  t.after(client.dispose);
  client.client.subscribe(() => {});
  await flush();
  return {client:client.client, writes};
}

test('menu accepts only explicit model IDs and never exposes provider configuration', () => {
  assert.deepEqual(modelSelection({...menu, providerConfig: {private:true}}), menu);
  for (const models of [[], ['same','same'], ['bad value'], ['https://example.invalid'], ['@default'], [null]]) {
    assert.equal(modelSelection({current:'@default', models}), undefined);
  }
  assert.equal(modelSelection({current:'missing',models:['a']}), undefined);
});

test('changing the current model preserves the host, conversation and messages', async t => {
  const {client,writes} = await fixture(t,(before,_session,id) =>
    ({...before,modelSelection:{...menu,current:id}}));
  const before=client.getSnapshot();
  await act(client,before,intent);
  const after=client.getSnapshot();
  assert.equal(after.modelSelection.current,'second');
  assert.equal(after.sessionId,before.sessionId);
  assert.equal(after.instanceId,instance);
  assert.deepEqual(after.messages,before.messages);
  assert.deepEqual(writes,[['one','second','first']]);
  await assert.rejects(act(client,before,intent));
  assert.equal(writes.length,1);
  await act(client,after,{...intent,modelId:'@default',expectedModelId:'second'});
  assert.equal(client.getSnapshot().modelSelection.current,'@default');
});

test('legacy bridges hide the selector and unavailable or busy menus cannot write', async t => {
  const legacy=await fixture(t);
  assert.equal(legacy.client.getSnapshot().modelSelection, undefined);
  await assert.rejects(act(legacy.client,legacy.client.getSnapshot(),intent));
  const {client,writes}=await fixture(t,before=>before);
  const before=client.getSnapshot();
  await assert.rejects(act(client,before,{...intent,modelId:'unknown'}));
  await assert.rejects(act(client,{...before,pending:{key:'inflight'}},intent));
  await assert.rejects(act(client,{...before,sessionId:'other'},intent));
  assert.deepEqual(writes,[]);
  await assert.rejects(act(client,before,intent), /not confirmed/);
  assert.equal(writes.length,1);
});

test('the session model picker renders only for a capable host and disables while busy', async () => {
  await build({
    configFile:false, logLevel:'error', base:'/assistant/', publicDir:false,
    build:{ssr:true, outDir:'.test-build/model-selection-ssr', emptyOutDir:true,
      rollupOptions:{input:{Assistant:'src/Assistant.tsx'}}},
  });
  const {Assistant} = await import('../.test-build/model-selection-ssr/Assistant.js');
  const store = new Map();
  globalThis.localStorage = {getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value)};
  globalThis.window = {localStorage: globalThis.localStorage, addEventListener() {}, removeEventListener() {}};
  globalThis.document = {documentElement:{dataset:{}}, visibilityState:'visible'};
  const base = {
    instanceId:instance,
    subscribe:() => () => {},
    send:async () => {}, cancel:async () => {}, createSession:async () => {}, openSession:async () => {},
  };
  const render = (selection, patch = {}) => renderToStaticMarkup(createElement(Assistant, {client:{
    ...base, ...(selection ? {selectModel:async () => {}} : {}),
    getSnapshot:() => view(selection, patch),
  }}));
  const selectTag = html => html.match(/<select[^>]*aria-label="当前会话模型"[^>]*>/u)?.[0] ?? '';

  assert.doesNotMatch(render(undefined), /当前会话模型/);
  const idle = render(menu);
  assert.match(idle, /<label class="dc-panel-model"[^>]*>[^]*?<select[^>]*aria-label="当前会话模型"[^]*?<\/select>[^]*?<\/label>/);
  assert.match(idle, /<option value="@default">运行时默认<\/option>/);
  assert.match(idle, /<option value="first" selected="">first<\/option>/);
  assert.match(idle, /<option value="second">second<\/option>/);
  assert.doesNotMatch(selectTag(idle), /disabled/);
  assert.match(selectTag(render(menu, {canSend:false})), /disabled/);
  assert.match(selectTag(render(menu, {pending:{key:'run', input:'x', text:''}, canCancel:true, canSend:false})), /disabled/);
});
