import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { Gallery, ImageReference, PreviewGuard, ReplyPictures } from '../.test-build/conversation/Gallery.js';
import { findPictureIndex, pictureIdentity, publishedPictures, nextPicture } from '../.test-build/conversation/images.js';

const data = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const picture = { alt: 'Pass A', src: 'data:image/png;base64,' + data };
const Guard = () => h('span', { 'data-testid': 'preview-guard', hidden: true }, 'Guard');

test('Gallery and ImageReference reserve an injected PreviewGuard only while modal is active', () => {
  const pictures = [picture, { ...picture, alt: 'Pass B' }];
  const html = render(h(PreviewGuard.Provider, { value: Guard }, h(Gallery, { pictures })));
  assert.match(html, /预览 Pass A/);
  assert.doesNotMatch(html, /preview-guard/);
  assert.match(html, /aria-haspopup="dialog"/);
  const reference = render(h(PreviewGuard.Provider, { value: Guard },
    h(ReplyPictures.Provider, { value: pictures },
      h(ImageReference, { href: '#image-1' }, 'Pass A'))));
  assert.match(reference, /dc-image-reference/);
  assert.doesNotMatch(reference, /preview-guard/);
});

test('stable host artifact IDs survive reorder, URL refresh, and removal', () => {
  const a = { id: 'artifact-a', src: '/signed/a?v=1', alt: 'A' };
  const b = { id: 'artifact-b', src: '/signed/b?v=1', alt: 'B' };
  const original = { id: a.id, src: a.src, index: 0 };
  assert.equal(findPictureIndex([a, b], original), 0);
  const refreshed = { ...a, src: '/signed/a?v=2' };
  assert.equal(findPictureIndex([b, refreshed], { ...original, index: 0 }), 1);
  assert.equal(pictureIdentity(refreshed, 1), 'artifact-a');
  assert.equal(findPictureIndex([b], original), -1, 'Removal closes the active modal');
  assert.equal(nextPicture(0, 2, 1), 1);
  const mapped = publishedPictures([{ id: 'artifact-1', name: 'A', mimeType: 'image/png', data }]);
  assert.equal(mapped[0].id, 'artifact-1');
});

test('standalone panel keeps image-only runtime, modal Escape/focus restore, and no new runtime dependency', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['@auroraview/agent-ui'],
    'https://github.com/try-auroraview/auroraview-agent-ui/releases/download/v0.7.0/auroraview-agent-ui-0.7.0.tgz');
  const preview = await readFile(new URL('../src/conversation/Preview.tsx', import.meta.url), 'utf8');
  assert.match(preview, /node\.showModal\(\)/);
  assert.match(preview, /node\.close\(\)/);
  assert.match(preview, /trigger\.focus\(\{ preventScroll: true \}\)/);
  assert.match(preview, /event\.key === 'Escape'/);
});
