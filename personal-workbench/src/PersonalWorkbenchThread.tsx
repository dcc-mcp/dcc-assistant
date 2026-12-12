import { isValidElement, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, Check, ChevronUp, Copy, CornerUpLeft, PanelRightOpen } from 'lucide-react';
import { CodeCopy, RichMarkdown } from './RichMarkdown.js';
import { PersonalWorkbenchHeader, StreamExpression, workbenchState, type PersonalWorkbenchHeaderProps } from './PersonalWorkbenchHeader.js';
import { isBusyState, personaLabels } from '../../src/brand/portrait.js';
import type { PersonaState } from '../../src/conversation/Persona.js';
import { publishedImages, publishedPictures } from '../../src/conversation/images.js';
import { Gallery } from '../../src/conversation/Gallery.js';
import { publicReply } from '../../src/presentation.js';
import { HostFields } from '../../src/host-fields.js';
import { hostTheme, hostPolicy, hostSubmitMode, nativeHostStyle, type HostAppearance } from '../../src/conversation/HostTheme.js';
import { ActivityTraceDisclosure } from './ActivityTraceDisclosure.js';
import { DocumentPreviewCard } from './DocumentPreviewCard.js';
import { stripLeadingMetadataBlocks } from './metadata.js';
import { formatSourceBadge } from './sources.js';
import type { ChatSkinId, PersonalTurn, ReasoningDisplayMode } from './model.js';

function resolveAssistantSurfaceClass(chatSkin: ChatSkinId): string {
  switch (chatSkin) {
    case 'codex-minimal':
      return 'border-0 bg-transparent px-1 py-1';
    case 'graphite-dcc':
      return 'rounded-[10px] border border-[var(--dcc-card-border)] border-l-2 border-l-[var(--dcc-border-strong)] bg-[var(--dcc-card)] px-4 py-3';
    case 'compact-td':
      return 'rounded-[11px] border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] px-3.5 py-2.5';
    case 'warm-editorial':
      return 'rounded-[16px] border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] px-4 py-3.5 sm:px-5';
    case 'antigravity-studio':
    default:
      return 'rounded-[16px] border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] px-4 py-3.5 sm:px-5 sm:py-4';
  }
}

function resolveUserBubbleClass(chatSkin: ChatSkinId): string {
  switch (chatSkin) {
    case 'codex-minimal':
      return 'border border-transparent bg-[var(--dcc-user)] px-4 py-2.5';
    case 'graphite-dcc':
      return 'border border-[var(--dcc-card-border)] bg-[var(--dcc-user)] px-3.5 py-2';
    case 'compact-td':
      return 'border border-[var(--dcc-card-border)] bg-[var(--dcc-user)] px-3 py-1.5';
    case 'warm-editorial':
    case 'antigravity-studio':
    default:
      return 'border border-[var(--dcc-card-border)] bg-[var(--dcc-user)] px-4 py-2.5';
  }
}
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
  const reply = useMemo(() => publicReply(turn.replyMarkdown), [turn.replyMarkdown]);
  const userImages = useMemo(() => publishedPictures(turn.userImages), [turn.userImages]);
  const replyImages = useMemo(() => publishedPictures(turn.replyImages), [turn.replyImages]);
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
  return (
    <article className={`group ${chatSkin === 'compact-td' ? 'space-y-2' : 'space-y-3'}`}>
      {showTimestamp && turn.timestamp && (
        <div className="py-1 text-center font-mono-tabular text-[11px] text-[var(--dcc-muted)] select-none">
          {turn.timestamp}
        </div>
      )}

      {copiedKind === 'failed' && <p role="status">复制失败</p>}
      {/* 1. User Message Card (Skin-aware tail geometry + clean RichMarkdown + Antigravity side quick-actions) */}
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
          {userImages.length > 0 && <div className="dcc-request-media"><Gallery pictures={userImages} /></div>}
          {cleanUserText && (
            <div className="flex max-w-[92%] items-center justify-end gap-1.5 sm:max-w-[84%]">
              <div className="dcc-message-actions flex shrink-0 items-center gap-0.5 text-[var(--dcc-muted)] opacity-0 transition-opacity group-hover/user:opacity-100 group-focus-within/user:opacity-100">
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

              <div
                style={{ borderRadius: 'var(--dcc-user-radius, 16px)' }}
                className={`min-w-0 ${resolveUserBubbleClass(chatSkin)}`}
              >
                <RichMarkdown
                  content={cleanUserText}
                  variant="user"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. Assistant Turn — Minimalist Default-Collapsed Activity Trace + Skin-Aware Surface */}
      <div className="space-y-1.5">
        <ActivityTraceDisclosure
          sessionId={sessionId}
          runKey={turn.runKey ?? turn.id}
          attempt={attempt}
          thoughtText={turn.thoughtText ?? ''}
          thoughtDurationSec={turn.thoughtDurationSec ?? ''}
          steps={turn.steps ?? []}
          streaming={!!liveState && isBusyState(liveState)}
          stateLabel={liveState && personaLabels[liveState]}
          hasReplyText={Boolean(reply || replyImages.length)}
          displayMode={reasoningDisplayMode}
        />

        {replyImages.length > 0 && <Gallery pictures={replyImages} />}
        {(Boolean(reply) || Boolean(turn.errorText)) && (
          <div className={`min-w-0 ${resolveAssistantSurfaceClass(chatSkin)}`}>
            {reply && (
              <RichMarkdown content={reply} />
            )}

            {turn.errorText && (
              <div className="mt-2 flex items-start gap-2 rounded-[10px] border border-[#ef4444]/30 bg-[#ef4444]/10 px-3 py-2 text-[12.5px] text-[#ef4444]">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                <span className="font-mono-tabular">{turn.errorText}</span>
              </div>
            )}
          </div>
        )}

        {/* Quiet Action Bar */}
        {!turn.streaming && reply && (onCopy || onQuote || onReport) && (
          <div className="dcc-message-actions flex flex-wrap items-center gap-1 px-1 text-[11.5px] text-[var(--dcc-muted)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            {onCopy && <button
              type="button"
              onClick={() => void copyText(reply, 'reply')}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 hover:bg-[var(--dcc-hover)] hover:text-[var(--dcc-text)]"
            >
              {copiedKind === 'reply' ? <Check size={11.5} /> : <Copy size={11.5} />}
              <span>{copiedKind === 'reply' ? '已复制 ✓' : '复制回复'}</span>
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
        )}
      </div>
    </article>
  );
});

export function PersonalWorkbenchThread({turns, host, currentSurface = host?.id ?? 'desktop', chatSkin = 'antigravity-studio', theme, reasoningDisplayMode = 'minimal', emptyState, header, assistant, composer, archiveSummary, onLoadOlder, onQuote, onCopy, onReport}: PersonalWorkbenchThreadProps) {
  const surface = hostTheme(currentSurface);
  const policy = hostPolicy(surface?.id);
  const native = policy && hostPolicy(host?.id)?.id === policy.id ? host : undefined;
  const scheme = (native?.theme === 'dark' || native?.theme === 'light' ? native.theme : theme) ?? policy?.defaultTheme ?? 'dark';
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const last = turns.at(-1);
  const expression: 'idle' | 'failed' | 'speaking' | 'thinking' = last?.errorText ? 'failed' : last?.streaming !== true ? 'idle' :
    publicReply(last.replyMarkdown).trim() || publishedImages(last.replyImages).length ? 'speaking' : 'thinking';
  const stream = {state: expression, policy, runKey: last?.runKey, attempt: last?.attempt,
    ended: !!last && !last.streaming};
  const identity = isValidElement<PersonalWorkbenchHeaderProps>(header) && header.type === PersonalWorkbenchHeader
    ? header.props : assistant;
  const liveState = workbenchState(identity ?? {}, stream);
  useEffect(() => {
    const el = scrollRef.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [last?.id, last?.replyMarkdown.length, last?.errorText?.length, last?.userImages, last?.replyImages]);
  return (
    <section className="dcc-personal-workbench" aria-label="DCC Buddy 个人助手对话" data-theme={scheme} data-chat-skin={chatSkin}
      data-dcc-host={surface?.id} data-dcc-theme={surface ? scheme : undefined} data-dcc-surface={surface?.surface}
      data-dcc-input={surface?.input} data-dcc-density={surface?.density} data-dcc-dock={policy?.dock}
      data-dcc-submit={policy && hostSubmitMode(policy, native?.submitMode)}
      style={surface ? {...surface.style, ...(native ? nativeHostStyle(native) : {})} : undefined}>
      <StreamExpression.Provider value={stream}>
        {header === undefined
          ? <PersonalWorkbenchHeader {...(assistant ?? {agentDisplayName:'DCC Buddy'})} /> : header}
      </StreamExpression.Provider>
      {native && <HostFields host={native} />}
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
              const pending = idx === turns.length - 1 && turn.runKey === identity?.pending?.key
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
      {composer}
    </section>
  );
}
