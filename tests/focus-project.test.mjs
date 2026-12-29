import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import {
  FocusProjectPicker, focusPickerTrigger, matchingProjects, projectPopupPosition,
} from '../.test-build/conversation/FocusProjectPicker.js';

const atlas = { id: 'workspace-7', label: 'Atlas 背包' };
const other = { id: 'workspace-9', label: '角色模型' };
const unexpected = () => assert.fail('rendering a picker must never change the workspace');

test('a host provides all capabilities and selection, with no implicit browse or raw handle in the markup', () => {
  const empty = render(h(FocusProjectPicker, { selected: null, recent: null, onBrowse: unexpected }));
  assert.match(empty, /aria-label="选择项目"/);
  assert.match(empty, /aria-haspopup="dialog" aria-expanded="false"/);
  assert.doesNotMatch(empty, /disabled|<input|<form|移除工作区/);
  const selected = render(h(FocusProjectPicker, {
    selected: atlas, recent: [other], onSelect: unexpected, onClear: unexpected, onBrowse: unexpected,
  }));
  assert.match(selected, /aria-label="更换工作区"/);
  assert.match(selected, /av-agent-project-label[^>]*>Atlas 背包<\/span>/);
  assert.match(selected, /aria-label="移除工作区"/);
  assert.doesNotMatch(selected, /workspace-7|workspace-9|角色模型|<form|type="submit"/);
  assert.doesNotMatch(render(h(FocusProjectPicker, { selected: atlas, onBrowse: unexpected })), /移除工作区/);
  assert.match(render(h(FocusProjectPicker, { recent: [atlas] })), /disabled/);
  assert.match(render(h(FocusProjectPicker, { disabled: true, selected: atlas, onBrowse: unexpected })),
    /aria-label="更换工作区"[^>]*disabled/);
});

test('filtering uses only public names, preserves distinct same-name handles and cannot invent a project', () => {
  const sibling = { id: 'workspace-11', label: atlas.label };
  const recent = [atlas, other, sibling, { ...atlas }];
  assert.deepEqual(matchingProjects(null, ''), []);
  assert.deepEqual(matchingProjects(recent, ' aTLaS '), [atlas, sibling]);
  assert.deepEqual(matchingProjects(recent, '角色'), [other]);
  assert.deepEqual(matchingProjects(recent, 'workspace-7'), []);
  for (const text of ['C:\\Temp\\Atlas', '\\\\server\\share', '/project/背包', 'file:///tmp', '../Atlas']) {
    assert.deepEqual(matchingProjects(recent, text), []);
    assert.deepEqual(matchingProjects([{ id: text, label: 'Atlas' }, { id: 'opaque', label: text }], ''), []);
  }
  assert.deepEqual(matchingProjects([null, {}, { id: '', label: 'Name' }, {id: 'opaque', label: ' '}], ''), []);
  const markup = render(h(FocusProjectPicker, { selected: { id: 'hidden', label: 'C:\\private' }, onClear: unexpected }));
  assert.doesNotMatch(markup, /private|hidden"/);
  assert.match(markup, /已选工作区/);
  assert.match(markup, /移除工作区/);
  const colonLabel = render(h(FocusProjectPicker, { selected: { id: 'workspace-12', label: 'Atlas: v2' }, onClear: unexpected }));
  assert.doesNotMatch(colonLabel, /Atlas: v2|workspace-12|disabled/);
  assert.match(colonLabel, /已选工作区/);
  assert.match(colonLabel, /移除工作区/);
  const badId = render(h(FocusProjectPicker, { selected: { id: 'C:\\bad', label: 'Atlas' }, onClear: unexpected }));
  assert.doesNotMatch(badId, /C:\\bad|更换工作区|移除工作区/);
});

test('the panel uses the available side and clips within the mounted viewport exactly once at Qt zoom', () => {
  for (const width of [260, 280, 320, 360, 420, 500]) {
    for (const scale of [1, 1.5, 2]) {
      const bounds = { left: 8 * scale, top: 20 * scale, right: (8 + width) * scale, bottom: 440 * scale };
      const anchor = { left: (width - 32) * scale, top: 375 * scale, bottom: 407 * scale };
      const up = projectPopupPosition(anchor, bounds, scale);
      assert.equal(up.width, Math.min(312, width - 24));
      assert.equal(up.left + up.width, width + 8 - 12);
      assert.equal(up.translate, '0 -100%');
      assert.equal(up.top, 369);
      assert.equal(up.maxHeight, 337);
      const down = projectPopupPosition({ left: 8 * scale, top: 25 * scale, bottom: 57 * scale }, bounds, scale);
      assert.equal(down.translate, 'none');
      assert.equal(down.left, 20);
      assert.equal(down.top, 63);
      assert.equal(down.maxHeight, 356);
    }
  }
  const shallow = projectPopupPosition({left: 0, top: 40, bottom: 72}, {left: 0, top: 0, right: 260, bottom: 174});
  assert.equal(shallow.maxHeight, 84);
  assert.equal(shallow.translate, 'none');
});

test('trigger keys preserve IME candidates, choose the initial edge and return focus on Escape', () => {
  const edges = [], focused = [];
  const currentTarget = {focus: options => focused.push(options)};
  const anchor = {current: null};
  const send = (key, open = false, nativeEvent = {}) => {
    let prevented = false, stopped = false;
    const trigger = focusPickerTrigger(anchor, 'panel', open, value => edges.push(value));
    trigger.onKeyDown({key, nativeEvent, currentTarget,
      preventDefault: () => { prevented = true; }, stopPropagation: () => { stopped = true; }});
    assert.equal(prevented, stopped);
    return prevented;
  };
  assert.equal(send('ArrowDown', false, {keyCode: 229}), false);
  assert.equal(send('Escape', true, {isComposing: true}), false);
  assert.deepEqual(edges, []);
  assert.equal(send('ArrowUp'), true);
  assert.equal(anchor.current, currentTarget);
  assert.equal(send('Escape', true), true);
  assert.equal(send('ArrowDown'), true);
  assert.deepEqual(edges, ['last', null, 'first']);
  assert.deepEqual(focused, [{preventScroll:true}]);
});

test('the shared sheet is scrollable, theme-aware and supports narrow, touch and reduced motion surfaces', async () => {
  const css = await readFile(new URL('../src/conversation/focus-project.css', import.meta.url), 'utf8');
  assert.match(css, /overflow:\s*hidden auto/);
  assert.match(css, /text-overflow:\s*ellipsis/);
  assert.match(css, /pointer:\s*coarse/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
});
