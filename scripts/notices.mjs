import { readFile, readdir, cp, mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const lock=JSON.parse(await readFile('package-lock.json','utf8'));
const sections=[];
for (const [directory,entry] of Object.entries(lock.packages)) {
  if (!directory || entry.dev) continue;
  const meta=JSON.parse(await readFile(directory+'/package.json','utf8'));
  assert.ok(['MIT','ISC','BSD-2-Clause','BSD-3-Clause','0BSD','Apache-2.0'].includes(meta.license),`Review changed license for ${meta.name}: ${meta.license}`);
  const files=(await readdir(directory,{withFileTypes:true})).filter(x=>x.isFile()&&/^(?:licen[cs]e|copying|notice)(?:[._-].*)?$/i.test(x.name)).map(x=>directory+'/'+x.name).sort();
  if (!files.length && ['use-composed-ref@1.4.0','react-remove-scroll-bar@2.3.8'].includes(`${meta.name}@${meta.version}`)) files.push(`legal/${meta.name}-LICENSE`);
  assert.ok(files.length,`Missing notice for ${meta.name}@${meta.version}`);
  sections.push(`${meta.name}@${meta.version} — ${meta.license}\n${(await Promise.all(files.map(file=>readFile(file,'utf8')))).join('\n')}`);
}
await mkdir('dist/legal',{recursive:true});
await cp('docs/host-sources.md', 'dist/legal/DCC-Buddy-host-sources.md');
await Promise.all(['LICENSE','NOTICE','TRADEMARKS.md','legal/agent-ui-LICENSE'].map(n=>cp(n,'dist/'+n)));
await writeFile('dist/legal/THIRD-PARTY-NOTICES.txt', sections.join('\n\n'+'='.repeat(72)+'\n\n').replaceAll('\r\n','\n'));
console.log(`Included ${sections.length} locked runtime package notices and both upstream licenses.`);
