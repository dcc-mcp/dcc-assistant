import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MODE_KEY } from '../.test-build/presentation.js';
import { DCC_BUDDY_MODE_KEY, restoreMode, saveMode, useConversationMode } from '../.test-build/conversation-mode.js';
import { parseReadingScale, readingScales, useReadingScale } from '../.test-build/reading-scale.js';

function storage(entries) {
  const data = new Map(entries);
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

test('reading scale is host-local, uses reviewed steps and restores a legacy setting read-only', () => {
  for (const scale of readingScales) assert.equal(parseReadingScale(String(scale)), scale);
  for (const value of [null, '', '0', '250', '1.25', '150%']) assert.equal(parseReadingScale(value), 100);
  const current = 'dcc-buddy:reading-scale:v1:maya';
  const store = storage([['dcc-assistant:reading-scale:v1:maya', '125']]);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const Scale = ({surface}) => h('span', null, useReadingScale(surface)[0]);
  const draw = surface => renderToStaticMarkup(h(Scale, {surface}));
  try {
    Object.defineProperty(globalThis, 'window', {configurable:true, value:{localStorage:store}});
    assert.equal(draw('maya'), '<span>125</span>');
    assert.equal(store.getItem(current), null);
    assert.equal(draw('unreal'), '<span>100</span>');
    store.setItem(current, '110');
    assert.equal(draw('maya'), '<span>110</span>');
    store.getItem = () => { throw Error('Unavailable'); };
    assert.equal(draw('maya'), '<span>100</span>');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else delete globalThis.window;
  }
});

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
