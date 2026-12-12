import test from 'node:test';
import assert from 'node:assert/strict';
import { bindQtDisplay, correction, observeQtScale, qtScale } from '../.test-build/qt-display.js';
import { readingLayout } from '../.test-build/conversation/reading-layout.js';
import { readFileSync } from 'node:fs';
import { parseReadingScale } from '../.test-build/reading-scale.js';
import { composerLayout } from '../.test-build/agent-ui/thread.js';
import { workspaceLayout } from '../.test-build/agent-ui/workspace.js';
import { assistantMounts } from '../.test-build/mount.js';

const hint = (logicalDpiX, devicePixelRatio=1) => ({logicalDpiX,devicePixelRatio});
function fixture(dpr=1) {
  const media = new EventTarget();
  const win = Object.assign(new EventTarget(), {devicePixelRatio:dpr,matchMedia:()=>media});
  const root = Object.assign(new EventTarget(), {id:'root',ownerDocument:{defaultView:win},closest:()=>root});
  const pane = {closest:()=>root};
  const push = detail => root.dispatchEvent(new CustomEvent('dcc-buddy:qt-display',{detail}));
  return {root,pane,win,media,push};
}

test('Maya 620 physical pixels and an already scaled 310px WebView2 agree', () => {
  const direct=correction(hint(192),1);
  const webview=correction(hint(192),2);
  assert.equal(direct,2);
  assert.equal(webview,1);
  const layout=readingLayout(620/direct,1200/direct);
  assert.deepEqual(layout,readingLayout(310/webview,600/webview));
  assert.equal(layout.measure,'compact');
  assert.equal(layout.size * direct,28);
  assert.equal(composerLayout(620/direct,600,94,550).size, 'small');
  assert.equal(workspaceLayout(620/direct,600/direct,760).depth, 'short');
  const css=readFileSync(new URL('../src/reading.css',import.meta.url),'utf8');
  assert.ok(css.includes('calc(var(--dcc-native-type, var(--dc-body-size, 14.5px)) * var(--cm-reading-scale, 1))'));
  assert.equal(layout.size * direct * parseReadingScale('125') / 100,35);
  for (const dpi of [120,144,168,192,240,288,384]) {
    assert.equal(correction(hint(dpi),1),dpi/96);
    assert.equal(correction(hint(dpi),dpi/96),1);
    assert.equal(correction(hint(dpi,2),1),1);
  }
});

test('missing or ambiguous inputs preserve browser coordinates', () => {
  for (const value of [null,undefined,{},hint(96),hint(120,0),hint(192,1.25),hint(NaN),hint(769),hint('192')])
    assert.equal(correction(value,1),1);
  for (const dpr of [0,0.8,1.25,2,Infinity,NaN,undefined]) assert.equal(correction(hint(192),dpr),1);
  for (const options of [{surface:'unreal',qtDisplay:hint(192)}, {surface:'blender',qtDisplay:hint(192)},
    {surface:'maya',appearance:{id:'maya',dpi:192}}, {surface:'desktop',qtDisplay:hint(192)}]) {
    const {root,push}=fixture();
    bindQtDisplay(root,options);
    push(hint(192));
    assert.equal(qtScale(root),1);
  }
});

test('change without resize, DPR change, resize and cleanup are isolated per root', () => {
  const {root,pane,win,media,push}=fixture();
  const other=fixture();
  const observed=[];
  const stop=observeQtScale(pane,()=>observed.push(qtScale(pane)));
  const release=bindQtDisplay(root,{surface:'maya',qtDisplay:null});
  push(hint(192));push(hint(192));
  win.devicePixelRatio=2;
  media.dispatchEvent(new Event('change'));
  win.devicePixelRatio=1;
  win.dispatchEvent(new Event('resize'));
  push(hint(144));push(null);push(hint(120));
  assert.deepEqual(observed,[2,1,2,1.5,1,1.25]);
  assert.equal(qtScale(other.root),1);
  stop();release();push(hint(192));
  assert.equal(qtScale(root),1);
});

test('Ctrl+wheel and Ctrl+plus zoom remain browser-owned', () => {
  for (const [type,key] of [['wheel',undefined],['keydown','+']]) {
    const {root,win,push}=fixture();
    const release=bindQtDisplay(root,{surface:'maya',qtDisplay:hint(192)});
    const e=Object.assign(new Event(type,{cancelable:true}),{ctrlKey:true});
    if (key) e.key=key;
    win.dispatchEvent(e);
    assert.equal(e.defaultPrevented,false);
    win.devicePixelRatio=1.25;
    win.dispatchEvent(new Event('resize'));
    win.dispatchEvent(new Event('resize'));
    assert.equal(qtScale(root),2);
    push(hint(144));
    assert.equal(qtScale(root),1);
    release();
  }
});

test('replacing a native mount neither leaks hints nor touches transport', () => {
  const {root,push}=fixture();
  const mounts=assistantMounts(()=>()=>{});
  const bridge={read:()=>assert.fail(),dispatch:()=>assert.fail()};
  const id='00000000-0000-4000-8000-000000000005';
  const first=mounts.mountHostAssistant(root,id,bridge,{surface:'maya',qtDisplay:hint(192)});
  assert.equal(qtScale(root),2);
  const second=mounts.mountHostAssistant(root,id,bridge,{surface:'unreal'});
  first();push(hint(192));
  assert.equal(qtScale(root),1);
  second();
});

test('compensate the full panel once and relinquish zoom when leaving Maya', () => {
  const {root,push}=fixture();
  const values=new Map();
  root.style={
    getPropertyValue:k=>values.get(k) ?? '',getPropertyPriority:()=> '',
    setProperty:(k,v)=>values.set(k,v),removeProperty:k=>values.delete(k)
  };
  const close=bindQtDisplay(root,{surface:'maya',qtDisplay:hint(192)});
  assert.equal(values.get('zoom'),'2');
  push(hint(192,2));
  assert.equal(values.has('zoom'),false);
  push(hint(144,1));
  assert.equal(values.get('--dc-qt-scale'),'1.5');
  close();
  assert.equal(values.size,0);
});
