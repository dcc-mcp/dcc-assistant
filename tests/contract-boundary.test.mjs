import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { SessionDrafts, maxDraftChars } from '../.test-build/session-drafts.js';
import { localVoice, spokenText } from '../.test-build/conversation/ReadReply.js';

const a = {instanceId:'A',agentId:'Buddy',sessionId:'old'};
test('a recovered draft stays local and cannot overwrite a new conversation',()=>{
  const bank=new SessionDrafts();
  const replacement={...a,sessionId:'new'};
  bank.write(a,'    command()');
  assert.equal(bank.read({...a,instanceId:'B'}),'');
  assert.equal(bank.move(a,{...replacement,instanceId:'B'}),undefined);
  assert.equal(bank.move(a,{...replacement,agentId:'Other'}),undefined);
  bank.write(replacement,'Newer draft');
  assert.equal(bank.move(a,replacement),undefined);
  assert.equal(bank.read(replacement),'Newer draft');
  bank.write(replacement,'');
  assert.equal(bank.move(a,replacement),'    command()');
  assert.equal(bank.read(a),'');
  assert.equal(bank.move(a,replacement),undefined);
});
test('draft recovery intent survives failed reads until a fresh empty session appears',()=>{
  const bank=new SessionDrafts();
  const source={...a,sessionId:'old'};
  bank.write(source,'unsent draft');
  const fresh={connected:true,instanceId:'A',agentId:'Buddy',sessionId:'new',hasMessages:false,pending:false};
  // The create succeeds but the follow-up read fails: an offline snapshot has no
  // destination, so the recovery intent must stay unresolved (the caller keeps it).
  assert.equal(bank.recoveryDestination(source,
    {connected:false,instanceId:'',hasMessages:false,pending:false}),undefined);
  assert.equal(bank.recoveryDestination(source,
    {connected:true,instanceId:'A',agentId:'Buddy',hasMessages:false,pending:false}),undefined);
  // A stale snapshot still on the old session must not consume the intent.
  assert.equal(bank.recoveryDestination(source,{...fresh,sessionId:'old'}),undefined);
  // Other instance/agent and busy/non-empty sessions are not valid destinations.
  assert.equal(bank.recoveryDestination(source,{...fresh,instanceId:'B'}),undefined);
  assert.equal(bank.recoveryDestination(source,{...fresh,agentId:'Other'}),undefined);
  assert.equal(bank.recoveryDestination(source,{...fresh,hasMessages:true}),undefined);
  assert.equal(bank.recoveryDestination(source,{...fresh,pending:true}),undefined);
  // Once a matching empty replacement is visible, the intent resolves and migrates the draft.
  const destination=bank.recoveryDestination(source,fresh);
  assert.deepEqual(destination,{instanceId:'A',agentId:'Buddy',sessionId:'new'});
  assert.equal(bank.move(source,destination),'unsent draft');
  assert.equal(bank.read(source),'');
  assert.equal(bank.read(destination),'unsent draft');
});
test('an over-limit write never clears an existing draft',()=>{
  const bank=new SessionDrafts();
  const long='x'.repeat(maxDraftChars);
  assert.equal(bank.write(a,long),true);
  assert.equal(bank.read(a).length,maxDraftChars);
  // Appending one character must be rejected without discarding the valid draft.
  assert.equal(bank.write(a,long+'y'),false);
  assert.equal(bank.read(a).length,maxDraftChars);
  assert.equal(bank.read(a),long);
  // A fresh over-limit draft has no prior value, so it simply remains empty.
  const other={...a,sessionId:'fresh'};
  assert.equal(bank.write(other,long+'z'),false);
  assert.equal(bank.read(other),'');
  // Valid replacement still works after a rejected write.
  assert.equal(bank.write(a,'short'),true);
  assert.equal(bank.read(a),'short');
  assert.equal(bank.write(a,''),true);
  assert.equal(bank.read(a),'');
});
test('read aloud avoids remote voices and does not narrate code blocks or link targets',()=>{
  const remote={localService:false,lang:'zh-CN'};
  const local={localService:true,lang:'zh-CN'};
  assert.equal(localVoice([remote],'项目'),undefined);
  assert.equal(localVoice([remote,local],'项目'),local);
  assert.equal(localVoice([remote,local],'Scene'),undefined);
  assert.equal(spokenText('# 结果\n~~~py\nnever_execute()\n~~~\n[详见](file:///private)').includes('private'),false);
  assert.doesNotMatch(spokenText('检查\n~~~py\nnever_execute()\n~~~\n完成'),/never_execute/);
});
test('the workspace installs the two verified AuroraView packages from the public npm registry', async () => {
  const read = async path => JSON.parse(await readFile(path, 'utf8'));
  const manifest = await read('package.json');
  const { packages } = await read('package-lock.json');
  const personal = await read('personal-workbench/package.json');
  const personalLock = await read('personal-workbench/package-lock.json');
  for (const [key, version, integrity] of [
    ['agent-ui', '0.8.1', 'sha512-JyAoXfZUwrbv6mAGLYeJkP6YCFuTSvxjkaBdgGbx5YrHrc6QyPlBoXj6ciwOqdl2hiQXewjg73WISamuL1Lujg=='],
    ['icons', '0.1.1', 'sha512-QFVfeCVhTA+uyaquyOyD6laa0sdB40xMlnXed8U3TYsogJCVgrnISIB/TA7t01wJeP7l823fd4AsdGLvJ+YLlg=='],
  ]) {
    const name = '@auroraview/' + key;
    const entry = packages['node_modules/' + name];
    assert.equal(manifest.dependencies[name], version);
    assert.equal(packages[''].dependencies[name], version);
    assert.equal(entry.version, version);
    assert.equal(entry.resolved, `https://registry.npmjs.org/${name}/-/${key}-${version}.tgz`);
    assert.equal(entry.integrity, integrity);
    assert.equal(personal.dependencies[name], version);
    assert.equal(personalLock.packages[''].dependencies[name], version);
    const standalone = personalLock.packages['node_modules/' + name];
    assert.equal(standalone.version, version);
    assert.equal(standalone.resolved, entry.resolved);
    assert.equal(standalone.integrity, integrity);
    const installed = await read(`node_modules/${name}/package.json`);
    assert.equal(installed.name, name);
    assert.equal(installed.version, version);
  }
});
