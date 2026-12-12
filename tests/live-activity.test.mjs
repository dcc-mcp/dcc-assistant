import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement as h} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AgentThread} from '../.test-build/agent-ui/thread.js';
import {personaState} from '../.test-build/brand/portrait.js';
import {currentDetails, publicDetails} from '../.test-build/presentation.js';

const sessionId = 'current-session';
const tool = {kind:'tool', name:'Inspect', status:'running', protocol:'mcp', callId:'PRIVATE_A'};
const turn = {key:'PRIVATE_RUN', attempt:2, input:'question', text:''};
const draw = (publicDetails, messages = [], extra = {}) => renderToStaticMarkup(h(AgentThread, {
  messages, sessionId, pending:{...turn,publicDetails,...extra}, mode:'coding', enabled:false, onSend:async()=>{},
}));
const state = publicDetails => personaState({sessionId, pending:{...turn, publicDetails}});
const cards = html => [...html.matchAll(/<article [^>]*data-kind="([^"]+)" data-status="([^"]+)"/g)]
  .map(([,kind,status])=>[kind,status]);

test('only matching scoped events may update a card or retire a parallel call', () => {
  const events = [
    {...tool, name:'old', sessionId, attempt:2, runKey:turn.key},
    {...tool, callId:'PRIVATE_B', name:'old', protocol:'cua'},
    {...tool, name:'renamed', status:'completed', output:'PRIVATE', tool_id:'internal'},
    {...tool, callId:'PRIVATE_B', status:'failed', name:'PRIVATE', session_id:'prior'},
    {...tool, name:'PRIVATE', sessionId:'prior'}, {...tool, name:'PRIVATE', runKey:'other'},
    {...tool, name:'PRIVATE', run_id:'other'}, {...tool, name:'PRIVATE', attempt:1},
    {...tool, name:'PRIVATE', attempt:-1}, {...tool, name:'PRIVATE', callId:''},
  ];
  const html = draw(events);
  assert.deepEqual(cards(html), [['tool','running'],['tool','completed']]);
  assert.match(html, /renamed/);
  assert.doesNotMatch(html, /PRIVATE|internal/);
  assert.equal(state(events), 'cua');
  const done = [...events, {...tool, callId:'PRIVATE_B', status:'cancelled'}];
  assert.deepEqual(cards(draw(done)), [['tool','completed'],['tool','cancelled']]);
  assert.equal(state(done), 'thinking');
});

test('scope is checked before redaction and coalescing, with aliases and legacy name fallback', () => {
  const command = {kind:'command', command:'build',status:'running'};
  const events = [
    {...tool, callId:undefined,tool_id:'PRIVATE_ID', session_id:sessionId, run_id:turn.key},
    {...tool, callId:'PRIVATE_ID',status:'completed',name:'New label'},
    command, {...command,status:'failed',exitCode:3,cwd:'PRIVATE'},
    {kind:'summary',text:'Public note',reasoning:'PRIVATE'},
    {kind:'summary',text:'PRIVATE',attempt:1},
    {kind:'diff',status:'completed',path:'part.ts',patch:'@@ -1 +1 @@\n-A\n+B',raw:'PRIVATE'},
    {...tool, callId:undefined, name:'Old host',protocol:undefined},
    {...tool, callId:undefined, name:'Old host',protocol:undefined,status:'completed'},
    {...command,sessionId:'other',command:'PRIVATE'},
    Object.create({...tool,name:'PRIVATE'}),
  ];
  const projected=publicDetails(currentDetails({...turn,publicDetails:events},sessionId));
  assert.deepEqual(projected.summaries,['Public note']);
  assert.deepEqual(projected.activities.map(a=>a.status),['completed','failed','completed','completed']);
  assert.deepEqual(projected.activities[1],{kind:'command',command:'build',status:'failed',exitCode:3});
  assert.doesNotMatch(JSON.stringify(projected), /PRIVATE|tool_id|callId|protocol|sessionId|runKey/);
  const html=draw(events);
  assert.match(html,/Public note/);
  assert.match(html,/part\.ts/);
  assert.doesNotMatch(html,/PRIVATE|data-status="running"/);
});

test('an ended call cannot resurface through truncation, an old attempt or a persisted fallback', () => {
  for (const events of [
    [tool,{...tool, endedAt:'terminal'}],
    [tool,{kind:'tool',callId:tool.callId,status:'completed'}],
    [tool,...Array(31).fill(null),{...tool,status:'completed'}],
  ]) {
    assert.deepEqual(cards(draw(events)),[]);
    assert.equal(state(events),'thinking');
  }
  const messages = [{role:'assistant',id:'prev',content:'prior',publicDetails:[
    {kind:'summary',text:'stored summary'}, tool,
    {...tool,callId:'other',status:'completed',name:'stored result'},
    {...tool,callId:'third',status:'failed',attempt:1,name:'PRIVATE'},
  ]}];
  const html=draw(undefined,messages,{assistantMessageId:'prev'});
  assert.deepEqual(cards(html),[['tool','completed']]);
  assert.match(html,/stored result/);
  assert.match(html,/stored summary/);
  assert.doesNotMatch(html,/PRIVATE|Inspect/);
  assert.doesNotMatch(draw([],messages,{assistantMessageId:'prev'}),/stored result|stored summary/);
});

test('old tool names remain public text and never select a protocol by spelling', () => {
  for (const name of ['mcp__studio__inspect','mcp__dcc-cua__ui_control','dcc-cua.ui-control','cua:click','web_search']) {
    const event={kind:'tool',name,status:'running',title:'PRIVATE',command:'PRIVATE',input:'PRIVATE'};
    assert.equal(state([event]),'executing');
    assert.ok(draw([event]).includes(name));
    assert.doesNotMatch(draw([event]),/PRIVATE/);
    assert.equal(state([{kind:'command',command:name,status:'running',protocol:'mcp'}]),'executing');
  }
  assert.equal(state([tool]),'mcp');
  assert.equal(state([{...tool,protocol:'cua'}]),'cua');
  assert.equal(state([{...tool,protocol:undefined,category:'cua'}]),'cua');
  assert.equal(state([{...tool,protocol:undefined,tool_transport:'mcp'}]),'mcp');
  assert.equal(state([{...tool,protocol:'native',category:'cua'}]),'executing');
  assert.equal(state([{...tool,category:'file'}]),'executing');
  assert.equal(state([{...tool,category:'search'}]),'searching');
  assert.equal(state([{...tool,protocol:undefined,callId:undefined,tool_transport:'mcp'}]),'executing');
});

test('terminal timestamps and incomplete oversized activity logs cannot keep the UI busy', () => {
  for (const field of ['ended_at', 'endedAt']) {
    for (const status of ['running', 'pending']) {
      const records = [tool, {...tool, status, [field]: 0}];
      assert.equal(state(records), 'thinking');
      assert.deepEqual(cards(draw(records)), []);
    }
  }
  const incomplete = [{kind:'diff', path:'a', status:'running', patch:'+value'}, ...Array(32).fill(null)];
  assert.deepEqual(currentDetails({...turn,publicDetails:incomplete},sessionId), []);
});
