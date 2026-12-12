import assert from 'node:assert/strict';
import test from 'node:test';
import { act, offline } from '../.test-build/client.js';
import { setImmediate as nextTick } from 'node:timers/promises';
import { createHostClient } from '../.test-build/native-client.js';
import { composerSource, prepareTurn, selectionError } from '../.test-build/composer.js';
import { findHandoff, handoffIds, scopedHandoffs } from '../.test-build/handoff.js';
import { here, maya, unreal, incoming, caps, current, session, empty, blank, source, view, uuid } from './handoff-fixture.mjs';

test('only a bound full UUID admits handoffs, including peers with the same short ID and DCC', () => {
  const self = {...maya, id:uuid(111), instanceId:here.instanceId.toUpperCase(), pid:here.pid};
  const next = {...maya, id:uuid(222), instanceId:uuid(333), pid:555};
  const snapshot = {...caps, targets:[self, maya, next, unreal]};
  const scoped = scopedHandoffs(snapshot, here.instanceId);
  assert.deepEqual(scoped.targets, [maya, next, unreal]);
  assert.deepEqual(scoped.handoffs, [incoming]);
  assert.equal(scoped.lastHandoff, caps.lastHandoff);
  for (const id of [undefined, '', here.instanceId.slice(0, 8), '00000000-0000-0000-0000-000000000000']) {
    assert.deepEqual(scopedHandoffs(snapshot, id), {});
  }
  assert.equal(composerSource(snapshot, [], undefined, here.instanceId), undefined);
  assert.deepEqual(composerSource(caps, [current,session], current).references, [session]);
  assert.equal(composerSource(caps, [current,session], current).capabilities.targets, undefined);
});

test('empty-note records retain broker provenance and legacy summaries remain selectable', async () => {
  const legacy = {
    id:incoming.id, source:incoming.source,target:here, label:incoming.label, detail:incoming.detail,
    sha256:incoming.sha256, note:'legacy text stored by the broker',
  };
  const legacyReceipt = {id:uuid(50),label:unreal.label,detail:unreal.detail,sha256:'b'.repeat(64)};
  const previous = composerSource({...caps,handoffs:[legacy],lastHandoff:legacyReceipt},[current],current,here.instanceId);
  assert.deepEqual(previous.capabilities.lastHandoff,legacyReceipt);
  assert.equal(previous.capabilities.handoffs[0].note,'');
  assert.equal(source.capabilities.handoffs[0].note,'');
  assert.equal(source.capabilities.handoffs[0].contextId,'source-session-2024');
  assert.equal(source.capabilities.lastHandoff.kind,'handoff');
  const ids = {handoffId:incoming.id};
  const choice = findHandoff(previous.capabilities,ids);
  assert.deepEqual(await prepareTurn('本地问题',{...empty,...ids},()=>source,choice),{...blank,...ids});
  for (const change of [{recordId:uuid(765)}, {clientId:unreal.instanceId}, {kind:'message'}, {contextId:1}]) {
    const invalid = scopedHandoffs({handoffs:[{...incoming,...change}],lastHandoff:{...caps.lastHandoff,...change}},here.instanceId);
    assert.deepEqual(invalid.handoffs,[]);
    assert.equal(invalid.lastHandoff,undefined);
  }
});

test('the server resolves the ID; extra snapshot fields never enter either send boundary', async t => {
  const sent = [];
  const local = {instanceId:here.instanceId, getSnapshot:()=>view, send:async(...args)=>sent.push(args)};
  const file = new File(['本地文本'],'local.txt');
  const context = await prepareTurn('检查',{...empty,handoffId:incoming.id,files:[file],skill:'maya-scene'},()=>source);
  const withMetadata = {...context,...incoming,note:'never forward the original message'};
  await act(local,view,{kind:'send',text:'检查',context:withMetadata});
  assert.deepEqual(sent,[[here.instanceId,current.id,'检查',context]]);
  const calls = [];
  const connection = createHostClient(here.instanceId,{read:async()=>view,dispatch:async intent=>calls.push(intent)}, {surface:'maya'});
  t.after(connection.dispose);
  connection.client.subscribe(()=>{});
  await nextTick();
  await connection.client.send(here.instanceId,current.id,'检查',withMetadata);
  assert.deepEqual(calls,[{type:'send',sessionId:current.id,text:'检查',context:{
    ...blank,handoffId:incoming.id,skillIds:['maya-scene'],
    attachments:[{name:'local.txt',mimeType:'text/plain',encoding:'text',data:'本地文本'}],
  }}]);
});

test('corrupt, ambiguous, self-sent and misdirected rows cannot be selected', () => {
  for (const change of [{id:'short'}, {instanceId:'142aeb98'}, {pid:0}, {pid:1.5}, {pid:'123'},
    {label:[]}, {detail:null}, {dccType:''}, {id:uuid(2).replaceAll('-','')}]) {
    assert.deepEqual(scopedHandoffs({targets:[{...maya, ...change}]}, here.instanceId).targets, []);
  }
  for (const change of [{source:here}, {target:maya}, {target:null}, {source:{...maya, pid:0}},
    {id:'bad'}, {note:'界'.repeat(683)}, {sha256:'f'.repeat(63)}, {sha256:'z'.repeat(64)}]) {
    assert.deepEqual(scopedHandoffs({handoffs:[{...incoming, ...change}]}, here.instanceId).handoffs, []);
  }
  const scoped = scopedHandoffs({
    targets:[null, maya, {...unreal,id:maya.id}, {...maya,id:uuid(212)}],
    handoffs:[incoming, {...incoming,sha256:'b'.repeat(64)}, null],
    lastHandoff:{...caps.lastHandoff,sha256:'bad'},
  }, here.instanceId);
  assert.deepEqual(scoped.targets.map(row=>row.id), [uuid(212)]);
  assert.deepEqual(scoped.handoffs, []);
  assert.equal(scoped.lastHandoff, undefined);
  assert.deepEqual(scopedHandoffs({targets:{}, handoffs:'not an array'}, here.instanceId), {});
});

test('ordinary turns are unchanged and a handoff emits exactly one opaque UUID with no host data', async () => {
  assert.equal(await prepareTurn('普通问题', empty, ()=>source), undefined);
  const legacy = await prepareTurn('普通引用', {...empty, references:[session.id], skill:'maya-scene'}, ()=>source);
  assert.deepEqual(legacy, {...blank, referenceSessionIds:[session.id], skillIds:['maya-scene']});
  for (const ids of [{handoffTargetId:maya.id}, {handoffTargetId:unreal.id}, {handoffId:incoming.id}]) {
    assert.deepEqual(handoffIds(findHandoff(source.capabilities, ids)), ids);
    assert.deepEqual(await prepareTurn('请核对场景', {...empty,...ids}, ()=>source), {...blank,...ids});
  }
  for (const ids of [
    {handoffTargetId:maya.instanceId}, {handoffTargetId:maya.id.slice(0,8)}, {handoffId:''},
    {handoffId:null}, {handoffTargetId:maya.id, handoffId:incoming.id},
  ]) {
    await assert.rejects(prepareTurn('说明', {...empty,...ids}, ()=>source), /交接/);
  }
});

test('outbound notes are limited by UTF-8 bytes and checked before any file read', async () => {
  const target = {...empty,handoffTargetId:maya.id};
  const exact = '中'.repeat(680) + '😀😀';
  assert.equal(new TextEncoder().encode(exact).length, 2048);
  assert.deepEqual(await prepareTurn(exact, target, ()=>source), {...blank,handoffTargetId:maya.id});
  await assert.rejects(prepareTurn(exact+'a',target,()=>source), /2048/);
  await assert.rejects(prepareTurn('   ',target,()=>source), /交接/);
  const file = new File(['abc'],'note.txt');
  file.arrayBuffer = () => assert.fail('must not read a disallowed file');
  for (const mix of [{files:[file]}, {files:[new File(['a'],'preview.png',{type:'image/png'})]},
    {references:[session.id]}, {skill:'maya-scene'}]) {
    assert.match(selectionError(source,{...target,...mix}), /发给实例/);
    await assert.rejects(prepareTurn('交接',{...target,...mix},()=>source), /发给实例/);
  }
});

test('incoming data needs an explicit, repeatable selection and permits a local Skill and UTF-8 file', async () => {
  const selection = {...empty,handoffId:incoming.id,skill:'maya-scene'};
  const text = '当前实例'.repeat(600);
  for (let i=0;i<2;i++) {
    assert.deepEqual(await prepareTurn(text,selection,()=>source), {...blank,skillIds:['maya-scene'],handoffId:incoming.id});
  }
  const file = new File(['本地文件'],'local.txt');
  const result = await prepareTurn('检查',{...selection, files:[file]},()=>source);
  assert.equal(result.attachments[0].data,'本地文件');
  assert.equal(result.handoffId,incoming.id);
  assert.deepEqual(Object.keys(result).sort(), ['attachments','handoffId','referenceSessionIds','skillIds']);
  for (const mix of [{references:[session.id]}, {files:[new File(['a'],'x.webp',{type:'image/webp'})]}]) {
    await assert.rejects(prepareTurn('检查',{...selection,...mix},()=>source), /引用交接/);
  }
});

test('revocation and replacement during preparation reject instead of sending an ordinary draft', async () => {
  const removed = {...caps,targets:[],handoffs:[]};
  for (const ids of [{handoffTargetId:maya.id}, {handoffId:incoming.id}]) {
    const selected = findHandoff(source.capabilities, ids);
    for (const next of [undefined, composerSource(removed, [current],current,here.instanceId),
      {capabilities:{targets:[{...maya,id:uuid(900)}],handoffs:[{...incoming,sha256:'d'.repeat(64)}]}}]) {
      let latest = source;
      const turn = prepareTurn('不要丢失草稿',{...empty,...ids},()=>latest,selected);
      latest = next;
      await assert.rejects(turn,/交接/);
    }
  }
  const selected = findHandoff(caps,{handoffTargetId:maya.id});
  await assert.rejects(prepareTurn('失效',empty,()=>source,selected), /交接/);
  const file = new File(['x'],'a.txt');
  let release;
  file.arrayBuffer = () => new Promise(resolve=>{ release=resolve; });
  let latest = source;
  const turn = prepareTurn('检查',{...empty,files:[file],handoffId:incoming.id},()=>latest);
  latest = undefined;
  release(new Uint8Array([97]).buffer);
  await assert.rejects(turn,/交接/);
});

test('reordering online instances leaves the chosen handle pinned to the original mount', async () => {
  const latest = {...view,composer:{...caps,targets:[unreal,maya]}};
  const calls = [];
  const client = {instanceId:here.instanceId, getSnapshot:()=>latest, send:async(...args)=>calls.push(args)};
  const context = {...blank,handoffTargetId:maya.id};
  await act(client,view,{kind:'send',text:'同类实例',context});
  assert.deepEqual(calls,[[here.instanceId,current.id,'同类实例',context]]);
});

test('a late send checks both the rendered and latest scope, generation, peer and digest', async () => {
  let latest = view;
  const calls = [];
  const client = {instanceId:here.instanceId, getSnapshot:()=>latest, send:async(...args)=>calls.push(args)};
  for (const [ids,next] of [
    [{handoffTargetId:maya.id}, {composer:undefined}],
    [{handoffTargetId:maya.id}, {composer:{...caps,targets:[{...maya,id:uuid(188)}]}}],
    [{handoffTargetId:maya.id}, {composer:{...caps,targets:[{...maya,pid:900}]}}],
    [{handoffTargetId:maya.id}, {composer:{...caps,targets:[{...maya,instanceId:uuid(111)}]}}],
    [{handoffId:incoming.id}, {composer:{...caps,handoffs:[]}}],
    [{handoffId:incoming.id}, {composer:{...caps,handoffs:[{...incoming,source:unreal}]}}],
    [{handoffId:incoming.id}, {composer:{...caps,handoffs:[{...incoming,contextId:'replaced'}]}}],
    [{handoffId:incoming.id}, {composer:{...caps,handoffs:[{...incoming,sha256:'e'.repeat(64)}]}}],
    [{handoffId:incoming.id}, {sessionId:session.id}],
    [{handoffId:incoming.id}, {instanceId:unreal.instanceId}],
  ]) {
    latest = {...view,...next};
    await assert.rejects(act(client,view,{kind:'send',text:'草稿',context:{...blank,...ids}}));
  }
  latest = view;
  await assert.rejects(act(client,{...view,composer:undefined},
    {kind:'send',text:'草稿',context:{...blank,handoffTargetId:maya.id}}));
  assert.deepEqual(calls, []);
});

test('typed transport performs one local send per explicit action and never auto-consumes an inbox', async t => {
  const calls = [];
  let snapshot = {...view,composer:{...caps,lastHandoff:undefined}};
  const connection = createHostClient(here.instanceId,{
    read:async()=>structuredClone(snapshot),
    dispatch:async intent=>{ calls.push(intent); snapshot=view; },
  }, {surface:'maya'});
  t.after(connection.dispose);
  const {client} = connection;
  connection.client.subscribe(()=>{});
  await nextTick();
  assert.deepEqual(calls, []);
  const send = (text,context) => act(client,client.getSnapshot(),{kind:'send',text,context});
  await send(' 普通消息 ');
  await send(' 交接说明 ',{...blank,handoffTargetId:unreal.id});
  assert.deepEqual(client.getSnapshot().composer.lastHandoff,caps.lastHandoff);
  await send('本地引用',{...blank,handoffId:incoming.id,skillIds:['maya-scene']});
  assert.deepEqual(calls,[
    {type:'send',sessionId:current.id,text:'普通消息'},
    {type:'send',sessionId:current.id,text:'交接说明',context:{...blank,handoffTargetId:unreal.id}},
    {type:'send',sessionId:current.id,text:'本地引用',context:{...blank,handoffId:incoming.id,skillIds:['maya-scene']}},
  ]);
  for (const bad of [
    {handoffTargetId:maya.id,skillIds:['maya-scene']},
    {handoffTargetId:maya.id,attachments:[{mimeType:'text/plain',encoding:'text'}]},
    {handoffTargetId:maya.id,handoffId:incoming.id}, {handoffId:incoming.id,referenceSessionIds:[session.id]},
    {handoffId:incoming.id,attachments:[{mimeType:'image/png',encoding:'base64'}]},
    {handoffId:incoming.id,skillIds:['foreign']}, {handoffTargetId:uuid(920)},
  ]) await assert.rejects(client.send(here.instanceId,current.id,'交接',{...blank,...bad}));
  await assert.rejects(client.send(here.instanceId,session.id,'其他会话',{...blank,handoffId:incoming.id}));
  await assert.rejects(client.send(unreal.instanceId,current.id,'错误路由',{...blank,handoffId:incoming.id}));
  connection.dispose();
  assert.equal(client.getSnapshot(),offline());
  await assert.rejects(send('旧草稿',{...blank,handoffTargetId:maya.id}));
  assert.equal(calls.length,3);
});

test('a pending native read can revoke a turn after the UI has validated the draft', async t => {
  const cases = [
    [{handoffTargetId:maya.id}, {targets:[{...maya,pid:maya.pid+1}]}],
    [{handoffTargetId:maya.id}, {targets:[{...maya,instanceId:unreal.instanceId}]}],
    [{handoffId:incoming.id}, {handoffs:[{...incoming,sha256:'e'.repeat(64)}]}],
    [{handoffId:incoming.id}, {handoffs:[]}],
    [{skillIds:['maya-scene']}, {skills:[]}],
    [{attachments:[{name:'scene.ma',mimeType:'text/plain',encoding:'text',data:'场景'}]}, {attachmentBytes:4}],
    [{attachments:[{name:'image.png',mimeType:'image/png',encoding:'base64',data:'YWJj'}]}, {imageBytes:2}],
    [{referenceSessionIds:[session.id]}, {}, [current]],
  ];
  for (const [ids, changes, sessions = view.sessions] of cases) {
    let release, reads = 0;
    const writes = [];
    const {client, dispose} = createHostClient(here.instanceId, {
      read: async () => ++reads === 1 ? view : new Promise(resolve => { release = resolve; }),
      dispatch: async intent => writes.push(intent),
    }, {surface:'maya'});
    t.after(dispose);
    const unsubscribe = client.subscribe(()=>{});
    await nextTick();
    const rendered = client.getSnapshot();
    unsubscribe();
    client.subscribe(()=>{});
    await nextTick();
    const sending = act(client,rendered,{kind:'send',text:'保留草稿',context:{...blank,...ids}});
    release({...view, sessions, composer:{...caps,...changes}});
    await assert.rejects(sending);
    assert.deepEqual(writes,[]);
    assert.equal(reads,2);
    dispose();
  }
});

test('idle JSON polls keep picker identity and a failed mutation refreshes capabilities', async t => {
  let next = view, updates = 0, reads = 0;
  const {client,dispose} = createHostClient(here.instanceId, {
    read:async()=>{ reads++; return structuredClone(next); },
    dispatch:async intent=>{
      if (intent.type === 'send') {
        next = {...view, composer:{...caps,targets:[]}};
        throw Error('rejected by fixture');
      }
    },
  }, {surface:'maya'});
  t.after(dispose);
  client.subscribe(()=>{ updates++; });
  await nextTick();
  const before = client.getSnapshot();
  await client.openSession(here.instanceId, current.id);
  assert.equal(before,client.getSnapshot());
  assert.equal(updates,1);
  const send = () => client.send(here.instanceId,current.id,'交接',{...blank,handoffTargetId:maya.id});
  await assert.rejects(send(), /rejected by fixture/);
  assert.equal(updates,2);
  assert.deepEqual(client.getSnapshot().composer.targets,[]);
  await assert.rejects(send(),/交接/);
  assert.equal(reads,3);
});

test('native sends project only authorized attachment fields and reject stale or malformed context', async t => {
  const calls = [];
  const {client, dispose} = createHostClient(here.instanceId, {
    read:async()=>({...view,composer:{...caps,handoffs:[{...incoming,note:'private legacy note'}]}}),
    dispatch:async intent => calls.push(intent),
  }, {surface:'maya'});
  t.after(dispose);
  client.subscribe(()=>{});
  await nextTick();
  assert.equal(client.getSnapshot().composer.handoffs[0].note,'');
  const text = {name:'note.txt',mimeType:'text/plain',encoding:'text',data:'你好'};
  const image = {name:'ref.png',mimeType:'image/png',encoding:'base64',data:'iVBORw=='};
  const send = patch => client.send(here.instanceId,current.id,'问题',{...blank,...patch});
  await send({attachments:[{...text,path:'private'},image],referenceSessionIds:[session.id],
    skillIds:['maya-scene'],extra:'private'});
  assert.deepEqual(calls, [{type:'send',sessionId:current.id,text:'问题',context:{
    attachments:[text,image],referenceSessionIds:[session.id],skillIds:['maya-scene'],
  }}]);
  for (const patch of [
    {attachments:[image,image]}, {attachments:Array(9).fill(text)}, {attachments:null},
    {attachments:[{...text,name:'../note.txt'}]}, {attachments:[{...text,data:'a'.repeat(3001)}]},
    {attachments:[{...image,mimeType:'image/svg+xml'}]}, {attachments:[{...image,data:'bad='+'='}]},
    {referenceSessionIds:[current.id]}, {referenceSessionIds:[session.id,session.id]},
    {referenceSessionIds:['foreign']}, {skillIds:['unadvertised']}, {skillIds:['maya-scene','maya-scene']},
  ]) await assert.rejects(send(patch));
  await assert.rejects(client.send(here.instanceId,current.id,'文'.repeat(5500)),/16 KiB/);
  assert.equal(calls.length,1);
});
