import { isValidElement, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, Check, ChevronUp, Copy, CornerUpLeft, PanelRightOpen } from 'lucide-react';
import { CodeCopy, RichMarkdown } from './RichMarkdown.js';
import { PersonalWorkbenchHeader, StreamExpression, workbenchState, type PersonalWorkbenchHeaderProps } from './PersonalWorkbenchHeader.js';
import { isBusyState, personaLabels } from '../../src/brand/portrait.js';
import type { PersonaState } from '../../src/conversation/Persona.js';
import { publishedImages, publishedPictures } from '../../src/conversation/images.js';
import { Gallery } from '../../src/conversation/Gallery.js';
import { projectTranscript, publicReply, transcriptText } from '../../src/presentation.js';
import { Transcript } from '../../src/conversation/Transcript.js';
import { HostFields } from '../../src/host-fields.js';
import { dialogPalette } from '../../src/dialog-palette.js';
import { hostPolicy, hostSubmitMode, type HostAppearance } from '../../src/conversation/HostTheme.js';
import { AssistantReplyFrame, ComposerFrame, UserBubble } from '../../src/conversation/DialogFrame.js';
import { ActivityTraceDisclosure } from './ActivityTraceDisclosure.js';
import { DocumentPreviewCard } from '../../src/conversation/DocumentPreviewCard.js';
import { stripLeadingMetadataBlocks } from './metadata.js';
import { formatSourceBadge } from '../../src/conversation/sourceBadge.js';
import type { ChatSkinId, PersonalTurn, ReasoningDisplayMode } from './model.js';

export interface PersonalWorkbenchThreadProps {
  /** Supply an immutable, authorized snapshot from one instance/agent/session only. */
  turns: readonly PersonalTurn[];
  currentSurface?: string;
  /** Optional native appearance for the embedding panel. Only a host can choose this surface. */
  host?: HostAppearance;
  chatSkin?: ChatSkinId;
  theme?: 'dark' | 'light';
  reasoningDisplayMode?: ReasoningDisplayMode;
  emptyState?: ReactNode;
  /** Pass null to intentionally hide the default embedded header. */
  header?: ReactNode;
  assistant?: PersonalWorkbenchHeaderProps;
  composer?: ReactNode;
  composerToolbar?: ReactNode;
  composerActions?: ReactNode;
  composerDisabled?: boolean;
  archiveSummary?: string;
  onLoadOlder?: () => void;
  onCopy?: (text: string) => void | Promise<void>;
  onQuote?: (text: string) => void;
  onReport?: (title: string, markdown: string) => void;
}

type TurnProps = Pick<PersonalWorkbenchThreadProps, 'onCopy'|'onQuote'|'onReport'> & {
  liveState?: PersonaState;
  sessionId?: string;
  attempt?: number;
  turn: PersonalTurn; showTimestamp: boolean; chatSkin: ChatSkinId; currentSurface: string; reasoningDisplayMode: ReasoningDisplayMode;
};
const TurnItem = memo(function TurnItem({turn, liveState, sessionId, attempt, showTimestamp, chatSkin, currentSurface, reasoningDisplayMode, onCopy, onQuote, onReport}: TurnProps) {
  const [copiedKind, setCopiedKind] = useState<'reply'|'user'|'failed'|null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const sourceBadge = formatSourceBadge(turn.source, currentSurface);
  const cleanUserText = stripLeadingMetadataBlocks(turn.userText ?? '');
  const busy = !!liveState && isBusyState(liveState) && !turn.errorText;
  const blocks = useMemo(() => projectTranscript(turn.blocks, sessionId,
    turn.runKey ? {key: turn.runKey, attempt} : undefined, busy),
    [turn.blocks, sessionId, turn.runKey, attempt, busy]);
  const reply = useMemo(() => blocks ? transcriptText(blocks) : publicReply(turn.replyMarkdown), [blocks, turn.replyMarkdown]);
  const userImages = useMemo(() => publishedPictures(turn.userImages), [turn.userImages]);
  const replyImages = useMemo(() => blocks ? [] : publishedPictures(turn.replyImages), [turn.replyImages, blocks]);
  const hasUserContent = Boolean(
    cleanUserText || userImages.length ||
    sourceBadge ||
    turn.quotedText ||
    (turn.skillChips?.length ?? 0) > 0 ||
    (turn.dccRefs?.length ?? 0) > 0 ||
    (turn.referenceLabels?.length ?? 0) > 0 ||
    (turn.documents?.length ?? 0) > 0,
  );
  const copyText = async (text: string, kind: 'reply'|'user') => {
    if (!onCopy) return;
    try { await onCopy(text); setCopiedKind(kind); }
    catch { setCopiedKind('failed'); }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopiedKind(null), 1400);
  };
  const actions = !turn.streaming && reply && (onCopy || onQuote || onReport) ? (
          <div className="dcc-message-actions flex flex-wrap items-center gap-1 px-1 text-[11.5px] text-[var(--dcc-muted)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            {onCopy && <button
              type="button"
              onClick={() => void copyText(reply, 'reply')}
              aria-label="复制回复" title="复制回复"
              className="dc-transcript-copy inline-flex items-center justify-center rounded-md hover:bg-[var(--dcc-hover)] hover:text-[var(--dcc-text)]"
            >
              {copiedKind === 'reply' ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
              <span className="sr-only" aria-live="polite">{copiedKind === 'reply' ? '已复制' : ''}</span>
            </button>}

            {onQuote && <button
              type="button"
              onClick={() =>
                onQuote((reply || cleanUserText).slice(0, 140))
              }
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 hover:bg-[var(--dcc-hover)] hover:text-[var(--dcc-text)]"
            >
              <CornerUpLeft size={11.5} />
              <span>引用回复</span>
            </button>}

            {onReport && reply.length > 120 && (
              <button
                type="button"
                onClick={() => {
                  const headingMatch = reply.match(/^#+\s+(.+)$/m);
                  const reportTitle =
                    headingMatch?.[1]?.trim() ||
                    cleanUserText.slice(0, 26) ||
                    '分析报告';
                  onReport(reportTitle, reply);
                }}
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 hover:bg-[var(--dcc-hover)] hover:text-[var(--dcc-text)]"
              >
                <PanelRightOpen size={11.5} />
                <span>在右侧容器展开</span>
              </button>
            )}
          </div>
        ) : undefined;
  return (
    <article className={`group ${chatSkin === 'compact-td' ? 'space-y-2' : 'space-y-3'}`}>
      {showTimestamp && turn.timestamp && (
        <div className="py-1 text-center font-mono-tabular text-[11px] text-[var(--dcc-muted)] select-none">
          {turn.timestamp}
        </div>
      )}

      {copiedKind === 'failed' && <p role="status">复制失败</p>}
      {/* Attachments and the editable actions remain owned by the host. */}
      {hasUserContent && (
        <div className="group/user flex flex-col items-end gap-1.5">
          {sourceBadge && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] px-2.5 py-0.5 font-mono-tabular text-[11px] font-medium text-[var(--dcc-secondary)]">
              <span>{sourceBadge.label}</span>
            </div>
          )}

          {turn.quotedText && (
            <div className="flex max-w-[82%] items-center gap-1.5 rounded-[9px] border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] px-2.5 py-1 text-[11.5px] text-[var(--dcc-muted)]">
              <span>↳</span>
              <span className="truncate">{turn.quotedText}</span>
            </div>
          )}

          {((turn.skillChips?.length ?? 0) + (turn.dccRefs?.length ?? 0) + (turn.referenceLabels?.length ?? 0) > 0) && (
            <div className="flex max-w-[86%] flex-wrap justify-end gap-1.5">
              {turn.dccRefs?.map((label, idx) => <span key={idx} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--dcc-text)]">@{label}</span>)}
              {turn.referenceLabels?.map((label, idx) => <span key={idx} className="rounded-[8px] border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] px-2.5 py-1 text-[11.5px] text-[var(--dcc-text)]">{label}</span>)}
              {turn.skillChips?.map((sk, idx) => (
                <span
                  key={idx}
                  className="rounded-[8px] border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] px-2 py-0.5 font-mono-tabular text-[11px] text-[var(--dcc-secondary)]"
                >
                  ${sk}
                </span>
              ))}
            </div>
          )}

          {Boolean(turn.documents?.length) && <div className="flex max-w-full flex-wrap justify-end gap-2">
            {turn.documents?.map((d) => <DocumentPreviewCard key={d.id} name={d.name} previewText={d.previewText} sizeBytes={d.sizeBytes} />)}
          </div>}
          {(cleanUserText || userImages.length > 0) && (
            <UserBubble>
              {userImages.length > 0 && <Gallery pictures={userImages} />}
              {cleanUserText && <RichMarkdown content={cleanUserText} variant="user" />}
            </UserBubble>
          )}
          {cleanUserText && (onCopy || onQuote) && (
              <div className="dcc-message-actions flex items-center gap-0.5 text-[var(--dcc-muted)] opacity-0 transition-opacity group-hover/user:opacity-100 group-focus-within/user:opacity-100">
                {onCopy && <button
                  type="button"
                  onClick={() => void copyText(cleanUserText, 'user')}
                  aria-label="复制消息" title="复制消息"
                  className="grid h-6 w-6 place-items-center rounded-md hover:bg-[var(--dcc-hover)] hover:text-[var(--dcc-text)]"
                >
                  {copiedKind === 'user' ? <Check size={11.5} /> : <Copy size={11.5} />}
                </button>}
                {onQuote && <button
                  type="button"
                  onClick={() => onQuote(cleanUserText.slice(0, 140))}
                  aria-label="引用消息" title="引用消息"
                  className="grid h-6 w-6 place-items-center rounded-md hover:bg-[var(--dcc-hover)] hover:text-[var(--dcc-text)]"
                >
                  <CornerUpLeft size={11.5} />
                </button>}
              </div>

          )}
        </div>
      )}

      <AssistantReplyFrame actions={actions}>
        <ActivityTraceDisclosure
          sessionId={sessionId}
          runKey={turn.runKey ?? turn.id}
          attempt={attempt}
          thoughtText={turn.thoughtText ?? ''}
          thoughtDurationSec={turn.thoughtDurationSec ?? ''}
          steps={turn.steps ?? []}
          streaming={busy}
          stateLabel={liveState && personaLabels[liveState]}
          hasReplyText={Boolean(reply || replyImages.length || blocks?.some(block => block.kind === 'images'))}
          displayMode={reasoningDisplayMode}
        />

        <Transcript blocks={blocks} text={reply} pictures={replyImages} streaming={busy} Markdown={RichMarkdown} />
        {turn.errorText && (
          <div className="mt-2 flex min-w-0 items-start gap-2 text-[var(--dcc-failed)]" role="alert">
            <AlertCircle size={14} className="mt-0.5 shrink-0" />
            <span className="font-mono-tabular break-words min-w-0">{turn.errorText}</span>
          </div>
        )}

      </AssistantReplyFrame>
    </article>
  );
});

export function PersonalWorkbenchThread({turns, host, currentSurface = host?.id ?? 'desktop', chatSkin = 'antigravity-studio', theme, reasoningDisplayMode = 'minimal', emptyState, header, assistant, composer, composerToolbar, composerActions, composerDisabled, archiveSummary, onLoadOlder, onQuote, onCopy, onReport}: PersonalWorkbenchThreadProps) {
  const policy = hostPolicy(currentSurface);
  const native = policy && hostPolicy(host?.id)?.id === policy.id ? host : undefined;
  const scheme = (native?.theme === 'dark' || native?.theme === 'light' ? native.theme : theme) ?? policy?.defaultTheme ?? 'dark';
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const last = turns.at(-1);
  const identity = isValidElement<PersonalWorkbenchHeaderProps>(header) && header.type === PersonalWorkbenchHeader
    ? header.props : assistant;
  const lastAttempt = last?.attempt ?? (last?.runKey === identity?.pending?.key ? identity?.pending?.attempt : undefined);
  const lastBlocks = useMemo(() => last?.streaming ? projectTranscript(last.blocks, identity?.sessionId,
    last.runKey ? {key:last.runKey, attempt:lastAttempt} : undefined) : undefined,
    [last?.streaming, last?.blocks, identity?.sessionId, last?.runKey, lastAttempt]);
  const expression: 'idle' | 'failed' | 'speaking' | 'thinking' = last?.errorText ? 'failed' : last?.streaming !== true ? 'idle' :
    (lastBlocks ? lastBlocks.some(block => block.kind === 'text' || block.kind === 'images')
      : publicReply(last.replyMarkdown).trim() || publishedImages(last.replyImages).length) ? 'speaking' : 'thinking';
  const stream = {state: expression, runKey: last?.runKey, attempt: last?.attempt,
    ended: !!last && !last.streaming};
  const liveState = workbenchState(identity ?? {}, stream);
  useEffect(() => {
    const el = scrollRef.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [last?.id, last?.replyMarkdown.length, last?.errorText?.length, last?.userImages, last?.replyImages, last?.blocks]);
  return (
    <section className="dcc-personal-workbench" aria-label="DCC Buddy 个人助手对话" data-theme={scheme} data-chat-skin={chatSkin}
      data-dcc-host={policy?.id} data-dcc-theme={policy ? scheme : undefined}
      data-dcc-submit={policy && hostSubmitMode(policy, native?.submitMode)}
      style={policy ? dialogPalette(policy.id, native) : undefined}>
      <StreamExpression.Provider value={stream}>
        {header === undefined
          ? <PersonalWorkbenchHeader {...(assistant ?? {agentDisplayName:'DCC Buddy'})} /> : header}
      </StreamExpression.Provider>
      {native && identity?.sessionId && <HostFields key={identity.sessionId} host={native} />}
      <div
        ref={scrollRef}
        onLoadCapture={event => {
          if (pinned.current && (event.target as HTMLElement).closest('.dc-gallery')) {
            event.currentTarget.scrollTop = event.currentTarget.scrollHeight;
          }
        }}
        onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 32; }}
        className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-4 sm:px-5 sm:py-5 lg:px-7"
      >
        <div
          className={`mx-auto w-full max-w-[min(880px,97%)] xl:max-w-[940px] 2xl:max-w-[1000px] ${
            chatSkin === 'compact-td' ? 'space-y-3.5' : 'space-y-5'
          }`}
        >
          {(onLoadOlder || archiveSummary) && (
            <div className="flex flex-col items-center gap-2 pb-1">
              {onLoadOlder && (
                <button
                  type="button"
                  onClick={onLoadOlder}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] px-3.5 py-1 text-[11.5px] text-[var(--dcc-secondary)] transition-colors hover:border-[var(--dcc-border-strong)] hover:text-[var(--dcc-text)]"
                >
                  <ChevronUp size={13} />
                  <span>加载更早历史消息</span>
                </button>
              )}

              {archiveSummary && (
                <div className="w-full rounded-[12px] border border-[var(--dcc-card-border)] bg-[var(--dcc-pane)] px-3.5 py-2 text-[11.5px] text-[var(--dcc-muted)]">
                  <span className="font-medium text-[var(--dcc-secondary)]">
                    近期自动归档摘要：
                  </span>
                  <span>{archiveSummary}</span>
                </div>
              )}
            </div>
          )}
          {turns.length === 0 && emptyState}

          <CodeCopy.Provider value={onCopy}>
            {turns.map((turn, idx) => {
              const prevTs = idx > 0 ? turns[idx - 1]?.timestamp : '';
              const showTimestamp = idx === 0 || (Boolean(turn.timestamp) && turn.timestamp !== prevTs);
              const pending = turn.streaming && idx === turns.length - 1 && turn.runKey === identity?.pending?.key
                ? identity?.pending : undefined;
              return <TurnItem key={turn.id} turn={turn} showTimestamp={showTimestamp} chatSkin={chatSkin}
                sessionId={identity?.sessionId} attempt={turn.attempt ?? pending?.attempt}
                liveState={idx === turns.length - 1 && turn.streaming ? liveState : undefined}
                currentSurface={currentSurface} reasoningDisplayMode={reasoningDisplayMode}
                onCopy={onCopy} onQuote={onQuote} onReport={onReport} />;
            })}
          </CodeCopy.Provider>
        </div>
      </div>
      {composer != null && (isValidElement(composer) && composer.type === ComposerFrame ? composer :
        <ComposerFrame toolbar={composerToolbar} actions={composerActions} disabled={composerDisabled}>
          {composer}
        </ComposerFrame>)}
    </section>
  );
}
