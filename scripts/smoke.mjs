import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { unzipSync, strToU8 } from 'fflate';

// Exercise the packaged bytes at a non-root prefix; no development server, host service,
// installed native shell, DCC, credentials, or live model is involved.
const {version}=JSON.parse(await readFile('package.json','utf8'));
const name=`dcc-assistant-web-${version}.zip`, bytes=await readFile('artifacts/'+name);
assert.equal((await readFile('artifacts/'+name+'.sha256','utf8')).trim(),`${createHash('sha256').update(bytes).digest('hex')}  ${name}`);
const output=unzipSync(bytes), prefix='/dock/shared/', paths=[];
const fixtureHtml=Buffer.from(output['index.html']).toString().replace(/<script type="module"[^>]*><\/script>/,'<script type="module" src="./fixture.js"></script>');
// These two routes are deliberately test-only. They are never packaged.
const fixture=await readFile(new URL('../tests/fixture-host.mjs',import.meta.url));
const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname; paths.push(path);
  const relative=path.startsWith(prefix)?path.slice(prefix.length):undefined;
  const body=relative==='fixture.html'?strToU8(fixtureHtml):relative==='fixture.js'?fixture:Object.hasOwn(output,relative)?output[relative]:null;
  if(!body){res.writeHead(404);res.end();return;}
  const mime=relative.endsWith('.html')?'text/html':relative.endsWith('.js')?'text/javascript':relative.endsWith('.css')?'text/css':'application/octet-stream';
  res.writeHead(200,{'content-type':mime+'; charset=utf-8'});res.end(Buffer.from(body));
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
try {
  browser=await chromium.launch({channel:process.env.ASSISTANT_TEST_BROWSER || undefined});
  const origin=`http://127.0.0.1:${server.address().port}`, page=await browser.newPage();
  const errors=[],foreign=[];
  page.on('pageerror',err=>errors.push(String(err)));
  await page.route('**/*',async route=>{if(new URL(route.request().url()).origin!==origin){foreign.push(route.request().url());return route.abort();}return route.continue();});
  await page.goto(origin+prefix+'index.html?instance=bogus&cuemesh=https://example.invalid');
  await page.getByText('未连接宿主 · 发送已停用').waitFor();
  assert.ok(await page.getByRole('textbox',{name:'CueMesh 消息'}).isDisabled());
  assert.ok(await page.getByRole('button',{name:'发送消息'}).isDisabled());
  await page.setViewportSize({width:390,height:720});
  await page.getByRole('button',{name:'Agent',exact:true}).click();
  await page.getByRole('button',{name:'搜索 Agent 或会话'}).click();
  await page.getByRole('textbox',{name:'搜索 Agent 或会话'}).fill('sample');
  await page.getByText('没有匹配的会话').waitFor();
  await page.setViewportSize({width:1100,height:720});
  await page.goto(origin+prefix+'fixture.html');
  const input=page.getByRole('textbox',{name:'CueMesh 消息'}), send=page.getByRole('button',{name:'发送消息'});
  await input.fill('Hello from test'); await send.click();
  await page.getByText('Test stream', {exact:true}).waitFor();
  await page.getByRole('button',{name:'停止'}).click();
  await page.getByText('Cancelled by test host').waitFor();
  await page.getByRole('button',{name:'新对话'}).click(); await page.getByRole('heading',{name:'Test agent'}).waitFor();
  await page.getByRole('button',{name:/Test session B/}).waitFor();
  await page.getByRole('button',{name:/Test session A/}).click();
  await page.getByText('A restored').waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(foreign,[]);
  assert.ok(paths.every(p=>p.startsWith(prefix)||p==='/favicon.ico'),paths.join(', '));
  assert.ok(!Object.keys(output).some(p=>p.includes('fixture')||p.includes('.test.')));
  console.log('Archive smoke passed: disconnected entry, narrow history navigation, bound session, send, pending, cancel, create and restore.');
} finally {await browser?.close();await new Promise(resolve=>server.close(resolve));}
