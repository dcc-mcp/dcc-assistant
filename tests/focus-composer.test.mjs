import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { FocusComposer, FocusToolbar } from '../.test-build/conversation/FocusComposer.js';

const editor = h('textarea', { defaultValue: 'draft <work>' });
const button = label => h('button', { type: 'button' }, label);

test('the project row and mascot are siblings of the original editor box', () => {
  const html = render(h(FocusComposer, {
    mascot: h('span', null, 'buddy'),
    context: h('div', { className: 'dcc-context-row' }, 'project'),
    className: 'home', boxClassName: 'dc-composer-frame', boxStyle: { borderRadius: 24 },
  }, editor));
  assert.match(html, /^<div class="dc-focus-composer dcc-composer-stack home" data-context="true"><span>buddy<\/span><div class="dcc-context-row">project<\/div><div class="dcc-composer-box [^"]* dc-composer-frame"/);
  assert.match(html, /data-dcc-slot="composer" style="border-radius:24px"><textarea>draft &lt;work&gt;<\/textarea><\/div><\/div>$/);
});

test('the host can collapse the row independently of the stack and owns the form and stop button', () => {
  const collapsed = render(h(FocusComposer, { context: false, mascot: null }, editor));
  assert.match(collapsed, /dcc-composer-stack/);
  assert.doesNotMatch(collapsed, /data-context|data-disabled|<button|<form|toolbar/);
  const flat = render(h('form', null, h(FocusComposer, { layered: false, disabled: true },
    editor, h(FocusToolbar, { leading: null }, button('Stop')))));
  assert.doesNotMatch(flat, /dcc-composer-stack|data-context|<fieldset|aria-disabled|<button[^>]* disabled/);
  assert.match(flat, /data-dcc-slot="composer" data-disabled="true"><textarea>/);
  assert.equal(flat.match(/<form\b/g)?.length, 1);
  assert.equal(flat.match(/<button\b/g)?.length, 1);
  assert.ok(flat.includes('<button type="button">Stop</button>'));
});

test('the Agent UI footer keeps the leading popup and trailing actions on one toolbar', () => {
  const leading = h('div', null, button('Add'), h('div', { role: 'dialog' }, 'Files'));
  const html = render(h(FocusToolbar, { leading }, button('Voice'), button('Send')));
  assert.match(html, /^<div class="dcc-composer-toolbar [^"]*" data-dcc-slot="toolbar"><div class="dcc-composer-leading [^"]*overflow-visible[^"]*">/);
  assert.ok(html.includes(render(leading) + '</div><div class="dcc-composer-actions '));
  assert.ok(html.endsWith(render(button('Voice')) + render(button('Send')) + '</div></div>'));
  assert.doesNotMatch(html, /overflow-hidden|overflow-clip|<form|<textarea/);
});

test('the shell exposes popovers, adapts to the panel width and preserves touch targets', async () => {
  const css = await readFile(new URL('../src/conversation/focus-composer.css', import.meta.url), 'utf8');
  const rules = [...css.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  for (const name of ['dc-focus-composer', 'dcc-composer-box', 'dcc-composer-toolbar', 'dcc-composer-leading', 'dcc-composer-actions']) {
    const declarations = rules.filter(([, selectors]) =>
      selectors.split(',').some(selector => selector.trim().endsWith('.' + name))
    ).map(([, , body]) => body).join('\n');
    assert.match(declarations, /overflow:\s*visible/, name);
    assert.doesNotMatch(declarations, /overflow(?:-[xy])?:\s*(?:hidden|clip|auto|scroll)/, name);
  }
  assert.match(css, /@container buddy-composer \(max-width: 460px\)/);
  assert.match(css, /\[data-composer-size="mini"\][^{]*\.dc-panel-model > svg:first-child\s*\{\s*display: none/);
  assert.match(css, /\[data-inline="true"\][^{]*\.dcc-composer-toolbar\s*\{\s*display: contents/);
  assert.match(css, /@media \(pointer: coarse\)[^]*--dc-composer-target: max\(44px, [^;]*var\(--dh-target, 44px\)/);
  assert.match(css, /min-inline-size: var\(--dc-composer-target\);\s*min-block-size: var\(--dc-composer-target\)/);
  assert.doesNotMatch(css, /\b\d+vw\b|\bzoom:|@media\s*\((?:min|max)-width:/);
});

test('inline mode hides the decorative host chip instead of project controls', async () => {
  const css = await readFile(new URL('../src/focus-panel.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\[data-inline="true"\][^{]*\.dc-bound-context\s*\{[^}]*display:\s*none/);
  assert.match(css, /\[data-inline="true"\][^{]*\.dc-instance-chip/);
});
