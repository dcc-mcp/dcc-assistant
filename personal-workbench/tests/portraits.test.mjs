import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PersonalWorkbenchHeader, PersonalWorkbenchThread } from '@dcc-mcp/personal-workbench';
import { motionFor, posterFor } from '../dist/motion/index.js';
import { localMotion } from '../../scripts/persona-atlases.mjs';

const tool = {kind: 'tool', status: 'running', protocol: 'cua', name: 'Inspect', runKey: 'run'};
const pending = {key: 'run', publicDetails: [tool]};
const header = props => h(PersonalWorkbenchHeader, {agentDisplayName: '小X', ...props});
const paint = (props, turns = []) => renderToStaticMarkup(h(PersonalWorkbenchThread, {header: header(props), turns}));

test('the personal header keeps a human expression during ordinary conversation and thought', () => {
  const turn = {id: 'turn', userText: JSON.stringify(tool), thoughtText: 'mcp__host__inspect',
    steps: [{id: 'step', text: 'dcc-cua.ui-control', status: 'running'}], replyMarkdown: '', streaming: true};
  for (const props of [{}, {status: 'running'}, {status: 'running', pending: {key: 'run'}},
    {status: 'idle', pending}, {pending: {...pending, key: 'new'}}]) {
    const html = paint(props, [turn]);
    assert.match(html, /data-profile="fold"/);
    assert.doesNotMatch(html, /data-state="(?:mcp|cua)"/);
  }
  assert.match(paint({status: 'running'}, [turn]), /data-state="thinking"/);
  assert.match(paint({}), /class="dc-persona-frame" alt="" width="44" height="44"/);
  assert.match(paint({}, [{...turn, replyMarkdown: 'Visible answer'}]), /data-state="speaking"/);
  assert.match(paint({agentDisplayName: 'Agent Buddy'}), /title="DCC Buddy"/);
  assert.match(paint({agentDisplayName: 'My Studio'}), /title="My Studio"/);
  assert.match(paint({agentId: 'voxy.l'}), /data-profile="classic"/);
  assert.match(paint({agentId: 'voxy.l', profile: 'chick'}), /data-profile="chick"/);
});

test('a host avatar wins, and approval or failure supersedes any live tool', () => {
  assert.match(paint({status: 'running', pending}), /aria-label="折角团 · 正在执行 CUA 操作"/);
  const mcp = {key: 'run', publicDetails: [{...tool, protocol: 'mcp', input: 'PRIVATE'}]};
  const active = paint({profile: 'classic', pending: mcp});
  assert.match(active, /aria-label="方糖 · 正在调用 MCP 工具"/);
  assert.doesNotMatch(active, /PRIVATE|Inspect/);
  assert.match(paint({pending, notice: 'error'}), /data-state="failed"/);
  assert.match(paint({pending, notice: 'approval'}), /data-state="waiting"/);
  for (const current of [undefined, pending]) {
    const html = paint({avatar: h('span', null, 'Host avatar'), pending: current});
    assert.match(html, /Host avatar/);
    assert.doesNotMatch(html, /dc-assistant-portrait|dc-persona-stage/);
  }
});

test('approval, failure and termination suppress stale workbench busy indicators in both header paths', () => {
  const turn={id:'turn',runKey:'run',streaming:true,replyMarkdown:'partial',
    steps:[{id:'operation',status:'running',text:'inspect Scene'}]};
  for(const [props,state,label] of [
    [{notice:'approval'},'waiting','正在等待'], [{notice:'error'},'failed','操作失败'],
    [{pending:{...pending,phase:'waiting'}},'waiting','正在等待'],
    [{outcome:'failed'},'failed','操作失败'], [{outcome:'success'},'success','已完成'],
    [{status:'idle'},'idle',''],
  ]) {
    const identity={agentDisplayName:'小X',status:'running',pending,...props};
    for (const control of [{assistant:identity},{header:header(identity)}]) {
      const html=renderToStaticMarkup(h(PersonalWorkbenchThread,{
        ...control,turns:[turn],reasoningDisplayMode:'expanded',
      }));
      assert.ok(html.includes('data-state="'+state+'"'),state);
      assert.ok(html.includes('role="status" aria-live="polite">'+label+'</span>'));
      assert.doesNotMatch(html,/dc-activity-dots|personal-spin|正在回复|正在核验|正在运行|正在整理回复/);
    }
  }
  const errored=paint({pending},[{...turn,errorText:'Stopped'}]);
  assert.match(errored,/Stopped/);
  assert.doesNotMatch(errored,/dc-activity-dots|正在回复|正在核验|正在运行/);
  const finished=paint({pending,status:'running'},[{...turn,streaming:false}]);
  assert.match(finished,/data-state="idle"/);
  assert.doesNotMatch(finished,/dc-activity-dots|personal-spin|正在回复|正在执行 CUA/);
  const next=paint({pending:{key:'new',publicDetails:[{...tool,runKey:'new'}]}},[{...turn,streaming:false}]);
  assert.match(next,/data-state="cua"/);
  const history=paint({},[turn,{id:'next',replyMarkdown:'Complete'}]);
  assert.doesNotMatch(history,/dc-activity-dots|personal-spin|正在回复|正在核验/);
});

test('workbench ignores mimicked protocols, previous attempts and hidden document activity', () => {
  const turn={id:'turn',runKey:'run',attempt:2,streaming:true,replyMarkdown:''};
  const active={...pending,attempt:2};
  assert.match(paint({pending:active},[turn]),/data-state="cua"/);
  assert.match(paint({pending:{...pending,attempt:1}},[turn]),/data-state="thinking"/);
  for(const name of ['mcp__host__inspect','dcc-cua.ui-control']) {
    const detail={kind:'tool',name,status:'running',title:'PRIVATE'};
    const html=paint({pending:{...active,publicDetails:[detail]}},[turn]);
    assert.match(html,/data-state="executing"/);
    assert.doesNotMatch(html,/PRIVATE|正在调用 MCP|正在执行 CUA/);
  }
  const original=Object.getOwnPropertyDescriptor(globalThis,'document');
  try {
    Object.defineProperty(globalThis,'document',{configurable:true,value:{hidden:true}});
    assert.doesNotMatch(paint({pending:active},[turn]),/dc-activity-dots|personal-spin/);
  } finally {
    if (original) Object.defineProperty(globalThis,'document',original);
    else delete globalThis.document;
  }
  assert.match(paint({pending:active},[turn]),/dc-activity-dots/);
});

test('only a scoped header can request the current motion atlas', () => {
  const requests = [];
  const motion = (profile, state) => {
    requests.push([profile, state]);
    return '/fixture/' + state + '.webp';
  };
  assert.doesNotMatch(paint({motion}), /<canvas/);
  assert.doesNotMatch(paint({motion, sessionId: 'live', motionPreference: 'off'}), /<canvas/);
  assert.match(paint({sessionId: 'live', motionPreference: 'on'}), /data-motion-preference="on"/);
  assert.doesNotMatch(paint({motion, sessionId: 'live', avatar: 'custom'}), /<canvas/);
  const html = paint({motion, sessionId: 'live', pending}, [{id: 'old', replyMarkdown: 'Done'}]);
  assert.equal(html.match(/<canvas/g)?.length, 1);
  assert.deepEqual(requests, [['fold', 'cua']]);
});

test('the workbench uses the illustrated outcome even in the active header with motion off', async () => {
  for (const profile of ['classic', 'fold', 'chick']) {
    for (const outcome of ['success', 'failed']) {
      const html = paint({sessionId: 'live', profile, outcome, motionPreference: 'off'});
      const file = new URL('../../src/brand/portraits/' + profile + '-' + outcome + '.webp', import.meta.url);
      assert.deepEqual(readFrame(html), await readFile(file), profile + ' ' + outcome);
      assert.doesNotMatch(html, /<canvas/);
    }
  }
});

test('the built workbench resolves all 30 pinned external atlases only for a current session', async () => {
  const pins = await localMotion();
  assert.deepEqual(JSON.parse(await readFile(new URL('../dist/motion/manifest.json', import.meta.url))), pins);
  const html = paint({sessionId: 'live', pending}, [{id: 'old', replyMarkdown: 'Past reply'}]);
  assert.equal(html.match(/<canvas/g)?.length, 1);
  assert.match(html, /data-state="cua"/);
  assert.deepEqual(readFrame(html), await readFile(new URL('../../src/brand/pets/fold/work.svg', import.meta.url)));
  assert.doesNotMatch(html, /\/motion\/[^"]+\.webp|data-ready/);
  assert.doesNotMatch(paint({sessionId: ' '}), /<canvas/);
  assert.doesNotMatch(paint({sessionId: 'live', motion: () => undefined}), /<canvas/);
  for (const [file, hash] of Object.entries({...pins.sha256, ...pins.posters})) {
    const [profile, state] = file.split('.')[0].split('/');
    const url = file.endsWith('.png') ? posterFor(profile, state) : motionFor(profile, state);
    assert.equal(url, new URL('../dist/motion/' + file, import.meta.url).href);
    assert.equal(createHash('sha256').update(await readFile(new URL(url))).digest('hex'), hash, file);
  }
});

function readFrame(html) {
  const src = html.match(/<img class="dc-persona-frame"[^>]*src="([^"]+)"/)?.[1];
  assert.ok(src?.startsWith('data:image/'), 'missing local frame');
  const comma = src.indexOf(',');
  const payload = src.slice(comma + 1);
  if (src.slice(0, comma).endsWith(';base64')) return Buffer.from(payload, 'base64');
  return Buffer.from(decodeURIComponent(payload.replaceAll('&quot;', '"').replaceAll('&#x27;', "'")
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')));
}

test('only a host-selected workbench surface applies scoped theme and native appearance', () => {
  const html = props => renderToStaticMarkup(h(PersonalWorkbenchThread, {turns: [], ...props}));
  const standalone = html({turns: [{id: '1', source: 'Maya', replyMarkdown: 'Blender'}]});
  assert.doesNotMatch(standalone, /data-dcc-host=/);
  assert.match(standalone, /data-profile="classic"/);
  assert.match(html({currentSurface: 'DaVinci Resolve'}), /data-dcc-host="davinci"/);
  assert.match(html({currentSurface: 'Maya 2026'}), /data-dcc-host="maya"/);
  assert.match(html({host: {id:'Word'}}), /data-dcc-theme="light"/);
  const mismatched = html({currentSurface: 'Word', host: {id:'PS', theme:'dark',colors:{panel:'#121212'}}});
  assert.match(mismatched, /data-dcc-host="word"/);
  assert.doesNotMatch(mismatched, /--dcc-native-panel|data-dcc-host="photoshop"/);
  const native = html({currentSurface: 'Photoshop', host: {id:'PS', theme:'dark',colors:{panel:'#121212'}}});
  assert.match(native, /data-dcc-host="photoshop"/);
  assert.match(native, /--dcc-native-panel:#121212/);
  assert.match(native, /data-dcc-theme="dark"/);
});

test('the standalone entry embeds the correct bytes for every pose with no host asset loader', async () => {
  const css = await readFile(new URL(import.meta.resolve('@dcc-mcp/personal-workbench/styles.css')), 'utf8');
  assert.match(css, /\.dcc-personal-workbench \.dc-persona /);
  assert.match(css, /prefers-reduced-motion: no-preference/);
  for (const profile of ['classic', 'fold', 'chick']) {
    for (const [pose, props] of [
      ['idle', {}], ['thinking', {pending: {key: 'run'}}],
      ['searching', {pending: {key: 'run', phase: 'searching'}}],
      ['executing', {pending: {key: 'run', phase: 'executing'}}],
      ['speaking', {pending: {key: 'run', text: 'Answer'}}],
      ['waiting', {notice: 'approval'}], ['failed', {notice: 'error'}], ['success', {outcome: 'success'}],
      ['work', {pending}],
    ]) {
      const html = paint({profile, ...props});
      const path = pose === 'work' ? `pets/${profile}/work.svg` :
        `portraits/${profile}${pose === 'idle' ? '' : '-' + pose}.webp`;
      const bytes = await readFile(new URL('../../src/brand/' + path, import.meta.url));
      assert.ok(bytes.equals(readFrame(html)), path);
      assert.doesNotMatch(html, /<canvas|dc-persona-blink/);
    }
  }
});
