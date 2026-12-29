import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import {verifiedLink,workbenchUrl} from '../.test-build/workbench-link.js';
import {FirstSession} from '../.test-build/first-session.js';

const instanceId='4a56003c-529b-4c04-94e0-9e86f33949af';
const binding={version:1,port:41230,hostPid:1752,instanceId,dccType:'maya',webSha256:'a'.repeat(64)};
test('only the verified workbench origin can copy, without ambient clipboard reads', async () => {
  const source = await readFile(new URL('../src/DesktopWorkbench.tsx', import.meta.url), 'utf8');
  const iframe = source.match(/<iframe\b[^>]+/u)?.[0];
  assert.match(iframe, /src=\{url\.href\}/);
  assert.match(iframe, /allow="clipboard-write 'src'; clipboard-read 'none'"/);
  assert.doesNotMatch(iframe, /allow-top-navigation|allow-popups|allow-downloads/);
});
test('linked workbench uses the same Desktop application without an authority in its URL',()=>{
  const hint=verifiedLink(binding,instanceId,'maya');
  assert.deepEqual(hint,binding);
  const url=workbenchUrl(hint);
  assert.equal(url.origin,'http://127.0.0.1:41230');
  assert.deepEqual(Object.fromEntries(url.searchParams),
    {workbench:'personal', surface:'auroraview', dcc:'maya', instanceId, dccPid:'1752'});
  assert.equal(url.pathname,'/');
  assert.equal(url.hash,'');
  assert.ok(Object.isFrozen(hint));
});
test('untrusted ports, identity drift, URLs and extras cannot turn into an embedded frame',()=>{
  for(const patch of [{version:2},{hostPid:0},{hostPid:5.1},{dccType:'blender'},{port:0},{port:65536},
    {port:'1234'},{instanceId:'host'},{webSha256:'bad'},{url:'https://example.test'},{token:'unsafe'}]){
    assert.equal(verifiedLink({...binding,...patch},instanceId,'maya'),undefined);
  }
  const view={connected:true,workbench:binding,instanceId,agent:{id:'a'},sessions:[],messages:[],canCreate:true};
  assert.equal(new FirstSession().claim({instanceId,getSnapshot:()=>view},view),false);
});
