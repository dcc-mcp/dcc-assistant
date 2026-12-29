import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'vite';
import { setImmediate as nextTick } from 'node:timers/promises';
import { assistantMounts } from '../.test-build/mount.js';
import { hostPolicy } from '../.test-build/conversation/HostTheme.js';
import { catalog, desktop } from './host-ids.mjs';
import { current, here, session as other, unreal, view as composerView } from './handoff-fixture.mjs';
import { readingScales } from '../.test-build/reading-scale.js';
import { publicDetails } from '../.test-build/presentation.js';

// Exercise real CSS and asset imports with the offline SSR build, without a browser or server.
await build({
  configFile: false, logLevel: 'error', base: '/assistant/', publicDir: false,
  build: {ssr: true, outDir: '.test-build/ssr', emptyOutDir: false,
    rollupOptions: {input: {Assistant: 'src/Assistant.tsx', Persona: 'src/conversation/Persona.tsx'}}},
});
const { Assistant } = await import('../.test-build/ssr/Assistant.js');
const { Persona } = await import('../.test-build/ssr/Persona.js');

const call = {kind: 'tool', name: 'mcp__studio__inspect', status: 'running'};
const pending = {key: 'run', input: 'Request', text: ''};
const live = {...pending, publicDetails: [{...call, protocol:'mcp'}]};
const agent = {id: 'voxy.x', name: 'Studio'};
const session = {id: 'chat', agent_id: agent.id};
function render(patch = {}, capabilities = {}, motionPreference) {
  const view = {connected: true, instanceId: 'host', agent, sessions: [session], sessionId: session.id,
    messages: [], canSend: true, canCancel: true, canCreate: false, ...patch};
  const client = {instanceId: 'host', getSnapshot: () => view, subscribe: () => () => {}, ...capabilities};
  return renderToStaticMarkup(h(Assistant, {client, motionPreference}));
}
const isPet = state => state === 'mcp' || state === 'cua';

test('embedded run inputs require an explicit grant and leave Stop independent', () => {
  const active = {host:{id:'maya'}, pending, canSend:false, canSubmitInput:true};
  const binding = {submitRunInput:async () => assert.fail('render must not send')};
  const markup = render(active, binding);
  assert.match(markup, /aria-label="补充要求"/);
  assert.match(markup, /aria-label="停止"/);
  assert.doesNotMatch(markup, /aria-label="发送消息"/);
  assert.match(render(active), /暂不支持补充/);
  for (const patch of [{canSubmitInput:false}, {outcome:'failed'}, {notice:{kind:'approval',text:'confirm'}}]) {
    assert.doesNotMatch(render({...active,...patch}, binding), /aria-label="补充要求"/);
  }
});

test('the SDK mount path projects all 62 profiles through actual Assistant SSR', async () => {
  const identities = new Set();
  const id = '00000000-0000-4000-8000-000000000006';
  for (const surface of [...catalog,...desktop]) {
    const p = hostPolicy(surface);
    identities.add(p.id);
    let html = '';
    const mounts = assistantMounts((root,client) => {
      const draw = () => { html = renderToStaticMarkup(h(Assistant,{client})); };
      draw();
      return client.subscribe(draw);
    });
    const user = {id:'user',role:'user',content:'mcp__studio__inspect'};
    const view = {instanceId:id, connected:true, agent:{id:'dcc-assistant'}, sessionId:'one',
      sessions:[{id:'one',agent_id:'dcc-assistant',updated_at:''}],messages:[user],
      pending:{key:'run',input:user.content,userMessageId:'user',text:'Answer'},
      canSend:false, canCancel:true, canCreate:true};
    const stop = mounts.mountHostAssistant({},id,{read:async()=>view,dispatch:async()=>assert.fail('Unexpected intent')},
      {surface,appearance:{id:p.id,theme:'light',fontSize:24,fontSizeUnit:'device-px',dpi:144,colors:{panel:'#EBF1F5'}}});
    try {
      await nextTick();
      for (const attr of ['data-dcc-host="'+p.id+'"','class="dc-dialog-identity"',
        'data-dcc-theme="light"', 'data-profile="classic"','data-state="speaking"',
        'data-assistant-role="lead"','data-dcc-submit="'+p.submitMode+'"','--dcc-native-type:16px','--dcc-native-panel:#EBF1F5']) {
        assert.ok(html.includes(attr), surface + ' ' + attr);
      }
      assert.equal(html.split(user.content).length-1,1,surface);
      assert.doesNotMatch(html, /dc-host-return|data-state="(?:mcp|cua)"/);
    } finally { stop(); }
  }
  assert.equal(identities.size,62);
});

test('five native hosts share one dialog tree, including messages, context, activity and composer', () => {
  const fields=[{label:'Selection',value:'选择对象 with a very long name'}];
  const panels=['maya','blender','3dsmax','houdini','unreal','premiere','krita'].map(id=>{
    const html=render({host:{id,fields},agent:{...agent,profile:'chick'},
      messages:[{role:'user',id:'u',content:'问题'},{role:'assistant',id:'a',content:'正文'}],
      pending:{...live,text:'更新'}},{returnHostFocus:async()=>{}});
    for(const cls of ['dc-dialog-identity','dc-user-bubble','dc-assistant-reply','dc-composer-frame']){
      assert.ok(html.match(/class="[^"]+"/g).some(value => value.slice(7,-1).split(' ').includes(cls)),id+' '+cls);
    }
    assert.match(html,/data-profile="chick"/);
    assert.match(html,/data-state="mcp"/);
    assert.match(html,/dc-activity-dots/);
    assert.equal(html.match(/<textarea/g)?.length,1);
    assert.equal(html.match(/<form/g)?.length,1);
    assert.doesNotMatch(html,/data-dcc-(?:dock|density|surface|input)|dc-host-panel|dc-host-fields|dc-questions|dc-sidebar-context/);
    assert.ok(html.includes(hostPolicy(id).submitMode==='ctrlEnter'?'Ctrl / ⌘ + Enter':'Shift + Enter'));
    // The live host badge must identify the active application. Its value,
    // palette, reserved shortcut and native focus label vary, the tree does not.
    assert.ok(html.includes('>' + hostPolicy(id).name + ' · </span>'));
    return html.replace(/ style="[^"]*--dcc-host-[^"]*"/g,'')
      .replace(/ data-dcc-(?:host|submit)="[^"]+"/g,'')
      .replace(/ enterKeyHint="[^"]+"/gi,'')
      .replace(/(title|aria-label)="返回 [^"]+"/g,'$1="返回"')
      .replace(/<span class="dc-bound-host" title="[^"]+">[^<]+<\/span>/g,'<span class="dc-bound-host">host</span>')
      .replace(/<kbd>[^<]+<\/kbd>/g,'<kbd>key</kbd>');
  });
  for (const html of panels) assert.equal(html,panels[0]);
});

test('the shared renderer calls only host sources and is decorative in every state', async () => {
  for (const state of ['idle','thinking','searching','executing','waiting','success','failed','speaking','mcp','cua']) {
    const draws = [];
    const html = renderToStaticMarkup(h(Persona, {state, size: 37, className: 'custom',
      portrait: pose => { draws.push(pose); return '/fixture/' + pose; }, workPet: '/fixture/work'}));
    assert.deepEqual(draws, isPet(state) ? [] : [state]);
    assert.ok(html.includes('class="dc-persona custom" data-state="' + state + '" aria-hidden="true"'));
    assert.ok(html.includes('src="/fixture/' + (isPet(state) ? 'work' : state) + '"'));
    assert.doesNotMatch(html, /<canvas|blink/);
    assert.match(html, /width="37" height="37"/);
    assert.doesNotMatch(html, /aria-label=|title=|>[^<]+</);
  }
  const fallback = renderToStaticMarkup(h(Persona, {state: 'failed', size: 40,
    portrait: pose => pose === 'idle' ? '/neutral' : '', workPet: ''}));
  assert.match(fallback, /src="\/neutral"/);
  const css = await readFile(new URL('../src/conversation/persona.css', import.meta.url), 'utf8');
  assert.match(css, /prefers-reduced-motion: no-preference/);
  assert.match(css, /\.dc-persona-motion\[data-ready\] \+ img/);
  assert.doesNotMatch(css, /url\(|@import|@keyframes|animation:/);
});

test('motion preference defaults to system and only explicit on may override reduced motion', async () => {
  const props = {state: 'idle', size: 40, portrait: () => '/still', workPet: '/work'};
  for (const preference of [undefined, 'system', 'on', 'off']) {
    const html = renderToStaticMarkup(h(Persona, {...props, motionPreference: preference,
      motion: () => { assert.notEqual(preference, 'off'); return '/idle.webp'; }}));
    assert.ok(html.includes('data-motion-preference="' + (preference ?? 'system') + '"'));
    assert.equal(html.includes('<canvas'), preference !== 'off');
    assert.match(html, /aria-hidden="true"/);
    assert.match(html, /src="\/still"/);
    assert.doesNotMatch(html, /idle\.webp|data-ready/);
  }
  const css = await readFile(new URL('../src/conversation/persona.css', import.meta.url), 'utf8');
  const [base, normal] = css.split('@media (prefers-reduced-motion: no-preference)');
  assert.match(base, /data-motion-preference="on".*data-ready.*visibility: visible/);
  assert.doesNotMatch(base, /data-motion-preference="system"|data-motion-preference="off"/);
  assert.match(normal, /data-motion-preference="system".*data-ready.*visibility: visible/);
});

test('only the selected atlas is resolved, and SSR never preloads it', () => {
  for (const state of ['idle','thinking','searching','executing','waiting','success','failed','speaking','mcp','cua']) {
    const poses = [];
    const props = {state, size: 40, portrait: pose => '/still/' + pose, workPet: '/still/work'};
    const html = renderToStaticMarkup(h(Persona, {...props, motion: pose => {
      poses.push(pose);
      return '/motion/' + pose + '.webp';
    }}));
    assert.deepEqual(poses, [state]);
    assert.match(html, /<canvas class="dc-persona-motion" width="128" height="128"/);
    assert.match(html, /src="\/still\//);
    assert.doesNotMatch(html, /\/motion\/|data-ready/);
    assert.doesNotMatch(renderToStaticMarkup(h(Persona, {...props, motion: () => undefined})), /<canvas/);
  }
});

test('selected identity is visible in the header and sidebar without an extra empty-state portrait', () => {
  const html = render();
  assert.doesNotMatch(html,/cm-empty-icon|class="cm-empty"><h2/);
  for (const [slot, size] of [['dc-dialog-avatar', 40], ['cm-main-agent-avatar', 56]]) {
    const area = html.slice(html.indexOf('class="' + slot + '"')).split('</span>')[0];
    assert.ok(area.includes('width="' + size + '" height="' + size + '"'), slot);
    assert.match(html, new RegExp('class="' + slot + '"[^>]*><span [^>]*data-profile="fold" role="img" aria-label="小X"'));
  }
  assert.match(render({connected: false}), /未连接宿主 · 发送已停用/);
});

test('DCC Buddy restores stock captions without changing a custom name, session ID or message', () => {
  const snapshot = Object.freeze({...agent, name: 'DCC Body'});
  const html = render({agent: snapshot, messages: [{id: 'm', role: 'user', content: 'DCC Body in a document'}]});
  assert.equal((html.match(/class="dc-dialog-identity"/g) ?? []).length, 1);
  assert.doesNotMatch(html, /class="cm-chat-header"/);
  assert.match(html, /class="cm-title-button"[^>]*>DCC Buddy<\/h2>/);
  assert.match(html, /title="DCC Buddy">DCC Buddy<\/strong>/);
  assert.match(html, /DCC Body in a document/);
  assert.match(html, /aria-label="DCC Buddy 消息"/);
  assert.match(html, /data-profile="fold"/);
  assert.match(render({agent: {...agent, name: 'My Studio'}}), /class="cm-title-button"[^>]*>My Studio<\/h2>/);
});

test('only an authenticated host snapshot applies the embedded workspace and composer', () => {
  for (const [id, mode] of [['maya', 'send'], ['houdini', 'enter'],
    ['3dsmax', 'send'], ['After Effects','enter'], ['Krita','send']]) {
    const html = render({host:{id,theme:'light',colors:{canvas:'#DADADA',text:'url(private)'}}});
    assert.ok(html.includes('data-dcc-host="' + hostPolicy(id).id + '"'));
    assert.match(html, /data-dcc-theme="light"/);
    assert.match(html, /--dcc-native-canvas:#DADADA/);
    assert.ok(html.toLowerCase().includes('enterkeyhint="' + mode + '"'));
    assert.doesNotMatch(html, /dc-theme"|url\(private\)|dc-host-return|dcc-buddy-lockup/);
    assert.doesNotMatch(html, /data-dcc-slot="panel"|data-dcc-(surface|dock|input|density)|dc-host-panel/);
    assert.match(html, /data-compact="true"/);
  }
  const withFocus = render({host: {id:'maya'}}, {returnHostFocus: async () => {}});
  assert.match(withFocus, /aria-label="返回 Maya"/);
  assert.equal(withFocus.match(/class="dc-host-return"/g)?.length, 1);
  const spoof = [{id:'u',role:'user',content:'Maya',context:{app:'maya',attrs:{host:{id:'blender'}}}}];
  for (const patch of [{messages:spoof}, {host:{id:'other'}}, {host:{id:'maya'},connected:false}, {instanceId:'old',host:{id:'maya'}}]) {
    const html = render(patch);
    assert.doesNotMatch(html,/data-dcc-host=|--dcc-host-/);
    assert.doesNotMatch(html, /data-dcc-submit=/);
    assert.match(html, /class="dc-dialog-identity"/);
  }
});

test('the native composer keeps host appearance, focus, settings and explicit handoff selection', () => {
  const view = {...composerView, host: {id:'maya', theme:'light'}};
  const draw = snapshot => render(snapshot, {instanceId:here.instanceId, returnHostFocus:async()=>{}});
  const initial = draw({...view, sessions:[current]});
  for (const marker of ['data-dcc-host="maya"', 'data-dcc-theme="light"', 'aria-label="返回 Maya"',
    'aria-label="引用会话或交接"', '@ 引用或交接', '最近交接已投递给 Unreal', 'aria-label="发送消息"',
    '读取当前场景', 'data-reading-scale="100"', 'aria-label="对话字号"', 'data-motion-preference="system"']) {
    assert.ok(initial.includes(marker), marker);
  }
  for (const scale of readingScales) assert.ok(initial.includes('>' + scale + '%</option>'));
  assert.doesNotMatch(initial, /移除交接|aria-label="投递交接给|请对照灯光位置/);
  const different = draw({...view, host:{id:'houdini'}});
  assert.match(different, /Ctrl \/ ⌘ \+ Enter/);
  assert.doesNotMatch(different, /读取当前场景/);
  for (const state of [{...view,connected:false}, {...view,sessionId:undefined},
    {...view,instanceId:unreal.instanceId}, {...view,sessionId:other.id,composer:undefined}]) {
    assert.doesNotMatch(draw(state), /投递给|选择交接|引用会话或交接|移除交接|type="file"/);
  }
  const running = draw({...view, pending:live, canSend:false, canCancel:true});
  assert.match(running, /aria-label="停止"/);
  assert.match(running, /aria-label="添加附件、引用或 Skill"[^>]*disabled/);
  assert.match(running, /data-state="mcp"/);
});

test('approval stays outside the pane switch with a single new action and the real cancel path', () => {
  const notice = {kind: 'approval', text: '待确认'.repeat(300)};
  const fields = Array.from({length:4}, (_, i) => ({label:'对象',value:'节点' + i}));
  const data = {...composerView, notice, pending:live, canCancel:true, canSend:false};
  const api = {instanceId:here.instanceId, returnHostFocus:async()=>{}};
  for (const host of [undefined, {id:'maya', fields}]) {
    const html = render({...data, host}, api);
    assert.equal(html.match(/aria-label="新对话"/g)?.length, 1);
    assert.equal(html.match(/aria-label="停止"/g)?.length, 1);
    assert.equal(html.match(/<textarea\b/g)?.length, 1);
    assert.ok(html.indexOf('需要在宿主中确认') > html.indexOf('</header>'));
    assert.ok(html.indexOf('需要在宿主中确认') < html.indexOf('data-pane="history"'));
    assert.ok(html.includes(notice.text));
    assert.match(html, /data-state="waiting"/);
    assert.doesNotMatch(html, /aria-label="(?:同意|批准|允许执行)"/);
    if (host) {
      assert.match(html, /上下文 · 4/);
      assert.equal(html.match(/aria-label="返回 Maya"/g)?.length, 1);
    }
  }
});

test('native readouts are bounded, session scoped and preserve disclosure beside real controls', () => {
  const fields = [{label:'Node',value:'NODE_10'}, {label:'opacity',value:'<button>edit</button>'},
    {label:'',value:'PRIVATE'}, {label:'bad',value:'PRIVATE\nvalue'}, {label:'extra',value:'PRIVATE'}];
  const host = {id:'3ds Max', fields};
  const html = render({host});
  assert.match(html, /<details class="dc-context"><summary>上下文 · 2<\/summary>/);
  assert.match(html, /<dd title="NODE_10">NODE_10<\/dd>/);
  assert.match(html, /&lt;button&gt;edit/);
  assert.doesNotMatch(html, /PRIVATE|<button>edit/);
  assert.doesNotMatch(render({host, sessionId:undefined}), /NODE_10/);
  assert.doesNotMatch(render({host:{id:'unknown',fields}}), /NODE_10/);
  assert.doesNotMatch(render({host:{id:'maya'}}), /dc-context/);
});

test('the visible shell picks the right expression from real scoped data for all three profiles', () => {
  const states = [
    ['idle', {}], ['thinking', {pending}], ['speaking', {pending: {...pending, text: 'Visible answer'}}],
    ['searching', {pending: {...pending, publicDetails: [{...call, name: 'web_search', category: 'search'}]}}],
    ['executing', {pending: {...pending, publicDetails: [{kind: 'command', status: 'running', command: call.name}]}}],
    ['waiting', {pending: live, notice: {kind: 'approval', text: 'Confirm'}}],
    ['failed', {pending: live, notice: {kind: 'error', text: 'Stopped'}}], ['success', {outcome: 'success'}],
    ['mcp', {pending: live}], ['cua', {pending: {...pending, publicDetails: [{...call, name: 'dcc-cua.ui-control', protocol: 'cua'}]}}],
  ];
  for (const profile of ['classic','fold','chick']) {
    for (const [state, patch] of states) {
      const html = render({agent: {...agent, profile}, ...patch});
      const header = html.match(/class="dc-dialog-identity".*?<\/header>/s)?.[0] ?? '';
      assert.ok(header.includes('data-profile="' + profile + '"'), profile);
      assert.ok(header.includes('data-state="' + state + '"'), state);
      assert.equal(header.match(/<canvas/g)?.length, 1);
      // Idle and status fallback images use the original 2D illustrated busts.
      const art = state === 'mcp' || state === 'cua' ? 'work' : profile + (state === 'idle' ? '' : '-' + state);
      assert.ok(header.includes('src="/assistant/assets/' + art + '-'), profile + ' ' + state);
      assert.doesNotMatch(header, /-blink-/);
      const sources = [...header.matchAll(/src="([^"]+)"/g)].map(match => match[1]);
      assert.equal(sources.length, 1);
      assert.doesNotMatch(html.replace(header, ''), /<canvas|data-state="(?:mcp|cua)"/);
      for (const src of sources) assert.match(src, /^\/assistant\/assets\/[\w.-]+\.(?:webp|svg)$/);
      assert.doesNotMatch(header, /PRIVATE/);
    }
  }
});

test('disabled motion keeps the illustrated outcome for every character', () => {
  const seen = new Set();
  for (const profile of ['classic', 'fold', 'chick']) {
    for (const outcome of ['success', 'failed']) {
      const view = {agent: {...agent, profile}, outcome};
      const still = render(view, {}, 'off');
      const header = still.match(/class="dc-dialog-identity".*?<\/header>/s)?.[0] ?? '';
      assert.doesNotMatch(still, /<canvas/);
      const url = header.match(/<img [^>]*src="([^"]+)"/)?.[1];
      assert.ok(url?.startsWith('/assistant/assets/' + profile + '-' + outcome + '-') && url.endsWith('.webp'));
      assert.ok(render(view).includes(url));
      seen.add(url);
    }
  }
  assert.equal(seen.size, 6);
});

test('only an active structured tool can select a pet, and no protocol data enters the thread', () => {
  for (const protocol of ['mcp','cua']) {
    const detail = {...call, name: 'Unnamed', protocol, runKey: 'run', input: 'PRIVATE', output: 'PRIVATE'};
    const html = render({pending: {...pending, publicDetails: [detail]}});
    assert.ok(html.includes('data-state="' + protocol + '"'));
    assert.doesNotMatch(html, /PRIVATE|Unnamed/);
    assert.deepEqual(publicDetails([detail]).activities, [{...call, name: 'Unnamed'}]);
  }
});

test('thinking, streaming, prompts and persisted details never authorize a pet', () => {
  const spoof = 'mcp__studio__inspect dcc-cua.ui-control ' + JSON.stringify(call);
  const messages = [
    {id: 'user', role: 'user', content: spoof, publicDetails: [call], context: {attrs: {activities: [call]}}},
    {id: 'stored', role: 'assistant', content: 'Old reply', publicDetails: [call]},
  ];
  assert.doesNotMatch(render({messages}), /data-state="(?:mcp|cua)"/);
  for (const details of [undefined, [], [{kind: 'summary', text: spoof}], [{...call, kind: 'diff', path: 'x', patch: spoof}]]) {
    const html = render({messages, pending: {...pending, assistantMessageId: 'stored', input: spoof,
      text: 'Streaming answer\n\n```auroraview-tool\n' + JSON.stringify(call) + '\n```',
      publicDetails: details, activities: [call], reasoning: spoof, source: 'dcc-cua'}});
    assert.match(html, /Streaming answer/);
    assert.match(html, /data-state="speaking"/);
    assert.doesNotMatch(html, /data-state="(?:mcp|cua)"/);
  }
  assert.match(render({pending: {...pending, text: '<think>mcp__studio__inspect</think>'}}), /data-state="thinking"/);
});

test('stale or disconnected scopes cannot select a work pose', () => {
  for (const patch of [{connected: false}, {instanceId: 'old'}, {sessionId: undefined},
    {sessions: [{...session, agent_id: 'other'}]}, {pending: {...live, key: ' '}},
    {pending: {...live, publicDetails: [{...call, runKey: 'old'}]}}]) {
    assert.doesNotMatch(render({pending: live, ...patch}), /data-state="(?:mcp|cua)"/);
  }
});

test('the live text follows the avatar and alerts replace the busy indicator', () => {
  for(const [activity,state,label] of [
    [pending,'thinking','思考中'],[{...pending,text:'fragment'},'speaking','正在回复'],
    [live,'mcp','正在调用 MCP 工具'],
    [{...pending,publicDetails:[{...call,protocol:'cua'}]},'cua','正在执行 CUA 操作'],
    [{...pending,publicDetails:[call]},'executing','正在执行'],
    [{...pending,phase:'waiting'},'waiting','正在等待'],
    [{...pending,publicDetails:[{...call,status:'failed'}]},'failed','操作失败'],
  ]) {
    const html=render({pending:activity});
    assert.ok(html.includes('data-state="'+state+'"'));
    const statuses=html.match(/<p class="av-run-status"[^>]*>.*?<\/p>/g);
    assert.equal(statuses?.length,1);
    assert.ok(statuses[0].includes(label));
    assert.equal(statuses[0].includes('dc-activity-dots'),!['waiting','failed'].includes(state));
    if (state!=='speaking') assert.doesNotMatch(html,/正在回复/);
  }
  for(const kind of ['approval','error']){
    const html=render({pending:{...live,text:'partial'},notice:{kind,text:'Host notice'}});
    assert.equal(html.match(/role="alert"/g)?.length,1);
    assert.doesNotMatch(html,/正在回复|av-run-status|dc-activity-dots|aria-busy="true"/);
  }
  for (const [outcome,label] of [['success','已完成'],['failed','操作失败']]) {
    const html=render({outcome});
    assert.match(html,new RegExp('role="status"[^>]*>[^]*?'+label+'</span>'));
    assert.doesNotMatch(html,/正在回复|dc-activity-dots/);
    const tail=render({pending:{...live,text:'last fragment'},outcome});
    assert.ok(tail.includes('data-state="'+outcome+'"'));
    assert.match(tail,/last fragment/);
    assert.doesNotMatch(tail,/dc-activity-dots|正在回复|正在调用 MCP|aria-busy="true"/);
  }
});

test('the actual coding shell scopes tool cards to its session and never echoes routing fields', () => {
  const previous=Object.getOwnPropertyDescriptor(globalThis,'window');
  try {
    Object.defineProperty(globalThis,'window',{configurable:true,value:{localStorage:{getItem:()=> 'coding'}}});
    const scoped={...call,protocol:'mcp',sessionId:session.id,attempt:2,runKey:'run',callId:'PRIVATE_ID'};
    const events=[
      scoped, {...scoped,status:'completed',name:'Public result',output:'PRIVATE'},
      {...scoped,name:'PRIVATE',sessionId:'other'}, {...scoped,name:'PRIVATE',attempt:1},
      {...scoped,name:'PRIVATE',runKey:'prior'},
    ];
    const html=render({pending:{...pending,attempt:2,publicDetails:events}});
    assert.match(html,/Public result/);
    assert.equal(html.match(/data-kind="tool"/g)?.length,1);
    assert.doesNotMatch(html,/PRIVATE|data-state="mcp"|data-status="running"/);
    const real=render({pending:{...pending,attempt:2,publicDetails:[scoped]}});
    assert.match(real,/data-state="mcp"/);
    assert.match(real,/data-kind="tool" data-status="running"/);
    assert.doesNotMatch(real,/PRIVATE_ID/);
    for (const interruption of [{notice:{kind:'approval',text:'Confirm'}},{outcome:'failed'},{outcome:'success'}]) {
      const html=render({...interruption,pending:{...pending,attempt:2,publicDetails:[
        scoped,{...scoped,callId:'done',name:'Earlier result',status:'completed'},
      ]}});
      assert.match(html,/Earlier result/);
      assert.doesNotMatch(html,/data-status="running"|正在回复|dc-activity-dots/);
    }
  } finally {
    if(previous) Object.defineProperty(globalThis,'window',previous);
    else delete globalThis.window;
  }
});

test('a pending image-only reply and its portrait inherit exactly the same approved images', () => {
  const image={name:'Panel',mimeType:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='};
  const messages=[{id:'a',role:'assistant',content:'',images:Array(4).fill(image)}];
  for (const [images,count] of [[undefined,4], [[],0], [[image],1], [[{...image,mimeType:'image/svg+xml'}],0]]) {
    const html=render({messages,pending:{...pending,assistantMessageId:'a',images}});
    assert.equal(html.match(/class="dc-thumb"/g)?.length??0,count);
    assert.ok(html.includes('data-state="'+(count?'speaking':'thinking')+'"'));
    if(count===4) assert.match(html,/data-columns="2"/);
  }
  assert.match(render({messages,pending:{...pending,assistantMessageId:'other'}}),/data-state="thinking"/);
  assert.match(render({messages:[{...messages[0],role:'user'}],pending:{...pending,userMessageId:'a'}}),/data-state="thinking"/);
});

test('host-approved raster overrides every state, while avatar URLs and SVG are inert', () => {
  const avatar = {name: 'PRIVATE', mimeType: 'image/png',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='};
  for (const [patch, expected] of [[{inputImages:[avatar]},'thinking'], [{images:[avatar]},'speaking'],
    [{images:[{...avatar,mimeType:'image/svg+xml'}]},'thinking']]) {
    const result = render({pending:{...pending,...patch}});
    assert.ok(result.includes('data-state="' + expected + '"'), expected);
  }
  for (const current of [undefined, pending, live]) {
    const html = render({agent: {...agent, avatar}, pending: current});
    assert.match(html, /dc-dialog-avatar"[^>]*><img class="dc-assistant-portrait" src="data:image\/png;base64,/);
    assert.doesNotMatch(html, /PRIVATE|dc-persona-stage|<canvas/);
  }
  for (const unsafe of ['https://example.invalid/x', {src: 'file:///PRIVATE'},
    {...avatar, mimeType: 'image/svg+xml'}, {...avatar, data: 'javascript:PRIVATE'}]) {
    const html = render({agent: {...agent, avatar: unsafe}});
    assert.match(html, /data-profile="fold"/);
    assert.doesNotMatch(html, /example.invalid|PRIVATE|<img [^>]*src="(?:https:|file:)/);
  }
});

test('skin selector overrides stock focus artwork in both idle and pending states', () => {
  for (const patch of [{}, {pending}]) {
    const html = render({agent: {id: 'dcc-assistant', skin: 'fold'}, ...patch});
    const header = html.match(/class="dc-dialog-identity".*?<\/header>/s)?.[0] ?? '';
    assert.match(header, /data-profile="fold"/);
    assert.doesNotMatch(header, /dc-focus-avatar/);
  }
  const stock = render({agent: {id: 'dcc-assistant'}});
  const stockHeader = stock.match(/class="dc-dialog-identity".*?<\/header>/s)?.[0] ?? '';
  assert.match(stockHeader, /dc-focus-avatar/);
});

test('reconnect snapshot rejected for auto-create shows session selection label', () => {
  const html = render({
    sessionId: undefined,
    sessions: [],
    canCreate: true,
    previousSessionId: 'prior-session',
  });
  assert.match(html, /选择或新建会话/);
  assert.doesNotMatch(html, /正在准备对话/);
});
