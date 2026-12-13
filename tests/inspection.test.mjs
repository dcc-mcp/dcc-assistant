import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement, useState} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {
  checkedInspection, checkedTurn, composerCapabilities, composerSource, prepareTurn,
} from '../.test-build/composer.js';
import {sendContext} from '../.test-build/client.js';
import {ComposerSelections} from '../.test-build/cuemesh/Composer.js';
import {useComposerContext} from '../.test-build/cuemesh/Composer.js';
import {caps as handoffCaps, current, here} from './handoff-fixture.mjs';

const workspaceId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const structure = {id:'maya-scene-context', label:'读取当前场景', inspection:'structure'};
const views = {id:'maya-model-views', label:'模型多视图', inspection:'modelViews'};
const plain = {id:'plain', label:'普通'};
const baseCaps = {attachmentBytes:8192, imageBytes:8192, skills:[structure, views, plain]};
const source = composerSource(baseCaps, [current], current, here.instanceId);

test('only explicit inspection capability accepts bounded structured values', async () => {
  assert.deepEqual(checkedInspection({nodeName:'pCube1', attribute:'translateX'}, structure.id, source, source),
    {nodeName:'pCube1', attribute:'translateX'});
  assert.deepEqual(checkedInspection({nodeName:'pCube1'}, views.id, source, source), {nodeName:'pCube1'});
  assert.equal(checkedInspection({}, structure.id, source, source), undefined);
  assert.throws(() => checkedInspection({nodeName:'pCube1'}, plain.id, source, source), /Skill/);
  assert.throws(() => checkedInspection({nodeName:'pCube1'}, undefined, source, source), /Skill/);
  const other = composerSource({...baseCaps, skills:[{...structure, id:'other'}]}, [current], current, here.instanceId);
  assert.deepEqual(checkedInspection({nodeName:'pCube1'}, 'other', other, other), {nodeName:'pCube1'});
  assert.throws(() => checkedInspection({nodeName:'pCube1'}, 'other', other, source), /Skill/);
  for (const bad of ['  ', 'pCube1.shape*', 'a/b', 'a\\b', 'javascript:alert(1)', '\u0000node',
    'a'.repeat(513), '${secret}', '`cmd`']) {
    assert.throws(() => checkedInspection({nodeName:bad}, structure.id, source, source), /无效/);
  }
  assert.throws(() => checkedInspection({nodeName:'pCube1', attribute:'x'}, views.id, source, source), /属性/);
  assert.throws(() => checkedInspection({nodeName:'x'}, structure.id, source, source, true), /场景证据/);
});

test('prepareTurn and checkedTurn preserve workspaceId and permit only authorized inspection', async () => {
  const selection = {files:[], references:[], skill:structure.id,
    inspection:{nodeName:'pCube1', attribute:'translateX'}};
  const prepared = await prepareTurn('read scene', selection, () => source);
  assert.deepEqual(prepared.inspection, {nodeName:'pCube1', attribute:'translateX'});
  const context = {...prepared, workspaceId};
  const checked = checkedTurn('read scene', context, source, source);
  assert.equal(checked.workspaceId, workspaceId);
  assert.deepEqual(checked.inspection, {nodeName:'pCube1', attribute:'translateX'});
  const view = {connected:true, instanceId:here.instanceId, agent:{id:current.agent_id},
    sessions:[current], sessionId:current.id, messages:[], canSend:true, canCancel:false, canCreate:false,
    composer:baseCaps, workspace:{supported:true, selected:{id:workspaceId, label:'工程'}}};
  const finalContext = sendContext('read scene', context, view, view, 'coding');
  assert.equal(finalContext.workspaceId, workspaceId);
  assert.deepEqual(finalContext.inspection, {nodeName:'pCube1', attribute:'translateX'});
  assert.throws(() => sendContext('read scene', context, view, view, 'simple'), /工作区/);
});

test('model views cannot combine with an image or an instance handoff', async () => {
  const image = new File(['abc'], 'ref.png', {type:'image/png'});
  const files = [image];
  const selection = {files, references:[], skill:views.id, inspection:{nodeName:'pCube1'}};
  await assert.rejects(prepareTurn('preview', selection, () => source), /多视图/);
  const crossSource = composerSource({...baseCaps, ...handoffCaps}, [current], current, here.instanceId);
  assert.throws(() => checkedInspection({nodeName:'pCube1'}, views.id, crossSource, crossSource, true), /场景证据/);
});

test('composers render inspection controls only for the advertised exact Skill', () => {
  const draft = source => ({
    inspectionKind: source.capabilities.skills[0]?.inspection,
    inspection: {}, inspectionIssue: undefined,
    setInspectionValue() {}, choice: undefined, error: undefined,
    delivery: undefined, files: [], references: [], expired: false,
  });
  const structureHtml = renderToStaticMarkup(createElement(ComposerSelections,
    {source, draft: draft({capabilities:{skills:[structure]}}), disabled:false}));
  assert.match(structureHtml, /场景证据/);
  assert.match(structureHtml, /aria-label="场景节点名"/);
  assert.match(structureHtml, /aria-label="场景属性"/);
  assert.match(structureHtml, /留空表示只取结构/);
  const viewsHtml = renderToStaticMarkup(createElement(ComposerSelections,
    {source, draft: draft({capabilities:{skills:[views]}}), disabled:false}));
  assert.match(viewsHtml, /几何预览和可用的当前视口截图/);
  assert.match(viewsHtml, /截图可能包含其他对象/);
  assert.doesNotMatch(viewsHtml, /aria-label="场景属性"/);
  const plainHtml = renderToStaticMarkup(createElement(ComposerSelections,
    {source, draft: draft({capabilities:{skills:[plain]}}), disabled:false}));
  assert.doesNotMatch(plainHtml, /场景证据/);
});

test('unknown inspection values in host capability are dropped from the projection', () => {
  const projected = composerCapabilities({...baseCaps, skills:[{...plain, inspection:'other'}]}, here.instanceId);
  assert.equal(projected.skills[0].inspection, undefined);
});

test('changing the selected Skill clears inspection input entered under the previous Skill', () => {
  let draft;
  const phases = [];
  function Draft() {
    const [index, setIndex] = useState(0);
    draft = useComposerContext(source, 'one');
    // Snapshot each render so the test proves the value existed before it was reset.
    phases.push({index, kind: draft.inspectionKind, inspection: {...draft.inspection}});
    if (index === 0) {
      // Activate the Skill first; setInspectionValue is a no-op while no Skill is active.
      draft.selectSkill(structure.id);
      setIndex(1);
    } else if (index === 1) {
      // The structure Skill is now effective, so the value is actually recorded.
      draft.setInspectionValue('nodeName', 'pCube1');
      setIndex(2);
    } else if (index === 2) {
      draft.selectSkill(views.id);
      setIndex(3);
    }
    return null;
  }
  renderToStaticMarkup(createElement(Draft, {}));
  const active = phases.find(phase => phase.index === 2);
  assert.equal(active.kind, 'structure');
  assert.deepEqual(active.inspection, {nodeName: 'pCube1'});
  assert.deepEqual(draft.inspection, {});
  assert.equal(draft.inspectionKind, 'modelViews');
});
