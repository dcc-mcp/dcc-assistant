import { lazy, Suspense, useDeferredValue, useRef, type ReactNode } from 'react';
import { ActivityDots, useVisibleActivity } from './ActivityDots.js';
import { CopyButton } from './CopyButton.js';
import { Gallery } from './Gallery.js';
import type { Picture } from './images.js';
import { useThrottledStreamingValue } from './useThrottledStreamingValue.js';
import { useSmoothStreamedText } from './useSmoothStreamedText.js';

const Markdown = lazy(() => import('./Markdown.js'));

export function StreamStatus({ label, busy = true }: { label: string; busy?: boolean }) {
  const visible = useVisibleActivity(busy && !!label);
  if (!label || (busy && !visible)) return null;
  return <p className="av-run-status" role="status" aria-live="polite">
    {busy && <ActivityDots />}{label}
  </p>;
}

export interface ReplyProps {
  text: string;
  running: boolean;
  waiting: string;
  showActivityDots?: boolean;
  copy: string;
  pictures?: readonly Picture[];
  activity?: ReactNode;
}

/** Host adapters own permissions, the message projection and tool disclosure controls. */
export function ConversationReply({ text, running, waiting, copy, pictures, activity, showActivityDots = true }: ReplyProps) {
  const deferred = useDeferredValue(text);
  // A replacement or the final frame must never lag behind a previous partial.
  const settled = running && deferred && text.startsWith(deferred) ? deferred : text;
  // Smooth only genuine appended deltas. The exact final/replaced text is never delayed.
  const visible = useSmoothStreamedText(settled, running);
  const growth = useRef(visible);
  const appending = running && visible.startsWith(growth.current);
  growth.current = visible;
  // Bound expensive Markdown commits without holding back the settled reply.
  const markdownText = useThrottledStreamingValue(visible, appending, 160);
  return <div className="dc-reply" data-streaming={running}>
    {activity}
    {visible && <div className="av-agent-reply dc-prose" aria-busy={running && showActivityDots}>
      <Suspense fallback={<div className="av-agent-user-text">{visible}</div>}>
        <Markdown content={appending ? markdownText : visible} />
      </Suspense>
    </div>}
    {pictures && <Gallery pictures={pictures} />}
    {running ? <StreamStatus label={waiting} busy={showActivityDots} />
      : text.trim() && <CopyButton value={text} label={copy} />}
  </div>;
}

export function ComposerHint() {
  return <span className="dc-hint"><kbd>Enter</kbd> 发送 <kbd>Shift + Enter</kbd> 换行</span>;
}
