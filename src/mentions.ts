import { isReferenceImage, maxReferences, referenceOption, type ComposerSource } from './composer.js';
import {
  handoffConflict, incomingScope, targetScope,
  type HandoffChoice, type HandoffInstance,
} from './handoff.js';
import type { AgentTarget } from '@auroraview/agent-ui/composer-targets';

export type MentionChoice = {kind: 'reference'; id: string} | HandoffChoice;

export interface MentionOption extends AgentTarget {
  choice: MentionChoice;
  selected: boolean;
  blocked?: string;
}

interface MentionDraft {
  references: readonly string[];
  files: readonly File[];
  skill?: string;
  choice?: HandoffChoice;
}

export function hasExchanges(source: ComposerSource) {
  const {targets, handoffs} = source.capabilities;
  return !!(targets?.length || handoffs?.length);
}

export function instanceLabel(label: string, instance: HandoffInstance) {
  const pid = 'PID ' + instance.pid;
  return label.endsWith(pid) ? label : `${label} · ${pid}`;
}

export function choiceLabel(choice: HandoffChoice) {
  return instanceLabel(choice.item.label, choice.kind === 'target' ? choice.item : choice.item.source);
}

// The two pickers share projection, ordering and restrictions. UI identifiers
// are namespaced because a broker UUID may also be a valid session identifier.
export function mentionOptions(source: ComposerSource, draft: MentionDraft): MentionOption[] {
  const {targets = [], handoffs = []} = source.capabilities;
  const grouped = hasExchanges(source);
  const references = source.references.map(item => {
    const selected = draft.references.includes(item.id);
    return {
      ...referenceOption(item),
      id: 'session:' + item.id,
      group: grouped ? '引用会话' : undefined,
      choice: {kind: 'reference' as const, id: item.id},
      selected,
      blocked: draft.choice ? '请先移除交接。' : !selected && draft.references.length >= maxReferences
        ? '已达到本轮会话引用上限' : undefined,
    };
  });

  function exchange(choice: HandoffChoice): MentionOption {
    const peer = choice.kind === 'target' ? choice.item : choice.item.source;
    const {id, detail} = choice.item;
    const label = choiceLabel(choice);
    const group = choice.kind === 'target' ? '发给实例' : '收到的交接';
    const blocked = handoffConflict(choice.kind, draft.references.length, draft.skill ? 1 : 0,
      draft.files.length, draft.files.some(isReferenceImage));
    return {
      choice, group, label, blocked, groupHint: choice.kind === 'target' ? targetScope : incomingScope,
      id: choice.kind + ':' + id,
      selected: draft.choice?.kind === choice.kind && draft.choice.item.id === id,
      detail,
      keywords: [peer.dccType, peer.instanceId],
      title: [label, detail, peer.instanceId].filter(Boolean).join('\n'),
    };
  }

  return [
    ...references,
    ...targets.map(item => exchange({kind: 'target', item})),
    ...handoffs.map(item => exchange({kind: 'handoff', item})),
  ];
}
