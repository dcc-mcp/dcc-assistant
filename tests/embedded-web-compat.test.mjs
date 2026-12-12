import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

const support = await readFile(new URL('../.test-build/embedded-web-compat.js', import.meta.url), 'utf8');

test('Chromium 90 helpers install in the embedded realm without replacing native methods', () => {
  const context = createContext({});
  const run = code => runInContext(code, context);
  run('delete Object.hasOwn; delete Array.prototype.at; delete Array.prototype.findLast');
  run(support);
  assert.equal(run('Object.hasOwn({length: 0}, "length")'), true);
  assert.equal(run('Object.hasOwn({}, "toString")'), false);
  assert.equal(run('["current", "last"].at(-1)'), 'last');
  assert.equal(run('Array.prototype.at.call({0:"first",length:1}, -2)'), undefined);
  assert.equal(run('[1,2,3,4].findLast(function(item){return item < this.limit}, {limit:4})'), 3);
  assert.equal(run('Object.prototype.propertyIsEnumerable.call(Array.prototype, "at")'), false);
  const native = createContext({});
  const original = runInContext('[Object.hasOwn, Array.prototype.at, Array.prototype.findLast]', native);
  runInContext(support, native);
  assert.deepEqual(runInContext('[Object.hasOwn, Array.prototype.at, Array.prototype.findLast]', native), original);
});
