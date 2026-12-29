import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useAui, useAuiState } from '@assistant-ui/react';
import type { DraftOwner, SessionDrafts } from '../session-drafts.js';
import { AgentThread, type AgentThreadProps, type AgentPendingTurn, type ComposerBehavior } from '../agent-ui/thread.js';
import type { AgentComposerSkills, AgentComposerTargets } from '@auroraview/agent-ui/composer-targets';
import type { Message } from '../client.js';
import { isBusyState, personaLabels, personaState } from '../brand/portrait.js';
import type { PersonaState } from '../conversation/Persona.js';
import { historyIdentity, type ConversationMode } from '../presentation.js';
import { maxReferences, type ComposerSource, type TurnContext } from '../composer.js';
import { choiceLabel, hasExchanges, mentionOptions } from '../mentions.js';
import { ComposerAddMenu, ComposerSelections, useComposerContext } from './Composer.js';
import { FocusWelcome } from '../conversation/FocusWelcome.js';
import { NewTaskActions } from './NewTaskActions.js';
type ChatDraft = { prompt: string };

export type PendingTurn = AgentPendingTurn;

const labels = {
  history: 'DCC Buddy 对话记录', input: 'DCC Buddy 消息',
  send: '发送消息', stop: '停止', waiting: '等待首段回复', copy: '复制回复',
};

type DraftBinding = { owner: DraftOwner; drafts: SessionDrafts };

/** This tiny subscriber isolates keystrokes from history, Markdown and host polling. */
function RememberDraft({owner,drafts}: DraftBinding) {
  const {composer} = useAui();
  const text = useAuiState(s=>s.composer.text);
  const restored = useRef(false);
  useLayoutEffect(()=>{
    if (!restored.current) {
      restored.current = true;
      const saved = drafts.read(owner);
      if (saved && !text) {
        composer.setText(saved, {origin:'user'});
        return;
      }
    }
    drafts.write(owner,text);
  },[composer,drafts,owner,text]);
  return null;
}

function ComposerDraft({ draft, onApplied }: { draft: ChatDraft; onApplied: (draft: ChatDraft) => void }) {
  const { composer } = useAui();
  const applied = useRef<ChatDraft | undefined>(undefined);
  useEffect(() => {
    if (applied.current === draft) return;
    applied.current = draft;
    const text = composer.getState().text;
    if (text !== draft.prompt) composer.setText(text.trim() ? `${text}\n\n${draft.prompt}` : draft.prompt);
    onApplied(draft);
  }, [composer, draft, onApplied]);
  return null;
}

function SupplementButton({disabled}: {disabled: boolean}) {
  const empty = useAuiState(s => !s.composer.text.trim());
  return <button type="submit" className="av-agent-send" aria-label="补充要求" title="补充要求" disabled={disabled || empty}>
    <span className="cm-handoff-send">补充</span>
  </button>;
}

export default function CueMeshThread({ mode, activityDisplay, messages, pending, sessionId, runState, hasAlert, enabled, inputEnabled, canCancel, onSend, onCancel, controls, project, modelPicker, voice, memory, onRunInput, inputBusy,
  targets: hostTargets, skills: hostSkills, composer, draft, onDraftApplied,
  emptyLabel, emptyAvatar, emptyPrompt, renderAssistantExtension, activity, composerBehavior,
  composerContent, onPaste, onFiles, sendContent }:
  Pick<AgentThreadProps, 'composerContent' | 'onPaste' | 'onFiles' | 'sendContent'> & {
  composerBehavior?: ComposerBehavior;
  mode: ConversationMode;
  activityDisplay?: AgentThreadProps['activityDisplay'];
  sessionId?: string;
  runState?: PersonaState;
  hasAlert?: boolean;
  messages: Message[];
  pending?: PendingTurn;
  enabled: boolean;
  inputEnabled?: boolean;
  canCancel: boolean;
  onRunInput?: AgentThreadProps['onRunInput'];
  inputBusy?: boolean;
  onSend: (content: string, context?: TurnContext) => Promise<void>;
  onCancel: () => Promise<void>;
  controls: ReactNode;
  project?: ReactNode;
  modelPicker?: ReactNode;
  memory?: DraftBinding;
  voice?: ReactNode;
  targets?: AgentComposerTargets;
  skills?: AgentComposerSkills;
  composer?: ComposerSource;
  draft?: ChatDraft;
  onDraftApplied: (draft: ChatDraft) => void;
  emptyLabel: string;
  emptyAvatar?: ReactNode;
  emptyPrompt?: {label: string; text: string; skill: string};
  renderAssistantExtension?: (messageId: string) => ReactNode;
  activity?: ReactNode;
}) {
  const context = useComposerContext(composer, sessionId);
  const {references, files, skill, choice, sending, issue} = context;
  const disabled = !(inputEnabled ?? enabled) || sending || !!pending;
  // Only removal is available during a run. Menus, paste, drop and inspection remain locked.
  const removalDisabled = pending && onRunInput ? sending || !!inputBusy : disabled;
  const canSubmit = enabled && !sending && !issue;
  const textOnly = !references.length && !files.length && !skill && !choice && !issue && !sending;
  const supplement = pending && textOnly && !inputBusy ? onRunInput : undefined;
  const outgoing = choice?.kind === 'target' ? choice : undefined;
  const exchanges = composer && hasExchanges(composer);
  // Stable adapter items keep the keyboard highlight while unrelated controls change.
  const options = useMemo(() => composer ? mentionOptions(composer, {references, files, skill, choice}) : [],
    [composer, references, files, skill, choice]);
  const available = useMemo(() => options.filter(option => !option.selected && !option.blocked), [options]);
  const selectedIds = useMemo(() => skill ? [skill] : [], [skill]);
  const targets: AgentComposerTargets | undefined = composer && (options.length || choice) ? {
    items: available,
    showButton: false,
    label: exchanges ? '引用会话或交接' : '引用会话',
    emptyLabel: references.length >= maxReferences ? '已达到本轮会话引用上限'
      : options.length && !available.length ? '请先移除互斥的已选项。'
      : exchanges ? '没有匹配的会话、实例或交接' : '没有匹配的可引用会话',
    onSelect: id => context.selectMention(available.find(option => option.id === id)),
  } : hostTargets;
  const skillItems = composer?.capabilities.skills;
  const skills: AgentComposerSkills | undefined = skillItems?.length || skill ? {
    items: skillItems ?? [], selectedIds, maxSelections: 1,
    label: '选择本轮 Skill', selectionLabel: '本轮已选 Skill', removeLabel: '移除',
    emptyLabel: skill ? '每轮限一个 Skill，请先移除已选项' : '没有匹配的可用 Skill',
    onSelect: disabled ? () => {} : context.selectSkill, onRemove: context.removeSkill,
    disabled: removalDisabled || !!outgoing,
  } : hostSkills;
  const placeholder = outgoing ? '填写交接说明（最多 2048 字节）…' : composer
    ? ['描述任务', targets && (exchanges ? '@ 引用或交接' : '@ 引用会话'), !!skillItems?.length && '$ 选 Skill'].filter(Boolean).join('，') + '…'
    : targets && skills ? '描述任务，输入 @ 选择实例或 $ 选择 Skill…'
    : targets ? '描述任务，或输入 @ 选择 DCC 实例…'
      : skills ? '描述任务，或输入 $ 选择 Skill…' : '描述任务…';
  const state = runState ?? personaState({pending, messages, sessionId});
  const display = useMemo(() => messages.map(message => ({
    id: message.id, role: message.role, content: message.content, blocks: message.blocks, images: message.images, publicDetails: message.publicDetails,
    historyRun: historyIdentity(message),
    source: message.context?.kind === 'dcc' && typeof message.context.attrs?.display_id === 'string'
      ? message.context.attrs.display_id : message.context?.app,
  })), [messages]);

  const inspectBlocked = !!emptyPrompt && !!skill && skill !== emptyPrompt.skill;
  const inspect = emptyPrompt && (() => {
    if (!canSubmit || outgoing || pending || inspectBlocked) return;
    const question = files.length
      ? `${emptyPrompt.text} 如果这一轮附有文件或参考图，也请说明你从附件读到了什么。`
      : emptyPrompt.text;
    void context.send(question, onSend, emptyPrompt.skill).catch(() => {});
  });

  return <AgentThread mode={mode} activityDisplay={activityDisplay} composerBehavior={composerBehavior} messages={display} pending={pending}
    projectBar={project} modelPicker={modelPicker}
    homeActions={sessionId && !hasAlert && <NewTaskActions disabled={!canSubmit || !!outgoing || !!pending}
      inspectDisabled={inspectBlocked}
      onInspect={inspect} inspectLabel={emptyPrompt?.label}
      acceptsImages={!!composer?.capabilities.imageBytes} />}
    sessionId={sessionId} runBusy={!hasAlert && isBusyState(state)}
    enabled={canSubmit} inputEnabled={!disabled} onSend={composer ? text => context.send(text, onSend) : onSend}
    onCancel={canCancel ? onCancel : undefined} onRunInput={supplement}
    controls={!draft && !controls && !composer && !memory ? null : <>
      {memory && <RememberDraft {...memory} />}
      {draft && <ComposerDraft draft={draft} onApplied={onDraftApplied} />}
      {composer && <ComposerAddMenu source={composer} draft={context} disabled={disabled} />}{controls}
    </>}
    composerActions={onRunInput ? <SupplementButton disabled={!supplement} /> : voice}
    composerContent={composer || issue ? <ComposerSelections source={composer} draft={context}
      disabled={disabled} removalDisabled={removalDisabled} /> : composerContent}
    onPaste={disabled ? undefined : composer ? context.onPaste : onPaste}
    onFiles={disabled ? undefined : composer ? context.add : onFiles}
    onFilesUnavailable={composer ? context.unavailable : undefined}
    targets={targets} skills={skills} labels={{ ...labels, placeholder: onRunInput ? '补充要求（仅文字）…' : placeholder,
      briefPlaceholder: onRunInput ? '补充要求…' : outgoing ? '交接说明…' : '描述任务…',
      send: outgoing ? '投递交接给 ' + choiceLabel(outgoing) : labels.send,
      waiting: hasAlert ? '' : personaLabels[state], latest: '回到最新消息' }}
    sendContent={outgoing ? <span className="cm-handoff-send">投递</span> : sendContent}
    renderAssistantExtension={renderAssistantExtension} status={activity}
    emptyState={sessionId && !hasAlert
      ? <FocusWelcome portrait={emptyAvatar} heading="今天想做什么？" />
      : <div className="cm-empty" role="status"><p>{emptyLabel}</p></div>} />;
}
