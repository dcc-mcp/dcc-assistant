import {useEffect, useRef, useState} from 'react';
import {createSmoothRevealState, stepSmoothReveal} from './streamReveal.js';

function isReducedMotionPreferred(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isNonAnimatedEnvironment(): boolean {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return true;
  if (typeof document !== 'undefined' && document.hidden) return true;
  return isReducedMotionPreferred();
}

/** Reveal appended text at ~25 commits/s; return the exact text outside streaming. */
export function useSmoothStreamedText(text: string, streaming: boolean): string {
  const [revealedCount, setRevealedCount] = useState<number>(() => text.length);
  const stateRef = useRef(createSmoothRevealState(text.length));
  const emittedRef = useRef(text.length);
  const targetTextRef = useRef(text);
  const frameRef = useRef<number | null>(null);
  targetTextRef.current = text;

  useEffect(() => {
    if (!streaming || isNonAnimatedEnvironment()) {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      stateRef.current = createSmoothRevealState(text.length);
      emittedRef.current = text.length;
      setRevealedCount(text.length);
      return undefined;
    }
    // A shorter or replaced turn must snap to the real text, never replay a stale prefix.
    if (text.length < emittedRef.current || !text.startsWith(targetTextRef.current.slice(0, emittedRef.current))) {
      stateRef.current = createSmoothRevealState(text.length);
      emittedRef.current = text.length;
      setRevealedCount(text.length);
      return undefined;
    }
    if (text.length <= emittedRef.current) return undefined;

    const tick = (nowMs: number) => {
      frameRef.current = null;
      const latestText = targetTextRef.current;
      const step = stepSmoothReveal(stateRef.current, nowMs, latestText, emittedRef.current);
      if (step.emitCount !== null && step.emitCount !== emittedRef.current) {
        emittedRef.current = step.emitCount;
        setRevealedCount(step.emitCount);
      }
      if (!step.done && emittedRef.current < latestText.length) {
        frameRef.current = window.requestAnimationFrame(tick);
      }
    };
    if (frameRef.current === null) frameRef.current = window.requestAnimationFrame(tick);
    return undefined;
  }, [text, streaming]);

  useEffect(() => () => {
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  }, []);

  if (!streaming || revealedCount >= text.length || !text.startsWith(text.slice(0, revealedCount))) {
    return text;
  }
  return text.slice(0, revealedCount);
}
