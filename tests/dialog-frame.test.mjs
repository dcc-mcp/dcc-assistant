import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {DialogIdentity, UserBubble, AssistantReplyFrame, ComposerFrame} from '../.test-build/conversation/DialogFrame.js';
import Thread from '../.test-build/cuemesh/Thread.js';
import {embeddedHost,composerBehavior} from '../.test-build/embedded-host.js';

const button = name => h('button',{type:'button'},name);

test('shared React 19 dialog snapshots are inert shells, with adjacent controls and optional slots',()=>{
  assert.equal(render(h(DialogIdentity,{avatar:button('头像'),title:'小X',status:'正在回复',actions:button('返回')})),
    '<div class="dc-dialog-identity"><div class="dc-dialog-avatar"><button type="button">头像</button></div><div class="dc-dialog-heading"><div class="dc-dialog-title">小X</div><div class="dc-dialog-status">正在回复</div></div><div class="dc-dialog-actions"><button type="button">返回</button></div></div>');
  assert.equal(render(h(UserBubble,{className:'extra'},'A < B')),
    '<div class="dc-user-bubble extra">A &lt; B</div>');
  assert.equal(render(h(AssistantReplyFrame,{identity:'小L',actions:button('复制')},'回复')),
    '<div class="dc-assistant-reply"><div class="dc-reply-identity">小L</div><div class="dc-reply-content">回复</div><div class="dc-reply-actions"><button type="button">复制</button></div></div>');
  assert.equal(render(h(ComposerFrame,{toolbar:button('+'),actions:button('停止'),disabled:true},h('textarea'))),
    '<div class="dc-composer-frame" data-disabled="true"><div class="dc-composer-content"><textarea></textarea></div><div class="dc-composer-bottom"><div class="dc-composer-toolbar"><button type="button">+</button></div><div class="dc-composer-actions"><button type="button">停止</button></div></div></div>');
  assert.equal(render(h(ComposerFrame,{toolbar:false,actions:null},'editor')),
    '<div class="dc-composer-frame"><div class="dc-composer-content">editor</div></div>');
});

test('one existing form retains IME, attachment and capability ownership for every host',()=>{
  for(const id of ['maya','blender','3dsmax','houdini','unreal','davinci']){
    const host=embeddedHost({id});
    const behavior=composerBehavior(host,true);
    assert.deepEqual([behavior.minRows,behavior.maxRows],[1,7]);
    const html=render(h(Thread,{
      messages:[{role:'user',id:'u',content:'Question'},{role:'assistant',id:'a',content:'Answer'}],
      composerBehavior:behavior, mode:'simple',enabled:true,canCancel:false,onSend:async()=>assert.fail(),
      controls:h('div',null,...['+','@','$','Aa'].map(button)),composerContent:h('span',null,'附件'),
      sendContent:h('span',null,'发送图标'),onPaste:()=>assert.fail(),onDrop:()=>assert.fail(),
    }));
    for(const pattern of [/<form\b/g, /<textarea\b/g, /class="[^"]*\bdc-composer-frame\b[^"]*"/g,
      /class="dc-user-bubble"/g, /class="dc-assistant-reply"/g, /发送图标/g, /附件/g]){
      assert.equal(html.match(pattern)?.length,1,id+' '+pattern);
    }
    assert.match(html, /dc-composer-content[^]*附件[^]*<textarea[^]*dcc-composer-toolbar[^]*>Aa<[^]*dcc-composer-actions/);
    assert.doesNotMatch(html,/<button[^>]*>(?:(?!<\/button>)[^])*<button/);
  }
});

test('shared styles are explicitly loaded, token-driven and independent of host geometry',async()=>{
  const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
  const css=await read('src/conversation/dialog.css');
  assert.doesNotMatch(css,/:root|@import|url\(|data-dcc-host|100vw|#[0-9a-f]{3}/i);
  assert.match(css,/min-inline-size: 44px/);
  assert.match(css,/min-block-size: 44px/);
  assert.match(css,/@container \(max-width: 420px\)/);
  assert.match(css,/overflow-wrap: anywhere/);
  assert.doesNotMatch(await read('src/conversation/DialogFrame.tsx'),/\.css|<form|<button|onClick/);
  assert.match(await read('src/main.ts'),/import '\.\/conversation\/dialog\.css'/);
  assert.doesNotMatch(await read('src/main.ts'),/conversation\/host\.css/);
  for(const id of ['maya','blender','3dsmax','houdini','unreal','aftereffects','krita']){
    const {root}=embeddedHost({id});
    assert.doesNotMatch(JSON.stringify(root),/data-dcc-(?:density|dock|surface|input)|--dcc-host-(?:width|type|target|font|gutter|radius)/);
  }
});
