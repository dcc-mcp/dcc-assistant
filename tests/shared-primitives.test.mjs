import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStrictRoutingDirectives } from '../.test-build/routing-directives.js';
import { clampViewportZoom, toNormalizedViewportCoords } from '../.test-build/viewport-input.js';

test('buildStrictRoutingDirectives preserves offline DCC target without silent fallback', () => {
  const res = buildStrictRoutingDirectives({
    dccTargets: [{ dccApp: 'blender', displayName: 'Blender', online: false }],
    threadRefs: [{ sessionId: 'sess-42', title: 'Lighting pass' }],
    skillIds: ['dcc-model-quality'],
  });
  assert.equal(res.allOffline, true);
  assert.equal(res.primaryDccTarget?.dccApp, 'blender');
  assert.equal(res.directives.length, 3);
  assert.match(res.directives[0], /STRICT DCC TARGET ROUTING/);
  assert.match(res.directives[0], /OFFLINE/);
  assert.match(res.directives[0], /do NOT silently substitute/i);
  assert.match(res.directives[1], /STRICT THREAD REFERENCE ROUTING/);
  assert.match(res.directives[2], /\$dcc-model-quality/);
});

test('viewport input helpers clamp zoom and normalize coordinates safely', () => {
  assert.equal(clampViewportZoom(0.1), 0.5);
  assert.equal(clampViewportZoom(5.0), 3.0);
  assert.equal(clampViewportZoom(1.25), 1.25);
  assert.equal(clampViewportZoom(Number.NaN), 1);

  assert.deepEqual(
    toNormalizedViewportCoords(150, 75, { left: 100, top: 50, width: 200, height: 100 }),
    { nx: 0.25, ny: 0.25 },
  );
  assert.deepEqual(
    toNormalizedViewportCoords(-10, 999, { left: 0, top: 0, width: 100, height: 100 }),
    { nx: 0, ny: 1 },
  );
  assert.equal(toNormalizedViewportCoords(10, 10, { left: 0, top: 0, width: 0, height: 100 }), null);
});
