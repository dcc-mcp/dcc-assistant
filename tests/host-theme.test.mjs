import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { hostTheme, hostPolicy, hostSubmitMode, nativeHostStyle } from '../.test-build/conversation/HostTheme.js';
import { composerAction, composerBehavior, embeddedHost } from '../.test-build/embedded-host.js';
import { act } from '../.test-build/client.js';

import { catalog, desktop } from './host-ids.mjs';

test('every catalog host resolves without installing vendor libraries or guessing unknown hosts', async () => {
  const css = await readFile(new URL('../src/conversation/host.css',import.meta.url),'utf8');
  assert.doesNotMatch(css, /:root|@import|url\(|--dcc-brand/);
  const ids = new Set();
  for (const id of [...catalog, ...desktop]) {
    const p = hostTheme(id);
    ids.add(p.id);
    assert.equal(p.id, id === 'roblox' ? 'roblox-studio' : id);
    assert.ok(css.includes('[data-dcc-host="' + p.id + '"]'), p.id);
    assert.ok(['regular','compact'].includes(p.density));
    assert.ok(p.surface && p.input);
    assert.ok(Object.keys(p.style).every(name => name.startsWith('--dcc-host-')));
    for (const scheme of ['light','dark']) for (const field of ['canvas','panel','inset','text','muted','line','action','focus']) {
      assert.match(p.style['--dcc-host-' + scheme + '-' + field], /^#[\dA-F]{6}$/);
    }
    const policy = hostPolicy(id);
    assert.ok(policy.width >= 280 && policy.compactBelow > policy.width);
    assert.ok(policy.focus && policy.reserve.length && Object.isFrozen(policy));
  }
  assert.equal(ids.size, 62);
  for (const [name,id] of [['Autodesk Maya 2026','maya'], ['Maya2025','maya'], ['blender4.3','blender'], ['UE5','unreal'],
    ['3ds Max','3dsmax'], ['MotionBuilder','mobu'], ['Cinema 4D','c4d'], ['DaVinci Resolve','davinci'],
    ['PS','photoshop'], ['AE','aftereffects'], ['substance-designer','substance3d_designer'], ['gaeaea','gaea'],
    ['dcc-mcp-PowerPoint','powerpoint'], ['dcc-mcp-epic','epic'], ['dcc-mcp-unreal','unreal']]) {
    assert.equal(hostTheme(name)?.id, id, name);
  }
  for (const bad of [undefined,null,'','desktop','web','__proto__','constructor','Maya:123','community',
    'maxwell','Please use Maya','Blender and Maya','maya/evil','<b>nuke</b>',123,{}]) {
    assert.equal(hostTheme(bad), undefined);
    assert.equal(embeddedHost({id: bad}), undefined);
  }
});

test('DPI applies once, and only to values explicitly supplied in physical pixels', () => {
  for (const dpi of [96,120,144,192,288]) {
    const physical = embeddedHost({id:'maya',dpi,fontSize:16*dpi/96,fontSizeUnit:'device-px'});
    const logical = embeddedHost({id:'maya',dpi,fontSize:16});
    assert.equal(physical.root.style['--dcc-native-type'],'16px');
    assert.equal(logical.root.style['--dcc-native-type'],'16px');
    assert.equal(physical.root.style['--dcc-host-target'],'44px');
    assert.equal(physical.layout.compactBelow,logical.layout.compactBelow);
  }
  for (const dpi of [0,Infinity,NaN,'144',-96,undefined]) {
    assert.deepEqual(nativeHostStyle({id:'maya',dpi,fontSize:24,fontSizeUnit:'device-px'}),{});
  }
});

test('reserved keyboard chords override conflicting preferences on every panel', () => {
  for (const id of [...catalog, ...desktop]) {
    const p = hostPolicy(id);
    for (const requested of ['enter','ctrlEnter',undefined]) {
      const effective = hostSubmitMode(p, requested);
      const host = embeddedHost({id,submitMode:requested});
      assert.equal(host.root['data-dcc-submit'],effective);
      assert.equal(host.mode,effective);
      assert.ok(!p.reserve.includes(effective === 'enter' ? 'Enter' : 'Ctrl+Enter'), id);
      assert.equal(composerAction(event('Escape'),effective,id),p.reserve.includes('Escape') ? undefined : 'return');
    }
  }
  assert.equal(embeddedHost({id:'epic'}).mode,'ctrlEnter');
  assert.equal(embeddedHost({id:'comfyui',submitMode:'ctrlEnter'}).mode,'enter');
  assert.equal(embeddedHost({id:'excel',submitMode:'enter'}).mode,'ctrlEnter');
});

test('a native panel can override only approved visual tokens and its own submit policy', () => {
  const host = embeddedHost({id:'maya',theme:'light',submitMode:'ctrlEnter', colors:{panel:'#F0F0F0', text:'url(private)',
    other:'#ABCDEF', canvas:'var(--private)', link:'#123456'}, font:'Noto Sans', fontSize:16});
  assert.equal(host.root['data-dcc-theme'],'light');
  assert.equal(host.root.style['--dcc-native-panel'],'#F0F0F0');
  assert.equal(host.root.style['--dcc-native-type'],'16px');
  assert.match(host.root.style['--dcc-native-font'], /Noto Sans/);
  assert.doesNotMatch(JSON.stringify(host.root), /private|native-other/);
  assert.equal(host.mode, 'ctrlEnter');
  assert.deepEqual(nativeHostStyle({id:'maya', font:'x;url(private)', fontSize:Infinity}), {});
  const prior = hostTheme('maya');
  prior.style['--dcc-host-canvas'] = '#000000';
  assert.equal(hostTheme('maya').style['--dcc-host-canvas'], '#2B2B2B');
});

function event(key, options = {}, popup = false) {
  const receipts = [];
  return {nativeEvent:{key, ...options}, receipts, currentTarget: {
    getAttribute: () => popup ? 'true' : null, hasAttribute: () => popup,
    form: {requestSubmit: () => receipts.push('submit')}},
    preventDefault: () => receipts.push('prevent'), stopPropagation: () => receipts.push('stop')};
}

test('composer keys are local, respect IME, popovers, newlines and the current host policy', () => {
  for (const mode of ['enter', 'ctrlEnter']) {
    for (const key of ['Space', 'Tab', 'J', 'K', 'F5', 'N', 'B', 'ArrowUp', 'ArrowDown']) assert.equal(composerAction(event(key), mode), undefined);
    for (const options of [{isComposing:true},{keyCode:229},{shiftKey:true},{altKey:true}]) {
      assert.equal(composerAction(event('Enter',options), mode), undefined);
      assert.equal(composerAction(event('Escape',options), mode), undefined);
    }
    assert.equal(composerAction(event('Escape',{},true), mode), undefined);
    assert.equal(composerAction(event('Enter',{},true), mode), undefined);
    assert.equal(composerAction({...event('Enter'),defaultPrevented:true}, mode), undefined);
  }
  const maya = composerBehavior(embeddedHost({id:'maya'}), true);
  const nuke = composerBehavior(embeddedHost({id:'nuke'}), true);
  for (const [behavior,options,submits] of [[maya,{},true],[maya,{ctrlKey:true},false],[maya,{repeat:true},false],
    [nuke,{},false],[nuke,{ctrlKey:true},true],[nuke,{metaKey:true},true],[nuke,{shiftKey:true,ctrlKey:true},false],
    [composerBehavior(embeddedHost({id:'comfyui'}), true), {ctrlKey:true}, false],
    [composerBehavior(embeddedHost({id:'maya'}), false), {}, false]]) {
    const e = event('Enter', options);
    behavior.onKeyDown(e);
    assert.equal(e.receipts.includes('submit'), submits);
  }
  const escape = event('Escape');
  maya.onKeyDown(escape);
  assert.deepEqual(escape.receipts, []);
  composerBehavior(embeddedHost({id:'maya'}), true, () => escape.receipts.push('return')).onKeyDown(escape);
  assert.deepEqual(escape.receipts, ['prevent','stop','return']);
});

test('focus handoff is optional, destination-bound and revalidated on every dispatch', async () => {
  const view = {instanceId:'one',agent:{id:'agent'},connected:true,sessionId:'a',sessions:[{id:'a',agent_id:'agent'}],host:{id:'houdini'}};
  let latest = view;
  const requests = [];
  const client = {instanceId:'one',getSnapshot:()=>latest};
  const request = () => act(client, view, {kind:'returnFocus'});
  await assert.rejects(request);
  client.returnHostFocus = async (...args) => requests.push(args);
  await request();
  for (const patch of [{instanceId:'two'}, {sessionId:'changed'}, {connected:false}, {host:undefined}, {host:{id:'maya'}}, {host:{id:'unknown'}}]) {
    latest = {...view, ...patch};
    await assert.rejects(request);
  }
  latest = {...view, host: {id:'maya'}, canSend:true};
  client.send = async () => { throw Error('unexpected send'); };
  await assert.rejects(act(client,view,{kind:'send',text:'draft'}), /会话连接已更改/);
  assert.deepEqual(requests, [['one','network']]);
});
