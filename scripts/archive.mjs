import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { zipSync, unzipSync, strFromU8 } from 'fflate';
const {version}=JSON.parse(await readFile('package.json','utf8'));
assert.match(version,/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/);
async function gather(dir='dist',prefix='') {
  const files=[];
  for(const item of await readdir(dir,{withFileTypes:true})) {
    const name=prefix+item.name, path=dir+'/'+item.name;
    if(item.isDirectory()) files.push(...await gather(path,name+'/'));
    else {assert.ok(item.isFile(),'Unexpected non-file archive member'); files.push([name,await readFile(path)]);}
  }
  return files;
}
const entries=await gather(); entries.sort(([a],[b])=>a<b?-1:a>b?1:0);
for(const [name] of entries) assert.match(name,/^(?:[\w.-]+\/)*[\w.-]+$/);
const archive=zipSync(Object.fromEntries(entries),{level:9,mtime:new Date(2000,0,1,0,0,0)});
const content=unzipSync(archive); assert.deepEqual(Object.keys(content),entries.map(([name])=>name));
for(const [name,bytes] of entries) assert.deepEqual(Buffer.from(content[name]),bytes);
for(const name of ['host.js','index.html','LICENSE','NOTICE','legal/THIRD-PARTY-NOTICES.txt']) assert.ok(content[name],name);
const html=strFromU8(content['index.html']);
for (const [,asset] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {assert.ok(asset.startsWith('./'),'Asset is not relative: '+asset);assert.ok(content[asset.slice(2)],'Missing asset: '+asset);}
const name=`dcc-assistant-web-${version}.zip`, digest=createHash('sha256').update(archive).digest('hex');
await mkdir('artifacts',{recursive:true}); await writeFile('artifacts/'+name,archive);await writeFile(`artifacts/${name}.sha256`,`${digest}  ${name}\n`);
console.log(`${name}: ${entries.length} entries, ${archive.length} bytes, SHA256 ${digest}`);
