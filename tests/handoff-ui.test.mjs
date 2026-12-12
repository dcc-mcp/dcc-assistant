import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFile } from 'node:fs/promises';
import { Assistant } from '../.test-build/Assistant.js';
import { composerSource } from '../.test-build/composer.js';
import { composingKey, matchingTargets, matchTarget } from '../.test-build/agent-ui/composer-targets.js';
import { mentionOptions } from '../.test-build/mentions.js';
import { expiredHandoff } from '../.test-build/handoff.js';
import { ComposerPicker, ComposerSelections, HandoffResult, useComposerContext } from '../.test-build/cuemesh/Composer.js';
import { caps,current,empty,here,incoming,maya,session,source,unreal,uuid,view } from './handoff-fixture.mjs';

const html = (Component, props) => renderToStaticMarkup(createElement(Component, props));
const picker = (data=source, draft=empty) => html(ComposerPicker,{menu:'references',source:data,draft,disabled:false});
const outgoing = {kind:'target',item:maya};
const received = {kind:'handoff',item:incoming};

// Exercise draft transitions with server rendering only, including lost keyboard choices.
function draftAfter(...steps) {
  let latest;
  function Draft() {
    const [index, setIndex] = useState(0);
    latest = useComposerContext(source);
    if (steps[index]) {
      steps[index](latest);
      setIndex(index + 1);
    }
    return null;
  }
  html(Draft,{});
  return latest;
}

test('IME key events stay with the composition, including legacy Chromium key code 229', () => {
  for (const key of ['Enter','ArrowDown','ArrowUp','Escape','Tab']) {
    assert.equal(composingKey({key,isComposing:true,keyCode:13}),true);
    assert.equal(composingKey({key,isComposing:false,keyCode:229}),true);
    assert.equal(composingKey({key,isComposing:false,keyCode:13}),false);
  }
});

test('a disappeared keyboard choice blocks ordinary submission until explicitly removed', async () => {
  const lost = draft => draft.selectMention(undefined);
  const stale = draftAfter(lost);
  const calls = [];
  const send = async (...args) => calls.push(args);
  assert.equal(stale.issue,expiredHandoff);
  await assert.rejects(stale.send('保留草稿',send),/失效/);
  assert.deepEqual(calls,[]);
  const cleared = draftAfter(lost, draft=>draft.removeHandoff());
  await cleared.send('普通问题',send);
  assert.deepEqual(calls,[['普通问题',undefined]]);
});

test('selecting a peer does not send, paste and drop cannot add files, new drafts are unselected', async () => {
  const calls = [];
  const file = new File(['local'],'private.txt');
  const selected = draftAfter(
    draft=>draft.selectMention(mentionOptions(source,draft).find(row=>row.choice.kind==='target')),
    draft=>draft.selectSkill('maya-scene'),
    draft=>draft.onPaste({clipboardData:{files:[file]},preventDefault(){}}),
    draft=>draft.onDrop({dataTransfer:{files:[file]}}),
  );
  assert.deepEqual(calls,[]);
  assert.deepEqual(selected.choice,outgoing);
  assert.deepEqual(selected.files,[]);
  assert.equal(selected.skill,undefined);
  assert.match(selected.error,/发给实例/);
  await selected.send('明确交接',async (...args)=>calls.push(args));
  assert.deepEqual(calls,[['明确交接',{handoffTargetId:maya.id,attachments:[],skillIds:[],referenceSessionIds:[]}]]);
  assert.equal(draftAfter().choice,undefined);
});

test('both @ paths distinguish option kinds, exact peers and a colliding session ID', () => {
  const options = mentionOptions(source,empty);
  assert.deepEqual(options.map(row=>row.group),['引用会话','发给实例','发给实例','收到的交接']);
  assert.equal(new Set(options.map(row=>row.id)).size,4);
  assert.equal(options[0].choice.id,options[1].choice.item.id);
  assert.deepEqual(matchingTargets(options,'发给实例 maya 2024 202').map(row=>row.choice),[outgoing]);
  assert.deepEqual(matchingTargets(options,'收到的交接 Scene.ma').map(row=>row.choice),[received]);
  assert.equal(matchingTargets(options,'142aeb98').length,4);
  assert.equal(matchingTargets(options,unreal.instanceId)[0].choice.item.id,unreal.id);
  const menu = picker();
  for (const text of ['引用会话','另一个会话','发给实例','收到的交接','Maya 2024 · PID 202',
    'Unreal 5.5 · PID 303','Scene.ma','Level.umap',maya.instanceId,unreal.instanceId,'引用交接摘要']) {
    assert.ok(menu.includes(text),text);
  }
  assert.match(menu,/不含历史、文件或图片/);
  assert.match(menu,/不调用对方模型或自动运行工具/);
  assert.match(menu,/选择并发送后/);
  assert.equal(menu.match(/aria-pressed="false"/g).length,4);
  assert.doesNotMatch(menu,/aria-pressed="true"/);
  assert.equal(matchTarget('邮箱 user@example.com','@',18),null);
  assert.equal(matchTarget('说明 @发给实例 Maya 2024','@',18)?.query,'发给实例 Maya 2024');
});

test('large session lists cannot crowd out any of the seven targets or sixteen handoffs', () => {
  const targets = Array.from({length:10},(_,i)=>({...maya,id:uuid(110+i),instanceId:uuid(210+i),pid:410+i,label:'Maya 2024'}));
  const handoffs = Array.from({length:19},(_,i)=>({...incoming,id:uuid(510+i),recordId:uuid(510+i),detail:'摘要'+i}));
  const sessions = Array.from({length:80},(_,i)=>({...session,id:'s'+i}));
  const data = composerSource({...caps,targets,handoffs},sessions,current,here.instanceId);
  const options = mentionOptions(data,empty);
  const all = matchingTargets(options,'');
  assert.equal(all.filter(row=>row.choice.kind==='target').length,7);
  assert.equal(all.filter(row=>row.choice.kind==='handoff').length,16);
  assert.equal(matchingTargets(options,'PID 416')[0].choice.item.instanceId,uuid(216));
  assert.equal(matchingTargets(options,'摘要15')[0].choice.item.id,uuid(525));
  assert.equal(matchingTargets(options,'摘要16').length,0);
  assert.equal(picker(data).match(/<button/g).length,80+7+16);
});

test('conflicting choices are disabled without removing a local Skill or ordinary session', () => {
  const image = new File(['ref'],'test.jpg',{type:'image/jpeg'});
  const file = new File(['scene'],'scene.ma');
  for (const [draft, blocked] of [
    [{...empty,skill:'maya-scene'}, ['target','target']],
    [{...empty,files:[file]}, ['target','target']],
    [{...empty,files:[image]}, ['target','target','handoff']],
    [{...empty,references:[session.id]}, ['target','target','handoff']],
    [{...empty,choice:outgoing}, ['reference']],
    [{...empty,choice:received}, ['reference']],
  ]) {
    const options = mentionOptions(source,draft);
    assert.deepEqual(options.filter(row=>row.blocked).map(row=>row.choice.kind),blocked);
    assert.equal(picker(source,draft).match(/disabled=""/g).length,blocked.length);
  }
  assert.match(html(ComposerPicker,{menu:'skills',source,draft:{...empty,choice:outgoing}}),/disabled=""/);
  assert.doesNotMatch(html(ComposerPicker,{menu:'skills',source,draft:{...empty,choice:received}}),/disabled=""/);
});

test('selected exchanges present readable summaries and stale choices stay removable', () => {
  const render = draft => html(ComposerSelections,{source, draft:{...empty,...draft}, disabled:false});
  const send = render({choice:outgoing});
  assert.match(send,/发给 Maya 2024 · PID 202/);
  assert.match(send,/本轮说明和当前场景只读摘要/);
  assert.match(send,/移除交接/);
  assert.doesNotMatch(send,/请对照灯光位置/);
  const note = '<img src=x onerror=alert(1)>\n'+'长'.repeat(650);
  const receive = render({choice:{...received,item:{...incoming,note}}});
  assert.match(receive,/引用交接摘要 · Maya 2024/);
  assert.match(receive,/10 分钟内可重复使用/);
  assert.match(receive,/只调用本实例的工具/);
  assert.ok(receive.includes(incoming.detail));
  assert.doesNotMatch(receive,/img src=x|长{20}|SHA-256|查看交接说明/);
  for (const value of [incoming.contextId,incoming.sha256,incoming.recordId]) assert.ok(!receive.includes(value));
  const expired = render({choice:outgoing,expired:true,error:expiredHandoff});
  assert.match(expired,/role="alert"/);
  assert.match(expired,/移除交接/);
  assert.match(expired,/重新选择/);
  const unresolved = render({expired:true,error:expiredHandoff});
  assert.match(unresolved,/移除交接/);
});

test('empty-note inbox rows work via @ and do not expose or search legacy message bodies', async () => {
  const draft = draftAfter(state => {
    const [match] = matchingTargets(mentionOptions(source,state),'收到的交接 Maya 2024');
    state.selectMention(match);
  });
  assert.equal(draft.choice.item.id,incoming.id);
  assert.equal(draft.choice.item.note,'');
  assert.match(html(ComposerSelections,{source,draft,disabled:false}),/引用交接摘要 · Maya 2024/);
  const calls = [];
  await draft.send('本地提问',async (...args)=>calls.push(args));
  assert.deepEqual(calls,[['本地提问',{handoffId:incoming.id,attachments:[],referenceSessionIds:[],skillIds:[]}]]);
  const note = 'legacy body never searched';
  const detail = '场景 <img src=x> '+ '长'.repeat(340);
  const legacy = {...source,capabilities:{...caps,handoffs:[{...incoming,note,detail}]}};
  const rows = mentionOptions(legacy,empty);
  assert.equal(matchingTargets(rows,'legacy body').length,0);
  const menu = picker(legacy);
  assert.match(menu,/场景 &lt;img src=x&gt;/);
  assert.doesNotMatch(menu,/legacy body|source-session-2024|<img src=x/);
});

test('a previous receipt never confirms a new submission; only the broker reports delivery', () => {
  const delivery = {label:maya.label, previousId:caps.lastHandoff.id};
  assert.equal(html(HandoffResult,{}),'');
  for (const receipt of [undefined,caps.lastHandoff]) {
    const waiting = html(HandoffResult,{delivery,receipt});
    assert.match(waiting,/等待交接回执/);
    assert.doesNotMatch(waiting,/已投递|Unreal/);
  }
  const receipt = {...caps.lastHandoff,id:uuid(899),recordId:uuid(899),label:maya.label,detail:maya.detail};
  const result = html(HandoffResult,{receipt,delivery});
  assert.match(result,/已投递给 Maya 2024 · PID 202/);
  assert.ok(result.includes(receipt.detail));
  for (const value of [receipt.id,receipt.sha256,receipt.contextId,receipt.clientId]) assert.ok(!result.includes(value));
  assert.match(result,/只读摘要和本轮说明/);
  assert.match(result,/主动引用/);
});

test('@ works without other sessions, fresh mounts never preselect, unavailable sessions expose nothing', () => {
  const render = snapshot => html(Assistant,{surface:'maya',client:{
    instanceId:here.instanceId, getSnapshot:()=>snapshot, subscribe:()=>()=>{},
  }});
  const initial = render({...view,sessions:[current]});
  assert.match(initial,/aria-label="引用会话或交接"/);
  assert.match(initial,/@ 引用或交接/);
  assert.match(initial,/最近交接已投递给 Unreal/);
  assert.match(initial,/aria-label="发送消息"/);
  assert.doesNotMatch(initial,/移除交接|aria-label="投递交接给|请对照灯光位置/);
  for (const state of [{...view,connected:false}, {...view,sessionId:undefined},
    {...view,instanceId:unreal.instanceId}, {...view,sessionId:session.id,composer:undefined}]) {
    assert.doesNotMatch(render(state),/投递给|选择交接|引用会话或交接|移除交接|请对照灯光位置/);
  }
});

test('handoff content wraps inside the existing bounded composer and never adds a palette', async () => {
  const css = await readFile(new URL('../src/cuemesh/workbench.css', import.meta.url),'utf8');
  assert.match(css,/\.cm-handoff-chip > span\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css,/\.cm-handoff-info\s*\{[^}]*var\(--cm-muted\)[^}]*overflow-wrap:\s*anywhere/);
  assert.doesNotMatch(css,/\.cm-handoff-note/);
});
