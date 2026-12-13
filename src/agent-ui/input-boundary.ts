/** Keyboard ownership is local to the active editor, never the entire dock. */
type InputKey = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'timeStamp' | 'isComposing' | 'keyCode'>;

export function editsText(event: InputKey) {
  if (event.isComposing || event.keyCode === 229) return true;
  if (event.ctrlKey || event.metaKey) {
    return !event.altKey && ['a', 'c', 'v', 'x', 'y', 'z', 'backspace', 'delete',
      'arrowleft', 'arrowright', 'home', 'end'].includes(event.key.toLowerCase());
  }
  if (event.altKey) return false;
  return event.key.length === 1 || ['Space', 'Spacebar', 'Backspace', 'Delete', 'Home', 'End',
    'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter'].includes(event.key);
}

/** Some WebViews emit compositionend immediately BEFORE the Return keydown.
 * Consume only that trailing key, never the IME's own accept event. The guard
 * also expires on keyup, another key, blur, or a new composition. */
export class CompositionBoundary {
  private composing = false;
  private ended = -Infinity;
  start() { this.composing = true; this.ended = -Infinity; }
  finish(at: number) { this.composing = false; this.ended = at; }
  release() { this.ended = -Infinity; }
  reset() { this.composing = false; this.release(); }

  key(event: InputKey): 'candidate' | 'committed' | 'ordinary' {
    if (event.isComposing || event.keyCode === 229 || this.composing) return 'candidate';
    const elapsed = event.timeStamp - this.ended;
    this.release();
    return event.key === 'Enter' && elapsed >= 0 && elapsed < 32 ? 'committed' : 'ordinary';
  }
}
