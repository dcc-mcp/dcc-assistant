import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createHostClient} from '../.test-build/native-client.js';
import {WorkbenchInputs, connectInputs, inputAction, inputFeatures, projectChoice, currentLink} from '../.test-build/workbench-input.js';

const recordingId=randomUUID();
const start={action:'start',recordingId,language:'zh-CN'};
const capabilities={folder:true,languages:['zh-CN']};
const response=(state='listening')=>({state,recordingId,text:'',partial:'检查'});
const folder={action:'pickFolder'};
const message=input=>({id:randomUUID(),input});
const binding={port:41007,hostPid:91,version:1,dccType:'maya',webSha256:'c'.repeat(64),instanceId:randomUUID()};
const view=()=>({connected:true,instanceId:binding.instanceId,agent:{id:'lead'},sessions:[],workbench:binding});

test('linked native inputs accept no URL, file path, session id, grant, extra command or capability probe from a frame',()=>{
  assert.deepEqual(inputFeatures(capabilities),capabilities);
  assert.deepEqual(inputAction(start),start);
  for(const other of [null,{},[],{action:'capabilities'}, {action:'start',recordingId}, {...start,language:'de'},
    {...folder,path:'D:/secret'}, {...folder,port:1234}, {...start,sessionId:'shadow'}, {...start,grant:true},
    {action:'read',recordingId:'bad'}, {action:'finish',recordingId,language:'zh-CN'}, {action:'invoke',name:'pick_folder'}]){
    assert.equal(inputAction(other),undefined);
  }
  for(const value of [{folder:1,languages:[]},{...capabilities,token:'secret'},{folder:false,languages:['zh-CN','zh-CN']}])
    assert.equal(inputFeatures(value),undefined);
});

test('only a value selected by a local directory dialog can return to the linked workbench',()=>{
  for(const directory of [null,'D:\\Assets\\角色 01','C:/Scene A']){
    assert.deepEqual(projectChoice({directory}),{directory});
  }
  for(const directory of [true,'../Other','/etc','C:/Users/../private','\\\\server\\item','\\\\?\\C:\\x','C:/x:y',
      'D:/a\u0000','D:/NUL','C:/','D:/hidden.','/','C:/ /path','C:/x\\..\\other','C:/x//folder','C:/foo|bar']){
    assert.equal(projectChoice({directory}),undefined);
  }
  assert.equal(projectChoice({directory:'D:/private',grant:'unsafe'}),undefined);
});

test('native picker requires explicit activation, deduplicates calls and discards late results on rotation',async()=>{
  let verified=true,activated=false,resolve;
  let calls=0;
  const gate=new WorkbenchInputs(capabilities,()=>{calls++;return new Promise(r=>resolve=r)},()=>verified,()=>activated);
  const first=message(folder);
  assert.equal(await gate.run(first),undefined);
  activated=true;
  assert.equal(await gate.run(first),undefined);
  assert.equal(calls,0);
  const pending=gate.run(message(folder));
  assert.equal(await gate.run(message(folder)),undefined);
  verified=false;
  resolve({directory:'C:/Project'});
  assert.equal(await pending,undefined);
  assert.equal(calls,1);
});

test('a single trusted recording can only be controlled by its original frame and is stopped on teardown',async()=>{
  const requests=[];
  let active=false;
  const gate=new WorkbenchInputs(capabilities, async input=>{
    requests.push(input); return {...response(),hidden:'not public'};
  },()=>true,()=>active);
  assert.equal(await gate.run(message(start)),undefined);
  active=true;
  assert.equal(await gate.run(message({...start,language:'en-US'})),undefined);
  assert.deepEqual(await gate.run(message(start)),response());
  assert.equal(await gate.run(message(folder)),undefined);
  assert.equal(await gate.run(message({...start,recordingId:randomUUID()})),undefined);
  assert.equal(await gate.run(message({action:'read',recordingId:randomUUID()})),undefined);
  active=false;
  assert.deepEqual(await gate.run(message({action:'read',recordingId})),response());
  gate.dispose();
  assert.equal(await gate.run(message(start)),undefined);
  assert.deepEqual(requests,[start,{action:'read',recordingId},{action:'cancel',recordingId}]);
});

test('grant, registration and peer must still be current to issue a channel',async t=>{
  const snapshot=view();
  let listener;
  const target={postMessage() {throw Error('unverified frame');}};
  const frame={contentWindow:target};
  const sent=[];
  const client={instanceId:binding.instanceId,getSnapshot:()=>snapshot,workbenchInput:async input=>{sent.push(input);return capabilities}};
  const origin='http://127.0.0.1:41007';
  const frameId=randomUUID();
  const event={origin,source:target,isTrusted:true,data:{type:'dcc-buddy:workbench-connect',version:1,
    frameId,instanceId:binding.instanceId,hostPid:91}};
  const previous=globalThis.window;
  globalThis.window={addEventListener:(_,fn)=>{listener=fn},removeEventListener:()=>{listener=null}};
  const release=connectInputs(frame,binding,client,origin,()=>true);
  t.after(()=>{
    release();
    if(previous===undefined)delete globalThis.window;else globalThis.window=previous;
  });
  for(const changes of [{source:{}},{isTrusted:false},{origin:'http://localhost:41007'},
    {data:{...event.data,token:'unsafe'}},{data:{...event.data,hostPid:99}},{data:{...event.data,frameId:'bad'}}]){
    await listener({...event,...changes});
  }
  assert.equal(sent.length,0);
  for(const patch of [{hostPid:89},{port:1},{dccType:'unreal'},{webSha256:'e'.repeat(64)},{instanceId:randomUUID()}]){
    snapshot.workbench={...binding,...patch};
    assert.equal(currentLink(client,binding),false);
    await listener(event);
  }
  assert.equal(sent.length,0);
  snapshot.workbench=binding;
  target.postMessage=(data,destination,ports)=>{
    assert.equal(destination,origin);
    assert.deepEqual(data,{...event.data,type:'dcc-buddy:workbench-connected',capabilities});
    assert.equal(ports.length,1);
    ports[0].close();
  };
  await listener(event);
  await listener(event);
  assert.deepEqual(sent,[{action:'capabilities',version:1,webSha256:binding.webSha256,port:binding.port,frameId}]);
});

test('a late folder result is not delivered after the host reconnects on a new port',async t=>{
  let data={...view(),messages:[],canCreate:true}, reply, reads=0;
  const portal=createHostClient(binding.instanceId, {
    async read(){reads++;return data},
    async dispatch(){assert.fail('No chat mutation is required')},
    workbenchInput:()=>new Promise(resolve=>{reply=resolve}),
  },{surface:'maya'});
  t.after(()=>portal.dispose());
  const subscribe=()=>new Promise(resolve=>{
    const release=portal.client.subscribe(()=>{release();resolve()});
  });
  await subscribe();
  const request={action:'pickFolder',frameId:randomUUID(),port:binding.port,version:1,webSha256:binding.webSha256};
  const result=portal.client.workbenchInput(request);
  await new Promise(resolve=>setImmediate(resolve));
  data={...data,workbench:{...binding,port:binding.port+1}};
  await subscribe();
  assert.equal(reads,2);
  reply({directory:'D:/Unsent'});
  await assert.rejects(result,/Stale workbench reply/);
  await assert.rejects(portal.client.workbenchInput(request),/connection changed/);
});
