import assert from 'node:assert/strict';
import test from 'node:test';
import {readingLayout} from '../.test-build/conversation/reading-layout.js';

test('actual dock width determines typography independently of resolution and DPR', () => {
  for (const monitor of [1920, 2560, 3840, 7680]) {
    for (const scale of [1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4]) {
      for (const width of [240, 260, 280, 320, 360, 380, 540, 680, 960]) {
        if (width * scale > monitor) continue;
        const box = readingLayout(width * scale / scale, 680 * scale / scale);
        assert.deepEqual(box, readingLayout(width,680));
        assert.ok(box.size >= 14 && box.size <= 16);
        assert.ok(width - 2 * box.gutter - 10 >= 3 * 44 + 12 + 20);
      }
    }
  }
});
test('resizing, detaching, hiding and restoring the dock never compounds scale', () => {
  const sequence = [280, 380, 640, 320, 240, 380, 280].map(width => readingLayout(width, 600));
  assert.deepEqual(sequence.map(box => box.measure), ['compact','regular','wide','compact','narrow','regular','compact']);
  assert.deepEqual(sequence[0], sequence.at(-1));
  assert.equal(readingLayout(280,320).short,true);
  assert.ok(readingLayout(280,320).textHeight <= 90);
  assert.deepEqual(readingLayout(0,0),readingLayout(NaN,Infinity));
});

test('long Chinese paragraphs avoid a one-character tail without editing copied text or code', async () => {
  const {default: Markdown} = await import('../.test-build/conversation/Markdown.js');
  const {createElement} = await import('react');
  const {renderToStaticMarkup} = await import('react-dom/server');
  const paint = content => renderToStaticMarkup(createElement(Markdown,{content}));
  const text = '左右两边耳机的开口都朝向脸，正面看是对称的。';
  assert.match(paint(text), /<span class="dc-phrase">对称的。<\/span>/);
  assert.equal(paint(text).replace(/<[^>]*>/g,''), text);
  assert.doesNotMatch(paint('~~~txt\n'+text+'\n~~~'), /dc-phrase/);
  assert.doesNotMatch(paint('Short reply.'), /dc-phrase/);
});
