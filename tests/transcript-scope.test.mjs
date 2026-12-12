import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {projectTranscript} from '../.test-build/presentation.js';
import {AgentThread, useThreadMessages} from '../.test-build/agent-ui/thread.js';
import CueMeshThread from '../.test-build/cuemesh/Thread.js';
import {personaState} from '../.test-build/brand/portrait.js';

const image={name:'visible.png',mimeType:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='};
const text=text=>({kind:'text',text});
const tool=(status,extra={})=>({kind:'activity',detail:{kind:'tool',status,name:'Inspect',...extra}});
const run={key:'RUN_PRIVATE',attempt:2};
const view={kind:'viewed',images:[image]};
const base={mode:'coding',sessionId:'s',enabled:false,onSend:async()=>assert.fail(),controls:null,messages:[]};
const pending=blocks=>({...run,text:'',input:'q',blocks});
const history=(blocks,more={})=>({id:'answer',role:'assistant',content:'',blocks,...more});
const paint=messages=>render(h(CueMeshThread,{...base,messages,canCancel:false,onCancel:async()=>assert.fail()}));
function store(options) {
  let result;
  function Probe(){result=useThreadMessages({...base,...options});return null;}
  render(h(Probe));
  return JSON.stringify(result);
}

test('public code may not unmask thought text in the next independent block or the copy/store projection',()=>{
  const blocks=[text('~~~ts\nexample'),tool('completed'),text('<think>PRIVATE</think>visible')];
  const value=store({messages:[history(blocks)]});
  assert.ok(!value.includes('PRIVATE'),'private body reached assistant-ui metadata or copy value');
  assert.match(value,/visible/);
  assert.doesNotMatch(paint([history(blocks)]),/PRIVATE/);
});
test('a public fence must not unmask a reserved runtime envelope in a subsequent block',()=>{
  const value=projectTranscript([text('~~~js\nx'),text('~~~cuemesh-log\nPRIVATE\n~~~\npublic')]);
  assert.doesNotMatch(JSON.stringify(value),/PRIVATE/);
  assert.match(JSON.stringify(value),/public/);
});
test('workbench control markers stay private outside the actual code document',()=>{
  const safe=projectTranscript([text('~~~js\nexample'),text('[MEMORY_REMEMBER:PRIVATE]body')]);
  assert.doesNotMatch(JSON.stringify(safe),/PRIVATE/);
  assert.match(JSON.stringify(safe),/body/);
  const split=projectTranscript([text('~~~js\nexample'),text('[AUTONOMY_TASK:PRIVATE'),text('PRIVATE]visible')]);
  assert.doesNotMatch(JSON.stringify(split),/PRIVATE/);
  assert.match(JSON.stringify(split),/visible/);
  const literal=text('~~~js\n[MEMORY_REMEMBER:example]\n~~~');
  assert.deepEqual(projectTranscript([literal,text('after')]),[literal,text('after')]);
});
test('inline examples, closed ordinary fences and split hidden envelopes retain their meaning',()=>{
  const literal='~~~js\n<think>example</think>\n~~~';
  const clean=projectTranscript([text(literal),text('before<analysis>PRIVATE'),tool('completed'),text('PRIVATE</analysis>after')]);
  assert.deepEqual(clean,[text(literal),text('before'),tool('completed'),text('after')]);
  assert.deepEqual(projectTranscript([text('~~~analysis\nPRIVATE'),text('PRIVATE\n~~~\npublic')]),[text('public')]);
});
test('conflicting individual image scopes do not enter the current session gallery or its metadata',()=>{
  const foreign=[{sessionId:'other'},{session_id:'other'},{runKey:'old'},{run_id:'old'},{attempt:1}];
  for(const kind of ['viewed','images']){
    const images=[image,...foreign.map(scope=>({...image,...scope,name:'PRIVATE'}))];
    const blocks=[{kind,images}];
    assert.equal(projectTranscript(blocks,'s',run)[0].images.length,1);
    const html=render(h(AgentThread,{...base,pending:pending(blocks)}));
    assert.equal(html.match(/<img /g)?.length,1);
    assert.ok(!store({pending:pending(blocks)}).includes('"name":"PRIVATE"'));
  }
});
test('stale or foreign image groups are discarded before rendering',()=>{
  const blocks=[{...view,session_id:'other'},{...view,attempt:1},{...view,runKey:'old'},view];
  assert.deepEqual(projectTranscript(blocks,'s',run),[view]);
  assert.deepEqual(projectTranscript([{...view,images:[{src:'file:///PRIVATE'}]}],'s',run),[]);
});
test('Web history and Desktop select the same settled activity and pictures with an explicit run binding',()=>{
  const blocks=[text('before'),tool('completed',{run_id:run.key}),{...view,run_id:run.key},text('after')];
  assert.deepEqual(projectTranscript(blocks,'s',{key:run.key},false).map(b=>b.kind),['text','activity','viewed','text']);
  for(const owner of [{run_id:run.key},{context:{attrs:{run_id:run.key}}}]){
    const html=paint([history(blocks,owner)]);
    assert.ok(/before[^]*Inspect[^]*已查看 1 张图像[^]*after/.test(html),'valid scoped fields disappeared from CueMesh');
    assert.doesNotMatch(html,/RUN_PRIVATE/);
  }
});
test('history never grants a live tool or inherits an attempt, conflicting bindings fail closed',()=>{
  const blocks=[tool('running',{runKey:run.key}),tool('completed',{name:'PRIVATE',attempt:3}),
    {...view,run_id:'other'},{...view,attempt:3}];
  assert.doesNotMatch(paint([history(blocks,{run_id:run.key})]),/Inspect|PRIVATE|已查看/);
  const scoped=[tool('completed',{name:'PRIVATE',runKey:run.key})];
  assert.doesNotMatch(paint([history(scoped,{run_id:run.key,context:{attrs:{run_id:'other'}}})]),/PRIVATE/);
});
test('block-only activity, text and returned media have accurate status without granting pet authority',()=>{
  const state=blocks=>personaState({sessionId:'s',pending:pending(blocks)});
  assert.equal(state([text('public')]),'speaking');
  assert.equal(state([{...view,kind:'images'}]),'speaking');
  assert.equal(state([tool('running',{protocol:'mcp'})]),'executing');
  assert.equal(state([tool('failed')]),'failed');
  assert.equal(state([tool('pending')]),'waiting');
  assert.equal(state([view]),'thinking');
});
test('approvals, redaction, explicit empty snapshots and real structured pet events keep precedence',()=>{
  const current={...pending([text('answer')]),publicDetails:[tool('running',{protocol:'mcp'}).detail]};
  assert.equal(personaState({pending:current}),'mcp');
  assert.equal(personaState({pending:current,notice:'approval'}),'waiting');
  assert.equal(personaState({pending:current,notice:'error'}),'failed');
  assert.equal(personaState({pending:pending([text('<think>PRIVATE</think>')])}),'thinking');
  assert.equal(personaState({pending:{...pending([]),text:'obsolete',images:[image]}}),'thinking');
});
test('explicit blocks never promote plain tool names to calls, pending and history keep distinct owners',()=>{
  const blocks=[text('mcp__name'),view,tool('completed',{runKey:'other',name:'PRIVATE'})];
  const html=render(h(AgentThread,{...base,pending:pending(blocks)}));
  assert.match(html,/mcp__name/);
  assert.doesNotMatch(html,/dc-execution|PRIVATE/);
  assert.equal((html.match(/<img /g)??[]).length,1);
});
