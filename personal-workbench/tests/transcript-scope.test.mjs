import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {PersonalWorkbenchThread, toPersonalTurns} from '@dcc-mcp/personal-workbench';

const image={name:'visible.png',mimeType:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='};
const text=text=>({kind:'text',text});
const tool=(status,extra={})=>({kind:'activity',detail:{kind:'tool',status,name:'Inspect',...extra}});
const run={key:'RUN_PRIVATE',attempt:2};
const view={kind:'viewed',images:[image]};
const history=(blocks,more={})=>({id:'answer',role:'assistant',content:'',blocks,...more});
const work=turns=>render(h(PersonalWorkbenchThread,{header:null,turns}));
test('personal history retains approved scoped records and their position after grouping',()=>{
  const blocks=[text('before'),tool('completed',{runKey:run.key}),{...view,run_id:run.key},text('after')];
  const turns=toPersonalTurns([history(blocks,{context:{attrs:{run_id:run.key}}})],'s');
  assert.deepEqual(turns[0].blocks.map(b=>b.kind),['text','activity','viewed','text']);
  assert.doesNotMatch(JSON.stringify(turns),/RUN_PRIVATE/);
});
test('settling a live workbench turn must not discard the exact attempt’s completed rows',()=>{
  const blocks=[tool('completed',{runKey:run.key,attempt:2}),{...view,attempt:2},tool('completed',{name:'PRIVATE',attempt:1})];
  for(const streaming of [true,false]){
    const html=work([{id:'a',replyMarkdown:'',runKey:run.key,attempt:2,blocks,streaming}]);
    assert.ok(html.includes('Inspect') && html.includes('已查看 1 张图像'),'lost records, streaming='+streaming);
    assert.doesNotMatch(html,/PRIVATE/);
  }
});
test('two attempts with the same key must not exchange replies or pictures on late arrival',()=>{
  const msg=(role,attempt)=>({role,content:role+attempt,id:role+attempt,
    context:{attrs:{run_id:run.key,attempt}},
    blocks:role==='assistant'?[text(role+attempt),{kind:'images',images:[{...image,name:'image'+attempt}]}]:undefined});
  const turns=toPersonalTurns([msg('user',1),msg('user',2),msg('assistant',2),msg('assistant',1)]);
  assert.deepEqual(turns.map(t=>[t.userText,t.replyMarkdown,t.blocks?.[1]?.images[0].name]),
    [['user1','assistant1','image1'],['user2','assistant2','image2']]);
});
test('a historical turn with no attempt cannot borrow a live attempt from the header',()=>{
  const turns=[{id:'a',runKey:run.key,replyMarkdown:'',blocks:[{...view,attempt:2}],streaming:false}];
  const html=render(h(PersonalWorkbenchThread,{turns,header:null,assistant:{sessionId:'s',pending:run}}));
  assert.doesNotMatch(html,/已查看/);
});
