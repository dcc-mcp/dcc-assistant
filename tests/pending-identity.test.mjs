import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement as h, useState} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AgentThread, useThreadMessages} from '../.test-build/agent-ui/thread.js';

const diff = {kind:'diff', path:'scene.txt', status:'completed', patch:'@@ -1 +1 @@\n-first\n+second'};
const run = {key:'PRIVATE_KEY_A', attempt:0, input:'question', text:'', publicDetails:[diff]};
const frame = (pending,sessionId='PRIVATE_SESSION_A',messages=[]) => ({messages,sessionId,pending});

// React render-phase updates keep one hook instance without a browser or DOM.
function project(frames) {
  const outputs = [];
  function Series() {
    const [index,setIndex] = useState(0);
    outputs[index] = useThreadMessages(frames[index]);
    if (index + 1 < frames.length) setIndex(index+1);
    return null;
  }
  renderToStaticMarkup(h(Series));
  assert.doesNotMatch(JSON.stringify(outputs), /PRIVATE_/);
  return outputs;
}

test('text-only updates reuse every projected history entry and preserve the active reply id', () => {
  const messages = Array.from({length:100}, (_,index) => ({
    id:'saved-' + index, role:'assistant', content:'Earlier answer ' + index,
  }));
  const [start, delta, completed] = project([
    frame(run,'one',messages),
    frame({...run,text:'首段'},'one',messages),
    frame(undefined,'one',[...messages,{id:'final',role:'assistant',content:'首段以及后续内容'}]),
  ]);
  for (const [index] of messages.entries()) assert.equal(start[index],delta[index]);
  assert.equal(start.at(-1).id,delta.at(-1).id);
  assert.equal(delta.at(-1).content,'首段');
  assert.equal(completed.at(-1).id,'final');
  assert.equal(completed.length,101);
});

test('back-to-back runs and retries replace both local message owners, streaming keeps them', () => {
  const next = {...run,key:'PRIVATE_KEY_B'};
  const retry = {...next,attempt:1};
  const projected = project([frame(run),frame({...run,text:'partial'}),frame(next),frame(retry),
    frame({...retry,text:'continued'}),frame(retry,'PRIVATE_SESSION_B'),frame(run),frame(undefined),frame(run)]);
  assert.deepEqual(projected[7],[]);
  for (const role of ['assistant','user']) {
    const ids = projected.map(messages=>messages.find(m=>m.role===role)?.id);
    assert.equal(ids[0],ids[1]);
    assert.equal(ids[3],ids[4]);
    assert.equal(new Set([ids[0],ids[2],ids[3],ids[5],ids[6],ids[8]]).size,6);
  }
  // assistant-ui keys the diff subtree by message ID, even for identical patches.
  assert.notEqual(projected[1][1].id,projected[2][1].id);
  assert.equal(projected[2][1].metadata.custom.publicDetails[0].patch,diff.patch);
});

test('a session-only change, legacy attempt zero and late persistence are independent boundaries', () => {
  const legacy = {...run,attempt:undefined};
  const [a,b,c,d,e] = project([
    frame(legacy), frame(legacy,'PRIVATE_SESSION_B'), frame(run,'PRIVATE_SESSION_B'),
    frame({...run,userMessageId:'prompt'},'PRIVATE_SESSION_B'),
    frame({...run,userMessageId:'prompt',assistantMessageId:'answer'},'PRIVATE_SESSION_B'),
  ]);
  assert.notEqual(a[1].id,b[1].id);
  assert.notEqual(b[1].id,c[1].id);
  assert.equal(c[1].id,d[1].id);
  assert.equal(d[0].id,'prompt');
  assert.deepEqual(e.map(m=>m.id),['prompt','answer']);
});

test('mode coverage keeps one pending status, the private canary out and published copy owners intact', () => {
  const pending = {...run,publicDetails:[{...diff,raw:'PRIVATE_CANARY'}]};
  const render = props => renderToStaticMarkup(h(AgentThread,{enabled:false,onSend:async()=>{},...props}));
  for (const mode of ['simple','coding']) {
    const html=render({...frame(pending),mode});
    assert.equal(html.match(/class="av-run-status" role="status"/g)?.length,1);
    assert.equal(html.match(/class="dc-activity-dots"/g)?.length,1);
    assert.equal(html.includes('data-kind="diff"'),mode==='coding');
    assert.doesNotMatch(html,/PRIVATE_/);
  }
  const history=render({mode:'coding',messages:['first-public','second-public'].map(id=>({
    id,role:'assistant',content:'Public answer',
  }))});
  assert.doesNotMatch(history,/av-run-status|dc-activity-dots/);
  for(const id of ['first-public','second-public']) assert.ok(history.includes('data-message-id="'+id+'"'));
});

test('real server IDs still own the messages and local fallback IDs cannot collide with history', () => {
  const server = {...run,userMessageId:'server-user',assistantMessageId:'server-assistant'};
  const history = [{id:'server-user',role:'user',content:'question'},
    {id:'server-assistant',role:'assistant',content:'old'}];
  const frames = [frame(run),frame(server,undefined,history),frame({...server,attempt:1},undefined,history)];
  const [initial,live,retry] = project(frames);
  for (const messages of [live,retry]) {
    assert.deepEqual(messages.map(m=>m.id),['server-user','server-assistant']);
  }
  const [withCollision] = project([frame(run,undefined,initial.map(({id,role})=>({id,role,content:'prior'})))]);
  assert.equal(new Set(withCollision.map(m=>m.id)).size,4);
  for(const props of frames){
    const html=renderToStaticMarkup(h(AgentThread,{...props,enabled:false,mode:'coding',onSend:async()=>{}}));
    assert.doesNotMatch(html,/PRIVATE_/);
    assert.match(html,/data-kind="diff"/);
    if(props.pending.assistantMessageId)assert.match(html,/data-message-id="server-assistant"/);
  }
});

test('streaming, redaction and persisted blocks keep one public owner and preserve media order', () => {
  const text = value => ({kind:'text', text:value});
  const image = {name:'frame.png',mimeType:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='};
  const command = {kind:'activity',detail:{kind:'command',command:'inspect',status:'completed',output:'PRIVATE_OUTPUT'}};
  const parts = [text('Opening'), {kind:'viewed',images:[image]}, command, {kind:'images',images:[image]}];
  const prior = {id:'prior',role:'assistant',content:'PRIVATE_PRIOR',blocks:[text('Earlier')]};
  const user = {id:'prompt',role:'user',content:'question'};
  const answer = {id:'answer',role:'assistant',content:'PRIVATE_MIRROR',images:[image],blocks:parts};
  const saved = [prior,user,answer];
  const active = blocks => frame({...run,userMessageId:user.id,assistantMessageId:answer.id,
    text:'PRIVATE_FALLBACK',images:[image],blocks},'one',saved);
  const final = [...parts,text('Result')];
  const frames = [active([...parts,text('R')]),active(final),active([]),
    frame(undefined,'one',[prior,user,{...answer,blocks:final}])];
  const [first,delta,withdrawn,settled] = project(frames);
  for (const items of [first,delta,withdrawn,settled])
    assert.deepEqual(items.map(item=>item.id),['prior','prompt','answer']);
  assert.equal(first[0],delta[0]);
  assert.equal(first[1],delta[1]);
  assert.equal(first[2].content,'Opening\n\nR');
  assert.equal(withdrawn[2].content,'');
  assert.deepEqual(withdrawn[2].metadata.custom.blocks,[]);
  for (const items of [delta,settled]) {
    const last = items[2];
    assert.equal(last.content,'Opening\n\nResult');
    assert.deepEqual(last.metadata.custom.blocks.map(b=>b.kind),['text','viewed','activity','images','text']);
    assert.deepEqual(last.metadata.custom.pictures,[]);
    assert.equal(last.metadata.custom.ordinal,2);
  }
  for (const [index,props] of frames.entries()) {
    const html = renderToStaticMarkup(h(AgentThread,{...props,enabled:false,mode:'coding',onSend:async()=>assert.fail()}));
    assert.equal(html.match(/data-message-id="answer"/g)?.length,1);
    assert.equal((html.match(/<img /g)??[]).length,index===2 ? 0 : 2);
    assert.equal((html.match(/data-kind="command"/g)??[]).length,index===2 ? 0 : 1);
    assert.doesNotMatch(html,/PRIVATE_/);
    if (index===2) assert.doesNotMatch(html,/Opening|Result|inspect/);
    else assert.match(html,/Opening[^]*<img [^]*inspect[^]*<img [^]*>R/);
  }
});
