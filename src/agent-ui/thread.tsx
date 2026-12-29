"use client";

import { FocusChat } from '../conversation/FocusChat.js';
import { FocusComposer, FocusToolbar } from '../conversation/FocusComposer.js';
import { FocusArtPortrait } from '../conversation/FocusArtPortrait.js';

import { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { observeQtScale } from '../qt-display.js';
import { maxDraftChars } from '../session-drafts.js';
import { optionScroll, readingLayout } from '../conversation/reading-layout.js';
import { ArrowDown, ArrowUp, Square } from 'lucide-react';
import {
  AssistantRuntimeProvider, ComposerPrimitive,
  MessageNotSentError, MessagePrimitive, ThreadPrimitive, useAuiState, useExternalStoreRuntime,
  unstable_useComposerInputHistory, unstable_useTriggerPopoverAriaProps,
  type AppendMessage, type ThreadMessageLike,
} from "@assistant-ui/react";
import { ComposerSkillMenu, ComposerSkillSelections, ComposerTarget, ComposerTargetMenu, ComposerTargetButton, type AgentComposerSkills, type AgentComposerTargets } from "@auroraview/agent-ui/composer-targets";
import { currentDetails, publicDetails, publicReply, projectTranscript, transcriptText,
  type PublicDetail, type ConversationMode, type TranscriptBlock, type RunIdentity } from '../presentation.js';
import { AgentActivityList, CompositionBoundary, editsText, composerLayout, type ComposerBehavior } from "@auroraview/agent-ui";
import { ConversationReply, ComposerHint } from '../conversation/Reply.js';
import { displayedBlocks, type ActivityDisplay } from '../conversation/preferences.js';
import { AssistantReplyFrame, UserBubble } from '../conversation/DialogFrame.js';
import { Gallery } from '../conversation/Gallery.js';
import { publishedPictures, replyImagesFor, type Picture, type PublishedImage } from '../conversation/images.js';

export interface AgentMessage {
  /** Adapter-only scope. Never forward this to the message store. */
  historyRun?: RunIdentity;
  blocks?: readonly TranscriptBlock[];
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
  blocks?: readonly TranscriptBlock[];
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
  briefPlaceholder?: string;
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
  activityDisplay?: ActivityDisplay;
  labels?: ThreadLabels;
  runBusy?: boolean;
  mode?: ConversationMode;
  author?: ReactNode;
  formatTime?: (date: Date) => string;
  renderAssistantExtension?: (messageId: string) => ReactNode;
}>({});

export { composerLayout, type ComposerBehavior };

export interface AgentThreadProps {
  activityDisplay?: ActivityDisplay;
  sessionId?: string;
  runBusy?: boolean;
  composerBehavior?: ComposerBehavior;
  mode?: ConversationMode;
  messages: readonly AgentMessage[];
  pending?: AgentPendingTurn;
  enabled: boolean;
  /** Allow editing a draft while the host temporarily prevents sending. */
  inputEnabled?: boolean;
  /** Optional host-owned context, attachment handling and send glyph. */
  composerContent?: ReactNode;
  onPaste?: ComponentProps<typeof ComposerPrimitive.Input>['onPaste'];
  onDrop?: ComponentProps<typeof ComposerPrimitive.Root>['onDrop'];
  sendContent?: ReactNode;
  onSend: (content: string) => Promise<void>;
  /** An accepted supplement may clear only the unchanged draft. */
  onRunInput?: (text: string) => Promise<boolean>;
  onCancel?: () => Promise<void>;
  controls?: ReactNode;
  composerActions?: ReactNode;
  targets?: AgentComposerTargets;
  skills?: AgentComposerSkills;
  emptyState?: ReactNode;
  homeActions?: ReactNode;
  projectBar?: ReactNode;
  modelPicker?: ReactNode;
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
  return <MessagePrimitive.Root className="dc-user-message">
    <UserBubble>
      <div className="av-agent-source">{showSource && typeof source === "string" && <span>{source}</span>}<MessageTime /></div>
      {pictures && <Gallery pictures={pictures} />}
      <div className="av-agent-user-text"><MessagePrimitive.Parts /></div>
    </UserBubble>
  </MessagePrimitive.Root>;
}

function AssistantMessage() {
  const { mode, activityDisplay, author, formatTime, renderAssistantExtension, labels = english, runBusy = true } = useContext(Presentation);
  const messageId = useAuiState((state) => state.message.id);
  const ordinal = useAuiState(state => state.message.metadata.custom.ordinal);
  const running = useAuiState((state) => state.message.status?.type === "running");
  const text = useAuiState(state => state.message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n'));
  const pictures = useMessagePictures();
  const details = useAuiState(state => state.message.metadata.custom.publicDetails);
  const records = useAuiState(state => state.message.metadata.custom.blocks as TranscriptBlock[] | undefined);
  const blocks = useMemo(() => displayedBlocks(records, activityDisplay), [records, activityDisplay]);
  const disclose = mode === 'coding' && activityDisplay !== 'hidden' && activityDisplay !== 'minimal';
  const visible = useMemo(() => publicDetails(disclose ? details : undefined), [disclose, details]);
  const summaries = activityDisplay === 'steps_only' ? [] : visible.summaries;
  if (!running && !text.trim() && !pictures?.length && !blocks?.length &&
      (!disclose || (!visible.activities.length && !summaries.length))) return null;
  return <MessagePrimitive.Root className="av-agent-assistant" data-message-id={messageId} role="group" aria-label={typeof ordinal === 'number' ? `助手回复 · ${ordinal}` : '助手回复'}>
    <AssistantReplyFrame identity={author ? <div className="av-agent-source">{author}<MessageTime /></div> : undefined}>
      <ConversationReply text={text} running={running} waiting={labels.waiting} copy={labels.copy} pictures={pictures}
        showActivityDots={runBusy} blocks={blocks} showDetails={disclose}
        renderDiff={detail => <AgentActivityList activities={[detail]} formatTime={formatTime} />}
        activity={!blocks && disclose && <>
          {summaries.map((summary, i) => <p key={i} className="av-public-summary">{summary}</p>)}
          <AgentActivityList activities={visible.activities} formatTime={formatTime} />
        </>} />
      {!running && renderAssistantExtension?.(messageId)}
    </AssistantReplyFrame>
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
    menu.scrollTop = optionScroll(menu.scrollTop, menu.clientHeight,
      row.top - bounds.top - menu.clientTop, row.height);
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
    minRows={behavior?.minRows ?? 1} maxRows={behavior?.maxRows ?? 7}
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
    {content ?? <ArrowUp size={18} strokeWidth={2.4} aria-hidden />}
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
  // A text-only update must preserve every projected history entry, including
  // ordered blocks, gallery state and disclosures. Only explicit IDs identify owners.
  const history = useMemo(() => {
    const seen = new Set<string>();
    let nextReply = 1;
    const persisted = assistantMessageId
      ? messages.find(message => message.role === 'assistant' && message.id === assistantMessageId)
      : undefined;
    const items = messages.flatMap((message): ThreadMessageLike[] => {
      if (message.role !== 'user' && message.role !== 'assistant') return [];
      if (seen.has(message.id) || (assistantMessageId === message.id && message.role === 'assistant')) return [];
      seen.add(message.id);
      const assistant = message.role === 'assistant';
      const blocks = assistant ? projectTranscript(message.blocks, sessionId, message.historyRun, false) : undefined;
      const content = !assistant ? message.content : blocks ? transcriptText(blocks) : publicReply(message.content);
      const pictures = blocks ? [] : publishedPictures(!assistant && userMessageId === message.id && inputImages !== undefined
        ? inputImages : message.images);
      const details = assistant && !blocks ? approvedDetails(message.publicDetails, sessionId) : undefined;
      return [{ id: message.id, role: message.role, content, createdAt: message.createdAt,
        metadata: { custom: { source: message.source, blocks, pictures,
          ordinal: assistant ? nextReply++ : undefined, publicDetails: details } } }];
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
      const blocks = projectTranscript(pending.blocks, sessionId, pending, runBusy);
      const details = blocks ? [] : currentDetails(pending, sessionId,
        pending.publicDetails === undefined ? persisted?.publicDetails : undefined);
      // Retain published results while the host holds the last snapshot for approval or settlement.
      const display = runBusy ? details : details.filter(d => d.kind === 'summary' || d.status !== 'running');
      items.push({ id: pending.assistantMessageId ?? localId('assistant'), role: "assistant",
          content: blocks ? transcriptText(blocks) : publicReply(pending.text),
          createdAt: pending.createdAt, status: { type: "running" },
          metadata: { custom: { ordinal: nextReply, blocks,
            pictures: blocks ? [] : publishedPictures(replyImagesFor(pending, messages)), publicDetails: approvedDetails(display) } } },
      );
    }
    return items;
  }, [messages, history, pending, sessionId, pendingId, runBusy]);
}

// Re-exported from @auroraview/agent-ui above (`composerLayout`).

function useComposerLayout() {
  const thread = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [brief, setBrief] = useState(false);
  useLayoutEffect(() => {
    const pane = thread.current, composer = form.current;
    if (!pane || !composer) return;
    const workspace = pane.closest<HTMLElement>('.av-agent-workspace');
    const editor = composer.querySelector('textarea');
    const actions = composer.querySelector('.dcc-composer-actions');
    const measure = () => {
      const bounds = pane.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      // Older and current Qt Chromium disagree on whether a client rect
      // includes CSS zoom. Use local box units and convert only distances.
      const scale = pane.offsetHeight ? bounds.height / pane.offsetHeight : 1;
      const reading = readingLayout(pane.clientWidth, pane.clientHeight);
      pane.dataset.measure = reading.measure;
      pane.dataset.short = String(reading.short);
      pane.dataset.fit = reading.fit;
      pane.dataset.inline = String(reading.inline);
      setBrief(reading.brief);
      pane.style.setProperty('--dc-gutter', reading.gutter + 'px');
      pane.style.setProperty('--dc-body-size', reading.size + 'px');
      pane.style.setProperty('--dc-textarea-max', reading.textHeight + 'px');
      const box = composer.getBoundingClientRect();
      const top = Math.min(editor?.getBoundingClientRect().top ?? box.top,
        actions?.getBoundingClientRect().top ?? box.top);
      // The reading popover is anchored to the toolbar, outside this thread.
      workspace?.style.setProperty('--dc-editor-space', Math.ceil((bounds.bottom - top) / scale + 4) + 'px');
      const layout = composerLayout(composer.offsetWidth, pane.clientHeight, composer.offsetHeight,
        (box.bottom - bounds.top) / scale, (box.bottom - top) / scale + 1);
      composer.dataset.composerSize = layout.size;
      composer.dataset.composerHint = layout.hint;
      composer.style.setProperty('--av-thread-height', layout.height + 'px');
      composer.style.setProperty('--av-menu-bottom', layout.bottom + 'px');
      composer.style.setProperty('--av-menu-height', layout.menuHeight + 'px');
    };
    measure();
    const observer = new ResizeObserver(measure);
    const stopScale = observeQtScale(pane, measure);
    observer.observe(pane);
    observer.observe(composer);
    if (editor) observer.observe(editor);
    if (actions) observer.observe(actions);
    return () => {
      stopScale();
      observer.disconnect();
      workspace?.style.removeProperty('--dc-editor-space');
      delete pane.dataset.measure;
      delete pane.dataset.short;
      delete pane.dataset.fit;
      delete pane.dataset.inline;
      for (const key of ['--dc-gutter', '--dc-body-size', '--dc-textarea-max']) pane.style.removeProperty(key);
      delete composer.dataset.composerSize;
      delete composer.dataset.composerHint;
      for (const key of ['--av-thread-height', '--av-menu-bottom', '--av-menu-height']) composer.style.removeProperty(key);
    };
  }, []);
  return {thread, form, brief};
}

export function AgentThread({
  composerContent, composerActions, sendContent, onPaste, onDrop, onRunInput, homeActions, projectBar, modelPicker,
  mode = "simple", activityDisplay, messages, pending, enabled, inputEnabled = enabled, onSend, onCancel, controls, targets, skills, emptyState,
  assistantIdentity, formatTime, renderAssistantExtension, status, inputId, sendId, labels, composerBehavior, sessionId, runBusy = true,
}: AgentThreadProps) {
  const text = { ...english, ...labels };
  const {thread, form, brief} = useComposerLayout();
  const placeholder = brief && text.briefPlaceholder ? text.briefPlaceholder : text.placeholder;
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

  const home = !content.length && !!homeActions && !pending;
  const composerSlot = (
      <div className="av-agent-composer-wrap dcc-composer">
        <ThreadPrimitive.ScrollToBottom asChild>
          <button className="av-agent-secondary av-agent-latest" type="button" aria-label={text.latest} title={text.latest}>
            <ArrowDown size={17} aria-hidden />
          </button>
        </ThreadPrimitive.ScrollToBottom>
        <ComposerPrimitive.TriggerPopoverRoot>
          <ComposerPrimitive.Root className="dc-compose-form" ref={form}
            onSubmit={event => {
              if (!enabled || pending) event.preventDefault();
              if (!pending || !onRunInput) return;
              // Keep assistant-ui's normal send/cancel lifecycle out of a running turn.
              const composer = runtime.thread.composer;
              const draft = composer.getState().text;
              if (draft.trim()) void onRunInput(draft).then(accepted => {
                if (accepted && composer.getState().text === draft) composer.setText('');
              });
            }}
            onDragOver={event => {
              if (!event.dataTransfer.types.includes('Files')) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = inputEnabled && onDrop ? 'copy' : 'none';
            }}
            onDrop={event => {
              if (!event.dataTransfer.files.length) return;
              event.preventDefault();
              if (inputEnabled) onDrop?.(event);
            }}>
            <FocusComposer boxClassName="dc-composer-frame" disabled={!inputEnabled && !pending}
              context={projectBar} layered={!!projectBar}
              mascot={home && projectBar && <span className="dc-composer-pet" aria-hidden><FocusArtPortrait /></span>}>
              <div className="dc-composer-content">
                {(targets || skills || composerContent) && <div className="av-agent-context">
                  {targets && <ComposerTarget {...targets} />}
                  {skills && <ComposerSkillSelections {...skills} />}
                  {composerContent}
                </div>}
                <ThreadInput behavior={composerBehavior} ref={inputRef} id={inputId} aria-label={text.input} placeholder={placeholder}
                  aria-description={text.placeholder} title={placeholder !== text.placeholder ? text.placeholder : undefined}
                  maxLength={maxDraftChars}
                  disabled={!inputEnabled && !pending && !sessionId} readOnly={!inputEnabled && !pending && !!sessionId} autoComplete="off" addAttachmentOnPaste={false} onPaste={inputEnabled ? onPaste : undefined} />
                {targets && inputEnabled && <ComposerTargetMenu {...targets} />}
                {skills && inputEnabled && !skills.disabled && <ComposerSkillMenu {...skills} />}
              </div>
              <FocusToolbar leading={<div className="av-agent-controls">
                {targets && targets.showButton !== false && <ComposerTargetButton inputRef={inputRef} label={targets.label} disabled={!enabled} />}
                {controls ?? <ComposerHint />}
                {modelPicker}
              </div>}>
                {composerActions}
                {pending
                ? <ComposerPrimitive.Cancel className="av-agent-send" aria-label={text.stop} title={text.stop} disabled={!onCancel}>
                  <Square size={18} strokeWidth={1.5} fill="currentColor" aria-hidden />
                </ComposerPrimitive.Cancel>
                : <ThreadSend id={sendId} label={text.send} enabled={enabled} content={sendContent} />}
              </FocusToolbar>
            </FocusComposer>
          </ComposerPrimitive.Root>
        </ComposerPrimitive.TriggerPopoverRoot>
      </div>
  );

  return <Presentation.Provider value={{ mode, activityDisplay, author: assistantIdentity, formatTime, renderAssistantExtension, labels: text, runBusy }}>
    <AssistantRuntimeProvider runtime={runtime}>
    <ThreadPrimitive.Root className="av-agent-thread dcc-chat-pane" data-creative-home={home || undefined} ref={thread}>
      <FocusChat composer={composerSlot} shortcuts={home && homeActions}>
        <ThreadPrimitive.Viewport className="av-agent-viewport dcc-chat-scroll" aria-label={text.history} autoScroll>
          <div className="av-agent-messages">
            {!content.length && emptyState && <div className="av-agent-empty">{emptyState}</div>}
            <ThreadPrimitive.Messages components={components} />
            {status}
          </div>
        </ThreadPrimitive.Viewport>
      </FocusChat>
    </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  </Presentation.Provider>;
}
