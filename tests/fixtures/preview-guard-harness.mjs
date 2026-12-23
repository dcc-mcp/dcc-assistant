import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Gallery, ImageReference, PreviewGuard, ReplyPictures } from '/.test-build/conversation/Gallery.js';
import { findPictureIndex } from '/.test-build/conversation/images.js';

const results = [];
window.__harnessResult = results;
const check = (name, fn) => { try { fn(); results.push({name, ok: true}); } catch (e) { results.push({name, ok: false, error: String(e)}); } };
const h = React.createElement;
const Guard = () => h('span', {'data-testid': 'preview-guard', hidden: true}, 'Guard');
const host = document.getElementById('root');
let root = createRoot(host);
const mount = async vnode => { await act(async () => { root.render(vnode); }); };
const click = async el => { await act(async () => { el.click(); }); };
const reset = async () => { await act(async () => root.unmount()); root = createRoot(host); };
const thumbs = () => Array.from(document.querySelectorAll('.dc-thumb'));
const guard = () => Boolean(document.querySelector('[data-testid=preview-guard]'));
const delay = async () => { await act(async () => { await new Promise(r => setTimeout(r, 60)); }); };
const escape = async () => { await act(async () => { document.querySelector('dialog').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); }); };

try {
  const a = {id: 'A', src: '/signed/a?v=1', alt: 'A'};
  const b = {id: 'B', src: '/signed/b?v=1', alt: 'B'};
  const gallery = pictures => mount(h(PreviewGuard.Provider, {value: Guard}, h(Gallery, {pictures})));
  await gallery([a, b]);
  check('initial: no guard, 2 thumbs', () => {
    if (guard()) throw new Error('guard present initially');
    if (thumbs().length !== 2) throw new Error('wrong thumb count');
  });
  await click(thumbs()[0]);
  await delay();
  check('open first: guard mounted', () => {
    if (!guard()) throw new Error('guard missing after open');
    if (!document.querySelector('dialog')) throw new Error('dialog missing');
  });
  await gallery([{...a, src: '/signed/a?v=2'}, b]);
  check('URL refresh keeps modal', () => { if (!guard()) throw new Error('guard lost on refresh'); });
  await gallery([{src: '/signed/a?v=2', alt: 'A'}, b]);
  check('ID-less update after refresh keeps modal', () => { if (!guard()) throw new Error('guard lost on ID-less update'); });
  check('conflict ID does not switch to B', () => {
    if (findPictureIndex([{id: 'B', src: '/signed/a?v=1', alt: 'B'}], {id: 'A', src: '/signed/a?v=1', index: 0}) !== -1)
      throw new Error('conflict ID matched B');
  });
  await click(document.querySelector('dialog button[aria-label="关闭预览"]'));
  await delay();
  check('close: guard released', () => { if (guard()) throw new Error('guard not released on close'); });

  // Escape must restore focus to the current thumbnail when an ID omission replaces the original trigger.
  await gallery([a, b]);
  thumbs()[0].focus();
  await click(thumbs()[0]);
  await delay();
  await gallery([{src: a.src, alt: 'A'}, b]);
  await escape();
  await delay();
  check('Escape restores focus after ID-less thumbnail replacement', () => {
    if (guard()) throw new Error('guard still present after Escape');
    if (document.activeElement !== thumbs()[0]) throw new Error('focus not restored to current thumbnail');
  });

  // Same-count ID replacements in a viewed strip must reattach ResizeObserver to the new wrappers.
  const observed = [];
  const NativeRO = window.ResizeObserver;
  window.ResizeObserver = class extends NativeRO {
    observe(el) { observed.push(el); return super.observe(el); }
  };
  const viewed = pictures => {
    const node = document.createElement('div');
    document.body.appendChild(node);
    const nextRoot = createRoot(node);
    return act(async () => {
      nextRoot.render(h(PreviewGuard.Provider, {value: Guard}, h(Gallery, {pictures, viewed: true})));
    }).then(() => nextRoot);
  };
  await reset();
  const strip = document.createElement('div');
  document.body.appendChild(strip);
  const stripRoot = createRoot(strip);
  const renderViewed = async pictures => {
    await act(async () => {
      stripRoot.render(h(PreviewGuard.Provider, {value: Guard}, h(Gallery, {pictures, viewed: true})));
    });
    return Array.from(strip.querySelectorAll('.dc-item'));
  };
  const firstItems = await renderViewed([{id: 'C', src: a.src, alt: 'C'}, {id: 'D', src: b.src, alt: 'D'}]);
  const beforeCount = observed.length;
  const nextItems = await renderViewed([{id: 'E', src: a.src, alt: 'E'}, {id: 'F', src: b.src, alt: 'F'}]);
  check('ResizeObserver reattaches on same-count ID replacement', () => {
    if (firstItems.some(el => el === nextItems[0] || el === nextItems[1])) throw new Error('wrappers were not replaced');
    if (observed.length <= beforeCount) throw new Error('observer did not reattach');
    if (!nextItems.every(el => observed.includes(el))) throw new Error('replacement wrapper not observed');
  });
  await act(async () => stripRoot.unmount());
  strip.remove();
  window.ResizeObserver = NativeRO;

  await gallery([]);
  check('empty list: no gallery', () => { if (thumbs().length) throw new Error('thumbs remain'); });

  await reset();
  const failRender = src => act(async () => root.render(h(Gallery, {pictures: [{id: 'A', src, alt: 'A'}]})));
  await failRender('/broken/1');
  await act(async () => { thumbs()[0].querySelector('img').dispatchEvent(new Event('error')); });
  check('failed state shown', () => { if (!thumbs()[0].querySelector('[role=status]')) throw new Error('no failure status'); });
  await failRender('/broken/2');
  check('refreshed src retries automatically', () => {
    if (thumbs()[0].querySelector('[role=status]')) throw new Error('still in failed state');
    if (!thumbs()[0].querySelector('img')) throw new Error('img not remounted');
  });

  await reset();
  const refRender = pictures => mount(h(PreviewGuard.Provider, {value: Guard},
    h(ReplyPictures.Provider, {value: pictures}, h(ImageReference, {href: '#image-2'}, 'B'))));
  await refRender([a, b]);
  await click(document.querySelector('.dc-image-reference'));
  await delay();
  check('ImageReference opened guard', () => { if (!guard()) throw new Error('guard missing'); });
  await refRender([b]);
  check('ImageReference survives reorder+removal', () => { if (!guard()) throw new Error('guard lost'); });
  await refRender([{src: '/signed/b?v=1', alt: 'B'}]);
  check('ImageReference survives ID omission', () => { if (!guard()) throw new Error('guard lost on ID omission'); });
  await refRender([]);
  check('ImageReference releases guard when removed', () => { if (guard()) throw new Error('guard still present'); });
} catch (e) {
  results.push({name: 'harness', ok: false, error: String(e?.stack ?? e)});
}
window.__harnessDone = true;
