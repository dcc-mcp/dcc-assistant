import { sameRun, type ViewState } from './client.js';

/** Native code retains the bearer, event cursor and last acknowledged text. */
export interface HostProgress {
  instanceId: string;
  sessionId: string;
  runKey: string;
  /** Required only when HostTransport.progressAttempts is true. */
  attempt?: number;
  text?: string;
  refresh?: boolean;
}

const WATCHDOG_MS = 1200;
// A Python transport can retain 32,768 non-BMP Unicode characters.
const MAX_TEXT_UNITS = 65536;

/** Fast while real text is arriving, quiet while the model or tools are busy. */
export class ReplyStream {
  private lastFull = 0;
  private misses = 0;
  private fallback = false;
  private attempts = false;

  constructor(attempts = false) { this.attempts = attempts; }

  reset() {
    this.lastFull = 0;
    this.misses = 0;
    this.fallback = false;
  }

  observe(before: ViewState, next: ViewState) {
    const same = before.instanceId === next.instanceId && before.sessionId === next.sessionId &&
      before.agent?.id === next.agent?.id && sameRun(before.pending, next.pending);
    if (!same || !next.pending || next.outcome) this.reset();
    else this.sample(before.pending?.text !== next.pending.text);
    this.lastFull = Date.now();
  }

  private sample(changed: boolean) {
    this.misses = changed ? 0 : Math.min(this.misses + 1, 3);
  }

  private eligible(view: ViewState) {
    // Older native frames do not carry a retry generation. If the host uses
    // attempts, require an explicit generation-capable transport.
    // A cumulative string cannot describe the order or removal of published
    // blocks. Even [] is authoritative and must never revive legacy text.
    return !this.fallback && view.connected && !!view.sessionId && !!view.pending?.key &&
      (this.attempts || view.pending.attempt == null) && view.pending.blocks === undefined && !view.outcome;
  }

  canRead(view: ViewState) {
    const elapsed = Date.now() - this.lastFull;
    return this.eligible(view) && elapsed >= 0 && elapsed < WATCHDOG_MS;
  }

  delay(view: ViewState, nativeProgress: boolean) {
    if (!view.connected) return 3000;
    if (!view.pending || view.outcome) return 1600;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return 750;
    if (!nativeProgress || !this.eligible(view)) return [80, 100, 140, 200][this.misses];
    const remaining = WATCHDOG_MS - (Date.now() - this.lastFull);
    return Math.max(0, Math.min(remaining, [32, 48, 80, 128][this.misses]));
  }

  accept(view: ViewState, frame: HostProgress | null): ViewState | null {
    const turn = view.pending;
    if (!turn || !this.eligible(view) || !frame || frame.instanceId !== view.instanceId ||
        frame.sessionId !== view.sessionId || frame.runKey !== turn.key ||
        (frame.refresh !== undefined && typeof frame.refresh !== 'boolean') ||
        (frame.text !== undefined && (typeof frame.text !== 'string' || frame.text.length > MAX_TEXT_UNITS))) {
      this.fallback = true;
      return null;
    }
    // A late fragment from the preceding retry requires a full read. Preserve
    // streaming support for the current attempt after that reconciliation.
    if (this.attempts && frame.attempt !== turn.attempt) {
      if (!Number.isSafeInteger(frame.attempt) || frame.attempt! < 0 ||
          turn.attempt == null || frame.attempt! > turn.attempt) this.fallback = true;
      return null;
    }
    const changed = frame.text !== undefined && frame.text !== turn.text;
    this.sample(changed);
    // Partial reads cannot change authorization, history, tools or target.
    return changed ? {...view, pending: {...turn, text: frame.text!}} : view;
  }
}
