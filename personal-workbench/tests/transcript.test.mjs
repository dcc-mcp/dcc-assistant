import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {PersonalWorkbenchThread, toPersonalTurns} from '@dcc-mcp/personal-workbench';

const image={name:'review.png',mimeType:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='};
const blocks=[{kind:'text',text:'Intro'}, {kind:'activity',detail:{kind:'tool',name:'Public task',status:'completed',arguments:'PRIVATE'}},
  {kind:'viewed',images:[image,image,image]},{kind:'text',text:'Summary'},{kind:'images',images:[image]}];
const paint=(turns,extra={})=>render(h(PersonalWorkbenchThread,{header:null,turns,...extra}));

test('the standalone stylesheet carries the scoped narrow strip, without overriding host galleries',async()=>{
  const css=await readFile(new URL(import.meta.resolve('@dcc-mcp/personal-workbench/styles.css')),'utf8');
  assert.match(css,/\.dcc-personal-workbench \.dc-transcript \.dc-gallery\[data-viewed\]\s*\{[^}]*flex-flow: row nowrap;[^}]*overflow-x: auto/);
  assert.doesNotMatch(css,/^\s*\.dc-transcript\b/m);
});

test('mixed legacy and structured assistant messages keep order, published content and host actions',()=>{
  const context={attrs:{run_id:'PRIVATE_run'}};
  const turns=toPersonalTurns([
    {role:'user',id:'prompt',content:'Question',context},
    {role:'assistant',id:'a',context,content:'Before'},
    {role:'assistant',id:'b',context,content:'PRIVATE',blocks},
    {role:'assistant',id:'c',context,content:'After'},
  ]);
  assert.equal(turns.length,1);
  assert.equal(turns[0].replyMarkdown,'Before\n\nIntro\n\nSummary\n\nAfter');
  assert.doesNotMatch(JSON.stringify(turns),/PRIVATE/);
  const html=paint(turns,{onCopy(){},onQuote(){}});
  assert.match(html,/Before[^]*Intro[^]*Public task[^]*已查看 3 张图像[^]*Summary[^]*After/);
  assert.equal(html.match(/<img /g)?.length,4);
  assert.match(html,/aria-label="复制回复"/);
  assert.match(html,/引用回复/);
  assert.doesNotMatch(paint(turns),/复制回复|引用回复/);
});

test('live workbench does not expose a stale attempt, copied fallback, or inferred view records',()=>{
  const turn={id:'a',runKey:'PRIVATE_key',attempt:2,streaming:true,replyMarkdown:'PRIVATE',
    blocks:[{kind:'text',text:'tool mcp__name'}, {...blocks[2],attempt:1}, {...blocks[1],sessionId:'other'}]};
  const html=paint([turn],{onCopy(){}});
  assert.match(html,/tool mcp__name/);
  assert.doesNotMatch(html,/PRIVATE|复制回复|已查看|dc-execution/);
  assert.match(paint([{...turn,streaming:false,errorText:'Host error'}]),/Host error/);
});
