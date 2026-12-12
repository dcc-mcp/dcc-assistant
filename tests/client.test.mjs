import assert from 'node:assert/strict';
import test from 'node:test';
import {act, currentSession, offline, scoped} from '../.test-build/client.js';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import Markdown from '../.test-build/Markdown.js';

function fixture() {
  const calls = [];
  const render = {instanceId:'host-a',connected:true,agent:{id:'agent'},sessionId:'one',
    sessions:[{id:'one',agent_id:'agent'}, {id:'two',agent_id:'agent'}, {id:'other',agent_id:'else'}],messages:[],canSend:true,canCreate:true,canCancel:false};
  const client = {instanceId:'host-a', getSnapshot:()=>render, subscribe:()=>()=>{}};
  for (const method of ['send','createSession','openSession','cancel']) client[method]=async (...args)=>calls.push([method,...args]);
  return {calls,render,client};
}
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
test('cancel rejects stale or invalid attempts, preserving the three-argument client contract', async () => {
  const {client,render,calls}=fixture();
  const running=attempt=>({...render,canCancel:true,pending:{key:'same',attempt}});
  for(const [old,current] of [[2,3],[0,undefined],[undefined,0],[-1,-1],[1.1,1.1],[null,null],['2','2']]) {
    client.getSnapshot=()=>running(current);
    await assert.rejects(act(client,running(old),{kind:'cancel'}));
  }
  assert.deepEqual(calls,[]);
  client.getSnapshot=()=>running(0);
  await act(client,running(0),{kind:'cancel'});
  assert.deepEqual(calls,[['cancel','host-a','one','same']]);
});

test('assistant Markdown preserves readable formatting without links, image requests, or raw HTML',()=>{
  const result=renderToStaticMarkup(createElement(Markdown,{content:'**Strong** [visit](https://example.invalid) ![photo](https://example.invalid/image.png) <iframe src="https://example.invalid" />'}));
  assert.match(result,/<strong>Strong<\/strong>/); assert.doesNotMatch(result,/<(?:a |img|iframe)|https?:/);
});

test('the shared client preserves the indentation of Code and multiline drafts',async()=>{
  const {calls,render,client}=fixture();
  const code='    print("模型")\n';
  const snippet='    # review\n    return 1\n';
  await act(client,render,{kind:'send',text:code,mode:'coding'});
  await act(client,render,{kind:'send',text:snippet,mode:'simple'});
  assert.deepEqual(calls.map(call=>call[3]),[code,snippet]);
});
