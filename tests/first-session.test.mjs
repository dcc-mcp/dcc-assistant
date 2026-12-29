import test from 'node:test';
import assert from 'node:assert/strict';
import { FirstSession } from '../.test-build/first-session.js';

function fixture() {
  const initial = {
    instanceId:'b3b61902-047b-41d9-9db9-639b6e469a04', agent: {id:'dcc-assistant'},
    connected:true, canCreate:true, sessions:[], messages:[],
  };
  const client = {instanceId:initial.instanceId, getSnapshot:() => initial};
  return {initial, client};
}

test('the first session belongs only to a fresh, empty, authorized grant', () => {
  const gate = new FirstSession();
  const {client, initial} = fixture();
  assert.equal(gate.claim(undefined, initial), false);
  assert.equal(gate.claim(client, {...initial, connected:false}), false);
  assert.equal(gate.claim(client, {...initial, canCreate:false}), false);
  assert.equal(gate.claim(client, {...initial, instanceId:'other'}), false);
  assert.equal(gate.claim(client, {...initial, agent:{id:'other'}}), false);
  assert.equal(gate.claim(client, initial), true);
  assert.equal(gate.claim(client, {...initial}), false, 'polling and remount callbacks never duplicate a create');
  assert.equal(new FirstSession().claim(client, {...initial}), false, 'remounting with the same client never retries an unknown outcome');
  assert.equal(gate.claim(client, {...initial, connected:false}), false);
  assert.equal(gate.claim(client, initial), false, 'a reconnect cannot retry a request with an unknown outcome');
});

test('history, initial reads with in-flight work, existing owners and recovery never create another chat', () => {
  for (const state of [
    {sessions:[{id:'other', agent_id:'dcc-assistant'}]}, {sessionId:'selected'},
    {previousSessionId:'disconnected'}, {messages:[{id:'m'}]}, {pending:{key:'run'}},
    {notice:{kind:'approval'}}, {outcome:'failed'},
  ]) {
    const gate = new FirstSession();
    const {client, initial} = fixture();
    client.getSnapshot = () => ({...initial,...state});
    assert.equal(gate.claim(client,initial),false);
    client.getSnapshot = () => initial;
    assert.equal(gate.claim(client,initial),false);
  }
});
