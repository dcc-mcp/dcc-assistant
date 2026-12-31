import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createElement as h} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import test from 'node:test';
import {PersonalWorkbenchThread, PreviewGuard, toPersonalTurns} from '@dcc-mcp/personal-workbench';

const image = {name:'Frame <A>',mimeType:'image/png',
  data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='};
const paint=(turns,props={})=>renderToStaticMarkup(h(PersonalWorkbenchThread,{turns,...props}));

test('the personal workbench uses read-only file artifact cards and the shared source badge', () => {
  const html = paint([{id:'1', userText:'Brief', source:'HoudiniFX', replyMarkdown:'OK',
    documents:[{id:'a', name:'scene.blend', previewText:'# Shot 04\nAnimation', sizeBytes:1024}]}],
    {currentSurface:'houdini-2026'});
  assert.match(html, /Houdini 当前面板/);
  assert.match(html, /data-testid="agent-file-artifact-card" data-kind="model3d"/);
  assert.match(html, /Shot 04/);
  assert.doesNotMatch(html, /agent-artifact-open-btn/);
});

test('both sides of the workbench preserve only public images, including image-only turns',()=>{
  const turns=toPersonalTurns([
    {id:'u',role:'user',content:'',images:[{...image,path:'PRIVATE'}]},
    {id:'a',role:'assistant',content:'',images:[image,image,image,image]},
    {id:'extra',role:'assistant',content:'caption',images:[image,image,image]},
  ]);
  const html=paint(turns,{header:null});
  assert.equal(html.match(/<img /g)?.length,8);
  assert.match(html,/data-columns="1"/);
  assert.match(html,/data-columns="2"/);
  assert.match(html,/data-columns="3"/);
  assert.match(html,/aria-label="预览 Frame &lt;A&gt;"/);
  assert.match(html,/aria-haspopup="dialog"/);
  assert.doesNotMatch(JSON.stringify(turns),/PRIVATE/);
  assert.doesNotMatch(html,/PRIVATE|dcc-prose-user/);
  assert.ok(PreviewGuard.Provider);
});

test('only approved image output changes the live expression, with no activation from a user attachment',()=>{
  const live={id:'r',streaming:true,replyMarkdown:''};
  assert.match(paint([{...live,userImages:[image]}]),/data-state="thinking"/);
  assert.match(paint([{...live,replyImages:[image]}]),/data-state="speaking"/);
  assert.match(paint([{...live,replyImages:[{...image,mimeType:'image/svg+xml'}]}]),/data-state="thinking"/);
  const repeated = {id:'same',role:'assistant',content:'Visible',images:[image]};
  assert.equal(toPersonalTurns([repeated,repeated]).length,1);
});

test('image projection is scoped by run and bounded across split responses',()=>{
  const messages=[
    {id:'msg_run_one_user',role:'user',content:'Same'},
    {id:'msg_run_two_user',role:'user',content:'Same'},
    {id:'msg_run_one_assistant',role:'assistant',content:'One',images:Array(10).fill(image)},
    {id:'more',role:'assistant',content:'Two',context:{attrs:{run_id:'run_one'}},images:Array(8).fill(image)},
  ];
  const turns=toPersonalTurns(messages);
  assert.equal(turns[0].replyImages.length,12);
  assert.equal(turns[1].replyImages,undefined);
  assert.equal(turns[0].replyMarkdown,'One\n\nTwo');
  const invalid=[{src:'file:///PRIVATE'},{...image,mimeType:'image/svg+xml'},{...image,data:'https://example.invalid'}];
  const html=paint([{id:'invalid',userImages:invalid,replyImages:invalid,replyMarkdown:'![text](https://example.invalid)'}],{header:null});
  assert.doesNotMatch(html, /PRIVATE|<img |example.invalid|dc-gallery/);
});

test('direct and historical assistant text suppress hidden envelopes before presentation and action eligibility',()=>{
  const content='<think>PRIVATE</think>\n\n```auroraview-tool\nPRIVATE\n```\n\nVisible';
  const turns=toPersonalTurns([{id:'r',role:'assistant',content}]);
  assert.doesNotMatch(turns[0].replyMarkdown,/PRIVATE/);
  const reply=paint([{id:'r',replyMarkdown:content+'\n\n```ts\nconst n = 1;\n```'}],{onCopy(){}});
  assert.match(reply,/Visible/);
  assert.match(reply,/复制代码/);
  assert.doesNotMatch(reply,/PRIVATE/);
  const hidden=paint([{id:'r',replyMarkdown:'<analysis>PRIVATE</analysis>'}],{onCopy(){},onQuote(){},onReport(){}});
  assert.doesNotMatch(hidden,/PRIVATE|复制回复|引用回复|在右侧容器展开/);
});

test('the scoped stylesheet ships actual gallery, preview, focus and narrow layout rules',async()=>{
  const css=await readFile(new URL(import.meta.resolve('@dcc-mcp/personal-workbench/styles.css')),'utf8');
  for(const part of ['.dc-gallery[data-columns="2"]','.dc-preview[open]','.dc-thumb','.dc-preview .dc-stage[data-zoom="true"]','.dc-gallery :focus-visible','.dc-copy']) {
    assert.ok(css.includes('.dcc-personal-workbench '+part),part);
  }
  assert.match(css,/\.dcc-personal-workbench \.av-agent-dots > \.av-agent-dot/);
  assert.match(css,/\.dcc-personal-workbench \.av-artifact-card/);
  assert.match(css,/\.dcc-personal-workbench \.dc-document-excerpt/);
  assert.match(css,/@keyframes av-agent-dot-pulse/);
  assert.match(css,/prefers-reduced-motion:\s*reduce[^}]*\.dcc-personal-workbench \.av-agent-dot[^}]*animation:\s*none/);
  assert.doesNotMatch(css,/^\s*\.av-agent-dots?\b|\.av-agent-streaming-card\b/m);
  assert.match(css,/@container \(max-width: 380px\)/);
});

test('the desktop package carries both narrow and short shared preview safeguards', async () => {
  const css = await readFile(new URL(import.meta.resolve('@dcc-mcp/personal-workbench/styles.css')), 'utf8');
  assert.match(css, /@media \(max-width: 230px\)[^]*\.dcc-personal-workbench \.dc-preview\[open\][^]*min-width: min\(44px, 25%\)/);
  assert.match(css, /@media \(max-height: 230px\)[^]*\.dcc-personal-workbench \.dc-preview \.dc-preview-bar \.dc-preview-name/);
  assert.match(css, /height: 92vh; height: 92dvh/);
  assert.doesNotMatch(css, /^\s*\.dc-preview\b/m);
});

test('workbench uses identical frame slots across host palettes and scoped CSS',async()=>{
  const turns=[{id:'turn',userText:'请检查',replyMarkdown:'正文',replyImages:[image]}];
  const layouts=['maya','blender','3dsmax','houdini','unreal','aftereffects','photoshop'].map(id=>{
    const html=paint(turns,{host:{id,theme:'light',fields:[{label:'Active',value:'One'}]},
      assistant:{agentDisplayName:'DCC Buddy',profile:'fold',sessionId:'one'},
      composer:h('textarea'),composerToolbar:h('button',{type:'button'},'Aa'),
      composerActions:h('button',{type:'button'},'发送')});
    for(const cls of ['dc-dialog-identity','dc-user-bubble','dc-assistant-reply','dc-composer-frame']){
      assert.equal(html.split('class="'+cls+'"').length-1,1,id+' '+cls);
    }
    assert.match(html,/data-profile="fold"/);
    assert.match(html,/dc-gallery/);
    assert.match(html,/上下文 · 1/);
    assert.doesNotMatch(html,/data-dcc-(?:dock|density|surface|input)|dc-host-panel/);
    return html.replace(/ style="[^"]*--dcc-host-[^"]*"/g,'')
      .replace(/ data-dcc-(?:host|submit)="[^"]+"/g,'');
  });
  for(const html of layouts) assert.equal(html,layouts[0]);
  const css=await readFile(new URL(import.meta.resolve('@dcc-mcp/personal-workbench/styles.css')),'utf8');
  assert.match(css,/\.dcc-personal-workbench \.dc-composer-frame/);
  assert.doesNotMatch(css,/\[data-dcc-host=|dc-host-fields|dc-host-panel|data-dcc-dock/);
});

test('standalone and surface-only entry points get a visible default without pretending to be connected',()=>{
  for (const [currentSurface,profile] of [['desktop','classic'],['mobile','classic'],['Maya','classic'],['Photoshop','classic'],['Word','classic']]) {
    const html=paint([],{currentSurface});
    assert.ok(html.includes('data-profile="'+profile+'"'),currentSurface);
    assert.match(html,/data-state="idle"/);
    assert.match(html,/data-assistant-role="lead"/);
    assert.doesNotMatch(html,/已连接|正在执行|正在调用/);
  }
  assert.doesNotMatch(paint([],{header:null}), /<img /);
});

test('host colors leave the chosen identity intact and stale pending activity stays inactive',()=>{
  const host={id:'blender',dpi:144,fontSize:24,fontSizeUnit:'device-px'};
  const active={id:'turn',runKey:'current',streaming:true,replyMarkdown:''};
  const tool={kind:'tool',status:'running',name:'Inspect',protocol:'cua'};
  const assistant={agentDisplayName:'DCC Buddy',pending:{key:'stale',publicDetails:[tool]}};
  const ordinary=paint([active],{host});
  assert.match(ordinary,/data-profile="classic"/);
  assert.match(ordinary,/data-assistant-role="lead"/);
  assert.doesNotMatch(ordinary,/data-dcc-specialty|data-dcc-surface/);
  assert.match(ordinary,/--dcc-native-type:16px/);
  assert.match(paint([active],{host,assistant}),/data-state="thinking"/);
  const running={...assistant,profile:'chick',role:'rig',pending:{key:'current',publicDetails:[tool]}};
  const html=paint([active],{host,assistant:running});
  assert.match(html,/data-profile="chick"/);
  assert.match(html,/data-assistant-role="rig"/);
  assert.match(html,/data-state="cua"/);
  assert.match(paint([{...active,errorText:'Stopped'}],{host,assistant:running}),/data-state="failed"/);
  assert.doesNotMatch(paint([],{host,header:null}),/dc-persona/);
});
