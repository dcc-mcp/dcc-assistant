import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createElement as h, useState} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {AgentThread, useThreadMessages} from '../.test-build/agent-ui/thread.js';
import CueMeshThread from '../.test-build/cuemesh/Thread.js';
import {projectTranscript, transcriptText} from '../.test-build/presentation.js';

const image = {name:'frame.png', mimeType:'image/png',
  data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='};
const text = text => ({kind:'text', text});
const activity = detail => ({kind:'activity', detail});
const command = {kind:'command', command:'public operation', status:'completed', exitCode:0, stdout:'PRIVATE'};
const blocks = [
  text('Opening'), activity(command), text('Second paragraph'),
  {kind:'viewed', images:[image,image,image]}, text('Conclusion'), {kind:'images', images:[image]},
];
const pending = {key:'PRIVATE_run',attempt:1,input:'Prompt',text:'PRIVATE_fallback',blocks};
const props = {messages:[],mode:'coding',enabled:false,sessionId:'PRIVATE_session',onSend:async()=>assert.fail()};
const message = {role:'assistant',id:'answer',content:'PRIVATE_fallback',blocks};
const paint = extra => render(h(AgentThread,{...props,...extra}));

test('CueMesh renders one chronological reply, separate reviewed and returned images, with no duplicate projection',()=>{
  const html=render(h(CueMeshThread,{...props, messages:[{...message,images:[image],publicDetails:[command]}],
    canCancel:false, onCancel:async()=>assert.fail(), controls:null, onDraftApplied:()=>{}, emptyLabel:''}));
  assert.match(html,/Opening[^]*运行了命令[^]*public operation[^]*Second paragraph[^]*已查看 3 张图像[^]*Conclusion[^]*dc-gallery/);
  assert.equal(html.match(/class="dc-assistant-reply"/g)?.length,1);
  assert.equal(html.match(/<img /g)?.length,4);
  assert.equal(html.match(/class="dc-caption"/g)?.length,1);
  assert.equal(html.match(/aria-label="复制回复"/g)?.length,1);
  assert.match(html,/aria-expanded="true"[^>]*aria-controls=/);
  assert.match(html,/data-viewed="true"/);
  assert.match(html,/aria-label="预览 frame.png"/);
  assert.doesNotMatch(html,/PRIVATE|未提供公开活动|<button[^>]*>(?:(?!<\/button>)[^])*<button/);
});

test('stream updates keep the same owner, copy only public paragraphs and strip routing and private payloads',()=>{
  const outputs=[];
  function Series(){
    const [index,setIndex]=useState(0);
    const frame=blocks.slice(0,4).concat(text('tail'.slice(0,index+1)));
    outputs.push(useThreadMessages({...props,pending:{...pending,blocks:frame}}).at(-1));
    if(index<3)setIndex(index+1);
    return null;
  }
  render(h(Series));
  assert.equal(new Set(outputs.map(m=>m.id)).size,1);
  assert.equal(outputs.at(-1).content,'Opening\n\nSecond paragraph\n\ntail');
  assert.doesNotMatch(JSON.stringify(outputs),/PRIVATE|stdout|runKey|sessionId/);
  const html=paint({pending});
  assert.equal(html.match(/av-run-status/g)?.length,1);
  assert.doesNotMatch(html,/PRIVATE|Copy reply|未提供公开活动/);
  assert.match(paint({pending,mode:'simple'}),/运行了命令/);
  assert.doesNotMatch(paint({pending,mode:'simple'}),/public operation|PRIVATE/);
});

test('blocks respect run, session, attempt, retirement, approval and legacy clear semantics',()=>{
  const running={kind:'tool',name:'Inspect',status:'running',callId:'PRIVATE_id',protocol:'mcp'};
  const records=[activity(running),activity({...running,name:'Finished',status:'completed'}),
    activity({...running,name:'PRIVATE',attempt:0}),activity({...running,name:'PRIVATE',runKey:'other'}),
    activity({...command,sessionId:'other',command:'PRIVATE'}),activity({...command,command:'Other',status:'running'}),
    {...text('PRIVATE'),session_id:'other'}, {kind:'viewed',images:[image],attempt:0}];
  const clean=projectTranscript(records,props.sessionId,pending);
  assert.deepEqual(clean,[activity({kind:'tool',name:'Finished',status:'completed'}),
    activity({kind:'command',command:'Other',exitCode:0,status:'running'})]);
  assert.equal(projectTranscript(records,props.sessionId,pending,false).length,1);
  assert.equal(projectTranscript(undefined),undefined);
  assert.deepEqual(projectTranscript([]),[]);
  assert.doesNotMatch(paint({messages:[{...message,blocks:[]}]}),/PRIVATE|dc-gallery/);
  const held=paint({pending:{...pending,blocks:records},runBusy:false});
  assert.match(held,/Finished/);
  assert.doesNotMatch(held,/PRIVATE|Inspect|Other|dc-activity-dots/);
});

test('ordinary prose stays text, malformed records never become tools or fetch paths, and image budgets span groups',()=>{
  const prose='mcp__anything dcc-cua.ui-control 已查看 3 张图像 npm run test';
  const html=paint({messages:[{...message,blocks:[text(prose),{kind:'command',command:'PRIVATE'},
    activity({kind:'tool',name:'PRIVATE',status:'unknown'}),{kind:'viewed',images:[{src:'file:///PRIVATE'}]},
    {kind:'images',images:[{...image,data:'https://PRIVATE'}]}]}]});
  assert.ok(html.includes(prose));
  assert.doesNotMatch(html,/PRIVATE|dc-execution|dc-gallery|dc-viewed/);
  const media=projectTranscript([{kind:'viewed',images:Array(9).fill(image)},{kind:'images',images:Array(6).fill(image)}]);
  assert.deepEqual(media.map(b=>b.images.length),[9,3]);
  const hidden=projectTranscript([text('before<think>PRIVATE'),activity(command),text('PRIVATE</think>after')]);
  assert.doesNotMatch(JSON.stringify(hidden),/PRIVATE/);
  assert.deepEqual(hidden.map(b=>b.kind),['text','activity','text']);
  assert.match(transcriptText(hidden),/before[^]*after/);
  assert.doesNotMatch(transcriptText(projectTranscript([text('~~~auroraview-tool\nPRIVATE'),text('PRIVATE\n~~~\nend')])),/PRIVATE/);
});

test('only an explicit viewed block opts into the single horizontal strip and icon controls',async()=>{
  const css=await readFile('src/conversation/transcript.css','utf8');
  assert.match(css,/\.dc-gallery\[data-viewed\]\s*\{[^}]*flex-flow: row nowrap;[^}]*overflow-x: auto/);
  assert.match(css,/\.dc-transcript button\.dc-record[^}]*min-height: 44px/);
  assert.match(css,/any-pointer: coarse/);
  assert.match(css,/focus-within/);
  assert.doesNotMatch(css,/data-dcc-host|:root|@import/);
  const legacy=paint({messages:[{...message,content:'Legacy',blocks:undefined,images:[image,image,image]}]});
  assert.match(legacy,/Legacy/);
  assert.doesNotMatch(legacy,/dc-viewed|已查看/);
});

test('the compact composer has equal icon boxes, a named stop and an overridable send slot',async()=>{
  const idle=paint({enabled:true});
  assert.match(idle,/aria-label="Send"[^>]*><svg[^>]*width="18"[^>]*lucide-arrow-up/);
  const active=paint({pending,onCancel:async()=>assert.fail()});
  assert.match(active,/aria-label="Stop"[^>]*><svg[^>]*width="18"[^>]*lucide-square/);
  const custom=paint({enabled:true,sendContent:h('span',null,'custom glyph')});
  assert.match(custom,/custom glyph/);
  assert.doesNotMatch(custom,/lucide-arrow-up/);
  const source=await readFile('src/agent-ui/thread.tsx','utf8');
  assert.match(source,/minRows=\{behavior\?\.minRows \?\? 1\} maxRows=\{behavior\?\.maxRows \?\? 7\}/);
  assert.match(idle,/class="dcc-composer-toolbar [^"]*" data-dcc-slot="toolbar"/);
  assert.match(active,/class="dcc-composer-actions [^"]*"/);
});

test('a long appended Markdown tail keeps its complete code and final paragraph, and no private fence escapes',()=>{
  const code='~~~ts\n'+('const line = "example";\n'.repeat(400))+'~~~';
  const first=projectTranscript([text(code),activity(command),text('visible')]);
  const next=projectTranscript([text(code),activity(command),text('visible tail')]);
  assert.deepEqual(first.slice(0,2),next.slice(0,2));
  assert.equal(transcriptText(next),code+'\n\nvisible tail');
  for(const language of ['analysis','cuemesh-internal','dcc-plan','auroraview-command']) {
    const safe=projectTranscript([text('~~~'+language+'\nPRIVATE'),text('PRIVATE\n~~~\nend')]);
    assert.doesNotMatch(JSON.stringify(safe),/PRIVATE/);
    assert.match(transcriptText(safe),/end/);
  }
});
