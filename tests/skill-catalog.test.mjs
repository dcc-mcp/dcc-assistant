import assert from 'node:assert/strict';
import test from 'node:test';
import {composerCapabilities, selectionError} from '../.test-build/composer.js';
import {hasUnreadableDccSkills, skillOptions} from '../.test-build/skill-catalog.js';

const skills = [{id: 'blender-camera', label: '相机'}, {id: 'blender-scene', label: '场景'}];
const inventory = [
  {id: 'blender-camera', status: 'discovered', selectable: true},
  {id: 'blender-scene', status: 'loaded', selectable: true},
  {id: 'blender-lighting', status: 'loaded', selectable: false},
  {id: 'blender-physics', status: 'unavailable', selectable: true},
];
const caps = dccSkills => composerCapabilities({skills, attachmentBytes: 0, imageBytes: 0, dccSkills});

test('a catalog only describes skills from the same host capability snapshot', () => {
  const c = caps(inventory);
  assert.deepEqual(c.skills, skills);
  const rows = skillOptions(c.skills, c.dccSkills);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(item => item.enabled), [true, true, false, false]);
  assert.match(rows[0].detail, /按需加载/);
  assert.match(rows[1].detail, /已加载/);
  assert.match(rows[2].detail, /没有调用权限/);
  assert.match(rows[3].detail, /未确认/);
  assert.equal(skillOptions(c.skills, c.dccSkills, ' CAMERA ')[0].id, 'blender-camera');
  assert.deepEqual(skillOptions(c.skills, c.dccSkills, '无匹配'), []);
});

test('listing or renaming DCC skills cannot grant permission or submit a stale selection', () => {
  const c = caps([
    ...inventory, {...inventory[0], status: 'loaded'},
    {id: 'blender-admin', status: 'loaded', selectable: true},
    {id: '../other', status: 'loaded', selectable: true},
  ]);
  assert.deepEqual(c.skills.map(skill => skill.id), ['blender-scene']);
  assert.equal(c.dccSkills.length, 5);
  assert.equal(c.dccSkills.find(item => item.id === 'blender-admin').selectable, false);
  assert.equal(c.dccSkills.find(item => item.id === 'blender-camera').status, 'unavailable');
  assert.match(selectionError({capabilities: c, references: []},
    {skill: 'blender-camera', files: [], references: []}), /不可用/);
});

test('legacy choices keep their presentation, and unloaded choices require an explicit pick', () => {
  const legacy = caps(undefined);
  assert.equal('dccSkills' in legacy, false);
  assert.deepEqual(skillOptions(legacy.skills), skills.map(item => ({...item, enabled: true})));
  const c = caps(inventory);
  assert.equal(selectionError({capabilities: c, references: []}, {files: [], references: []}), undefined);
  assert.equal(selectionError({capabilities: c, references: []},
    {skill: 'blender-camera', files: [], references: []}), undefined);
});

test('unreadable DCC inventory fails closed while absent or empty inventory stays legacy', () => {
  assert.equal(hasUnreadableDccSkills(undefined), false);
  assert.equal(hasUnreadableDccSkills([]), false);
  assert.equal(hasUnreadableDccSkills('broken'), true);
  assert.equal(hasUnreadableDccSkills({}), true);
  assert.equal(hasUnreadableDccSkills(Array.from({length: 1025}, () => ({}))), true);
  for (const broken of ['broken', {}, Array.from({length: 1025}, () => ({}))]) {
    const c = caps(broken);
    assert.deepEqual(c.skills, []);
    assert.equal('dccSkills' in c, false);
    assert.match(selectionError({capabilities: c, references: []},
      {skill: 'blender-camera', files: [], references: []}), /不可用/);
  }
  const empty = caps([]);
  assert.deepEqual(empty.skills, skills);
  assert.equal('dccSkills' in empty, false);
});
