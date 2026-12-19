import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import test from 'node:test';
import {setImmediate as tick} from 'node:timers/promises';
import {act, submitRunInput} from '../.test-build/client.js';
import {createHostClient} from '../.test-build/native-client.js';
import {InputNotSent, RunInputDraft, inputReceipt} from '../.test-build/run-input.js';
import {SessionDrafts} from '../.test-build/session-drafts.js';

const pending = {key:'run_1', attempt:0, input:'task', text:'partial'};
const session = {id:'s', agent_id:'a', updated_at:''};
const view = {connected:true, instanceId:'i', agent:{id:'a'}, sessions:[session], sessionId:'s',
  pending, messages:[], canSend:false, canCancel:true, canSubmitInput:true};
const body = {content:'  preserve indentation\n', idempotency_key:'adjust-1'};
const queued = {run_id:pending.key, outcome:'queued', reason:'waiting_for_step'};

async function host(t, postRunInput, read = async () => view) {
  const calls = [];
  const {client, dispose} = createHostClient('i', {
    read, dispatch:async intent => calls.push(intent), postRunInput,
  }, {surface:'maya'});
  t.after(dispose);
  client.subscribe(() => {});
  await tick();
  const rendered = client.getSnapshot();
  return {client, calls, submit: input => submitRunInput(client, rendered, input)};
}

test('native input sends one text-only POST, keeps Stop separate and reads the receipt', async t => {
  const writes = [];
  const server = createServer(async (request, response) => {
    let data = '';
    for await (const chunk of request) data += chunk;
    writes.push([request.method, request.url, JSON.parse(data)]);
    response.end(JSON.stringify(queued));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const {client, calls, submit} = await host(t, async request => {
    assert.deepEqual([request.sessionId, request.runKey, request.attempt], ['s','run_1',0]);
    const response = await fetch(`http://127.0.0.1:${server.address().port}${request.path}`, {
      method:request.method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(request.body),
    });
    return response.json();
  });
  const result = await submit({...body, approval:true, mode:'preempt', attachments:['ignored']});
  assert.equal(result.accepted, true);
  assert.match(result.message, /排队/);
  assert.deepEqual(writes, [['POST','/api/v1/runs/run_1/inputs',body]]);
  await assert.rejects(act(client, client.getSnapshot(), {kind:'send', text:'ordinary'}));
  assert.deepEqual(calls, []);
  await act(client, client.getSnapshot(), {kind:'cancel'});
  assert.deepEqual(calls, [{type:'cancel', sessionId:'s', runKey:'run_1'}]);
});

test('missing transport, lost grant, approval, stale scope and stale attempts fail closed', async t => {
  const legacy = await host(t, undefined);
  assert.equal(legacy.client.getSnapshot().canSubmitInput, false);
  await assert.rejects(legacy.submit(body));
  assert.deepEqual(legacy.calls, []);
  for (const patch of [{canSubmitInput:undefined}, {canSubmitInput:'true'}, {notice:{kind:'approval',text:'review'}},
    {outcome:'success'}, {pending:undefined}, {pending:{...pending, attempt:undefined}},
    {pending:{...pending, attempt:1}}, {pending:{...pending, key:'other'}},
    {instanceId:'other'}, {sessionId:'other'}, {connected:false}]) {
    let latest = view, writes = 0;
    const {submit, calls} = await host(t, async () => { writes++; return queued; }, async () => latest);
    latest = {...view, ...patch};
    await assert.rejects(submit(body));
    assert.equal(writes, 0);
    assert.deepEqual(calls, []);
  }
});

test('direct clients receive only scoped text and never a stale or malformed draft', async () => {
  const rendered = {...view, host:{id:'maya'}};
  let latest = rendered;
  const calls = [];
  const client = {instanceId:'i', getSnapshot:() => latest,
    submitRunInput:async (...args) => { calls.push(args); return queued; }};
  const send = input => submitRunInput(client, rendered, input);
  await assert.rejects(send({...body, content:'  '}));
  await assert.rejects(send({...body, idempotency_key:''}));
  for (const patch of [{host:{id:'nuke'}}, {canSubmitInput:false}, {pending:{...pending, attempt:1}}]) {
    latest = {...rendered, ...patch};
    await assert.rejects(send(body));
  }
  latest = rendered;
  await send({...body, workspaceId:'ignored', permission:'ignored'});
  assert.deepEqual(calls, [['i','s',{key:'run_1',attempt:0},body]]);
});

test('double submission is blocked and explicit retries after lost responses reuse the key', async () => {
  const draft = new RunInputDraft();
  const sent = [];
  const gate = Promise.withResolvers();
  const send = async input => {
    sent.push(input);
    if (sent.length === 1) await gate.promise;
    return inputReceipt({...queued, outcome:'steered', reason:'runtime_accepted'}, pending.key);
  };
  const first = draft.submit('one', send);
  assert.equal(await draft.submit('one', send), undefined);
  assert.equal(sent.length, 1);
  gate.reject(new Error('private transport details'));
  const unknown = await first;
  assert.equal(unknown.accepted, false);
  assert.doesNotMatch(unknown.message, /private/);
  await draft.submit('two', send);
  assert.match((await draft.submit('one', send)).message, /已收到/);
  assert.deepEqual(sent[0], sent[2]);
  assert.notEqual(sent[0].idempotency_key, sent[1].idempotency_key);
});

test('refusal, malformed responses, old routes and conflicts never count as acceptance', async () => {
  assert.match(inputReceipt({...queued,reason:'pending_approval'},pending.key).message, /宿主中确认/);
  assert.match(inputReceipt({...queued,reason:'runtime_has_no_steering'},pending.key).message, /下一轮/);
  for (const reason of ['needs_reconciliation','provider_outcome_unconfirmed','inactive_run_or_session']) {
    assert.equal(inputReceipt({...queued,outcome:'refused',reason},pending.key).accepted, false);
  }
  for (const value of [null, {}, {...queued,run_id:'other'}, {...queued,outcome:'ok'}, {...queued,reason:null}]) {
    assert.throws(() => inputReceipt(value, pending.key));
  }
  for (const status of [404,405,501,409,500]) {
    const result = await new RunInputDraft().submit('one', async () => {throw {status};});
    assert.equal(result.accepted, false);
    assert.equal(result.unsupported, [404,405,501].includes(status));
  }
});

test('explicit Stop crosses a stalled input write but a second input cannot', async t => {
  const started = Promise.withResolvers(), receipt = Promise.withResolvers();
  const {client, calls, submit} = await host(t, () => { started.resolve(); return receipt.promise; });
  const sending = submit(body);
  await started.promise;
  await assert.rejects(submit(body));
  await act(client, client.getSnapshot(), {kind:'cancel'});
  assert.deepEqual(calls, [{type:'cancel',sessionId:'s',runKey:'run_1'}]);
  receipt.resolve({...queued,outcome:'refused',reason:'explicit_stop'});
  assert.equal((await sending).accepted, false);
});

test('Stop completes before a stalled preflight and ignores late success or failure', {timeout:3000}, async t => {
  for (const fail of [false,true]) {
    const started = Promise.withResolvers(), check = Promise.withResolvers();
    const ended = {...view, pending:undefined, canCancel:false, canSend:true};
    let reads = 0, writes = 0;
    const {client, calls, submit} = await host(t, async () => { writes++; return queued; }, async () => {
      if (++reads === 1) return view;
      if (reads > 2) return ended;
      started.resolve();
      return check.promise;
    });
    const sending = new RunInputDraft().submit('text', submit);
    await started.promise;
    await assert.rejects(client.cancel('i', 's', 'other'));
    await act(client, client.getSnapshot(), {kind:'cancel'});
    assert.match((await sending).message, /未发送/);
    assert.deepEqual(calls, [{type:'cancel',sessionId:'s',runKey:'run_1'}]);
    if (fail) check.reject(new Error('late failure'));
    else check.resolve(view);
    await tick();
    assert.equal(client.getSnapshot().canSend, true);
    assert.equal(client.getSnapshot().pending, undefined);
    assert.equal(writes, 0);
    await act(client, client.getSnapshot(), {kind:'send',text:'new request'});
    assert.deepEqual(calls[1], {type:'send',sessionId:'s',text:'new request'});
  }
});

test('a revoked local grant is distinct from an ambiguous transport failure', async t => {
  let latest = view;
  const {submit} = await host(t, async () => {throw new Error('connection lost');}, async () => latest);
  const draft = new RunInputDraft();
  assert.match((await draft.submit('text', submit)).message, /未确认/);
  latest = {...view,canSubmitInput:false};
  assert.match((await draft.submit('text', submit)).message, /未发送/);
});

test('confirmation reconciles the saved session draft after disconnect and preserves newer edits', async t => {
  const owner = {instanceId:'i',agentId:'a',sessionId:'s'}, drafts = new SessionDrafts();
  const binding = {scope:'s/run_1/0', owner, drafts};
  let offline = false;
  const {submit, client} = await host(t, async () => { offline = true; return queued; },
    async () => offline ? {...view, connected:false} : view);
  drafts.write(owner,'text');
  const draft = new RunInputDraft();
  assert.equal((await draft.submit('text', submit, binding)).accepted, true);
  assert.equal(client.getSnapshot().connected, false);
  assert.equal(drafts.read(owner), '');
  drafts.write(owner,'text');
  const pending = draft.submit('text', async () => inputReceipt(queued,'run_1'), binding);
  drafts.write(owner,'newer');
  await pending;
  assert.equal(drafts.read(owner), 'newer');
});

test('retry keys survive intervening submissions in another session or attempt', async () => {
  const drafts = new SessionDrafts(), draft = new RunInputDraft(), keys = [];
  for (const scope of ['s/0','other/0','s/1','s/0']) {
    const owner = {instanceId:'i',agentId:'a',sessionId:scope.split('/')[0]};
    await draft.submit('same', async body => {
      keys.push(body.idempotency_key);
      throw new Error('lost response');
    }, {scope,owner,drafts});
  }
  assert.equal(new Set(keys).size, 3);
  assert.equal(keys[0], keys[3]);
});

test('retry keys are bounded and local gate failures do not consume a key', async () => {
  const draft = new RunInputDraft(), keys = [];
  await draft.submit('gated', async () => { throw new InputNotSent('Host scope changed'); });
  await draft.submit('gated', async body => { keys.push(body.idempotency_key); return inputReceipt({...queued, outcome:'queued'}, pending.key); });
  for (let index = 0; index < 17; index++) {
    await draft.submit('text-' + index, async body => {
      keys.push(body.idempotency_key);
      throw new Error('lost response');
    });
  }
  await draft.submit('text-0', async body => {
    assert.notEqual(body.idempotency_key, keys[1]);
    return inputReceipt({...queued, outcome:'queued'}, pending.key);
  });
});
