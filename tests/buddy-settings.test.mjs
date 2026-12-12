import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MODE_KEY } from '../.test-build/presentation.js';
import { DCC_BUDDY_MODE_KEY, restoreMode, saveMode, useConversationMode } from '../.test-build/conversation-mode.js';

function storage(entries) {
  const data = new Map(entries);
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

test('restored mode uses the real hook and migrates a valid legacy preference without deleting it', () => {
  const store = storage([[MODE_KEY, 'coding']]);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const Mode = () => h('span', null, useConversationMode()[0]);
  try {
    Object.defineProperty(globalThis, 'window', {configurable: true, value: {localStorage: store}});
    assert.equal(renderToStaticMarkup(h(Mode)), '<span>coding</span>');
    assert.equal(store.getItem(DCC_BUDDY_MODE_KEY), null, 'render stays read-only');
    assert.equal(restoreMode(store, true), 'coding');
    assert.equal(store.getItem(DCC_BUDDY_MODE_KEY), 'coding');
    assert.equal(store.getItem(MODE_KEY), 'coding');
    saveMode(store, 'simple');
    assert.equal(store.getItem(MODE_KEY), 'simple');
    assert.equal(renderToStaticMarkup(h(Mode)), '<span>simple</span>');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else delete globalThis.window;
  }
});

test('current settings win and invalid or unwritable data never replaces a valid choice', () => {
  const current = storage([[MODE_KEY, 'simple'], [DCC_BUDDY_MODE_KEY, 'coding']]);
  assert.equal(restoreMode(current, true), 'coding');
  const invalid = storage([[MODE_KEY, 'PRIVATE']]);
  assert.equal(restoreMode(invalid, true), 'simple');
  assert.equal(invalid.getItem(DCC_BUDDY_MODE_KEY), null);
  const locked = storage([[MODE_KEY, 'coding']]);
  locked.setItem = () => { throw Error('read only'); };
  assert.equal(restoreMode(locked, true), 'coding');
  assert.doesNotThrow(() => saveMode(locked, 'simple'));
});
