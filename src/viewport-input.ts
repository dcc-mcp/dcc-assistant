/**
 * Transport-neutral remote viewport interaction contract and zero-lag theme flush helper.
 *
 * Shared across Desktop (Tauri), Web, Mobile, and docked DCC AuroraView panels.
 */

export {
  clientPointToImageNormalized as toNormalizedViewportCoords,
  type AgentViewportBoxRect as ViewportRectLike,
} from '@auroraview/agent-ui/live-viewport';

export interface DccRemoteInputEvent {
  kind: 'click' | 'dblclick' | 'rightclick' | 'drag' | 'wheel' | 'key' | 'text';
  nx?: number;
  ny?: number;
  endNx?: number;
  endNy?: number;
  button?: 'left' | 'right' | 'middle';
  deltaY?: number;
  key?: string;
  text?: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
}

export const VIEWPORT_MIN_ZOOM = 0.5;
export const VIEWPORT_MAX_ZOOM = 3.0;

export function clampViewportZoom(next: number): number {
  if (!Number.isFinite(next)) return 1;
  return Math.round(Math.min(VIEWPORT_MAX_ZOOM, Math.max(VIEWPORT_MIN_ZOOM, next)) * 100) / 100;
}

/**
 * Applies a theme attribute change in a single frame without CSS transition lag.
 */
export function applyThemeInstant(theme: 'dark' | 'light', rootEl?: HTMLElement | null): void {
  const el = rootEl ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!el) return;
  if (el.dataset.theme === theme) return;
  el.classList.add('dcc-theme-switching');
  el.dataset.theme = theme;
  // Force synchronous style recalc while transitions are suppressed, then release next frame.
  void el.offsetHeight;
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => {
      el.classList.remove('dcc-theme-switching');
    });
  } else {
    el.classList.remove('dcc-theme-switching');
  }
}
