import type { HostMountOptions } from './native-client.js';

type Hint = HostMountOptions['qtDisplay'];
const changed = 'dcc-buddy:reading-fit';
const native = 'dcc-buddy:qt-display';

// Correct only the explicit 1:1 Qt + 1:1 browser mismatch. Never multiply DPRs.
export function correction(hint: Hint, dpr: number) {
  const dpi = hint?.logicalDpiX;
  return dpr === 1 && hint?.devicePixelRatio === 1 && typeof dpi === 'number' &&
    dpi > 96 && dpi <= 768 ? dpi / 96 : 1;
}

const factors = new WeakMap<Element, number>();

export function qtScale(element: Element) {
  const root = element.closest('#root');
  return root ? factors.get(root) ?? 1 : 1;
}

export function observeQtScale(element: Element, measure: () => void) {
  const root = element.closest('#root');
  root?.addEventListener(changed, measure);
  return () => root?.removeEventListener(changed, measure);
}

export function bindQtDisplay(root: Element, options: HostMountOptions) {
  const win = root.ownerDocument?.defaultView;
  if (!win || root.id !== 'root' || !Object.hasOwn(options, 'qtDisplay') ||
      !['maya', 'houdini', '3dsmax'].includes(options.surface)) return;
  // The document stays at the user's zoom level. Only this mounted Qt
  // panel gets the missing logical-to-device conversion. A correctly scaled
  // WebView2, including one on another monitor, gets no additional transform.
  const style = (root as HTMLElement).style;
  const initialZoom = style?.getPropertyValue('zoom') || '';
  const initialPriority = style?.getPropertyPriority('zoom') || '';
  const restore = () => {
    if (!style) return;
    if (initialZoom) style.setProperty('zoom', initialZoom, initialPriority);
    else style.removeProperty('zoom');
    style.removeProperty('--dc-qt-scale');
  };
  let hint = options.qtDisplay;
  let dpr = win.devicePixelRatio;
  const media = win.matchMedia?.('(resolution: 1dppx)');
  let zoomUntil = 0;
  let baseline = dpr;
  const refresh = () => {
    if (dpr !== win.devicePixelRatio) {
      dpr = win.devicePixelRatio;
      if (Date.now() < zoomUntil && dpr !== baseline) return;
      baseline = dpr;
    }
    if (dpr !== baseline) return;
    const scale = correction(hint, dpr);
    if (scale === (factors.get(root) ?? 1)) return;
    factors.set(root, scale);
    if (scale > 1) {
      style?.setProperty('zoom', String(scale));
      style?.setProperty('--dc-qt-scale', String(scale));
    } else restore();
    root.dispatchEvent(new Event(changed));
  };
  const update = (event: Event) => {
    hint = (event as CustomEvent<Hint>).detail;
    baseline = win.devicePixelRatio;
    zoomUntil = 0;
    refresh();
  };
  // Observe intent only. A browser zoom gesture must not cancel the active baseline.
  const gesture = (e: KeyboardEvent | WheelEvent) => {
    if ((e.ctrlKey || e.metaKey) && (!('key' in e) || ['+', '=', '-', '0'].includes(e.key)))
      zoomUntil = Date.now() + 750;
  };
  root.addEventListener(native, update);
  win.addEventListener('resize', refresh);
  win.addEventListener('wheel', gesture, {passive:true, capture:true});
  win.addEventListener('keydown', gesture, true);
  media?.addEventListener?.('change', refresh);
  refresh();
  return () => {
    root.removeEventListener(native, update);
    win.removeEventListener('resize', refresh);
    win.removeEventListener('wheel', gesture, true);
    win.removeEventListener('keydown', gesture, true);
    media?.removeEventListener?.('change', refresh);
    restore();
    factors.delete(root);
  };
}
