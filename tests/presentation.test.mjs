import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AgentThread} from '../.test-build/agent-ui/thread.js';
import {MODE_KEY, publicDetails, publicNotice, publicReply, readMode} from '../.test-build/presentation.js';

const secret = 'PRIVATE_FIXTURE_FIELD_NOT_FOR_PRESENTATION';
const operations = [
  {kind:'summary', text:'Public milestone', reasoning:secret},
  {kind:'tool', name:'Inspect selection', status:'running', input:secret, output:secret},
  {kind:'command', command:'format --check', status:'completed', exitCode:0, cwd:secret},
  {kind:'diff', path:'sample.txt', patch:'@@ -1 +1 @@\n-before\n+after', status:'completed', raw:secret},
  {kind:'reasoning', text:secret}, {kind:'analysis', text:secret}, {type:'tool', payload:{secret}},
];
const reply=`First public paragraph\n\n\`\`\`auroraview-command\n{"command":"${secret}","status":"completed"}\n\`\`\`\nFinal public paragraph`;
const props = {messages:[{id:'m',role:'assistant',content:reply,publicDetails:operations,reasoning:secret}],enabled:true,onSend:async()=>{}};
const render = p=>renderToStaticMarkup(createElement(AgentThread,p));

test('new or invalid preferences default to Simple and preference is not auth state',()=>{
  assert.equal(MODE_KEY,'dcc-assistant:conversation-mode:v1');
  for(const v of [undefined,null,{},'CODING','invalid']) assert.equal(readMode(v),'simple');
  assert.equal(readMode('coding'),'coding');
});
test('workbench control markers are hidden on the web route and code examples remain literal', () => {
  const content = 'Public [AUTONOMY_TASK:PRIVATE] update\n[heartbeat_ok]\n\n`[MEMORY_REMEMBER:keep]`';
  assert.equal(publicReply(content), 'Public  update\n\n\n`[MEMORY_REMEMBER:keep]`');
  assert.equal(publicReply('```js\n[AUTONOMY_DONE:example]\n```'), '```js\n[AUTONOMY_DONE:example]\n```');
});

test('only provider-published scalar fields survive the projection',()=>{
  const {activities,summaries}=publicDetails(operations);
  assert.deepEqual(summaries,['Public milestone']);
  assert.deepEqual(activities.map(a=>Object.keys(a)),[['kind','status','name'],['kind','status','command','exitCode'],['kind','status','path','patch']]);
  assert.doesNotMatch(JSON.stringify({activities,summaries}),new RegExp(secret));
});
test('malformed details are discarded instead of rendered as fallback JSON',()=>{
  assert.deepEqual(publicDetails([{kind:'tool',name:{secret},status:'completed'},{kind:'diff',path:'x',patch:'x'.repeat(65537),status:'completed'},{kind:'summary',text:'x'.repeat(2049)},{kind:'command',command:'x',status:'unknown'}]),{activities:[],summaries:[]});
  assert.equal(publicDetails(Array(99).fill({kind:'summary',text:'ok'})).summaries.length,32);
});
test('legacy activity envelopes are not authority, unknown or incomplete envelope content never becomes public JSON',()=>{
  for (const marker of ['auroraview-diff','auroraview-activity','cuemesh-agent','dcc-plan','reasoning']) {
    assert.equal(publicReply(`Answer\n\`\`\`${marker}\nmalformed ${secret}`),'Answer');
    assert.equal(publicReply(`A\n~~~${marker}\n${secret}\n~~~\nB`),'A\nB');
  }
  assert.equal(publicReply(`A<think>${secret}</think>B<reasoning>${secret}`),'AB');
  assert.equal(publicReply('```js\nconsole.log(2)\n```'),'```js\nconsole.log(2)\n```');
  assert.equal(publicReply(reply).includes('Final public paragraph'),true);
});
test('completed Simple reply is readable while neither private nor operational fields enter rendered HTML',()=>{
  const html=render(props); assert.match(html,/Final public paragraph/);
  assert.doesNotMatch(html,/PRIVATE_FIXTURE|Public milestone|Inspect selection|format --check|av-run-status/);
});
test('Coding reveals only published summaries and activity, not protocol data or private fields',()=>{
  const html=render({...props,mode:'coding'});
  for(const s of ['Final public paragraph','Public milestone','Inspect selection','format --check','sample.txt']) assert.ok(html.includes(s));
  assert.doesNotMatch(html,/PRIVATE_FIXTURE|auroraview-command|av-run-status/);
});
test('pending feedback survives first reply fragment and stop stays available in both views',()=>{
  for(const mode of ['coding','simple']) for(const text of ['','Public fragment']) {
    const html=render({...props,mode,pending:{key:'r',input:'User request',text,publicDetails:[]},onCancel:async()=>{}});
    assert.match(html,/class="av-run-status" role="status"/); assert.match(html,/aria-label="Stop"/);
    assert.doesNotMatch(html,/未提供公开活动/); if(text)assert.ok(html.includes(text));
  }
});
test('public notices permit only the owning host to communicate an approval or error message',()=>{
  for (const kind of ['approval','error']) assert.deepEqual(publicNotice({kind,text:'Published notice',payload:{secret}}),{kind,text:'Published notice'});
  for(const notice of [{kind:'thinking',text:secret},{kind:'error',text:{secret}},undefined]) assert.equal(publicNotice(notice),undefined);
});
test('explicit host message IDs keep pending and persisted roles from duplicating; equal text in distinct turns is preserved',()=>{
  const html=render({...props,messages:[{id:'first',role:'user',content:'Same text'},{id:'second',role:'user',content:'Same text'},{id:'third',role:'assistant',content:'Replaced partial'}],pending:{key:'r',input:'Same text',text:'Stream partial',userMessageId:'second',assistantMessageId:'third'}});
  assert.equal(html.split('Same text').length-1,2);assert.doesNotMatch(html,/Replaced partial/);assert.ok(html.includes('Stream partial'));
});
test('literal Markdown examples and the user’s own instructions are never removed as provider fields',()=>{
  const fenced='```xml\n<think>sample XML</think>\n```';
  const inline='Try `<think>sample XML</think>` and ``<analysis>x</analysis>``.';
  for(const example of [fenced,inline]) assert.equal(publicReply(example),example);
  const user='Do not strip my <think>example</think> instructions';
  const html=render({...props,messages:[{id:'user1',role:'user',content:user}]});assert.ok(html.includes('&lt;think&gt;example&lt;/think&gt;'));
  assert.equal(publicReply('Start<think>hidden<analysis>also hidden</analysis></think>End'),'StartEnd');
});
test('an unpaired backtick cannot reopen a hidden legacy envelope in either view',()=>{
  const leaked='PRIVATE_PLAN_SENTINEL';
  const reply='A plain reply with one ` unmatched backtick';
  for (const fence of ['```dcc-plan','~~~dcc-plan']) {
    const output=publicReply(`${reply}\n\n${fence}\n${leaked}\n\`\`\`\nTail`);
    assert.equal(output.includes(leaked),false);
    assert.equal(output.includes(fence),false);
    assert.ok(output.startsWith(reply));
  }
  // A lone backtick must also not open an inline span that hides a later real thought tag.
  assert.equal(publicReply('A ` tick then <think>private</think>'),'A ` tick then ');
  // The filter is shared, so both Simple and Coding render the same sanitized text.
  for (const mode of ['simple','coding']) {
    const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:`${reply}\n\n\`\`\`dcc-plan\n${leaked}\n\`\`\``}]});
    assert.equal(html.includes(leaked),false);
  }
});
test('indented Markdown code examples survive the reply filter in both views',()=>{
  const example='Answer:\n\n    <think>literal code</think>\n\nDone';
  assert.equal(publicReply(example),example);
  assert.equal(publicReply('\t<analysis>literal tab code</analysis>'),'\t<analysis>literal tab code</analysis>');
  for (const mode of ['simple','coding']) {
    const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:example}]});
    assert.match(html,/&lt;think&gt;literal code&lt;\/think&gt;/);
  }
});
test('backtick spans pair without overlapping so hidden tags cannot escape in either view',()=>{
  const leaked='PRIVATE_SPAN_SENTINEL';
  const overlapping=`Start \`\`code \`inner\` code\`\` then <think>${leaked}</think> End`;
  for (const mode of ['simple','coding']) {
    const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:overlapping}]});
    assert.equal(html.includes(leaked),false);
    assert.ok(html.includes('Start'));
  }
  // A lazy paragraph continuation indented by four spaces stays prose, not a code block.
  const continued=`Some text\n    continued <think>${leaked}</think> here`;
  assert.equal(publicReply(continued).includes(leaked),false);
  // An indented block that does start a block still preserves its literal examples.
  assert.equal(publicReply(`Block:\n\n    <think>${leaked}</think>`),`Block:\n\n    <think>${leaked}</think>`);
});
test('legitimate multi-line inline code examples survive the reply filter',()=>{
  const example='Text `<think>sample\nXML</think>` more';
  assert.equal(publicReply(example),example);
  for (const mode of ['simple','coding']) {
    const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:example}]});
    assert.match(html,/&lt;think&gt;sample/);
    assert.match(html,/XML&lt;\/think&gt;/);
  }
});
test('pending details omitted by the host fall back to persisted details; explicit empty clears',()=>{
  const summary='Published persisted summary';
  const messages=[{id:'a',role:'assistant',content:'streamed',publicDetails:[{kind:'summary',text:summary}]}];
  const pending={key:'r',input:'User request',text:'streamed',assistantMessageId:'a',publicDetails:undefined};
  const html=render({...props,mode:'coding',messages,pending,onCancel:async()=>{}});
  assert.ok(html.includes(summary));
  assert.equal(html.includes('未提供公开活动'),false);
  // Explicit empty list must still clear the published details.
  const cleared=render({...props,mode:'coding',messages,pending:{...pending,publicDetails:[]},onCancel:async()=>{}});
  assert.equal(cleared.includes(summary),false);
  assert.doesNotMatch(cleared,/未提供公开活动/);
  assert.match(cleared,/av-run-status/);
});
test('a heading ends the paragraph so an unmatched backtick cannot hide later tags',()=>{
  const leaked='HEADING_SPAN_SENTINEL';
  const reply=`A \` unmatched\n# Public heading\n<think>${leaked}</think> \``;
  const out=publicReply(reply);
  assert.equal(out.includes(leaked),false);
  assert.ok(out.includes('# Public heading'));
  for(const mode of ['simple','coding']) {
    const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:reply}]});
    assert.equal(html.includes(leaked),false);
    assert.ok(html.includes('Public heading'));
  }
});
test('backticks inside deleted thought text never open a span on a later line',()=>{
  const leaked='DELETED_TICK_SENTINEL';
  const reply=`<think>\`private</think>\n<think>${leaked}</think>\``;
  assert.equal(publicReply(reply).includes(leaked),false);
  for(const mode of ['simple','coding']) {
    const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:reply}]});
    assert.equal(html.includes(leaked),false);
  }
});
test('every line of a consecutive indented code block keeps its literal examples',()=>{
  const example='Example:\n\n    first\n    <think>literal</think>\n    last';
  assert.equal(publicReply(example),example);
  for(const mode of ['simple','coding']) {
    const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:example}]});
    assert.match(html,/&lt;think&gt;literal&lt;\/think&gt;/);
    assert.match(html,/first\s+&lt;think&gt;/);
    assert.match(html,/&lt;\/think&gt;\s+last/);
  }
});
test('valid cross-line spans stay literal while thought tags outside them are removed',()=>{
  const example='Try `first\n<think>literal XML</think>\nlast`.';
  assert.equal(publicReply(example),example);
  const leaked='SPAN_OUTSIDE_SENTINEL';
  const reply=`Try \`first\n<think>literal XML</think>\nlast\`. Then <think>${leaked}</think> done`;
  const out=publicReply(reply);
  assert.ok(out.includes('<think>literal XML</think>'));
  assert.equal(out.includes(leaked),false);
  for(const mode of ['simple','coding']) {
    const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:reply}]});
    assert.match(html,/&lt;think&gt;literal XML&lt;\/think&gt;/);
    assert.equal(html.includes(leaked),false);
  }
});
test('a standalone opening tag in an inline code example cannot truncate the reply',()=>{
  for(const example of [
    'Use `<think>` tag to start. More text.',
    'Use `<analysis>` tag to start. More text.',
    'Use `<think>` and `<analysis>` tags together. End.',
  ]) {
    assert.equal(publicReply(example),example);
    for(const mode of ['simple','coding']) {
      const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:example}]});
      assert.ok(html.includes('More text.')||html.includes('tags together. End.'));
      assert.match(html,/&lt;think&gt;|&lt;analysis&gt;/);
    }
  }
});
test('lone backtick marker lines cannot pair across a paragraph and hide thought text',()=>{
  const leaked='LONE_TICK_SENTINEL';
  for(const reply of [
    `plain\n\`\n<think>${leaked}</think>\n\``,
    `plain\n\`<think>\`\n<think>${leaked}</think>\n\`</think>\``,
  ]) {
    assert.equal(publicReply(reply).includes(leaked),false);
    for(const mode of ['simple','coding']) {
      const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:reply}]});
      assert.equal(html.includes(leaked),false);
    }
  }
});
test('long streaming replies stay linear in the number of lines',()=>{
  const line='Visible <think>x</think> tail';
  const build=n=>Array(n).fill(line).join('\n');
  const elapsed=n=>{const t=performance.now();publicReply(build(n));return performance.now()-t;};
  elapsed(1000); // warm up
  const small=elapsed(2000), large=elapsed(8000);
  // The filter must not rescan every deletion range for every line; a 4x input increase
  // should stay well below quadratic growth on this small absolute workload.
  assert.ok(large<Math.max(80,small*12),`8000 lines too slow: ${large.toFixed(1)}ms (2000: ${small.toFixed(1)}ms)`);
});
test('nested hidden ranges with fenced content are removed before public text',()=>{
  const reply='<think>\n```text\nHIDDEN_SENTINEL\n```\n<analysis>x</analysis>\n</think>\nPublic';
  const out=publicReply(reply);
  assert.equal(out.includes('HIDDEN_SENTINEL'),false);
  assert.equal(out.trim(),'Public');
  for(const mode of ['simple','coding']) {
    const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:reply}]});
    assert.equal(html.includes('HIDDEN_SENTINEL'),false);
    assert.ok(html.includes('Public'));
  }
});
test('backticks in deleted text cannot form spans that resurface hidden prose',()=>{
  const leaked='DELETED_SPAN_SENTINEL';
  const reply=`<think>\n\`</think>\`\n<think>${leaked}</think>\n\`<think>\``;
  assert.equal(publicReply(reply).includes(leaked),false);
  for(const mode of ['simple','coding']) {
    const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:reply}]});
    assert.equal(html.includes(leaked),false);
  }
});
test('prose leaks from the synthetic Markdown sweep stay closed',()=>{
  const leaked='SENTINEL';
  const cases=[
    `<think>\n\`</think>\`\n<think>${leaked}</think>\n\`<think>\``,
    `plain\n\`\n<think>${leaked}</think>\n\``,
  ];
  for(const reply of cases) {
    // Legitimate cross-line spans are allowed only when an opening and closing run of equal
    // length exist in the same paragraph outside deleted text; these cases have no such pair.
    assert.equal(publicReply(reply).includes(leaked),false,JSON.stringify(reply));
  }
});
test('interleaved backtick runs cannot form overlapping spans that expose hidden text',()=>{
  const leaked='OVERLAP_SENTINEL';
  // Double and single tick runs alternate; grouping them by length would pair the two
  // length-1 runs across the thought tag and protect it as if it were code.
  const cases=[
    `\`\` \` \`\` <think>${leaked}</think> \``,
    `plain\n\`\` \` \`\`\n<think>${leaked}</think>\n\`<think>\``,
  ];
  for(const reply of cases) {
    assert.equal(publicReply(reply).includes(leaked),false,JSON.stringify(reply));
    for(const mode of ['simple','coding']) {
      const html=render({...props,mode,messages:[{id:'m',role:'assistant',content:reply}]});
      assert.equal(html.includes(leaked),false);
    }
  }
});
