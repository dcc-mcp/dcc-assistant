import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createHostClient} from '../.test-build/native-client.js';
import {WorkbenchInputs, connectInputs, inputAction, inputFeatures, projectChoice, currentLink} from '../.test-build/workbench-input.js';

const recordingId=randomUUID();
const start={action:'start',recordingId,language:'zh-CN'};
const capabilities={folder:true,languages:['zh-CN']};
const response=(state='listening')=>({state,recordingId,text:'',partial:'检查'});
const folder={action:'pickFolder'};
const reveal={action:'revealFile',path:'D:\\项目\\shot 01\\render.png'};
const select={action:'selectObject',scene:'D:/项目/shot 01/scene.MB',object:'|root|hero:rig:arm_01'};
const linked={...capabilities,links:['revealFile','selectObject']};
const message=input=>({id:randomUUID(),input});
const binding={port:41007,hostPid:91,version:1,dccType:'maya',webSha256:'c'.repeat(64),instanceId:randomUUID()};
const view=()=>({connected:true,instanceId:binding.instanceId,agent:{id:'lead'},sessions:[],workbench:binding});

test('legacy input actions accept no URL, path, session id, grant, extra command or capability probe from a frame',()=>{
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

test('only a native capability reply can advertise a distinct subset of link actions',()=>{
  assert.deepEqual(inputFeatures(capabilities),capabilities);
  for(const links of [[],['revealFile'],['selectObject'],['selectObject','revealFile']]){
    const features=inputFeatures({...capabilities,links});
    assert.deepEqual(features,{...capabilities,links});
    assert.notEqual(features.links,links);
  }
  for(const links of [null,undefined,false,'revealFile',['openFile'],['selectObject','selectObject'],
      ['revealFile',1],['revealFile','selectObject','start'],Array(1)]){
    assert.equal(inputFeatures({...capabilities,links}),undefined);
  }
  assert.equal(inputFeatures({...capabilities,links:['revealFile'],grant:true}),undefined);
  assert.deepEqual(inputFeatures(linked,'blender'),{...capabilities,links:['revealFile']});
});

test('link actions accept only literal local files and exact saved scene nodes within the UTF-8 limits',()=>{
  const scene='D:/'+'场'.repeat(339)+'a.ma';
  assert.equal(Buffer.byteLength(scene),1024);
  for(const input of [reveal,select,{...reveal,path:scene},{...reveal,path:'C:/tool.exe'},
      ...['_root','arm:ctrl_2','|a|b:c|_d','a'.repeat(256)].map(object=>({...select,scene,object}))]){
    assert.deepEqual(inputAction(input),input);
  }
  for(const path of [undefined,0,[],{},'','C:/','file:///C:/scene.ma','//server/share/a.ma','C:scene.ma',
      '\\\\?\\C:\\file.ma','\\\\.\\pipe\\foo.ma','D:/a/../b.ma','D:/a/./b.ma','D:/a//b.ma','D:/a\\',
      'D:/a /b.ma','D:/a./b.ma','D:/x:y.ma','D:/a"b.ma',"D:/a'b.ma",'D:/a?b.ma','D:/a*b.ma',
      'C:/foo|bar.ma','D:/a\0b.ma','D:/a\nb.ma','D:/a\u0085b.ma','D:/a\u202eb.ma','D:/a\ud800b.ma',
      'D:/NUL.ma','D:/aUx .ma','D:/CONIN$/x.ma','D:/conout$.ma','D:/LpT².ma','D:/com0/x.ma',
      'D:/CLOCK$.ma','D:/a\\b.ma','D:/a\u00a0b.ma','D:/ b.ma','D:/prn/shot.ma','D:/COM1.test/shot.ma',
      'D:/%2e%2e/a.ma','D:/…/shot.ma',
      'D:/scene.ma.','D:/scene.ma ','D:/b'+scene.slice(3)]){
    assert.equal(inputAction({...reveal,path}),undefined,String(path));
    assert.equal(inputAction({...select,scene:path}),undefined,String(path));
  }
  for(const scene of ['D:/file.txt','D:/file.ma.exe','D:/file.ma/other','D:/.ma','D:/file.mab']){
    assert.equal(inputAction({...select,scene}),undefined);
  }
  for(const object of [null,[],{},'',':a','a:','a::b','a|b','|','||a','|a|','|a||b','0root','a:1','a.b',
      '*','a?','a[1:2]','|a|b*','a b','a\n','a();','a;quit','"a"','节点','a'.repeat(257)]){
    assert.equal(inputAction({...select,object}),undefined,String(object));
  }
  for(const extra of ['frameId','port','webSha256','hostPid','pid','instanceId','script','command','grant','url']){
    assert.equal(inputAction({...select,[extra]:'x'}),undefined);
    assert.equal(inputAction({...reveal,[extra]:'x'}),undefined);
  }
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

test('links require current activation, advertised actions and exact native readback, without retries',async()=>{
  const revealed={action:'revealFile',revealed:true};
  const selected={action:'selectObject',selected:select.object};
  for(const [input,receipt,invalid] of [
    [reveal,revealed,[selected,{revealed:true},{...revealed,revealed:1},{...revealed,revealed:false}]],
    [select,selected,[revealed,{selected:select.object},{...selected,selected:'arm_01'},{...selected,selected:true}]],
  ]){
    let active=false;
    const requests=[];
    let result=receipt;
    const invoke=async action=>{requests.push(action);return result};
    const gate=new WorkbenchInputs(linked,invoke,()=>true,()=>active);
    const attempt=message(input);
    assert.equal(await gate.run(attempt),undefined);
    active=true;
    assert.equal(await gate.run(attempt),undefined);
    for(const features of [capabilities,{...linked,links:linked.links.filter(link=>link!==input.action)}]){
      const old=new WorkbenchInputs(features,invoke,()=>true,()=>true);
      assert.equal(await old.run(message(input)),undefined);
    }
    assert.equal(requests.length,0);
    const request=message(input);
    assert.deepEqual(await gate.run(request),receipt);
    assert.equal(await gate.run(request),undefined);
    assert.deepEqual(requests,[input]);
    for(const raw of [...invalid,null,undefined,true,{...receipt,token:'private'}]){
      result=raw;
      const count=requests.length;
      assert.equal(await gate.run(message(input)),undefined);
      assert.equal(requests.length,count+1);
    }
  }
});

test('busy and inactive frames cannot queue or replay a link, even after dictation ends',async()=>{
  let current=true, complete;
  const requests=[];
  const gate=new WorkbenchInputs(linked,async input=>{
    requests.push(input);
    if(input.action==='revealFile')return new Promise(resolve=>{complete=resolve});
    if(input.action==='selectObject')return {action:input.action,selected:input.object};
    return response(input.action==='finish'?'ended':'listening');
  },()=>current,()=>true);
  const pending=gate.run(message(reveal));
  const busy=message(select);
  assert.equal(await gate.run(busy),undefined);
  assert.equal(await gate.run(message(start)),undefined);
  current=false;
  complete({action:'revealFile',revealed:true});
  assert.equal(await pending,undefined);
  const stale=message(select);
  assert.equal(await gate.run(stale),undefined);
  current=true;
  await gate.run(message(start));
  const during=message(reveal);
  assert.equal(await gate.run(during),undefined);
  assert.equal(await gate.run(message(select)),undefined);
  const finish={action:'finish',recordingId};
  await gate.run(message(finish));
  for(const replay of [busy,stale,during])assert.equal(await gate.run(replay),undefined);
  assert.deepEqual(requests,[reveal,start,finish]);
});

test('a failed recording retains the operation slot until native cancellation settles',async()=>{
  let complete;
  const requests=[];
  const gate=new WorkbenchInputs(linked,async action=>{
    requests.push(action);
    if(action.action==='cancel')return new Promise(resolve=>{complete=resolve});
    if(action.action==='revealFile')return {action:'revealFile',revealed:true};
    return null;
  },()=>true,()=>true);
  const starting=gate.run(message(start));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(await gate.run(message(reveal)),undefined);
  assert.deepEqual(requests,[start,{action:'cancel',recordingId}]);
  complete(response('cancelled'));
  assert.equal(await starting,undefined);
  assert.deepEqual(await gate.run(message(reveal)),{action:'revealFile',revealed:true});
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

test('only the active frame can send a scoped link and receive its confirmed result', {timeout:5000},async t=>{
  const snapshot={...view(),messages:[],canCreate:true};
  const sent=[];
  let listener,channel,incoming,answer,close;
  const peer={postMessage(data,destination,[port]){
    assert.equal(destination,origin);
    assert.deepEqual(data.capabilities,linked);
    channel=port;
  }};
  const frame={contentWindow:peer};
  const origin='http://127.0.0.1:'+binding.port;
  const frameId=randomUUID();
  const activation={isActive:true};
  const doc={activeElement:frame,visibilityState:'visible',hasFocus:()=>true};
  // Node's MessagePort marks even native port events untrusted. Model the
  // browser flag at the boundary while retaining the real structured clone.
  const NativeChannel=MessageChannel;
  let trusted=true;
  const globals={
    document:doc,navigator:{userActivation:activation},
    window:{addEventListener:(_,fn)=>{listener=fn},removeEventListener:()=>{}},
    MessageChannel:class extends NativeChannel {
      constructor(){
        super();
        incoming=this.port1;
        Object.defineProperty(incoming,'onmessage',{set:run=>incoming.on('message',data=>run({data,isTrusted:trusted,ports:[]}))});
      }
    },
  };
  t.after(()=>{channel?.close();close?.()});
  for(const [key,value] of Object.entries(globals)){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else delete globalThis[key]});
  }
  const portal=createHostClient(binding.instanceId,{
    async read(){return snapshot},
    async dispatch(){assert.fail('no chat mutation')},
    async workbenchInput(wire){
      sent.push(wire);
      if(wire.action==='capabilities')return linked;
      if(answer instanceof Error)throw answer;
      return answer;
    },
  },{surface:'maya'});
  t.after(()=>portal.dispose());
  await new Promise(resolve=>{
    const release=portal.client.subscribe(()=>{release();resolve()});
  });
  let ready=false;
  close=connectInputs(frame,binding,portal.client,origin,()=>ready);
  const data={type:'dcc-buddy:workbench-connect',version:1,instanceId:binding.instanceId,hostPid:binding.hostPid,frameId};
  await listener({isTrusted:true,source:peer,origin,data});
  const scope={version:1,webSha256:binding.webSha256,port:binding.port,frameId};
  assert.deepEqual(sent,[{...scope,action:'capabilities'}]);
  async function exchange(input,expected){
    const request=message(input);
    const reply=once(channel,'message');
    channel.postMessage(request);
    const [actual]=await reply;
    assert.deepEqual(actual,expected?{id:request.id,ok:true,value:expected}:{id:request.id,ok:false});
  }
  await exchange(reveal);
  ready=true;
  activation.isActive=false;
  await exchange(reveal);
  activation.isActive=true;
  doc.activeElement={};
  await exchange(select);
  doc.activeElement=frame;
  trusted=false;
  const ignored=once(incoming,'message');
  channel.postMessage(message(reveal));
  await ignored;
  trusted=true;
  await exchange({...select,frameId:randomUUID()});
  await exchange({...reveal,command:'open'});
  assert.equal(sent.length,1);
  answer={action:'revealFile',revealed:true};
  await exchange(reveal,answer);
  answer={action:'selectObject',selected:select.object};
  await exchange(select,answer);
  answer=new Error('private native failure');
  await exchange(reveal);
  assert.deepEqual(sent.slice(1),[{...scope,...reveal},{...scope,...select},{...scope,...reveal}]);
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
