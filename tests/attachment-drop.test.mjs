import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { act, createElement as h, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { AttachmentDropHint, useAttachmentDropZone } from '../.test-build/conversation/AttachmentDropZone.js';
import { attachmentBatch, maxTransferFiles } from '../.test-build/conversation/attachment-files.js';

// Mount the real hook without a browser. The probe renders no DOM children.
function mount(t) {
  const view = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  const doc = Object.assign(new EventTarget(), { nodeType: 9, defaultView: view });
  const element = () => Object.assign(new EventTarget(), {
    ownerDocument: doc, nodeType: 1, nodeName: 'DIV', tagName: 'DIV',
  });
  const pane = element(), child = element(), sibling = element();
  pane.contains = target => target === pane || target === child;
  pane.closest = () => null;
  const ref = { current: pane };
  const batches = [];
  const options = { enabled: true, onFiles: files => batches.push(files) };
  const states = [];
  function Probe() {
    states.push(useAttachmentDropZone(ref, options));
    return null;
  }
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  globalThis.window = view;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(element());
  function update(patch) {
    Object.assign(options, patch);
    act(() => root.render(h(StrictMode, null, h(Probe))));
  }
  const unmount = () => act(() => root.render(null));
  t.after(() => {
    act(() => root.unmount());
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
    if (previousAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previousAct);
    else delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  update();
  function fire(type, dataTransfer = { types: ['Files'] }, target = pane, extra = {}) {
    const event = Object.assign(new Event(type, { cancelable: true }), { dataTransfer }, extra);
    act(() => { target.dispatchEvent(event); });
    return event;
  }
  return { pane, child, sibling, doc, view, fire, update, batches, states, active: () => states.at(-1), unmount };
}

test('a transfer with protected files acquires entries synchronously and preserves native order', async () => {
  const first = new File(['x'], '贴图.png'), second = new File(['txt'], '描述.txt');
  let owner = true, handles = 0;
  const pending = attachmentBatch({ files: [], types: ['Files'], items: [
    { kind: 'file', getAsFile: () => null, getAsFileSystemHandle() {
      handles++;
      assert.ok(owner);
      return Promise.resolve({ kind: 'file', getFile: async () => first });
    } },
    { kind: 'file', getAsFile: () => second, getAsFileSystemHandle: () => assert.fail('double read') },
    { kind: 'file', getAsFile: () => null, webkitGetAsEntry: () => ({
      isDirectory: true, isFile: false, createReader: () => assert.fail('directory traversal'),
    }) },
    { kind: 'file', getAsFile() { throw Error('unavailable'); },
      getAsFileSystemHandle: () => Promise.reject(Error('denied')) },
  ] });
  owner = false;
  assert.equal(handles, 1);
  assert.deepEqual(await pending, { files: [first, second], unavailable: 2 });
  assert.deepEqual(attachmentBatch({ files: [], types: ['Files'] }), { files: [], unavailable: 1 });
  assert.deepEqual(attachmentBatch({ files: [], types: ['text/plain'] }), { files: [], unavailable: 0 });
});

test('a large drag cannot request file handles past the protocol ceiling', async () => {
  let opened = 0;
  const fallback = { kind: 'file', getAsFile: () => null,
    getAsFileSystemHandle: async () => {
      opened++;
      return { kind: 'file', getFile: () => new File(['x'], 'shot.png') };
    } };
  const batch = await attachmentBatch({ items: Array(maxTransferFiles + 80).fill(fallback) });
  assert.equal(opened, maxTransferFiles);
  assert.equal(batch.files.length, maxTransferFiles);
  assert.equal(batch.unavailable, 80);
});

test('a late entry cannot jump to another draft, follow a new session or outlive the drop target', async t => {
  const { fire, batches, update, unmount } = mount(t);
  const file = new File(['test'], 'clip.mov');
  let resolve, rejected = 0;
  const drop = () => fire('drop', { types: ['Files'], items: [{
    kind: 'file', getAsFile: () => null, webkitGetAsEntry: () => ({
      isFile: true, file(success) { resolve = success; }
    }),
  }] });
  update({ owner: 'a', onUnavailable: () => rejected++ });
  drop();
  update({ owner: 'b' });
  await act(async () => resolve(file));
  assert.deepEqual(batches, []);
  drop();
  await act(async () => resolve(file));
  assert.deepEqual(batches, [[file]]);
  fire('drop', { types: ['Files'], files: [] });
  assert.equal(rejected, 1);
  drop();
  unmount();
  await act(async () => resolve(file));
  assert.deepEqual(batches, [[file]]);
});

test('an accepted drop survives a busy interval and respects the latest draft permissions', async t => {
  const { fire, batches, update } = mount(t);
  const file = new File(['pending'], 'clip.mov');
  const delivered = [];
  let rejected = 0;
  function pendingDrop() {
    let complete;
    fire('drop', { types: ['Files'], items: [{
      kind: 'file', getAsFile: () => null, webkitGetAsEntry: () => ({
        isFile: true, file(success) { complete = success; },
      }),
    }] });
    return () => act(async () => complete(file));
  }

  update({ owner: 'draft', onUnavailable: () => rejected++ });
  const first = pendingDrop();
  update({ enabled: false });
  update({ enabled: true, onFiles: files => delivered.push(files) });
  await first();
  assert.deepEqual(batches, []);
  assert.deepEqual(delivered, [[file]]);
  assert.equal(rejected, 0);

  const second = pendingDrop();
  update({ enabled: false });
  await second();
  assert.deepEqual(delivered, [[file]]);
  assert.equal(rejected, 1);
});

test('one ordered batch preserves same-name pictures and ordinary files without reading duplicate items', t => {
  const { fire, active, batches, states } = mount(t);
  assert.equal(active(), false);
  const enter = fire('dragenter');
  assert.ok(enter.defaultPrevented);
  assert.equal(enter.dataTransfer.dropEffect, 'copy');
  assert.equal(active(), true);
  const renders = states.length;
  for (let i = 0; i < 20; i++) assert.ok(fire('dragover').defaultPrevented);
  assert.equal(states.length, renders);
  const files = [new File(['a'], 'shot.png'), new File(['b'], 'shot.png'), new File(['c'], 'asset.bin')];
  const drop = fire('drop', { files, items: [{ kind: 'file', getAsFile: () => assert.fail('duplicate') }] });
  assert.ok(drop.defaultPrevented);
  assert.ok(drop.cancelBubble, 'do not also deliver the batch to a nested editor');
  assert.equal(active(), false);
  assert.equal(batches.length, 1);
  assert.notEqual(batches[0], files);
  assert.equal(batches[0].length, files.length);
  files.forEach((file, i) => assert.equal(batches[0][i], file));
});

test('protected items are read only on drop, with the latest callback and no size or type filter', t => {
  const { fire, active, batches, update } = mount(t);
  const file = new File([], '未知类型');
  let reads = 0;
  const data = { files: [], items: [
    { kind: 'string', getAsFile: () => assert.fail('text') },
    { kind: 'file', getAsFile: () => null },
    { kind: 'file', getAsFile: () => { reads++; return file; } },
  ] };
  assert.equal(fire('dragover', data).dataTransfer.dropEffect, 'copy');
  assert.equal(reads, 0);
  const latest = [];
  update({ onFiles: files => latest.push(...files) });
  assert.ok(active());
  fire('drop', data);
  assert.deepEqual(latest, [file]);
  assert.equal(reads, 1);
  assert.ok(fire('drop', { types: ['Files'], files: [] }).defaultPrevented);
  assert.equal(latest.length, 1);
  assert.deepEqual(batches, []);
});

test('a simulated drop keeps the remaining files when one transfer item is unavailable', t => {
  const { fire, batches } = mount(t);
  const a = new File(['a'], 'same.txt'), b = new File(['b'], 'same.txt');
  const items = [
    {kind:'file', getAsFile:() => a},
    {kind:'file', getAsFile:() => { throw new DOMException('Unavailable', 'NotReadableError'); }},
    {kind:'file', getAsFile:() => b},
  ];
  fire('drop', {files:[], items});
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 2);
  assert.equal(batches[0][0], a);
  assert.equal(batches[0][1], b);
});

test('nested entry does not flicker, including leaves with no data or related target', t => {
  const { fire, child, sibling, active, states } = mount(t);
  fire('dragenter');
  const renders = states.length;
  fire('dragenter');
  fire('dragleave', null);
  fire('dragleave', null, undefined, { relatedTarget: child });
  assert.equal(states.length, renders);
  assert.ok(active());
  fire('dragleave', null);
  assert.equal(active(), false);
  fire('dragenter');
  fire('dragenter');
  fire('dragleave', null, undefined, { relatedTarget: sibling });
  assert.equal(active(), false);
});

test('busy or disconnected panes prevent navigation and reject files, including a mid-drag change', t => {
  const { fire, active, update, batches } = mount(t);
  fire('dragenter');
  update({ enabled: false });
  assert.equal(active(), false);
  for (const type of ['dragenter', 'dragover', 'drop']) {
    const event = fire(type, { items: [{ kind: 'file', getAsFile: () => assert.fail('disabled') }] });
    assert.ok(event.defaultPrevented);
    assert.equal(event.dataTransfer.dropEffect, 'none');
    assert.equal(active(), false);
  }
  update({ enabled: true });
  assert.equal(active(), false);
  fire('drop', { files: [new File(['new'], 'ok.txt')] });
  assert.equal(batches.length, 1);
});

test('cancel, blur, hiding, an outside drop and unmount all release drag state', t => {
  const { fire, pane, doc, view, active, unmount, batches } = mount(t);
  for (const [type, target] of [['keydown', doc], ['dragend', doc], ['blur', view],
    ['visibilitychange', doc], ['drop', doc]]) {
    fire('dragenter');
    fire('dragenter');
    assert.ok(active());
    assert.equal(fire(type, undefined, target, { key: 'Escape' }).defaultPrevented, false);
    assert.equal(active(), false, type);
  }
  fire('dragenter');
  unmount();
  for (const [target, type] of [[pane, 'drop'], [doc, 'dragstart'], [doc, 'keydown'], [view, 'blur']]) {
    assert.equal(getEventListeners(target, type).length, 0, type);
  }
  assert.equal(fire('drop', { files: [new File([], 'ignored')] }).defaultPrevented, false);
  assert.deepEqual(batches, []);
});

test('text, layout, local review drags, preview dialogs and sibling panels never add files', t => {
  const { fire, doc, pane, child, sibling, active, batches, update } = mount(t);
  const files = { types: ['Files'], files: [new File([], 'image.png')] };
  for (const types of [['text/plain'], ['text/uri-list'], ['application/x-panel']]) {
    for (const type of ['dragenter', 'dragover', 'drop']) {
      assert.equal(fire(type, { types }).defaultPrevented, false);
    }
  }
  assert.equal(fire('drop', files, sibling).defaultPrevented, false);
  fire('dragstart', files, doc);
  assert.equal(fire('dragover', files).defaultPrevented, false);
  update({ enabled: false });
  update({ enabled: true });
  assert.equal(fire('drop', files).defaultPrevented, false);
  fire('dragend', files, doc);
  pane.closest = () => child;
  assert.equal(fire('dragover', files).dataTransfer.dropEffect, 'none');
  assert.ok(fire('drop', files).defaultPrevented);
  assert.equal(active(), false);
  assert.deepEqual(batches, []);
  pane.closest = () => null;
  fire('drop', files);
  assert.equal(batches.length, 1);
});

test('the hint is a non-interactive status inside the pane, with no inactive markup', async () => {
  assert.equal(renderToStaticMarkup(h(AttachmentDropHint, { active: false })), '');
  const hint = renderToStaticMarkup(h(AttachmentDropHint, { active: true }));
  assert.match(hint, /role="status"/);
  assert.match(hint, /松开以添加图片或文件/);
  const css = await readFile(new URL('../src/conversation/attachment-drop.css', import.meta.url), 'utf8');
  assert.match(css, /\.dc-attachment-drop\s*\{[^}]*position:\s*absolute[^}]*pointer-events:\s*none/);
  assert.doesNotMatch(css, /position:\s*fixed|animation:|@import|url\(/);
});
