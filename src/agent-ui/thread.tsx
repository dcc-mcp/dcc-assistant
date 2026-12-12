"use client";

import { createContext, lazy, Suspense, useContext, useLayoutEffect, useMemo, useRef, type ComponentProps, type ReactNode } from "react";
import {
  ActionBarPrimitive, AssistantRuntimeProvider, ComposerPrimitive,
  MessageNotSentError, MessagePrimitive, ThreadPrimitive, useAuiState, useExternalStoreRuntime,
  unstable_useComposerInputHistory, unstable_useTriggerPopoverAriaProps,
  type AppendMessage, type ThreadMessageLike,
} from "@assistant-ui/react";
import { composingKey, ComposerSkillMenu, ComposerSkillSelections, ComposerTarget, ComposerTargetMenu, ComposerTargetButton, type AgentComposerSkills, type AgentComposerTargets } from "./composer-targets.js";
import { publicDetails, publicReply, type PublicDetail, type ConversationMode } from '../presentation.js';
import { AgentActivityList } from "./activity.js";

const Markdown = lazy(() => import("../Markdown.js"));

export interface AgentMessage {
  id: string;
  role: string;
  content: string;
  source?: string;
  createdAt?: Date;
  /** Published by the trusted host; not a raw provider event. */
  publicDetails?: readonly PublicDetail[];
}

export interface AgentPendingTurn {
  /** Set when the host has already persisted this pending turn in history. */
  userMessageId?: string;
  assistantMessageId?: string;
  key: string;
  input: string;
  text: string;
  source?: string;
  createdAt?: Date;
  /** Published by the trusted host; not a raw provider event. */
  publicDetails?: readonly PublicDetail[];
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
  mode?: ConversationMode;
  author?: ReactNode;
  formatTime?: (date: Date) => string;
  renderAssistantExtension?: (messageId: string) => ReactNode;
}>({});

export interface AgentThreadProps {
  mode?: ConversationMode;
  messages: readonly AgentMessage[];
  pending?: AgentPendingTurn;
  enabled: boolean;
  /** Allow editing a draft while the host temporarily prevents sending. */
  inputEnabled?: boolean;
  composerContent?: ReactNode;
  onPaste?: ComponentProps<typeof ComposerPrimitive.Input>['onPaste'];
  onDrop?: ComponentProps<typeof ComposerPrimitive.Root>['onDrop'];
  onSend: (content: string) => Promise<void>;
  onCancel?: () => Promise<void>;
  controls?: ReactNode;
  targets?: AgentComposerTargets;
  skills?: AgentComposerSkills;
  emptyState?: ReactNode;
  assistantIdentity?: ReactNode;
  renderAssistantExtension?: (messageId: string) => ReactNode;
  formatTime?: (date: Date) => string;
  status?: ReactNode;
  inputId?: string;
  sendId?: string;
  sendContent?: ReactNode;
  labels?: Partial<ThreadLabels>;
}

function MessageTime() {
  const created = useAuiState((state) => state.message.createdAt);
  const { formatTime } = useContext(Presentation);
  if (!formatTime || !created || Number.isNaN(created.getTime())) return null;
  return <time dateTime={created.toISOString()}>{formatTime(created)}</time>;
}

function UserMessage() {
  const showSource = useContext(Presentation).mode === "coding";
  const source = useAuiState((state) => state.message.metadata.custom.source);
  return <MessagePrimitive.Root className="av-agent-user">
    <div className="av-agent-source">{showSource && typeof source === "string" && <span>{source}</span>}<MessageTime /></div>
    <div className="av-agent-user-text"><MessagePrimitive.Parts /></div>
  </MessagePrimitive.Root>;
}

function ReplyText({ text }: { text: string }) {
  if (!text) return null;
  return <div className="av-agent-reply">
    <Suspense fallback={<div className="av-agent-user-text">{text}</div>}>
      <Markdown content={text} />
    </Suspense>
  </div>;
}

function AssistantMessage({ waiting, copy }: Pick<ThreadLabels, "waiting" | "copy">) {
  const { mode, author, formatTime, renderAssistantExtension } = useContext(Presentation);
  const messageId = useAuiState((state) => state.message.id);
  const ordinal = useAuiState(state => state.message.metadata.custom.ordinal);
  const running = useAuiState((state) => state.message.status?.type === "running");
  const hasAnswer = useAuiState(state => state.message.content.some(part => part.type === 'text' && !!part.text.trim()));
  const details = useAuiState(state => state.message.metadata.custom.publicDetails);
  const visible = useMemo(() => publicDetails(mode === 'coding' ? details : undefined), [mode, details]);
  if (!running && !hasAnswer && (mode !== 'coding' || (!visible.activities.length && !visible.summaries.length))) return null;
  return <MessagePrimitive.Root className="av-agent-assistant" data-message-id={messageId} role="group" aria-label={typeof ordinal === 'number' ? `助手回复 · ${ordinal}` : '助手回复'}>
    {author && <div className="av-agent-source">{author}<MessageTime /></div>}
    <MessagePrimitive.Parts components={{ Text: ReplyText }} />
    {running && <p className="av-run-status" role="status" aria-live="polite"><span className="av-run-pulse" aria-hidden="true"/>{waiting}</p>}
    {mode === 'coding' && <>
      {visible.summaries.map((summary, i) => <p key={i} className="av-public-summary">{summary}</p>)}
      <AgentActivityList activities={visible.activities} formatTime={formatTime} />
      {running && !visible.activities.length && !visible.summaries.length && <p className="av-public-unavailable">未提供公开活动</p>}
    </>}
    {hasAnswer && <ActionBarPrimitive.Root hideWhenRunning>
      <ActionBarPrimitive.Copy asChild>
        <button type="button" className="av-agent-secondary">{copy}</button>
      </ActionBarPrimitive.Copy>
    </ActionBarPrimitive.Root>}
    {!running && renderAssistantExtension?.(messageId)}
  </MessagePrimitive.Root>;
}

// Only projected fields enter the third-party thread store, even when details are hidden.
function approvedDetails(value: unknown) {
  const { summaries, activities } = publicDetails(value);
  return [...summaries.map(text => ({kind: 'summary', text})), ...activities];
}

const identity = (message: ThreadMessageLike) => message;

function ThreadInput(props: ComponentProps<typeof ComposerPrimitive.Input>) {
  const history = unstable_useComposerInputHistory();
  const active = unstable_useTriggerPopoverAriaProps()["aria-activedescendant"];
  useLayoutEffect(() => {
    if (!active) return;
    const item = document.getElementById(active);
    const menu = item?.closest<HTMLElement>('[role="listbox"]');
    if (!item || !menu) return;
    // Scroll the suggestions only, never the surrounding dock or transcript.
    const row = item.getBoundingClientRect(), bounds = menu.getBoundingClientRect();
    if (row.top < bounds.top) menu.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) menu.scrollTop += row.bottom - bounds.bottom;
  }, [active]);
  return <ComposerPrimitive.Input {...props} minRows={2} maxRows={7} onKeyDown={event => {
    if (!composingKey(event.nativeEvent)) history.onKeyDown(event);
  }} />;
}

function ThreadSend({ id, label, enabled, content }: { id?: string; label: string; enabled: boolean; content?: ReactNode }) {
  const choosingTarget = !!unstable_useTriggerPopoverAriaProps()["aria-controls"];
  return <ComposerPrimitive.Send id={id} className="av-agent-send" aria-label={label} title={label}
    disabled={!enabled || choosingTarget}>
    <span aria-hidden="true">{content ?? '↑'}</span>
  </ComposerPrimitive.Send>;
}

// Use the pane, not screen pixels. CEF 90 has ResizeObserver but no container queries.
export function composerLayout(width: number, height: number, formHeight: number, spaceAboveBottom: number) {
  const size = width < 300 ? 'mini' : width < 350 ? 'small' : width < 460 ? 'medium' : 'large';
  // Prefer the space above the entire composer. In a short dock overlap the draft,
  // keeping the footer and both ends of the scrollable popup inside the pane.
  const room = Math.max(0, Math.floor(spaceAboveBottom) - 6);
  const bottom = Math.min(Math.ceil(formHeight) + 6, Math.max(46, room - 128));
  return {size, height: Math.floor(height), bottom, menuHeight: Math.max(0, room - bottom)};
}

function useComposerLayout() {
  const thread = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    const pane = thread.current, composer = form.current;
    if (!pane || !composer) return;
    const measure = () => {
      const bounds = pane.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const box = composer.getBoundingClientRect();
      const layout = composerLayout(bounds.width, bounds.height, box.height, box.bottom - bounds.top);
      pane.dataset.threadSize = layout.size;
      pane.style.setProperty('--av-thread-height', layout.height + 'px');
      composer.style.setProperty('--av-menu-bottom', layout.bottom + 'px');
      composer.style.setProperty('--av-menu-height', layout.menuHeight + 'px');
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    observer.observe(composer);
    return () => observer.disconnect();
  }, []);
  return {thread, form};
}

export function AgentThread({
  mode = "simple", messages, pending, enabled, inputEnabled = enabled, onSend, onCancel, controls, targets, skills, emptyState,
  assistantIdentity, formatTime, renderAssistantExtension, status, inputId, sendId, labels,
  composerContent, onPaste, onDrop, sendContent,
}: AgentThreadProps) {
  const text = { ...english, ...labels };
  const {thread, form} = useComposerLayout();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const components = useMemo(() => ({
    UserMessage,
    AssistantMessage: () => <AssistantMessage waiting={text.waiting} copy={text.copy} />,
  }), [text.waiting, text.copy]);
  const content = useMemo<ThreadMessageLike[]>(() => {
    // Explicit host IDs, never content equality, identify persisted portions of a pending turn.
    const seen = new Set<string>();
    let nextReply = 1;
    // A pending turn whose host omitted optional details inherits the published details of
    // the matching persisted message; an explicit empty array still clears them.
    const persistedDetails = pending?.assistantMessageId
      ? messages.find((message) => message.role === "assistant" && message.id === pending.assistantMessageId)?.publicDetails
      : undefined;
    const items = messages.flatMap((message): ThreadMessageLike[] => {
      if (message.role !== "user" && message.role !== "assistant") return [];
      if (seen.has(message.id) || (pending?.assistantMessageId === message.id && message.role === 'assistant')) return [];
      seen.add(message.id);
      return [{ id: message.id, role: message.role, content: message.role === 'assistant' ? publicReply(message.content) : message.content,
        createdAt: message.createdAt,
        metadata: { custom: { source: message.source, ordinal: message.role === 'assistant' ? nextReply++ : undefined, publicDetails: message.role === 'assistant' ? approvedDetails(message.publicDetails) : undefined } } }];
    });
    if (pending) {
      if (!pending.userMessageId || !seen.has(pending.userMessageId)) items.push(
        { id: pending.userMessageId ?? pending.key + "-user", role: "user", content: pending.input,
          createdAt: pending.createdAt,
          metadata: { custom: { source: pending.source } } });
      const details = pending.publicDetails === undefined ? persistedDetails : pending.publicDetails;
      items.push({ id: pending.assistantMessageId ?? pending.key + "-assistant", role: "assistant", content: publicReply(pending.text),
          createdAt: pending.createdAt, status: { type: "running" },
          metadata: { custom: { ordinal: nextReply, publicDetails: approvedDetails(details) } } },
      );
    }
    return items;
  }, [messages, pending]);

  const runtime = useExternalStoreRuntime({
    messages: content,
    convertMessage: identity,
    isRunning: !!pending,
    onNew: async (message: AppendMessage) => {
      const input = message.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n").trim();
      if (!input) return;
      if (!enabled || pending) throw new MessageNotSentError();
      try {
        await onSend(input);
      } catch {
        // assistant-ui restores the detached draft only for a rejected submission.
        throw new MessageNotSentError();
      }
    },
    onCancel,
  });

  return <Presentation.Provider value={{ mode, author: assistantIdentity, formatTime, renderAssistantExtension }}>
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
            <div className="av-agent-context">
              {targets && <ComposerTarget {...targets} />}
              {skills && <ComposerSkillSelections {...skills} />}
              {composerContent}
            </div>
            <ThreadInput ref={inputRef} id={inputId} aria-label={text.input} placeholder={text.placeholder}
              disabled={!inputEnabled && !pending} autoComplete="off" addAttachmentOnPaste={false}
              onPaste={onPaste} />
            {targets && inputEnabled && <ComposerTargetMenu {...targets} />}
            {skills && !skills.disabled && <ComposerSkillMenu {...skills} />}
            <div className="av-agent-composer-footer">
              <div className="av-agent-controls">
                {targets && targets.showButton !== false && <ComposerTargetButton inputRef={inputRef} label={targets.label} disabled={!enabled} />}
                {controls}
              </div>
              {pending
                ? <ComposerPrimitive.Cancel className="av-agent-send" aria-label={text.stop} title={text.stop} disabled={!onCancel}>
                  <span aria-hidden="true">■</span>
                </ComposerPrimitive.Cancel>
                : <ThreadSend id={sendId} label={text.send} enabled={enabled} content={sendContent} />}
            </div>
          </ComposerPrimitive.Root>
        </ComposerPrimitive.TriggerPopoverRoot>
      </div>
    </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  </Presentation.Provider>;
}
