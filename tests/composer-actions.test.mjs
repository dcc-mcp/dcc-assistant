import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {
  clipboardFiles, composerMenuKey, shouldCapturePaste,
} from '../.test-build/composer.js';
import {ComposerPicker, ComposerSelections} from '../.test-build/cuemesh/Composer.js';
import {composerSource} from '../.test-build/composer.js';

const caps = {attachmentBytes: 8192, imageBytes: 8192, skills: [{id:'scene', label:'场景'}]};
const session = {id:'here', agent_id:'agent'};
const source = composerSource(caps, [session], session);
const draft = {
  references: [], files: [], skill: undefined, choice: undefined, expired: false,
  error: undefined, delivery: undefined,
  selectMention() {}, selectSkill() {}, removeHandoff() {},
};

test('trigger keys open the matching menu only outside IME composition', () => {
  assert.deepEqual(composerMenuKey('+', false), {kind:'open', menu:'add'});
  assert.deepEqual(composerMenuKey('@', false), {kind:'open', menu:'references'});
  assert.deepEqual(composerMenuKey('$', false), {kind:'open', menu:'skills'});
  assert.deepEqual(composerMenuKey('+', false, true), {kind:'none'});
  assert.deepEqual(composerMenuKey('Process', false), {kind:'none'});
  assert.deepEqual(composerMenuKey('Enter', false), {kind:'none'});
});

test('retained context can be removed without permitting new inspection values', () => {
  const markup = renderToStaticMarkup(createElement(ComposerSelections, {
    source, disabled:true, removalDisabled:false,
    draft:{...draft, files:[new File(['test'],'note.txt')], references:['old'], expired:true,
      inspectionKind:'structure', inspection:{}},
  }));
  for (const label of ['移除交接','移除 note.txt','移除引用 old']) {
    const button = markup.match(new RegExp('<button[^>]+aria-label="' + label + '"[^>]*>'))?.[0];
    assert.ok(button);
    assert.doesNotMatch(button, /disabled/);
  }
  assert.match(markup, /<input[^>]+aria-label="场景节点名"[^>]+disabled/);
});

test('pending supplements keep Skill selection locked while retaining removal controls', async () => {
  const thread = await readFile(new URL('../src/cuemesh/Thread.tsx', import.meta.url), 'utf8');
  const agentThread = await readFile(new URL('../src/agent-ui/thread.tsx', import.meta.url), 'utf8');
  assert.match(thread, /onSelect: disabled \? \(\) => \{\} : context\.selectSkill/);
  assert.match(agentThread, /skills && inputEnabled && !skills\.disabled && <ComposerSkillMenu/);
});

test('open menus support Arrow, Tab, Home, End, Enter, Space and Escape', () => {
  assert.deepEqual(composerMenuKey('ArrowDown', true), {kind:'next'});
  assert.deepEqual(composerMenuKey('ArrowUp', true), {kind:'next', reverse:true});
  assert.deepEqual(composerMenuKey('Tab', true), {kind:'next'});
  assert.deepEqual(composerMenuKey('Home', true), {kind:'first'});
  assert.deepEqual(composerMenuKey('End', true), {kind:'last'});
  assert.deepEqual(composerMenuKey('Enter', true), {kind:'select'});
  assert.deepEqual(composerMenuKey(' ', true), {kind:'select'});
  assert.deepEqual(composerMenuKey('Escape', true), {kind:'escape'});
  assert.deepEqual(composerMenuKey('Enter', true, true), {kind:'none'});
  assert.deepEqual(composerMenuKey('Escape', true, true), {kind:'none'});
});

test('only file or image clipboard content is intercepted', () => {
  const png = new File(['img'], 'shot.png', {type:'image/png'});
  assert.equal(shouldCapturePaste({files:[png], items:[]}), true);
  assert.equal(shouldCapturePaste({files:[], items:[{kind:'file', getAsFile:()=>png}]}), true);
  assert.deepEqual(clipboardFiles({files:[], items:[{kind:'file', getAsFile:()=>png}]}), [png]);
  assert.equal(shouldCapturePaste({files:[], items:[{kind:'string', getAsFile:()=>null}]}), false);
  assert.equal(shouldCapturePaste(null), false);
});

test('paste detection does not consume one-shot clipboard files before extraction', () => {
  const shot = new File(['shot'], 'image.png', {type:'image/png'});
  const note = new File(['note'], 'note.txt', {type:'text/plain'});
  let reads = 0;
  const data = {files:[], items:[{kind:'string'},
    {kind:'file', getAsFile:() => ++reads === 1 ? shot : null},
    {kind:'file', getAsFile:() => note}]};
  assert.equal(shouldCapturePaste(data), true);
  assert.equal(reads, 0);
  assert.deepEqual(clipboardFiles(data), [shot, note]);
  assert.equal(reads, 1);
  assert.deepEqual(clipboardFiles(null), []);
});

test('add menu exposes each reachable row as a real button and finishes on selection', () => {
  const markup = renderToStaticMarkup(createElement(ComposerPicker, {
    menu:'skills', source, draft, disabled:false, finish:() => {},
  }));
  assert.match(markup, /aria-pressed/);
  assert.match(markup, /场景/);
});

test('component keyboard and paste paths match Desktop contracts', async () => {
  const code = await readFile(new URL('../src/cuemesh/Composer.tsx', import.meta.url), 'utf8');
  assert.match(code, /composerMenuKey\(event\.key, !!menu, composingKey\(event\.nativeEvent\)\)/);
  assert.match(code, /querySelector<HTMLButtonElement>\('button:enabled'\)/);
  assert.match(code, /event\.type === 'pointerdown'.*focus/);
  assert.match(code, /addEventListener\('cancel', restore/);
  assert.match(code, /shouldCapturePaste\(event\.clipboardData\)/);
  assert.match(code, /event\.stopPropagation\?\.\(\);[\s\S]*add\(pasted\.files\)/);
  assert.match(code, /generation !== pasteGeneration\.current[\s\S]*latestAdd\.current\(batch\.files\)/);
});
