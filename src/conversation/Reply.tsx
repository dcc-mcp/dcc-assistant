import { lazy, type ReactNode } from 'react';
import { ActivityDots, useVisibleActivity } from './ActivityDots.js';
import { CopyButton } from './CopyButton.js';
import { Transcript, type TranscriptProps } from './Transcript.js';
import type { Picture } from './images.js';

const Markdown = lazy(() => import('./Markdown.js'));

export function StreamStatus({ label, busy = true }: { label: string; busy?: boolean }) {
  const visible = useVisibleActivity(busy && !!label);
  if (!label || (busy && !visible)) return null;
  return <p className="av-run-status" role="status" aria-live="polite">
    {busy && <ActivityDots />}{label}
  </p>;
}

export interface ReplyProps extends Pick<TranscriptProps, 'blocks' | 'showDetails' | 'renderDiff'> {
  text: string;
  running: boolean;
  waiting: string;
  showActivityDots?: boolean;
  copy: string;
  pictures?: readonly Picture[];
  activity?: ReactNode;
}

/** Host adapters own permissions, the message projection and tool disclosure controls. */
export function ConversationReply({ text, running, waiting, copy, pictures, activity, blocks,
  showDetails, renderDiff, showActivityDots = true }: ReplyProps) {
  return <div className="dc-reply" data-streaming={running}>
    {activity}
    <Transcript text={text} pictures={pictures} blocks={blocks} showDetails={showDetails}
      renderDiff={renderDiff} streaming={running && showActivityDots} Markdown={Markdown} />
    {running ? <StreamStatus label={waiting} busy={showActivityDots} />
      : text.trim() && <CopyButton value={text} label={copy} />}
  </div>;
}

export function ComposerHint() {
  return <span className="dc-hint"><kbd>Enter</kbd> 发送 <kbd>Shift + Enter</kbd> 换行</span>;
}
