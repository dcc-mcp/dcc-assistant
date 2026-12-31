import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { Gallery, ImageReference, PreviewGuard, ReplyPictures, referenceRatio } from '../.test-build/conversation/Gallery.js';
import { findPictureIndex, pictureIdentity, publishedImages, publishedPictures, nextPicture } from '../.test-build/conversation/images.js';
import { mediaEqual } from '../.test-build/conversation/Transcript.js';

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
  assert.equal(pictureIdentity(refreshed, 1), 'id:artifact-a');
  assert.equal(pictureIdentity({ src: 'x', alt: 'A' }, 1), 'index:1');
  assert.equal(findPictureIndex([b], original), -1, 'Removal closes the active modal');
  // A URL refresh followed by an ID-less update still resolves through the synced source.
  const synced = { id: refreshed.id, src: refreshed.src, index: 1 };
  assert.equal(findPictureIndex([b, { ...refreshed, id: undefined }], synced), 1);
  // An ID-bearing reference survives when the host drops its ID but keeps the source.
  assert.equal(findPictureIndex([{ src: 'x', alt: 'A' }], { id: 'A', src: 'x', index: 0 }), 0);
  assert.equal(findPictureIndex([{ ...refreshed, id: undefined }, b], synced), 0);
  // A conflicting ID with the same source is a different artifact and must not hijack the modal.
  assert.equal(findPictureIndex([{ id: 'B', src: 'x', alt: 'B' }], { id: 'A', src: 'x', index: 0 }), -1);
  // Distinct keys for an ID and an index fallback never collide.
  assert.notEqual(pictureIdentity({ id: '1', src: 'x', alt: 'A' }, 0), pictureIdentity({ src: 'x', alt: 'B' }, 1));
  assert.equal(nextPicture(0, 2, 1), 1);
  const mapped = publishedPictures([{ id: 'artifact-1', name: 'A', mimeType: 'image/png', data }]);
  assert.equal(mapped[0].id, 'artifact-1');
  // Overlong IDs are dropped rather than truncated into a colliding identity.
  const long = 'a'.repeat(128) + '-second';
  const safe = publishedImages([
    { id: long + '1', name: 'A', mimeType: 'image/png', data },
    { id: long + '2', name: 'B', mimeType: 'image/png', data },
  ]);
  assert.equal(safe[0].id, undefined);
  assert.equal(safe[1].id, undefined);
  assert.equal(publishedImages([{ id: 'a'.repeat(128), name: 'A', mimeType: 'image/png', data }])[0].id, 'a'.repeat(128));
  // Memo comparator must notice an ID-only replacement.
  const base = { viewed: false, images: [{ id: 'one', name: 'A', mimeType: 'image/png', data }] };
  assert.equal(mediaEqual(base, { ...base, images: [{ ...base.images[0], id: 'two' }] }), false);
  assert.equal(mediaEqual(base, { ...base }), true);
  assert.equal(typeof referenceRatio(3, 1), 'number');
});

test('standalone panel keeps image-only runtime, modal Escape/focus restore, and no new runtime dependency', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['@auroraview/agent-ui'],
    'https://github.com/try-auroraview/auroraview-agent-ui/releases/download/v0.8.0/auroraview-agent-ui-0.8.0.tgz');
  const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const sdk = lock.packages['node_modules/@auroraview/agent-ui'];
  assert.equal(sdk.resolved, pkg.dependencies['@auroraview/agent-ui']);
  assert.equal(sdk.version, '0.8.0');
  assert.equal(sdk.integrity, 'sha512-3jxkSDi3cAzpFLuRFwJvNC41EHV1lnE2DSUGKygiOpotRRHSsXV0CYOKsJuxavGgQCXzURRJHF6slfa0vBhjFA==');
  const preview = await readFile(new URL('../src/conversation/Preview.tsx', import.meta.url), 'utf8');
  assert.match(preview, /node\.showModal\(\)/);
  assert.match(preview, /node\.close\(\)/);
  assert.match(preview, /focus\(\{ preventScroll: true \}\)/);
  assert.match(preview, /event\.key === 'Escape'/);
});
