import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { StreamStatus } from '../.test-build/conversation/Reply.js';
import { AgentThread } from '../.test-build/agent-ui/thread.js';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Thread from '../.test-build/cuemesh/Thread.js';
import Markdown from '../.test-build/conversation/Markdown.js';
import { publishedPictures, galleryColumns, imageShape, nextPicture } from '../.test-build/conversation/images.js';

test('stream status has one live label and a continuous, motion-safe indicator', async () => {
  const html = renderToStaticMarkup(h(StreamStatus, { label: '正在回复' }));
  assert.equal(html.match(/role="status"/g)?.length, 1);
  assert.equal(html.match(/正在回复/g)?.length, 1);
  assert.match(html, /class="dc-activity-dots" data-size="regular" aria-hidden="true">(<span><\/span>){3}<\/span>/);
  const css = await readFile(new URL('../src/conversation/activity-dots.css', import.meta.url), 'utf8');
  assert.match(css, /prefers-reduced-motion: no-preference/);
  assert.match(css, /forced-colors: none/);
  assert.match(css, /dc-activity-wave 1200ms ease-in-out infinite/);
  assert.match(css, /animation-delay: -300ms/);
  assert.match(css, /animation-delay: -150ms/);
  assert.doesNotMatch(css, /steps\(|#[\da-f]{3,8}\b/i);
  assert.match(css, /background: currentColor/);
});

const picture = { name: 'Panel <A>', mimeType: 'image/png',
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' };
const render = (messages, pending) => renderToStaticMarkup(h(Thread, {
  messages, pending, enabled: true, canCancel: true, onCancel: async () => {}, onSend: async () => {},
  mode: 'coding', onDraftApplied() {}, emptyLabel: 'empty',
}));

test('production thread keeps image-only replies, user images and filtered activity', () => {
  const html = render([
    { id: 'user', role: 'user', content: 'Inspect', images: [picture] },
    { id: 'reply', role: 'assistant', content: '', images: [picture, picture],
      publicDetails: [{ kind: 'tool', status: 'failed', name: 'Render', error: 'internal details' }] },
  ]);
  assert.equal(html.match(/<img /g)?.length, 3);
  assert.match(html, /data-columns="2"/);
  assert.match(html, /data-status="failed"/);
  assert.match(html, /预览 Panel &lt;A&gt;/);
  assert.match(html, /Shift \+ Enter/);
  assert.doesNotMatch(html, /internal details|复制回复|av-run-status/);
});

test('pending projections inherit published media by ID and can explicitly clear it', () => {
  const messages = [{ id: 'reply', role: 'assistant', content: 'old', images: [picture] }];
  const pending = { key: 'run', assistantMessageId: 'reply', input: 'Inspect', text: 'progress' };
  const html = render(messages, pending);
  assert.equal(html.match(/<img /g)?.length, 1);
  assert.match(html, /progress/);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /aria-label="停止"/);
  assert.doesNotMatch(render(messages, { ...pending, images: [] }), /<img /);
});

test('pending prompt media survives first paint and reconciles only by message identity', () => {
  const pending = {key:'r', input:'', text:'', inputImages:[picture], images:[picture]};
  assert.equal(render([],pending).match(/<img /g)?.length,2);
  const history = [{id:'u',role:'user',content:'',images:[picture]}];
  assert.equal(render(history,{...pending,userMessageId:'u'}).match(/<img /g)?.length,2);
  assert.doesNotMatch(render(history,{...pending,userMessageId:'u',inputImages:[],images:[]}),/<img /);
});

test('media projection bounds count and payloads and never forwards URLs or SVG', () => {
  assert.equal(publishedPictures(Array(20).fill(picture)).length, 12);
  assert.deepEqual(publishedPictures([null, {src:'https://example.invalid/x'},
    {...picture, mimeType:'image/svg+xml'}, {...picture, data:'javascript:bad!'},
    {...picture, data:picture.data + 'A'.repeat(4 * 1024 * 1024)}]), []);
  assert.deepEqual([1,2,3,4,5].map(galleryColumns), [1,2,3,2,3]);
  assert.deepEqual([[48,48],[300,700],[1280,400],[500,400]].map(pair => imageShape(...pair)),
    ['small','portrait','wide','regular']);
  assert.equal(nextPicture(0,3,-1), 2);
  assert.equal(nextPicture(2,3,1), 0);
});

test('GFM is readable mid-fence, copyable and inert', () => {
  const content = ['| A | B |','|---|---|','| a | b |','','![ref](https://example.invalid/x)',
    '', '```ts','const x = "<script>";'].join('\n');
  const html = renderToStaticMarkup(h(Markdown, { content }));
  assert.match(html, /<table>/);
  assert.match(html, /aria-label="复制代码"/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<img|example.invalid|<script>/);
});

test('the running label belongs to the host before and after the first fragment', () => {
  for (const text of ['', 'partial']) {
    const html = renderToStaticMarkup(h(AgentThread, {
      messages: [], pending: { key: 'r', input: 'Inspect', text }, enabled: true,
      onSend: async () => {}, labels: { waiting: 'Working on your scene' },
    }));
    assert.match(html, /Working on your scene/);
    assert.doesNotMatch(html, /正在回复/);
  }
});

test('inactive status keeps the text, and hidden pages do not run the busy indicator', async () => {
  const paused=renderToStaticMarkup(h(StreamStatus,{label:'正在等待',busy:false}));
  assert.match(paused,/正在等待/);
  assert.doesNotMatch(paused,/dc-activity-dots/);
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document');
  try {
    Object.defineProperty(globalThis,'document',{configurable:true,value:{hidden:true}});
    assert.equal(renderToStaticMarkup(h(StreamStatus,{label:'正在回复'})),'');
  } finally {
    if (previous) Object.defineProperty(globalThis,'document',previous);
    else delete globalThis.document;
  }
  const css=await readFile(new URL('../src/cuemesh/workbench.css',import.meta.url),'utf8');
  assert.doesNotMatch(css,/\.cm-main-agent:hover[^{}]*\{[^}]*background:\s*#202023/);
});

test('connection status hover uses theme foreground and surface tokens', async () => {
  const css = await readFile(new URL('../src/brand.css', import.meta.url), 'utf8');
  const rule = css.match(/\.cm-connection-status:hover:not\(:disabled\)\s*\{([^}]+)\}/)?.[1];
  assert.match(rule, /background:\s*var\(--dc-inset\)/);
  assert.match(rule, /color:\s*var\(--dc-text\)/);
});
