// Named-package consumer smoke, not a standalone app. Playwright serves only in-memory test bytes.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const bundle=await build({entryPoints:['tests/fixture.tsx'],bundle:true,format:'esm',platform:'browser',write:false,
  jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const css=await readFile(new URL(import.meta.resolve('@dcc-mcp/personal-workbench/styles.css')),'utf8');
const base='https://workbench.test/';
const pages=new Map([
  ['', ['text/html',`<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"><link rel="stylesheet" href="styles.css"></head><body style="margin:0"><span id="outside" class="hidden">Host chrome</span><div id="mount"></div><script type="module" src="fixture.js"></script></body></html>`]],
  ['styles.css',['text/css',css]], ['fixture.js',['text/javascript',bundle.outputFiles[0].text]]]);
const browser=await chromium.launch({channel:process.env.ASSISTANT_TEST_BROWSER || undefined});
try {
  const page=await browser.newPage({viewport:{width:1100,height:840}});
  const errors=[], unexpected=[];
  page.on('pageerror',err=>errors.push(String(err)));
  await page.route('**/*', async route=>{
    const url=route.request().url(), resource=url.startsWith(base) && pages.get(url.slice(base.length));
    if(!resource) { unexpected.push(url); return route.abort(); }
    return route.fulfill({contentType:resource[0]+';charset=utf-8',body:resource[1]});
  });
  await page.goto(base);
  const content=page.locator('.dcc-personal-workbench');
  const header=content.locator('header.dcc-dialog-header');
  const portrait=header.locator('.dc-dialog-avatar .dc-persona');
  const article=content.locator('article'), disclosure=article.getByRole('button',{name:/正在核验/});
  await disclosure.waitFor(); assert.equal(await disclosure.getAttribute('aria-expanded'),'false');
  assert.equal(await portrait.getAttribute('data-state'),'speaking');
  await disclosure.click(); assert.equal(await disclosure.getAttribute('aria-expanded'),'true');
  await article.getByText('mesh.ma',{exact:true}).waitFor();
  await article.getByRole('button',{name:/查看思考过程/}).click(); await article.getByText('Public progress note',{exact:true}).waitFor();
  assert.equal(await article.getByText('引用回复',{exact:true}).count(),0);
  await page.locator('#finish').click(); await article.getByRole('heading',{name:'Summary'}).waitFor();
  assert.equal(await portrait.getAttribute('data-state'),'idle');
  const completed=article.getByRole('button',{name:/已核验/});
  assert.equal(await completed.getAttribute('aria-expanded'),'true');
  await completed.click();
  assert.equal(await completed.getAttribute('aria-expanded'),'false');
  await article.getByText('mesh.ma',{exact:true}).waitFor({state:'hidden'});
  await article.hover(); await article.getByRole('button',{name:'引用回复',exact:true}).click();
  assert.equal(await page.locator('output').textContent(),'quote: '+('# Summary\n\n'+'x'.repeat(160)).slice(0,140));
  const copy=article.getByRole('button',{name:'复制回复',exact:true});
  await copy.click();
  await copy.locator('[aria-live="polite"]').filter({hasText:/^已复制$/}).waitFor({state:'attached'});
  assert.equal(await page.locator('output').textContent(),
    'copy: # Summary\n\n'+'x'.repeat(160)+'\n\n![frame](https://example.invalid/private) [inspect](dcc://scene)');
  await article.getByRole('button',{name:'在右侧容器展开'}).click(); assert.equal(await page.locator('output').textContent(),'report: Summary');
  await header.getByRole('button',{name:/^对话 · /}).click(); assert.equal(await page.locator('output').textContent(),'sidebar');
  await page.getByRole('button',{name:'加载更早历史消息'}).click(); await page.getByRole('heading',{name:'Earlier'}).waitFor();
  assert.equal(await page.locator('article').count(),2);
  assert.equal(await content.locator('a[href],img:not(header .dc-persona-stage > img[src^="data:image/webp;base64,"]),iframe,video,form').count(),0);
  assert.equal(await content.locator('header .dc-persona-stage > img').count(), 1);
  assert.equal(await portrait.locator('.dc-persona-stage > img.dc-persona-frame').count(), 1);
  assert.equal(await content.locator('canvas').count(), 0); // No scoped session in this fixture.
  const channels=header.locator('button[aria-label="频道"]');
  assert.equal(await channels.isDisabled(),true);
  assert.equal(await page.locator('#outside').isVisible(),true); // Tailwind utility does not leak.
  const color = await content.evaluate(el => getComputedStyle(el).backgroundColor);
  await page.locator('#theme').click(); assert.notEqual(await content.evaluate(el => getComputedStyle(el).backgroundColor),color);
  await page.setViewportSize({width:320,height:700});
  assert.equal(await page.getByRole('button',{name:'频道'}).isVisible(),false);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'fits a narrow DCC dock');
  assert.deepEqual(errors,[]); assert.deepEqual(unexpected,[]);
  console.log(`PASS: ${browser.browserType().name()} ${browser.version()}; imported package, live/finished transcript, actions, history, themes, CSS isolation, 1100/320px, no external requests.`);
} finally {await browser.close();}
