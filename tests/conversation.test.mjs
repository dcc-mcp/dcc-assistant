import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { StreamStatus } from '../.test-build/conversation/Reply.js';
import { AgentActivityDots } from '@auroraview/agent-ui/streaming-cards';
import { formatSourceBadge } from '../.test-build/conversation/sourceBadge.js';
import { AGENT_DCC_CATALOG } from '@auroraview/agent-ui/icons-catalog';
import { clientPointToImageNormalized } from '@auroraview/agent-ui/live-viewport';
import { toNormalizedViewportCoords } from '../.test-build/viewport-input.js';
import { DocumentPreviewCard } from '../.test-build/conversation/DocumentPreviewCard.js';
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
  assert.ok(html.includes(renderToStaticMarkup(h(AgentActivityDots))));
  assert.equal(html.match(/class="av-agent-dot" aria-hidden="true"/g)?.length, 3);
  const css = await readFile(new URL(import.meta.resolve('@auroraview/agent-ui/streaming-cards.css')), 'utf8');
  assert.match(css, /prefers-reduced-motion: reduce[^}]*\.av-agent-dot[^}]*animation: none/);
  const overrides = await readFile(new URL('../src/conversation/activity-dots.css', import.meta.url), 'utf8');
  assert.match(overrides, /forced-colors: active[^}]*animation: none[^}]*CanvasText/);
  assert.doesNotMatch(overrides, /@keyframes/);
});

test('the host coordinate entry delegates to the SDK and keeps invalid rectangles inert', () => {
  assert.equal(toNormalizedViewportCoords, clientPointToImageNormalized);
  const rect = {left: 10, top: 15, width: 100, height: 80};
  assert.deepEqual(toNormalizedViewportCoords(60, 122, rect), {nx: 0.5, ny: 1});
  assert.equal(toNormalizedViewportCoords(60, 22, {...rect, width: 0}), null);
});

test('document previews expose only a label and require a host action to open', () => {
  const props = { name: 'Shot', path: 'internal/shot.blend', sizeBytes: 2048, previewText: '# Shot\n1\n2\n3\nEXCESS' };
  const preview = renderToStaticMarkup(h(DocumentPreviewCard, props));
  assert.match(preview, /data-testid="agent-file-artifact-card" data-kind="model3d"/);
  for (const name of ['scene.hip', 'scene.hiplc', 'SCENE.HIPLC']) {
    const card = renderToStaticMarkup(h(DocumentPreviewCard, {name}));
    assert.match(card, /data-kind="model3d"/);
    assert.match(card, /3D Asset/);
  }
  assert.match(preview, /2.0 KB/);
  assert.doesNotMatch(preview, /EXCESS|internal\/|<button/);
  const active = renderToStaticMarkup(h(DocumentPreviewCard, {...props, compact: true, onOpen() {}}));
  assert.match(active, /agent-artifact-open-btn/);
  assert.doesNotMatch(active, /dc-document-excerpt|internal\//);
});

test('source badges use canonical DCC identities and keep unknown channel names intact', () => {
  for (const product of AGENT_DCC_CATALOG) {
    assert.equal(formatSourceBadge(product.name)?.dccApp, product.id);
    assert.equal(formatSourceBadge(product.id + '-2026.1')?.dccApp, product.id);
  }
  assert.deepEqual(formatSourceBadge('local-HoudiniFX-02', 'SideFX Houdini'), {dccApp: 'houdini', label: 'Houdini 当前面板'});
  assert.equal(formatSourceBadge('gaeaea')?.dccApp, 'gaea');
  assert.equal(formatSourceBadge('Renderer Maya2026.1')?.dccApp, 'maya');
  assert.equal(formatSourceBadge('Render: Cinema 4D')?.dccApp, 'c4d');
  assert.equal(formatSourceBadge('community')?.dccApp, undefined);
  assert.deepEqual(formatSourceBadge('community Maya 2025'), {dccApp:'maya', label:'Maya 面板同步'});
  assert.equal(formatSourceBadge('Maxwell')?.dccApp, undefined);
  assert.equal(formatSourceBadge('desktop'), null);
  assert.deepEqual(formatSourceBadge('feishu'), {label: '飞书同步'});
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
  assert.doesNotMatch(paused,/av-agent-dots/);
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
