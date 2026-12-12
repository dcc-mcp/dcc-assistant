import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as nextTick} from 'node:timers/promises';
import {conversationPreferences, displayedBlocks, workbenchPreferences} from '../.test-build/conversation/preferences.js';
import {createHostClient} from '../.test-build/native-client.js';

const settings = {
  theme: 'dark', chatFont: 'codex-sans', reasoningDisplayMode: 'steps_only',
};
const projected = {version: 1, ...settings, dictationLocale: 'zh-CN'};
const id = 'f7adfb26-c725-4992-bf39-1db35833a0d2';

test('only a closed display projection crosses the host boundary', () => {
  const privateFields = {openAiApiKey: 'sensitive', permissionMode: 'auto', workspace: {id: 'other'}};
  assert.deepEqual(workbenchPreferences({...settings, locale:'zh-Hans', ...privateFields}), projected);
  assert.deepEqual(conversationPreferences({...projected, ...privateFields}), projected);
  assert.equal(workbenchPreferences({...settings, locale:'en_US'}).dictationLocale, 'en-US');
  assert.equal(workbenchPreferences({...settings, locale:'fr'}).dictationLocale, undefined);
  for (const patch of [
    {version:2}, {version:true}, {chatFont:'url(external)'}, {theme: 'blue'},
    {reasoningDisplayMode:'internal'}, {dictationLocale:'fr-FR'},
  ]) assert.equal(conversationPreferences({...projected, ...patch}), undefined);
});

test('native snapshots adopt changes without rebinding or enabling speech', async t => {
  let preferences = projected;
  const {client, dispose} = createHostClient(id, {
    async read() {
      return {instanceId:id, connected:true, agent:{id:'dcc-assistant'}, preferences,
        sessions:[], messages:[], canSend:false, canCancel:false, canCreate:true, host:{id:'maya',theme:'light'}};
    },
    async dispatch() { assert.fail('no mutation needed'); },
  }, {surface:'maya'});
  t.after(dispose);
  const stop = client.subscribe(()=>{});
  await nextTick();
  assert.deepEqual(client.getSnapshot().preferences, projected);
  assert.equal(client.getSnapshot().host.theme,'light');
  assert.equal(client.getSnapshot().dictation, undefined);
  stop();
  preferences = {...projected, chatFont:'crisp-medium', dictationLocale:'en-US'};
  const again = client.subscribe(()=>{});
  await nextTick();
  assert.deepEqual(client.getSnapshot().preferences, preferences);
  assert.equal(client.getSnapshot().instanceId,id);
  assert.equal(client.getSnapshot().sessionId,undefined);
  again();
});

test('public activity preferences preserve ordered images, plain text and explicit empty blocks', () => {
  const summary = {kind:'activity', detail:{kind:'summary', text:'Public update'}};
  const tool = {kind:'activity', detail:{kind:'tool', name:'list_objects', status:'completed'}};
  const first = {kind:'text', text:'One'};
  const picture = {kind:'images', images:[]};
  const last = {kind:'text', text:'Two'};
  const blocks = [first,summary,picture,tool,last];
  assert.equal(displayedBlocks(blocks),blocks);
  assert.equal(displayedBlocks(blocks,'expanded'),blocks);
  assert.deepEqual(displayedBlocks(blocks,'steps_only'),[first,picture,tool,last]);
  assert.deepEqual(displayedBlocks(blocks,'hidden'),[first,picture,last]);
  assert.deepEqual(displayedBlocks([tool],'hidden'),[]);
  assert.equal(displayedBlocks(undefined,'hidden'), undefined);
});
