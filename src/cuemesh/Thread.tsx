import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAui } from '@assistant-ui/react';
import { AgentThread, type AgentPendingTurn } from '../agent-ui/thread.js';
import type { AgentComposerSkills, AgentComposerTargets, AgentTarget } from '../agent-ui/composer-targets.js';
import type { Message } from '../client.js';
import type { ConversationMode } from '../presentation.js';
import { maxReferences, type ComposerSource, type TurnContext } from '../composer.js';
import { choiceLabel, hasExchanges, mentionOptions } from '../mentions.js';
import { ComposerAddMenu, ComposerSelections, useComposerContext } from './Composer.js';
type ChatDraft = { prompt: string };

export type PendingTurn = AgentPendingTurn;

const labels = {
  history: 'CueMesh 对话记录', input: 'CueMesh 消息',
  send: '发送消息', stop: '停止', waiting: '等待首段回复', copy: '复制回复',
};

function ComposerDraft({ draft, onApplied }: { draft: ChatDraft; onApplied: (draft: ChatDraft) => void }) {
  const { composer } = useAui();
  const applied = useRef<ChatDraft | undefined>(undefined);
  useEffect(() => {
    if (applied.current === draft) return;
    applied.current = draft;
    const text = composer.getState().text;
    composer.setText(text.trim() ? `${text}\n\n${draft.prompt}` : draft.prompt);
    onApplied(draft);
  }, [composer, draft, onApplied]);
  return null;
}

// assistant-ui resets the keyboard highlight when the adapter's list changes.
// A background snapshot with the same options must leave the selection alone.
function usePickerItems(items: readonly AgentTarget[]) {
  const [previous, setPrevious] = useState(items);
  if (previous.length === items.length && items.every((item, index) => {
    const last = previous[index];
    return item.id === last.id && item.label === last.label && item.detail === last.detail
      && item.group === last.group && item.title === last.title && item.groupHint === last.groupHint
      && item.keywords?.length === last.keywords?.length
      && !item.keywords?.some((word, i) => word !== last.keywords?.[i]);
  })) return previous;
  setPrevious(items);
  return items;
}

export default function CueMeshThread({ mode, messages, pending, enabled, inputEnabled, canCancel, onSend, onCancel, controls, targets: hostTargets, skills: hostSkills, draft, onDraftApplied, composer,
  emptyLabel, emptyAvatar, emptyPrompt, renderAssistantExtension, activity }: {
  mode: ConversationMode;
  messages: Message[];
  pending?: PendingTurn;
  enabled: boolean;
  inputEnabled?: boolean;
  canCancel: boolean;
  onSend: (content: string, context?: TurnContext) => Promise<void>;
  onCancel: () => Promise<void>;
  controls: ReactNode;
  targets?: AgentComposerTargets;
  skills?: AgentComposerSkills;
  composer?: ComposerSource;
  draft?: ChatDraft;
  onDraftApplied: (draft: ChatDraft) => void;
  emptyLabel: string;
  emptyAvatar: ReactNode;
  emptyPrompt?: {label: string; text: string; skill: string};
  renderAssistantExtension?: (messageId: string) => ReactNode;
  activity?: ReactNode;
}) {
  const context = useComposerContext(composer);
  const disabled = !(inputEnabled ?? enabled) || context.sending;
  const canSubmit = enabled && !context.sending && !context.issue;
  const referencesFull = context.references.length >= maxReferences;
  const outgoing = context.choice?.kind === 'target' ? context.choice : undefined;
  const exchanges = composer && hasExchanges(composer);
  const options = composer ? mentionOptions(composer, context) : [];
  const referenceItems = usePickerItems(options.filter(option => !option.selected && !option.blocked));
  const skillItems = usePickerItems(composer?.capabilities.skills ?? []);
  const selectedIds = useMemo(() => context.skill ? [context.skill] : [], [context.skill]);
  const targets = composer && (options.length || context.choice) ? {
    items: referenceItems,
    showButton: false,
    label: exchanges ? '引用会话或交接' : '引用会话',
    emptyLabel: referencesFull ? '已达到本轮会话引用上限' : options.length && !referenceItems.length
      ? '请先移除互斥的已选项。' : exchanges ? '没有匹配的会话、实例或交接' : '没有匹配的可引用会话',
    onSelect: (id?: string) => context.selectMention(options.find(option => option.id === id)),
  } : hostTargets;
  const skills = skillItems.length || context.skill ? {
    items: skillItems,
    selectedIds,
    label: '选择本轮 Skill',
    emptyLabel: context.skill ? '每轮限一个 Skill，请先移除已选项' : '没有匹配的可用 Skill',
    selectionLabel: '本轮已选 Skill',
    removeLabel: '移除',
    maxSelections: 1,
    onSelect: context.selectSkill,
    onRemove: context.removeSkill,
    disabled: disabled || !!outgoing,
  } : hostSkills;
  const placeholder = outgoing ? '填写交接说明（最多 2048 字节）…' : composer
    ? ['描述任务', targets && (exchanges ? '@ 引用或交接' : '@ 引用会话'), !!skillItems.length && '$ 选 Skill'].filter(Boolean).join('，') + '…'
    : targets && skills ? '描述任务，输入 @ 选择实例或 $ 选择 Skill…'
    : targets ? '描述任务，或输入 @ 选择 DCC 实例…'
      : skills ? '描述任务，或输入 $ 选择 Skill…' : '描述任务…';
  const display = useMemo(() => messages.map(message => ({
    id: message.id, role: message.role, content: message.content, publicDetails: message.publicDetails,
    source: message.context?.kind === 'dcc' && typeof message.context.attrs?.display_id === 'string'
      ? message.context.attrs.display_id : message.context?.app,
  })), [messages]);

  return <AgentThread mode={mode} messages={display} pending={pending}
    enabled={canSubmit} inputEnabled={!disabled} onSend={text => context.send(text, onSend)}
    onCancel={canCancel ? onCancel : undefined}
    controls={<>{draft && <ComposerDraft draft={draft} onApplied={onDraftApplied} />}
      {composer && <ComposerAddMenu source={composer} draft={context} disabled={disabled} />}{controls}</>}
    composerContent={<ComposerSelections source={composer} draft={context} disabled={disabled} />}
    onPaste={composer && !disabled ? context.onPaste : undefined}
    onDrop={composer && !disabled ? context.onDrop : undefined}
    targets={targets} skills={skills} labels={{ ...labels, placeholder,
      send: outgoing ? '投递交接给 ' + choiceLabel(outgoing) : labels.send,
      waiting: '正在回复', latest: '回到最新消息' }}
    sendContent={outgoing ? <span className="cm-handoff-send">投递</span> : undefined}
    renderAssistantExtension={renderAssistantExtension} status={activity}
    emptyState={<div className="cm-empty">
      <div className="cm-empty-icon" aria-hidden>{emptyAvatar}</div>
      <h2>{emptyLabel}</h2>{emptyPrompt && <button type="button" className="av-agent-secondary"
        disabled={!canSubmit || !!outgoing || !!pending || (!!context.skill && context.skill !== emptyPrompt.skill)} onClick={() => {
          const question = context.files.length
            ? `${emptyPrompt.text} 如果这一轮附有文件或参考图，也请说明你从附件读到了什么。`
            : emptyPrompt.text;
          void context.send(question, onSend, emptyPrompt.skill).catch(() => {});
        }}>{emptyPrompt.label}</button>}
    </div>} />;
}
