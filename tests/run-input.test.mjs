import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import test from 'node:test';
import {setImmediate as tick} from 'node:timers/promises';
import {act, submitRunInput} from '../.test-build/client.js';
import {createHostClient} from '../.test-build/native-client.js';
import {RunInputDraft, inputReceipt} from '../.test-build/run-input.js';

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
