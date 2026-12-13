import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { zipSync, unzipSync, strFromU8 } from 'fflate';
import { localMotion } from './persona-atlases.mjs';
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
for(const name of ['host.js','index.html','LICENSE','NOTICE','legal/THIRD-PARTY-NOTICES.txt','legal/DCC-Buddy-host-sources.md']) assert.ok(content[name],name);
// The reviewed Python and Unreal bootstraps import this specific browser entry.
// Parse its public surface without running DOM-dependent browser code in Node.
const moduleFile = ts.createSourceFile('host.js', strFromU8(content['host.js']), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const exports = new Set(moduleFile.statements.flatMap(statement =>
  ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)
    ? statement.exportClause.elements.map(item => item.name.text) : []));
for (const entry of ['mountAssistant','mountHostAssistant','hostTheme','hostPolicy','hostSubmitMode','hostComposerKey',
  'nativeHostStyle','hostFields','buildStrictRoutingDirectives']) {
  assert.ok(exports.has(entry), 'Missing packaged host entry: ' + entry);
}
const html=strFromU8(content['index.html']);
assert.match(html, /img-src 'self' data: blob:;/, 'Published and local previews require constrained image sources');
assert.match(html, /connect-src 'none';/, 'The web document must not open its own transport');
for (const [,asset] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {assert.ok(asset.startsWith('./'),'Asset is not relative: '+asset);assert.ok(content[asset.slice(2)],'Missing asset: '+asset);}
// Both host.js and the static entry use the same stylesheet and local, versioned artwork.
const styles = [...html.matchAll(/href="\.\/(assets\/[\w.-]+\.css)"/g)];
assert.equal(styles.length, 1, 'The host must be able to load a single stylesheet');
assert.match(strFromU8(content[styles[0][1]]), /\.dc-persona-stage/);
assert.match(strFromU8(content[styles[0][1]]), /data-dcc-host/);
for (const preset of ['codex-sans', 'antigravity-sans', 'crisp-medium']) {
  assert.ok(strFromU8(content[styles[0][1]]).includes(preset), 'Missing chat font preset in host stylesheet: ' + preset);
}
assert.deepEqual(Buffer.from(content['legal/DCC-Buddy-host-sources.md']), await readFile('docs/host-sources.md'));
const pins = (await readFile('src/brand/personas.sha256', 'utf8')).trim().split(/\r?\n/);
const marks = (await readFile('src/brand/dcc-buddy.sha256', 'utf8')).trim().split(/\r?\n/);
const images = new Map(entries.filter(([path]) => /\.(webp|svg|png)$/.test(path))
  .map(([path]) => [createHash('sha256').update(content[path]).digest('hex'), path]));
const scripts = entries.filter(([path]) => path.endsWith('.js')).map(([path]) => strFromU8(content[path]));
const motion = await localMotion();
assert.ok(motion, 'Sync the DCC Buddy atlases before packaging');
for (const [file, hash] of Object.entries({...motion.sha256, ...motion.posters})) {
  const asset = images.get(hash);
  assert.ok(asset, 'Missing or altered motion atlas: ' + file);
  assert.ok(scripts.some(js => js.includes(asset.slice('assets/'.length))), 'Unreferenced atlas: ' + asset);
}
assert.equal(entries.filter(([name]) => name.endsWith('.webp')).length,
  new Set([...pins.filter(line => line.endsWith('.webp')).map(line => line.split('  ')[0]),
    ...Object.values(motion.sha256)]).size, 'Unexpected WebP assets in archive');
assert.equal(pins.length, 30);
for (const line of pins) {
  const [hash, source] = line.split('  ');
  const asset = images.get(hash);
  assert.ok(asset, 'Missing or altered persona image: ' + source);
  assert.ok(scripts.some(js => js.includes('"' + asset.slice('assets/'.length) + '"')), 'Unreferenced image: ' + asset);
}
const css = strFromU8(content[styles[0][1]]);
for (const frame of ['dc-dialog-identity','dc-user-bubble','dc-assistant-reply','dc-composer-frame']) {
  assert.ok(css.includes('.' + frame) && scripts.some(js => js.includes(frame)), 'Unbound dialog frame: ' + frame);
}
assert.doesNotMatch(css, /\[data-dcc-(?:host=|surface|dock|input|density)|\.dc-host-panel|\.dc-host-fields/);
for (const selector of ['.cm-composer-add-menu', '.cm-handoff-chip', '.cm-reading-scale']) {
  assert.ok(css.includes(selector), 'Missing shared composer control: ' + selector);
}
assert.ok(css.includes('.dc-transcript') && css.includes('.dc-reading'), 'Missing shared reading styles');
assert.equal(marks.length, 7);
for (const line of marks) {
  const [hash, source] = line.split('  ');
  const asset = images.get(hash);
  assert.ok(asset, 'Missing or altered DCC Buddy artwork: ' + source);
  assert.ok(html.includes('./' + asset) || css.includes('./' + asset.slice('assets/'.length)), 'Unreferenced brand image: ' + asset);
}
const name=`dcc-assistant-web-${version}.zip`, digest=createHash('sha256').update(archive).digest('hex');
await mkdir('artifacts',{recursive:true}); await writeFile('artifacts/'+name,archive);await writeFile(`artifacts/${name}.sha256`,`${digest}  ${name}\n`);
console.log(`${name}: ${entries.length} entries, ${archive.length} bytes, SHA256 ${digest}`);
