import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as nextTick } from 'node:timers/promises';
import { createHostClient } from '../.test-build/native-client.js';
import { assistantMounts } from '../.test-build/mount.js';
import { act, offline } from '../.test-build/client.js';

const instance = '00000000-0000-4000-8000-000000000005';
const surface = 'maya';
const first = {id:'one',agent_id:'dcc-assistant',updated_at:''};
const second = {...first,id:'two'};
function snapshot(patch = {}) {
  return {instanceId:instance,connected:true,agent:{id:first.agent_id},sessions:[first,second],
    sessionId:first.id,messages:[],canSend:true,canCreate:true,canCancel:false,...patch};
}
function fixture(t, read, dispatch = async () => {}, options = {surface}) {
  const result = createHostClient(instance,{read,dispatch},options);
  t.after(result.dispose);
  return result;
}

test('native bootstrap takes over one static mount in either load order and retires prior subscriptions', async () => {
  const history = [];
  const render = (root,client)=>{
    history.push(client);
    const stop = client?.subscribe(()=>{});
    return () => { stop?.(); history.push('unmount'); };
  };
  const mounts = assistantMounts(render);
  const shell = assistantMounts(render);
  const root = {};
  const old = shell.mountAssistant(root);
  const bridge = {read:async ()=>snapshot(),dispatch:async()=>{}};
  const close = mounts.mountHostAssistant(root,instance,bridge,{surface:'unreal'});
  const late = shell.mountAssistant(root);
  await nextTick();
  assert.equal(history.length,3);
  assert.equal(history[1], 'unmount');
  const client = history[2];
  assert.equal(client.getSnapshot().host.id, 'unreal');
  old(); late();
  assert.equal(client.getSnapshot().connected,true);
  close(); close();
  assert.equal(history.length,4);
  assert.equal(client.getSnapshot(),offline());
  await assert.rejects(client.send(instance,'one','stale'));
  assert.throws(()=>mounts.mountHostAssistant(root,instance,bridge,{surface:'unknown'}));
});

test('native SDK read and four mutation shapes are scoped and refreshed, including active cancellation', async t => {
  let value = snapshot({sessionId:null,messages:[{id:'old',content:'PRIVATE',role:'assistant'}]});
  const calls=[];
  const {client} = fixture(t,async()=>value,async intent => {
    calls.push(intent);
    if (intent.type === 'createSession') value = snapshot();
    if (intent.type === 'openSession') value = snapshot({sessionId:intent.sessionId});
    if (intent.type === 'send') value = snapshot({sessionId:'two',pending:{key:'run',input:'Hello',text:'Visible'},canCancel:true});
    if (intent.type === 'cancel') value = snapshot({sessionId:'two'});
  });
  client.subscribe(()=>{});
  await nextTick();
  assert.equal(client.getSnapshot().messages.length,0);
  assert.equal(client.getSnapshot().canSend,false);
  const apply = intent => act(client,client.getSnapshot(),intent);
  await apply({kind:'create'});
  await apply({kind:'open',id:'two'});
  await apply({kind:'send',text:' Hello '});
  assert.equal(client.getSnapshot().canSend,false);
  await assert.rejects(client.cancel(instance,'two','wrong'));
  await apply({kind:'cancel'});
  assert.deepEqual(calls,[
    {type:'createSession',agentId:'dcc-assistant'}, {type:'openSession',sessionId:'two'},
    {type:'send',sessionId:'two',text:'Hello'}, {type:'cancel',sessionId:'two',runKey:'run'},
  ]);
  assert.equal(client.returnHostFocus,undefined);
  await assert.rejects(client.send(instance,'two','x'.repeat(32769)));
  await assert.rejects(client.send('wrong','two','no'));
  assert.equal(calls.length,4);
});

test('native registration and session mismatches disconnect without accepting a replacement identity', async t => {
  for(const value of [null,{},snapshot({connected:false}),snapshot({instanceId:'wrong'}),
    snapshot({sessions:[{...first,agent_id:'other'}]}),snapshot({host:{id:'nuke'}}),
    snapshot({pending:{key:'',input:'x',text:''}}),snapshot({agent:undefined})]) {
    const {client,dispose} = fixture(t,async()=>value);
    client.subscribe(()=>{});
    await nextTick();
    assert.equal(client.getSnapshot(),offline());
    dispose();
  }
});

test('a refresh before dispatch can revoke a capability, and teardown ignores delayed native reads', async t => {
  let resolve;
  let reads=0, writes=0;
  const {client,dispose}=fixture(t,async()=>++reads===1?snapshot():new Promise(r=>{resolve=r;}),async()=>{writes++;});
  const stop=client.subscribe(()=>{});
  await nextTick();
  stop();
  client.subscribe(()=>{});
  await nextTick();
  const write=client.send(instance,'one','draft');
  resolve(snapshot({canSend:false}));
  await assert.rejects(write);
  assert.equal(writes,0);
  const late=fixture(t,()=>new Promise(r=>{resolve=r;}));
  late.client.subscribe(()=>{});
  await nextTick();
  late.dispose();
  resolve(snapshot());
  await nextTick();
  assert.equal(late.client.getSnapshot(),offline());
  dispose();
});

test('cancel rechecks attempt after an in-flight read, including missing and zero generations', async t => {
  for (const [previous,next,allowed] of [[2,3,false],[0,undefined,false],[undefined,0,false],[2,2,true],[undefined,undefined,true]]) {
    const running=attempt=>snapshot({pending:{key:'same',input:'ok',text:'',attempt},canCancel:true});
    const gate=Promise.withResolvers();
    let reads=0;
    const sent=[];
    const {client,dispose}=fixture(t,async()=>++reads===1?running(previous):gate.promise,async intent=>sent.push(intent));
    const stop=client.subscribe(()=>{});
    await nextTick();
    const rendered=client.getSnapshot();
    stop();
    client.subscribe(()=>{});
    await nextTick();
    const cancel=act(client,rendered,{kind:'cancel'});
    assert.equal(sent.length,0);
    gate.resolve(running(next));
    if (allowed) await cancel;
    else await assert.rejects(cancel);
    assert.deepEqual(sent,allowed?[{type:'cancel',sessionId:'one',runKey:'same'}]:[]);
    dispose();
  }
});

test('matching appearance follows the host, never an unrelated surface or an arbitrary focus command', async t => {
  const focus=[];
  const bridge={
    read:async()=>snapshot({host:{id:'Autodesk Maya 2026',theme:'light',fontSize:16}}),
    dispatch:async()=>assert.fail('focus is not a bridge intent'),
    returnHostFocus:async(...args)=>focus.push(args),
  };
  const {client,dispose}=createHostClient(instance,bridge,{surface,appearance:{id:'nuke',theme:'dark'}});
  t.after(dispose);
  client.subscribe(()=>{});
  await nextTick();
  assert.deepEqual(client.getSnapshot().host,{id:'maya',theme:'light',fontSize:16});
  await act(client,client.getSnapshot(),{kind:'returnFocus'});
  await assert.rejects(client.returnHostFocus(instance,'unapproved'));
  assert.deepEqual(focus,[[instance,'viewport']]);
});
