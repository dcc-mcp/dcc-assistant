import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {Gallery, ReplyPictures, referenceRatio} from '../.test-build/conversation/Gallery.js';
import {Transcript} from '../.test-build/conversation/Transcript.js';
import {projectTranscript} from '../.test-build/presentation.js';
import Markdown from '../.test-build/conversation/Markdown.js';
import {readFile} from 'node:fs/promises';

const image={mimeType:'image/png', data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='};
const images=Array.from({length:8},(_,i)=>({...image,name:'frame-'+(i+1)+'.png'}));
const paint=blocks=>render(h(Transcript,{Markdown,blocks:projectTranscript(blocks,'s')}));

test('portrait and landscape references keep a common height, with a bounded hit area',()=>{
  assert.deepEqual([[560,860],[600,720],[1800,900],[4500,300],[0,0]].map(p=>referenceRatio(...p)),
    [.68,600/720,2,3,1]);
  const output=paint([{kind:'viewed',images}]);
  assert.match(output,/已查看 8 张图像/);
  assert.equal((output.match(/data-viewed="true"/g)||[]).length,1);
  assert.equal((output.match(/class="dc-thumb"/g)||[]).length,8);
  assert.doesNotMatch(output,/dc-caption|data-columns/);
  const normal=paint([{kind:'images',images}]);
  assert.match(normal,/data-columns="3"/);
  assert.doesNotMatch(normal,/已查看|data-viewed/);
  assert.equal((normal.match(/class="dc-caption"/g)||[]).length,8);
});
test('a local image link can select an approved image only in the same reply',()=>{
  const link={kind:'text',text:'[第三张](#image-3) [第五张](#image-5) [不存在](#image-9)'};
  const html=paint([{kind:'viewed',images},link]);
  assert.equal((html.match(/dc-image-reference/g)||[]).length,2);
  assert.match(html,/title="frame-3.png"[^]*第三张/);
  assert.match(html,/title="frame-5.png"[^]*第五张/);
  assert.doesNotMatch(paint([link]),/dc-image-reference/);
  assert.doesNotMatch(paint([{kind:'viewed',images,sessionId:'other'},link]),/dc-image-reference|<img/);
  const unsafe='[x](file:///PRIVATE.png) ![y](https://example.invalid/a.png) [z](javascript:unsafe) [p](#image-0)';
  assert.doesNotMatch(paint([{kind:'text',text:unsafe}]),/dc-image-reference|<a |<img|PRIVATE|example.invalid/);
  assert.equal(render(h(Gallery,{pictures:[],viewed:true})), '');
  assert.doesNotMatch(render(h(ReplyPictures.Provider,{value:[]},h(Markdown,{content:link.text}))),/aria-haspopup/);
});
test('Markdown shows object names without turning a reply into a navigation or host action',()=>{
  const html = paint([{kind:'text', text:[
    '[**主灯**](dcc://studio/select/%7Clights%7CKey)',
    '[dcc://studio/select/Other](dcc://studio/select/Cube)',
    '<dcc://studio/select/%7Cgroup%7Casset%3ACube?scene=PRIVATE>',
    '[](dcc://studio/focus/%E7%81%AF)',
    '<dcc://studio/node/相机>',
    '[blocked](dcc://studio/exec/PRIVATE)',
    '[web](https://example.invalid/) [file](file:///PRIVATE)',
  ].join(' ')}]);
  assert.match(html, /<strong>主灯<\/strong>/);
  assert.match(html, /<bdi>dcc:\/\/studio\/select\/Other<\/bdi>/);
  assert.match(html, />asset:Cube</);
  assert.match(html, />灯</);
  assert.match(html, />相机</);
  assert.match(html, /blocked/);
  assert.doesNotMatch(html, /<a |<button|href=|PRIVATE|example\.invalid/);
  assert.doesNotMatch(html, /dcc:\/\/studio\/select\/Cube|dcc:\/\/studio\/focus|dcc:\/\/studio\/node|dcc:\/\/studio\/exec/);
  const code = paint([{kind:'text',text:'`dcc://studio/select/Cube`'}]);
  assert.match(code, /<code>dcc:\/\/studio\/select\/Cube<\/code>/);
});

test('panoramas fit the available strip width while the row stays scrollable',async()=>{
  const css=await readFile('src/conversation/transcript.css','utf8');
  assert.match(css,/\.dc-gallery\[data-viewed\] \.dc-item\s*\{[^}]*max-width:\s*100%/);
  assert.match(css,/\.dc-gallery\[data-viewed\] \.dc-thumb\s*\{[^}]*max-width:\s*100%/);
  assert.match(css,/\.dc-gallery\[data-viewed\] \.dc-thumb img\s*\{[^}]*object-fit:\s*contain/);
});

test('the strip stays scrollable and inline code wraps independently of fenced blocks',async()=>{
  const css=await readFile('src/conversation/transcript.css','utf8');
  assert.match(css,/flex-flow: row nowrap/);
  assert.match(css,/scroll-snap-type: x proximity/);
  assert.match(css,/box-decoration-break: clone/);
  assert.match(css,/\[data-end="true"\]/);
  assert.match(css,/:not\(pre\) > code[^}]*overflow-wrap: anywhere/);
  assert.match(css,/\.dc-preview-name/);
});
