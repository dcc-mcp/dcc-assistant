import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {CompositionBoundary,editsText} from '../.test-build/agent-ui/input-boundary.js';
import {composerLayout} from '../.test-build/agent-ui/thread.js';

const key=(key,timeStamp,patch={})=>({key,timeStamp,...patch});

test('IME owns its Enter and space, then an explicit new Enter is available',()=>{
  const state = new CompositionBoundary();
  state.start();
  assert.equal(state.key(key(' ',20)),'candidate');
  assert.equal(state.key(key('Enter',23)),'candidate');
  state.finish(24);
  assert.equal(state.key(key('Enter',26)),'committed');
  assert.equal(state.key(key('Enter',27)),'ordinary');
  state.finish(28);
  state.release();
  assert.equal(state.key(key('Enter',29)),'ordinary');
  state.finish(30);
  assert.equal(state.key(key('Enter',220)),'ordinary');
  state.start(); state.reset();
  assert.equal(state.key(key('Enter',301)),'ordinary');
  assert.equal(state.key(key('Enter',400,{keyCode:229})),'candidate');
  assert.equal(state.key(key(' ',410,{isComposing:true})),'candidate');
});

test('edit keys stay in the input without claiming the editor function keys',()=>{
  for (const value of [' ', 'Space', 'Spacebar', 'ArrowLeft','Backspace','Enter','a','中']) {
    assert.equal(editsText(key(value,1)),true,value);
  }
  for (const value of ['v','Z','a','x','c']) {
    assert.equal(editsText(key(value,1,{ctrlKey:true})), true);
    assert.equal(editsText(key(value,1,{metaKey:true})), true);
  }
  for (const value of ['Tab','F5','Escape','Control','Shift']) {
    assert.equal(editsText(key(value,1)),false,value);
  }
  assert.equal(editsText(key('s',1,{ctrlKey:true})),false);
  assert.equal(editsText(key(' ',1,{altKey:true})),false);
});

test('the composer uses panel CSS pixels, trims shortcut hints before crowding controls',()=>{
  for (const scale of [1,1.25,1.5,2,2.5]) {
    for (const width of [260,280,320,360,420,480,530,560,640,720,1024]) {
      const layout=composerLayout(width*scale/scale,600,110,490);
      assert.equal(layout.hint,width<560?'none':width<680?'send':'full');
    }
  }
  assert.equal(composerLayout(1340/2.5,720,130,680).hint,'none');
  assert.equal(composerLayout(980,190,125,177).hint,'none');
});

test('text focus has one shell edge, without suppressing menu and button focus',async()=>{
  const read=name=>readFile(new URL('../src/conversation/'+name,import.meta.url),'utf8');
  const [theme,host]=await Promise.all([read('conversation.css'),read('host.css')]);
  assert.match(theme,/\.av-agent-composer:focus-within\s*\{[^}]*border-color:/);
  assert.match(theme,/\.av-agent-composer textarea:focus\s*\{[^}]*outline:\s*none/);
  assert.doesNotMatch(host,/\.av-agent-composer[^\n{}]*:focus-within\s*\{[^}]*outline:\s*2px/);
  assert.match(host,/:is\(button, input, select, \[tabindex\]\):focus-visible\s*\{[^}]*outline:/);
  assert.match(theme,/forced-colors:\s*active/);
});


test('the shipped reading layout uses only the outer field to indicate text focus',async()=>{
  const css = await readFile(new URL('../src/reading.css',import.meta.url),'utf8');
  assert.match(css,/\.dc-composer-frame:focus-within\s*\{[^}]*border-color: var\(--dc-focus\)/);
  assert.match(css,/\.dc-composer-frame textarea:focus \{ outline: none; \}/);
  assert.doesNotMatch(css,/:has\(textarea:focus-visible\)\s*\{[^}]*outline:\s*2px/);
});
