"use client";

import { AgentComposerFooter } from "./composer-controls.js";

import { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import {
  AssistantRuntimeProvider, ComposerPrimitive,
  MessageNotSentError, MessagePrimitive, ThreadPrimitive, useAuiState, useExternalStoreRuntime,
  unstable_useComposerInputHistory, unstable_useTriggerPopoverAriaProps,
  type AppendMessage, type ThreadMessageLike,
} from "@assistant-ui/react";
import { ComposerSkillMenu, ComposerSkillSelections, ComposerTarget, ComposerTargetMenu, ComposerTargetButton, type AgentComposerSkills, type AgentComposerTargets } from "./composer-targets.js";
import { currentDetails, publicDetails, publicReply, type PublicDetail, type ConversationMode } from '../presentation.js';
import { AgentActivityList } from "./activity.js";

import { CompositionBoundary, editsText } from "./input-boundary.js";
import { ConversationReply, ComposerHint } from '../conversation/Reply.js';
import { Gallery } from '../conversation/Gallery.js';
import { publishedPictures, replyImagesFor, type Picture, type PublishedImage } from '../conversation/images.js';

export interface AgentMessage {
  id: string;
  role: string;
  content: string;
  source?: string;
  createdAt?: Date;
  /** Published by the trusted host; not a raw provider event. */
  publicDetails?: readonly PublicDetail[];
  images?: readonly PublishedImage[];
}

export interface AgentPendingTurn {
  /** Set when the host has already persisted this pending turn in history. */
  userMessageId?: string;
  assistantMessageId?: string;
  key: string;
  attempt?: number;
  input: string;
  /** Approved media attached to the prompt, separate from the assistant's output images. */
  inputImages?: readonly PublishedImage[];
  text: string;
  source?: string;
  createdAt?: Date;
  /** Published by the trusted host; not a raw provider event. */
  publicDetails?: readonly PublicDetail[];
  images?: readonly PublishedImage[];
}

interface ThreadLabels {
  history: string;
  input: string;
  placeholder: string;
  send: string;
  stop: string;
  waiting: string;
  copy: string;
  latest: string;
}

const english: ThreadLabels = {
  history: "Conversation history",
  input: "Message",
  placeholder: "Describe a task or continue the conversation…",
  send: "Send",
  stop: "Stop",
  waiting: "Waiting for a reply",
  copy: "Copy reply",
  latest: "Jump to latest",
};

const Presentation = createContext<{
  labels?: ThreadLabels;
  runBusy?: boolean;
  mode?: ConversationMode;
  author?: ReactNode;
  formatTime?: (date: Date) => string;
  renderAssistantExtension?: (messageId: string) => ReactNode;
}>({});

export type ComposerBehavior = Pick<ComponentProps<typeof ComposerPrimitive.Input>, 'minRows' | 'maxRows' | 'enterKeyHint' | 'onKeyDown'>;

export interface AgentThreadProps {
  sessionId?: string;
  runBusy?: boolean;
  composerBehavior?: ComposerBehavior;
  mode?: ConversationMode;
  messages: readonly AgentMessage[];
  pending?: AgentPendingTurn;
  enabled: boolean;
  /** Allow editing a draft while the host temporarily prevents sending. */
  inputEnabled?: boolean;
  composerContent?: ReactNode;
  onPaste?: ComponentProps<typeof ComposerPrimitive.Input>['onPaste'];
  onDrop?: ComponentProps<typeof ComposerPrimitive.Root>['onDrop'];
  sendContent?: ReactNode;
  onSend: (content: string) => Promise<void>;
  onCancel?: () => Promise<void>;
  controls?: ReactNode;
  composerActions?: ReactNode;
  targets?: AgentComposerTargets;
  skills?: AgentComposerSkills;
  emptyState?: ReactNode;
  assistantIdentity?: ReactNode;
  renderAssistantExtension?: (messageId: string) => ReactNode;
  formatTime?: (date: Date) => string;
  status?: ReactNode;
  inputId?: string;
  sendId?: string;
  labels?: Partial<ThreadLabels>;
}

function MessageTime() {
  const created = useAuiState((state) => state.message.createdAt);
  const { formatTime } = useContext(Presentation);
  if (!formatTime || !created || Number.isNaN(created.getTime())) return null;
  return <time dateTime={created.toISOString()}>{formatTime(created)}</time>;
}

function useMessagePictures() {
  return useAuiState(state => state.message.metadata.custom.pictures as Picture[] | undefined);
}

function UserMessage() {
  const pictures = useMessagePictures();
  const showSource = useContext(Presentation).mode === "coding";
  const source = useAuiState((state) => state.message.metadata.custom.source);
  return <MessagePrimitive.Root className="av-agent-user">
    <div className="av-agent-source">{showSource && typeof source === "string" && <span>{source}</span>}<MessageTime /></div>
    {pictures && <Gallery pictures={pictures} />}
    <div className="av-agent-user-text"><MessagePrimitive.Parts /></div>
  </MessagePrimitive.Root>;
}

function AssistantMessage() {
  const { mode, author, formatTime, renderAssistantExtension, labels = english, runBusy = true } = useContext(Presentation);
  const messageId = useAuiState((state) => state.message.id);
  const ordinal = useAuiState(state => state.message.metadata.custom.ordinal);
  const running = useAuiState((state) => state.message.status?.type === "running");
  const text = useAuiState(state => state.message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n'));
  const pictures = useMessagePictures();
  const details = useAuiState(state => state.message.metadata.custom.publicDetails);
  const visible = useMemo(() => publicDetails(mode === 'coding' ? details : undefined), [mode, details]);
  if (!running && !text.trim() && !pictures?.length && (mode !== 'coding' || (!visible.activities.length && !visible.summaries.length))) return null;
  return <MessagePrimitive.Root className="av-agent-assistant" data-message-id={messageId} role="group" aria-label={typeof ordinal === 'number' ? `助手回复 · ${ordinal}` : '助手回复'}>
    {author && <div className="av-agent-source">{author}<MessageTime /></div>}
    <ConversationReply text={text} running={running} waiting={labels.waiting} copy={labels.copy} pictures={pictures}
      showActivityDots={runBusy}
      activity={mode === 'coding' && <>
        {visible.summaries.map((summary, i) => <p key={i} className="av-public-summary">{summary}</p>)}
        <AgentActivityList activities={visible.activities} formatTime={formatTime} />
        {running && runBusy && !visible.activities.length && !visible.summaries.length && <p className="av-public-unavailable">未提供公开活动</p>}
      </>} />
    {!running && renderAssistantExtension?.(messageId)}
  </MessagePrimitive.Root>;
}

// Only projected fields enter the third-party thread store, even when details are hidden.
function approvedDetails(value: unknown, sessionId?: string) {
  const { summaries, activities } = publicDetails(value, sessionId);
  return [...summaries.map(text => ({kind: 'summary', text})), ...activities];
}

const identity = (message: ThreadMessageLike) => message;
// A phase change must not remount messages, open galleries or expanded disclosures.
const components = { UserMessage, AssistantMessage };

function ThreadInput({behavior, ...props}: Omit<ComponentProps<typeof ComposerPrimitive.Input>, 'submitMode' | 'submitOnEnter'> & {behavior?: ComposerBehavior}) {
  const history = unstable_useComposerInputHistory();
  const active = unstable_useTriggerPopoverAriaProps()["aria-activedescendant"];
  useLayoutEffect(() => {
    if (!active) return;
    const option = document.getElementById(active);
    const menu = option?.closest<HTMLElement>('[role="listbox"]');
    if (!option || !menu) return;
    // Scroll just the listbox. The conversation may be scrolled back for reading.
    const row = option.getBoundingClientRect(), bounds = menu.getBoundingClientRect();
    if (row.top < bounds.top) menu.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) menu.scrollTop += row.bottom - bounds.bottom;
  }, [active]);
  const [ime] = useState(() => new CompositionBoundary());
  // A status update or a streamed segment must not steal the text cursor from
  // a menu, the Code picker, or the editor's viewport.
  const focus = behavior ? {
    autoFocus: false, cancelOnEscape: false, submitMode: 'none' as const,
    unstable_focusOnRunStart: false, unstable_focusOnScrollToBottom: false,
    unstable_focusOnThreadSwitched: false,
  } : {};
  return <ComposerPrimitive.Input {...props} {...(behavior ?? history)} {...focus}
    minRows={behavior?.minRows ?? 2} maxRows={behavior?.maxRows ?? 7}
    onCompositionStart={() => ime.start()}
    onCompositionEnd={event => ime.finish(event.nativeEvent.timeStamp)}
    onBlur={() => ime.reset()}
    onKeyUp={event => {
      ime.release();
      if (behavior && editsText(event.nativeEvent)) event.stopPropagation();
    }}
    onKeyDown={event => {
      const input = ime.key(event.nativeEvent);
      if (input !== 'ordinary') {
        if (input === 'committed') event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (behavior) {
        // Do not prevent normal insertion, shortcuts or IME candidate selection.
        if (editsText(event.nativeEvent)) event.stopPropagation();
        behavior.onKeyDown?.(event);
      } else if (!event.currentTarget.hasAttribute('aria-controls')) {
        history.onKeyDown(event);
      }
    }} />;
}

function ThreadSend({ id, label, enabled, content }: { id?: string; label: string; enabled: boolean; content?: ReactNode }) {
  const choosingTarget = !!unstable_useTriggerPopoverAriaProps()["aria-controls"];
  return <ComposerPrimitive.Send id={id} className="av-agent-send" aria-label={label} title={label}
    disabled={!enabled || choosingTarget}>
    <span aria-hidden="true">{content ?? '↑'}</span>
  </ComposerPrimitive.Send>;
}

// assistant-ui keys message subtrees by ID. Rotate only local IDs, without
// publishing session or run identifiers into the message store or markup.
function usePendingId(sessionId: string | undefined, pending: AgentPendingTurn | undefined) {
  const prefix = useId();
  const key = pending?.key;
  const attempt = pending?.attempt;
  const [previous, setPrevious] = useState({sessionId, key, attempt, generation: 0});
  let generation = previous.generation;
  if (previous.sessionId !== sessionId || previous.key !== key || !Object.is(previous.attempt, attempt)) {
    generation++;
    setPrevious({sessionId, key, attempt, generation});
  }
  return prefix + '-' + generation;
}

export function useThreadMessages({messages, pending, sessionId, runBusy = true}:
  Pick<AgentThreadProps, 'messages' | 'pending' | 'sessionId' | 'runBusy'>) {
  const pendingId = usePendingId(sessionId, pending);
  const {userMessageId, assistantMessageId, inputImages} = pending ?? {};
  // A text delta only invalidates the current turn. Keep the projected
  // history stable so large threads do not reparse every prior message.
  const history = useMemo(() => {
    // Explicit host IDs, never content equality, identify persisted portions of a pending turn.
    const seen = new Set<string>();
    let nextReply = 1;
    const persisted = assistantMessageId
      ? messages.find((message) => message.role === "assistant" && message.id === assistantMessageId)
      : undefined;
    const items = messages.flatMap((message): ThreadMessageLike[] => {
      if (message.role !== "user" && message.role !== "assistant") return [];
      if (seen.has(message.id) || (assistantMessageId === message.id && message.role === 'assistant')) return [];
      seen.add(message.id);
      return [{ id: message.id, role: message.role, content: message.role === 'assistant' ? publicReply(message.content) : message.content,
        createdAt: message.createdAt,
        metadata: { custom: { source: message.source, pictures: publishedPictures(message.role === 'user' && userMessageId === message.id && inputImages !== undefined
          ? inputImages : message.images), ordinal: message.role === 'assistant' ? nextReply++ : undefined, publicDetails: message.role === 'assistant' ? approvedDetails(message.publicDetails, sessionId) : undefined } } }];
    });
    return {items, seen, nextReply, persisted};
  }, [messages, sessionId, userMessageId, assistantMessageId, inputImages]);
  return useMemo<ThreadMessageLike[]>(() => {
    const {seen, nextReply, persisted} = history;
    const items = pending ? history.items.slice() : history.items;
    if (pending) {
      // assistant-ui exposes message IDs in the DOM. Keep private run keys out of them.
      const localId = (role: 'user' | 'assistant') => {
        let id = pendingId + '-' + role;
        while (seen.has(id) || id === pending.userMessageId || id === pending.assistantMessageId) id += '-';
        return id;
      };
      if (!pending.userMessageId || !seen.has(pending.userMessageId)) items.push(
        { id: pending.userMessageId ?? localId('user'), role: "user", content: pending.input,
          createdAt: pending.createdAt,
          metadata: { custom: { source: pending.source, pictures: publishedPictures(pending.inputImages) } } });
      const details = currentDetails(pending, sessionId,
        pending.publicDetails === undefined ? persisted?.publicDetails : undefined);
      // Retain published results while the host holds the last snapshot for approval or settlement.
      const display = runBusy ? details : details.filter(d => d.kind === 'summary' || d.status !== 'running');
      items.push({ id: pending.assistantMessageId ?? localId('assistant'), role: "assistant", content: publicReply(pending.text),
          createdAt: pending.createdAt, status: { type: "running" },
          metadata: { custom: { ordinal: nextReply, pictures: publishedPictures(replyImagesFor(pending, messages)), publicDetails: approvedDetails(display) } } },
      );
    }
    return items;
  }, [history, messages, pending, sessionId, pendingId, runBusy]);
}

// CEF 90 has ResizeObserver but no container queries. A shallow pane can overlap
// the draft with the menu, while keeping the footer and both scroll limits reachable.
export function composerLayout(width: number, height: number, formHeight: number, spaceAboveBottom: number) {
  const size = width < 300 ? 'mini' : width < 350 ? 'small' : width < 460 ? 'medium' : 'large';
  const room = Math.max(0, Math.floor(spaceAboveBottom) - 6);
  const bottom = Math.min(Math.ceil(formHeight) + 6, Math.max(56, room - 128));
  // Keyboard hints are supplementary. Keep the actions and send/stop target
  // stable before revealing text, even on very wide, shallow dock layouts.
  const hint = width < 560 || height < 240 ? 'none' : width < 680 ? 'send' : 'full';
  return {size, hint, height: Math.floor(height), bottom, menuHeight: Math.max(0, room - bottom)};
}

function useComposerLayout(active: boolean) {
  const thread = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    const pane = thread.current, composer = form.current;
    if (!active || !pane || !composer) return;
    const measure = () => {
      const bounds = pane.getBoundingClientRect(), box = composer.getBoundingClientRect();
      if (!box.width || !bounds.height) return;
      const layout = composerLayout(box.width, bounds.height, box.height, box.bottom - bounds.top);
      composer.dataset.composerSize = layout.size;
      composer.dataset.composerHint = layout.hint;
      composer.style.setProperty('--av-thread-height', layout.height + 'px');
      composer.style.setProperty('--av-menu-bottom', layout.bottom + 'px');
      composer.style.setProperty('--av-menu-height', layout.menuHeight + 'px');
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    observer.observe(composer);
    return () => {
      observer.disconnect();
      delete composer.dataset.composerSize;
      delete composer.dataset.composerHint;
      for (const key of ['--av-thread-height', '--av-menu-bottom', '--av-menu-height']) composer.style.removeProperty(key);
    };
  }, [active]);
  return {thread, form};
}

export function AgentThread({
  mode = "simple", messages, pending, enabled, inputEnabled = enabled, onSend, onCancel, controls, targets, skills, emptyState,
  assistantIdentity, formatTime, renderAssistantExtension, status, inputId, sendId, labels, composerBehavior, sessionId, runBusy = true,
  composerContent, composerActions, onPaste, onDrop, sendContent,
}: AgentThreadProps) {
  const text = { ...english, ...labels };
  const {thread, form} = useComposerLayout(!!(composerContent || skills || targets));
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const content = useThreadMessages({messages, pending, sessionId, runBusy});
  const runtime = useExternalStoreRuntime({
    messages: content,
    convertMessage: identity,
    isRunning: !!pending,
    onNew: async (message: AppendMessage) => {
      const input = message.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");
      if (!input.trim()) return;
      if (!enabled || pending) throw new MessageNotSentError();
      try {
        await onSend(input);
      } catch {
        // The host owns the error notice. Tell assistant-ui to retain the draft.
        throw new MessageNotSentError();
      }
    },
    onCancel,
  });

  return <Presentation.Provider value={{ mode, author: assistantIdentity, formatTime, renderAssistantExtension, labels: text, runBusy }}>
    <AssistantRuntimeProvider runtime={runtime}>
    <ThreadPrimitive.Root className="av-agent-thread" ref={thread}>
      <ThreadPrimitive.Viewport className="av-agent-viewport" aria-label={text.history} autoScroll>
        <div className="av-agent-messages">
          {!content.length && emptyState && <div className="av-agent-empty">{emptyState}</div>}
          <ThreadPrimitive.Messages components={components} />
          {status}
        </div>
      </ThreadPrimitive.Viewport>
      <div className="av-agent-composer-wrap">
        <ThreadPrimitive.ScrollToBottom asChild>
          <button className="av-agent-secondary av-agent-latest" type="button">{text.latest}</button>
        </ThreadPrimitive.ScrollToBottom>
        <ComposerPrimitive.TriggerPopoverRoot>
          <ComposerPrimitive.Root className="av-agent-composer" ref={form}
            onSubmit={event => { if (!enabled || pending) event.preventDefault(); }}
            onDragOver={event => {
              if (!event.dataTransfer.types.includes('Files')) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = onDrop ? 'copy' : 'none';
            }}
            onDrop={event => {
              if (!event.dataTransfer.files.length) return;
              event.preventDefault();
              onDrop?.(event);
            }}>
            {(targets || skills || composerContent) && <div className="av-agent-context">
              {targets && <ComposerTarget {...targets} />}
              {skills && <ComposerSkillSelections {...skills} />}
              {composerContent}
            </div>}
            <ThreadInput behavior={composerBehavior} ref={inputRef} id={inputId} aria-label={text.input} placeholder={text.placeholder}
              disabled={!inputEnabled && !pending && !sessionId} readOnly={!inputEnabled && !pending && !!sessionId} autoComplete="off" addAttachmentOnPaste={false} onPaste={onPaste} />
            {targets && inputEnabled && <ComposerTargetMenu {...targets} />}
            {skills && !skills.disabled && <ComposerSkillMenu {...skills} />}
            <AgentComposerFooter controls={<>
                {targets && targets.showButton !== false && <ComposerTargetButton inputRef={inputRef} label={targets.label} disabled={!enabled} />}
                {controls ?? <ComposerHint />}
            </>}>
              {composerActions}
              {pending
                ? <ComposerPrimitive.Cancel className="av-agent-send" aria-label={text.stop} title={text.stop} disabled={!onCancel}>
                  <span aria-hidden="true">■</span>
                </ComposerPrimitive.Cancel>
                : <ThreadSend id={sendId} label={text.send} enabled={enabled} content={sendContent} />}
            </AgentComposerFooter>
          </ComposerPrimitive.Root>
        </ComposerPrimitive.TriggerPopoverRoot>
      </div>
    </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  </Presentation.Provider>;
}
