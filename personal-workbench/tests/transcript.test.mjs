import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { PersonalWorkbenchHeader, PersonalWorkbenchThread, toPersonalTurns } from '@dcc-mcp/personal-workbench';

// Assert the transcript alone. The independent header has its own reviewed portrait images.
const paint = (turns, props = {}) => render(h(PersonalWorkbenchThread, {turns, header: null, ...props}));
const original = { id:'hello', userText:'Inspect', replyMarkdown:'## Report\n\nA **bold** result.', source:'maya-2025', timestamp:'10:15' };
const msg = (id, role, content, context) => ({id, role, content, context});

test('shared client messages project by run (even if responses are interleaved); input is untouched', () => {
  const input = [msg('msg_run_a_user','user','Same', {app:'maya',attrs:{dcc_refs:['Maya',null],skill_chips:['inspect'],quoted_text:'selection',unrelated:'private'}}),
    msg('msg_run_b_user','user','Same'),msg('msg_run_b_assistant','assistant','B'),msg('msg_run_a_assistant','assistant','A')];
  const before = JSON.stringify(input), turns = toPersonalTurns(input);
  assert.equal(turns.length,2); assert.equal(turns[0].replyMarkdown,'A'); assert.equal(turns[1].replyMarkdown,'B');
  assert.equal(turns[0].quotedText,'selection'); assert.deepEqual(turns[0].dccRefs,['Maya']);
  assert.ok(!JSON.stringify(turns).includes('private')); assert.equal(JSON.stringify(input),before);
});

test('unpaired messages remain visible; unrelated runs and system messages do not absorb replies', () => {
  const turns = toPersonalTurns([msg('a','assistant','first'),msg('b','user','Question'),msg('c','assistant','Answer'),
    msg('msg_run_new_user','user','Question 2'),msg('d','assistant','no ID'),msg('e','user','Last'),msg('f','tool','private'),msg('g','assistant','after tool')]);
  assert.deepEqual(turns.map(t => [t.userText,t.replyMarkdown]), [[undefined,'first'],['Question','Answer'],['Question 2',''],[undefined,'no ID'],['Last',''],[undefined,'after tool']]);
});

test('retains timestamp grouping, cross-surface sources, sanitized user text, quote and folded documents', () => {
  const markup = paint([{...original, userText:'[Enabled Plugins: inspect]\n```json\n{"foo":0}\n```\n\nVisible text', quotedText:'quoted detail', skillChips:['review'],dccRefs:['Maya'],referenceLabels:['Viewport frame'], documents:[{id:'f',name:'notes.md',previewText:'# Notebook\nLine from supplied preview'}]},
    {...original,id:'two',source:'feishu'}, {...original,id:'three',source:'desktop',timestamp:'10:16'}],{currentSurface:'Maya'});
  for(const text of ['Maya 当前面板','飞书同步','桌面主控台同步','quoted detail','$review','@Maya','Viewport frame','Notebook','10:16','Visible text']) assert.ok(markup.includes(text),text);
  assert.equal(markup.match(/10:15/g).length,1); assert.doesNotMatch(markup,/Enabled Plugins|\{&quot;foo/);
  assert.doesNotMatch(markup,/href=|<img|复制回复|引用回复/);
});

test('renders GFM/code and callout from the original renderer, without URI/HTML side effects', () => {
  const markup=paint([{...original,replyMarkdown:'| Item | Count |\n|---|---|\n| One | 1 |\n\n```js\nconst a = 4;\n```\n\n> [!NOTE]\n> Detail\n\n![Frame](https://example.invalid/frame) [target](dcc://scene)\n\n<iframe src="https://example.invalid/not-loaded"></iframe>\n\n[HEARTBEAT_OK]'}]);
  for(const tag of ['<table','<thead','<pre','<code','--dcc-syn-kw','[Frame]','target','NOTE','Detail']) assert.ok(markup.includes(tag),tag);
  assert.doesNotMatch(markup,/href=|<img[\s>]|<iframe|example\.invalid|dcc:\/\/|HEARTBEAT_OK/);
});

test('activity summary reflects pending/completed state; steps-only omits notes even in supplied data', () => {
  const data = {...original,steps:[{id:'run',status:'running',text:'inspect Scene',file:{name:'sample.ma'}},{id:'step_mem_layers',status:'done',text:'Internal queue'}],thoughtText:'Publishable note\n\nRuntime confirmed: no', thoughtDurationSec:'3.2'};
  const live=paint([{...data,streaming:true}],{onCopy:()=>{},onQuote:()=>{}});
  assert.match(live,/class="dc-activity-dots" data-size="compact" aria-hidden="true"/);
  assert.doesNotMatch(paint([{...data,streaming:false}]),/dc-activity-dots/);
  assert.match(live,/正在核验 inspect Scene/); assert.doesNotMatch(live,/Publishable note|复制回复|引用回复/);
  const expanded=paint([data],{reasoningDisplayMode:'expanded'});
  assert.match(expanded,/已核验 inspect Scene/); assert.match(expanded,/sample\.ma/); assert.match(expanded,/3\.2s/); assert.match(expanded,/Publishable note/); assert.doesNotMatch(expanded,/Internal queue|Runtime confirmed/);
  assert.doesNotMatch(paint([data],{reasoningDisplayMode:'steps_only'}),/Publishable note/);
});

test('expanded activity preserves the supplied time while hidden or paused and does not disclose run identity', () => {
  const live = {...original,runKey:'PRIVATE_RUN',attempt:2,streaming:true,thoughtDurationSec:'119.8',
    steps:[{id:'check',status:'running',text:'inspect Scene'}]};
  const assistant = {sessionId:'PRIVATE_SESSION',agentDisplayName:'小X',pending:{key:live.runKey,attempt:2}};
  const props = {assistant,reasoningDisplayMode:'expanded'};
  const active = paint([live],props);
  assert.match(active,/2m 0s/);
  assert.match(active,/dc-activity-dots/);
  assert.doesNotMatch(active,/PRIVATE_|1m 60s/);
  const paused = paint([live],{...props,assistant:{...assistant,notice:'approval'}});
  assert.match(paused,/2m 0s/);
  assert.doesNotMatch(paused,/dc-activity-dots|personal-spin/);
  const old=Object.getOwnPropertyDescriptor(globalThis,'document');
  try {
    Object.defineProperty(globalThis,'document',{configurable:true,value:{hidden:true}});
    const hidden = paint([live],props);
    assert.match(hidden,/2m 0s/);
    assert.doesNotMatch(hidden,/dc-activity-dots|personal-spin/);
  } finally {
    if(old) Object.defineProperty(globalThis,'document',old);
    else delete globalThis.document;
  }
});

test('empty and error displays never create an agent or conversation, and native controls have no capability by default', () => {
  const header=h(PersonalWorkbenchHeader,{agentDisplayName:'Demo'});
  const empty=paint([],{header,emptyState:'No history'});
  assert.match(empty,/No history/); assert.doesNotMatch(empty,/<article|voxy-lead|dcc-pulse/);
  assert.equal((empty.match(/ disabled=""/g)||[]).length,5);
  const issue=paint([{id:'fail',replyMarkdown:'',errorText:'Run cancelled.'}],{onCopy:()=>{}});
  assert.match(issue,/Run cancelled/); assert.doesNotMatch(issue,/复制回复/);
});

test('failed inspections never display success wording (single and mixed summaries)', () => {
  const single = paint([{...original, replyMarkdown:'', steps:[{id:'s1',status:'failed',text:'inspect scene'}]}]);
  assert.match(single, /核验失败 inspect scene/);
  assert.doesNotMatch(single, /已核验/);
  const singleCommand = paint([{...original, replyMarkdown:'', steps:[{id:'s1',status:'failed',text:'run build'}]}]);
  assert.match(singleCommand, /执行失败 run build/);
  assert.doesNotMatch(singleCommand, /已执行/);
  const mixed = paint([{...original, replyMarkdown:'', steps:[
    {id:'s1',status:'done',text:'inspect scene'},
    {id:'s2',status:'failed',text:'query assets'},
  ]}]);
  assert.match(mixed, /部分检查失败（1\/2 项）/);
  assert.doesNotMatch(mixed, /已核验环境与场景|全部检查失败/);
  // Every visible inspection failed: say so explicitly, not "partial".
  const allFailed = paint([{...original, replyMarkdown:'', steps:[
    {id:'s1',status:'failed',text:'inspect scene'},
    {id:'s2',status:'failed',text:'query assets'},
  ]}]);
  assert.match(allFailed, /全部检查失败（2\/2 项）/);
  assert.doesNotMatch(allFailed, /部分检查失败/);
  // Completed inspections keep the original success text.
  const allDone = paint([{...original, replyMarkdown:'', steps:[{id:'s1',status:'done',text:'inspect scene'}]}]);
  assert.match(allDone, /已核验 inspect scene/);
});

test('metadata-only or empty user text still shows documents, quotes and references', () => {
  const markup = paint([{
    id:'doc-only',
    userText:'[Enabled Plugins: inspect]',
    replyMarkdown:'',
    source:'maya',
    quotedText:'selection detail',
    dccRefs:['Maya'],
    referenceLabels:['Viewport frame'],
    documents:[{id:'f',name:'notes.md',previewText:'Notebook preview'}],
  }], {currentSurface:'maya'});
  for (const text of ['Maya 当前面板','selection detail','@Maya','Viewport frame','Notebook preview']) {
    assert.ok(markup.includes(text), text);
  }
  assert.doesNotMatch(markup, /Enabled Plugins/);
  // Text bubble and text-only actions must stay hidden when there is no clean user text.
  assert.doesNotMatch(markup, /dcc-prose-user|复制消息|引用消息/);
});

test('protocol markers in all code forms stay literal; prose markers are suppressed', () => {
  // An indented code block at the very start must survive: markers are stripped by parsed
  // code-node ranges, not by trimming the source first.
  const markup = paint([{...original, replyMarkdown:
    '    const indented = "[AUTONOMY_TASK:indent]";\n\n' +
    'Probe [AUTONOMY_TASK:demo] done.\n\n' +
    '```js\nconst marker = "[AUTONOMY_TASK:demo]";\n```\n\n' +
    '````js\nconst four = "[MEMORY_REMEMBER:four]";\n````\n\n' +
    'Use `[MEMORY_REMEMBER:keep]` and `` `[AUTONOMY_TASK:multi]` `` here.\n\n' +
    'Prose only [AUTONOMY_DONE:strip] here.\n\n' +
    '[heartbeat_ok]\n\n' +
    'Task [AUTONOMY_TASK:**verify**] done. Keep **this**.'}]);
  // Every literal example inside a code node is preserved, regardless of fence length
  // or leading indentation.
  for (const marker of ['[AUTONOMY_TASK:indent]','[AUTONOMY_TASK:demo]','[MEMORY_REMEMBER:four]',
    '[MEMORY_REMEMBER:keep]','[AUTONOMY_TASK:multi]']) {
    assert.ok(markup.includes(marker), `code marker preserved: ${marker}`);
  }
  // Prose markers are stripped: standalone, case-insensitive heartbeat, and markers whose
  // content spans inline nodes such as **bold**.
  assert.doesNotMatch(markup, /Probe \[AUTONOMY_TASK:demo\]/);
  assert.ok(!markup.includes('[AUTONOMY_DONE:strip]'), 'prose marker stripped');
  assert.ok(!markup.includes('[heartbeat_ok]'), 'lowercase heartbeat line stripped');
  assert.ok(!markup.includes('AUTONOMY_TASK:**verify**'), 'cross-format marker stripped');
  assert.match(markup, /Keep\s*<strong[^>]*>this<\/strong>/);
});

test('heartbeat cleanup preserves line structure and only strips standalone lines', () => {
  // A standalone heartbeat after a paragraph must not eat the blank line that separates
  // the following indented code block, and must leave that block's literal marker intact.
  const followedByCode = paint([{...original, replyMarkdown:
    'Paragraph text.\n[heartbeat_ok]\n\n    const hidden = "[AUTONOMY_TASK:demo]";\n\nend'}]);
  assert.ok(!followedByCode.includes('[heartbeat_ok]'), 'standalone heartbeat stripped');
  assert.match(followedByCode, /dcc-code-block/);
  assert.ok(followedByCode.includes('[AUTONOMY_TASK:demo]'), 'literal code marker preserved');

  // A heartbeat that shares a line with prose (here, after inline code) is not a
  // standalone control line and must be preserved verbatim.
  const inlineHeartbeat = paint([{...original, replyMarkdown:
    'Use `code` [heartbeat_ok] at line end.\n\n    const x = 1;\n\nend'}]);
  assert.ok(inlineHeartbeat.includes('[heartbeat_ok]'), 'inline heartbeat preserved');
  assert.match(inlineHeartbeat, /dcc-code-block/);

  // A heartbeat inside a fenced block is code and must never be stripped.
  const inCode = paint([{...original, replyMarkdown:'```\n[heartbeat_ok]\n```\n\nend'}]);
  assert.ok(inCode.includes('[heartbeat_ok]'), 'heartbeat in code preserved');
});

test('removing a leading marker leaves following bold and headings as Markdown', () => {
  // Markers are deleted by original offset, not replaced with spaces: blanking in place
  // would leave indentation that reparses the following prose as an indented code block.
  const bold = paint([{...original, replyMarkdown:'[AUTONOMY_TASK:demo] **Result**'}]);
  assert.match(bold, /<strong[^>]*>Result<\/strong>/);
  assert.doesNotMatch(bold, /dcc-code-block|\*\*Result\*\*/);
  const heading = paint([{...original, replyMarkdown:'[AUTONOMY_DONE:x] # Title\n\n## Next'}]);
  assert.match(heading, /<h1[^>]*>Title<\/h1>/);
  assert.match(heading, /<h2[^>]*>Next<\/h2>/);
  assert.doesNotMatch(heading, /dcc-code-block/);
});

test('source aliases require whole-token boundaries without losing versioned names', () => {
  const community = paint([{...original, source:'community'}]);
  assert.ok(community.includes('community'));
  assert.doesNotMatch(community, /Unity Editor/);
  const maxwell = paint([{...original, source:'maxwell'}]);
  assert.ok(maxwell.includes('maxwell'));
  assert.doesNotMatch(maxwell, /3ds Max/);
  const max2well = paint([{...original, source:'max2well'}]);
  assert.ok(max2well.includes('max2well'));
  assert.doesNotMatch(max2well, /3ds Max/);
  const fullName = paint([{...original, source:'Autodesk 3ds Max 2024'}]);
  assert.match(fullName, /3ds Max 面板同步/);
});

test('bottom-follow effect tracks error growth as well as reply and identity', async () => {
  const src = await readFile(new URL('../src/PersonalWorkbenchThread.tsx', import.meta.url), 'utf8');
  assert.match(src, /last\?\.id,\s*last\?\.replyMarkdown\.length,\s*last\?\.errorText\?\.length/);
});

test('all five local skins render, loading history does not require a runtime, and CSS is offline',async () => {
  for(const chatSkin of ['codex-minimal','graphite-dcc','compact-td','warm-editorial','antigravity-studio']) {
    const html=paint([original],{chatSkin,theme:'light',archiveSummary:'Archived',onLoadOlder:()=>{}});
    assert.ok(html.includes(`data-chat-skin="${chatSkin}"`)); assert.match(html,/加载更早历史消息|Archived/);
  }
  const css=await readFile(new URL(import.meta.resolve('@dcc-mcp/personal-workbench/styles.css')),'utf8');
  assert.doesNotMatch(css,/@import|url\(|:root|\bhtml\[data-/); assert.match(css,/prefers-reduced-motion/);
});
