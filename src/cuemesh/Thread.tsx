import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useAui } from '@assistant-ui/react';
import { AgentThread, type AgentPendingTurn, type ComposerBehavior } from '../agent-ui/thread.js';
import type { AgentComposerSkills, AgentComposerTargets } from '../agent-ui/composer-targets.js';
import type { Message } from '../client.js';
import { isBusyState, personaLabels, personaState } from '../brand/portrait.js';
import type { PersonaState } from '../conversation/Persona.js';
import type { ConversationMode } from '../presentation.js';
type ChatDraft = { prompt: string };

export type PendingTurn = AgentPendingTurn;

const labels = {
  history: 'DCC Buddy 对话记录', input: 'DCC Buddy 消息',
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

export default function CueMeshThread({ mode, messages, pending, sessionId, runState, hasAlert, enabled, inputEnabled, canCancel, onSend, onCancel, controls, targets, skills, draft, onDraftApplied,
  emptyLabel, emptyAvatar, renderAssistantExtension, activity, composerBehavior }: {
  composerBehavior?: ComposerBehavior;
  mode: ConversationMode;
  sessionId?: string;
  runState?: PersonaState;
  hasAlert?: boolean;
  messages: Message[];
  pending?: PendingTurn;
  enabled: boolean;
  inputEnabled?: boolean;
  canCancel: boolean;
  onSend: (content: string) => Promise<void>;
  onCancel: () => Promise<void>;
  controls: ReactNode;
  targets?: AgentComposerTargets;
  skills?: AgentComposerSkills;
  draft?: ChatDraft;
  onDraftApplied: (draft: ChatDraft) => void;
  emptyLabel: string;
  emptyAvatar: ReactNode;
  renderAssistantExtension?: (messageId: string) => ReactNode;
  activity?: ReactNode;
}) {
  const placeholder = targets && skills ? '描述任务，输入 @ 选择实例或 $ 选择 Skill…'
    : targets ? '描述任务，或输入 @ 选择 DCC 实例…'
      : skills ? '描述任务，或输入 $ 选择 Skill…' : '描述任务…';
  const state = runState ?? personaState({pending, messages, sessionId});
  const display = useMemo(() => messages.map(message => ({
    id: message.id, role: message.role, content: message.content, images: message.images, publicDetails: message.publicDetails,
    source: message.context?.kind === 'dcc' && typeof message.context.attrs?.display_id === 'string'
      ? message.context.attrs.display_id : message.context?.app,
  })), [messages]);

  return <AgentThread mode={mode} composerBehavior={composerBehavior} messages={display} pending={pending}
    sessionId={sessionId} runBusy={!hasAlert && isBusyState(state)}
    enabled={enabled} inputEnabled={inputEnabled} onSend={onSend} onCancel={canCancel ? onCancel : undefined}
    controls={!draft && !controls ? null : <>{draft && <ComposerDraft draft={draft} onApplied={onDraftApplied} />}{controls}</>}
    targets={targets} skills={skills} labels={{ ...labels, placeholder,
      waiting: hasAlert ? '' : personaLabels[state], latest: '回到最新消息' }}
    renderAssistantExtension={renderAssistantExtension} status={activity}
    emptyState={<div className="cm-empty">
      <div className="cm-empty-icon" aria-hidden>{emptyAvatar}</div>
      <h2>{emptyLabel}</h2>
    </div>} />;
}
