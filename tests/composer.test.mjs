import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  acceptFiles, clipboardFiles, composerSource, encodeAttachment, prepareTurn, selectionError,
} from '../.test-build/composer.js';
import { composerLayout } from '../.test-build/agent-ui/thread.js';
import { matchSkill, matchTarget } from '../.test-build/agent-ui/composer-targets.js';
import { ComposerPicker } from '../.test-build/cuemesh/Composer.js';
import CueMeshThread from '../.test-build/cuemesh/Thread.js';
import { hostPresentation } from '../.test-build/host-presentation.js';
import Markdown from '../.test-build/Markdown.js';

const caps = {attachmentBytes: 8192, imageBytes: 8192, skills: []};

test('selecting, dropping and pasting files use the same typed queue limit', () => {
  const png = new File(['image1'], 'ref.png', {type: 'image/png'});
  const second = new File(['image2'], 'next.webp', {type: 'image/webp'});
  const note = new File(['plain text'], 'note.md', {type: ''});
  const pdf = new File(['%PDF-1.7'], 'file.pdf', {type: 'application/pdf'});
  assert.deepEqual(clipboardFiles({files: [png]}), [png]);
  assert.deepEqual(acceptFiles([png, note], [], caps).files, [png, note]);
  assert.deepEqual(acceptFiles([second], [png], caps).files, [png]);
  assert.match(acceptFiles([pdf], [], caps).error, /UTF-8/);
});

test('the existing reference-image path receives original bytes and file previews stay bounded', async () => {
  const png = new File([new Uint8Array([137, 80, 78, 71])], 'ref.png', {type: 'image/png'});
  assert.deepEqual(await encodeAttachment(png), {
    name: 'ref.png', mimeType: 'image/png', encoding: 'base64', data: 'iVBORw==',
  });
  const text = await encodeAttachment(new File(['x'.repeat(4000)], 'note.txt', {type: 'text/plain'}));
  assert.equal(text.encoding, 'text');
  assert.equal(text.data.length, 3000);
});

const session = {id:'here', agent_id:'agent'};
const others = Array.from({length: 14}, (_, i) => ({...session, id: 'ref-' + i, title: '同名会话'}));
const skill = {id:'maya-scene', label:'Maya scene'};
const source = composerSource({...caps, skills:[skill, skill]}, [session, ...others, ...others,
  {id:'foreign', agent_id:'another'}], session);
const empty = {references:[], files:[]};

test('typed @ and $ suggestions start at a word boundary and respect the caret', () => {
  assert.deepEqual(matchTarget('看 @同名 会话 后文', '@', 8), {query:'同名 会话', offset:2, endOffset:8});
  assert.deepEqual(matchSkill('选 $maya 后文', '$', 7), {query:'maya', offset:2, endOffset:7});
  assert.equal(matchTarget('name@example', '@', 12), null);
  assert.equal(matchSkill('foo$bar', '$', 7), null);
});

test('the picker lists every scoped option, distinguishes same-title rows and keeps removals enabled at capacity', () => {
  const draft = {references:others.slice(0,8).map(item=>item.id), skill:skill.id};
  const render = menu => renderToStaticMarkup(createElement(ComposerPicker, {source, draft, menu, disabled:false}));
  const refs = render('references');
  assert.equal(refs.match(/<button/g)?.length, 14);
  assert.equal(refs.match(/aria-pressed="true"/g)?.length, 8);
  assert.equal(refs.match(/disabled=""/g)?.length, 6);
  assert.match(refs, /ref-13/);
  assert.doesNotMatch(refs, /foreign/);
  const skills = render('skills');
  assert.match(skills, /aria-pressed="true"/);
  assert.match(skills, /Maya scene/);
  assert.doesNotMatch(skills, /Agent 默认|不使用指导/);
});

test('only other sessions of this Agent and advertised Skills are offered once', () => {
  assert.deepEqual(source.references, others);
  assert.deepEqual(source.capabilities.skills, [skill]);
  assert.equal(composerSource(caps, others, undefined), undefined);
  assert.equal(composerSource(undefined, others, session), undefined);
  assert.match(selectionError(source, {...empty, references:['foreign']}), /引用/);
  assert.match(selectionError(source, {...empty, references:['here']}), /引用/);
  assert.match(selectionError(source, {...empty, references:others.slice(0,9).map(item=>item.id)}), /上限/);
  assert.match(selectionError(source, {...empty, skill:'not-advertised'}), /Skill/);
});

test('scene starters require an unambiguous matching scene Skill, even for Desktop', () => {
  assert.equal(hostPresentation('maya', []).sceneAction, undefined);
  assert.equal(hostPresentation('unreal', [skill]).sceneAction, undefined);
  assert.equal(hostPresentation('desktop', [{id:'unrelated'}]).sceneAction, undefined);
  assert.equal(hostPresentation('desktop', [skill, {id:'unreal-level'}]).sceneAction, undefined);
  assert.equal(hostPresentation(undefined, [skill]).sceneAction.skill, skill.id);
  assert.equal(hostPresentation('maya', [skill]).sceneAction.skill, skill.id);
  assert.equal(hostPresentation('toString').surface, 'desktop');
});

test('Ctrl+V uses clipboard item fallback, keeps text paste native and never doubles a screenshot', () => {
  const png = new File(['screenshot'], 'image.png', {type:'image/png'});
  const items = [{kind:'string'}, {kind:'file', getAsFile:()=>null}, {kind:'file', getAsFile:()=>png}];
  assert.deepEqual(clipboardFiles({files:[], items}), [png]);
  assert.deepEqual(clipboardFiles({files:[png], items}), [png]);
  assert.deepEqual(clipboardFiles({files:[], items:[{kind:'string'}]}), []);
});

test('host byte caps, disabled uploads, filenames, encoding and per-turn limits are enforced', async () => {
  const note = new File(['一'], 'note.md');
  const png = new File(['abc'], 'a.png', {type:'image/png'});
  for (const file of [note, png]) {
    assert.match(acceptFiles([file], [], {imageBytes:0, attachmentBytes:0}).error, /不支持/);
    assert.match(acceptFiles([file], [], {imageBytes:2, attachmentBytes:2}).error, /最大 2 B/);
    assert.deepEqual(acceptFiles([file], [], {imageBytes:3, attachmentBytes:3}).files, [file]);
  }
  for (const name of ['../note.md', 'a\\b.txt', 'bad\n.txt', '中'.repeat(85)+'.md']) {
    assert.match(acceptFiles([new File(['x'], name)], [], caps).error, /文件名/);
  }
  assert.match(acceptFiles([note], Array(8).fill(note), caps).error, /8/);
  assert.match(acceptFiles([new File([], 'empty.md')], [], caps).error, /空/);
  for (const data of [new Uint8Array([0xff]), 'binary\0data', '\uFEFF']) {
    await assert.rejects(prepareTurn('read', {...empty, files:[new File([data], 'bad.txt')]}, ()=>source), /UTF-8/);
  }
  const preview = await encodeAttachment(new File(['a'.repeat(2999)+'😀end'], 'emoji.txt'));
  assert.equal(preview.data, 'a'.repeat(2999)+'😀');
});

test('turn preparation emits only scoped context and rechecks capabilities after reads', async () => {
  const note = new File(['原文'], 'note.md');
  const image = new File(['abc'], 'ref.jpg', {type:'image/jpeg'});
  const selection = {skill:skill.id, references:['ref-13'], files:[note, image]};
  assert.equal(await prepareTurn('hello', empty, ()=>undefined), undefined);
  assert.equal(await prepareTurn('hello', empty, ()=>source), undefined);
  assert.deepEqual(await prepareTurn('read', selection, ()=>source), {
    referenceSessionIds:['ref-13'], skillIds:[skill.id],
    attachments:[
      {name:'note.md', mimeType:'text/plain', encoding:'text', data:'原文'},
      {name:'ref.jpg', mimeType:'image/jpeg', encoding:'base64', data:'YWJj'},
    ],
  });
  let latest = source;
  const pending = prepareTurn('read', selection, ()=>latest);
  latest = {...source, capabilities:{...source.capabilities, imageBytes:0}};
  await assert.rejects(pending, /不支持参考图/);
  await assert.rejects(prepareTurn('文'.repeat(5500), empty, ()=>source), /16 KiB/);
});

const renderThread = (composer, enabled=true) => renderToStaticMarkup(createElement(CueMeshThread, {
  messages:[], mode:'simple', enabled, canCancel:false, composer,
  onSend:async()=>{}, onCancel:async()=>{}, onDraftApplied:()=>{}, emptyLabel:'Empty',
}));

test('the shared footer renders once with scoped shortcuts and no unsupported prompt hints', () => {
  const html = renderThread(source);
  assert.equal(html.match(/aria-label="引用会话"/g)?.length, 1);
  assert.equal(html.match(/aria-label="选择本轮 Skill"/g)?.length, 1);
  assert.match(html, /placeholder="描述任务，@ 引用会话，\$ 选 Skill…"/);
  assert.match(html, /accept="image\/png,image\/jpeg,image\/webp"/);
  assert.match(html, /Ctrl\+V/);
  assert.doesNotMatch(html, /选择 DCC 实例|指定 DCC|自动执行|foreign/);
  const limited = renderThread(composerSource({imageBytes:0, attachmentBytes:0, skills:[]}, [], session));
  assert.match(limited, /placeholder="描述任务…"/);
  for (const label of ['引用会话', '选择本轮 Skill', '选择参考图', '选择文件', '添加参考图', '添加本地文件']) {
    assert.match(limited, new RegExp('aria-label="'+label+'"[^>]*disabled'));
  }
  assert.doesNotMatch(renderThread(undefined), /type="file"|@ 引用会话|选 Skill/);
  assert.match(renderThread(source, false), /aria-label="添加附件、引用或 Skill"[^>]*disabled/);
});

test('logical pane sizes select compact controls and keep popup bounds above the footer', () => {
  for (const [width, size] of [[260,'mini'], [320,'small'], [750/2,'medium'], [480,'large'], [1080,'large']]) {
    for (const [height, formHeight] of [[160,128], [240,175], [460,260], [740,110]]) {
      const bottom = height - 13.5;
      const layout = composerLayout(width, height, formHeight, bottom);
      assert.equal(layout.size, size);
      assert.ok(layout.bottom >= 46);
      assert.ok(layout.menuHeight >= 80);
      assert.ok(layout.bottom + layout.menuHeight <= bottom - 6);
      if (height >= 460) assert.ok(layout.bottom > formHeight);
    }
  }
});

test('tables scroll in their own focusable region and the composer has one focus outline', async () => {
  const table = renderToStaticMarkup(createElement(Markdown, {content:
    '| 对象名称 | 详细内容 |\n| -- | -- |\n| 当前场景 | ' + '长'.repeat(400) + ' |'}));
  assert.match(table, /class="cm-reply-table" role="region" aria-label="回复表格" tabIndex="0"><table>/i);
  assert.match(table, /<td>当前场景<\/td>/);
  const css = await readFile(new URL('../src/cuemesh/workbench.css', import.meta.url), 'utf8');
  assert.match(css, /\.cm-reply-table\s*\{[^}]*overflow-x:\s*auto/);
  assert.match(css, /td:first-child\s*\{[^}]*min-width:\s*8\.5em[^}]*word-break:\s*keep-all/);
  assert.match(css, /\.av-agent-composer textarea:focus\s*\{[^}]*outline:\s*none/);
  assert.match(css, /\.av-agent-composer:focus-within\s*\{[^}]*border-color:\s*var\(--cm-accent\)/);
  assert.match(css, /\.cm-composer-add-menu\s*\{[^}]*var\(--av-menu-height,[^}]*overflow:\s*auto/);
});
