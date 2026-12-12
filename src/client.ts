import type { PublicDetail, HostNotice } from './presentation.js';
import type { AgentPendingTurn } from './agent-ui/thread.js';
import { checkHandoffTurn, type ComposerCapabilities, type TurnContext } from './composer.js';

/** Presentation contract: the trusted host, not this page, owns auth, lifetime and authorization. */
export interface Agent { id: string; name?: string | null }
export interface Session { id: string; agent_id: string; title?: string | null; updated_at: string }
export interface Message { id: string; role: string; content: string; publicDetails?: readonly PublicDetail[]; context?: { kind?: string; app?: string; attrs?: Record<string, unknown> } }
export interface ViewState {
  connected: boolean;
  instanceId: string;
  agent?: Agent;
  sessions: readonly Session[];
  sessionId?: string;
  messages: Message[];
  pending?: AgentPendingTurn;
  /** Pre-approved, safe user-facing notice; supplied by the owning host for the current session. */
  notice?: HostNotice;
  canSend: boolean;
  canCancel: boolean;
  canCreate: boolean;
  composer?: ComposerCapabilities;
}
export interface AssistantClient {
  /** Immutable for the lifetime of the mount. A host change requires unmount/remount. */
  readonly instanceId: string;
  getSnapshot(): ViewState;
  subscribe(onChange: () => void): () => void;
  openSession(instanceId: string, id: string): Promise<void>;
  createSession(instanceId: string, agentId: string): Promise<void>;
  send(instanceId: string, sessionId: string, text: string, context?: TurnContext): Promise<void>;
  cancel(instanceId: string, sessionId: string, runKey: string): Promise<void>;
}
const empty: ViewState = Object.freeze({ connected: false, instanceId: '', sessions: [], messages: [], canSend: false, canCancel: false, canCreate: false });
export const offline = () => empty;
export function scoped(client: AssistantClient | undefined, view: ViewState): ViewState {
  return client && typeof client.instanceId === 'string' && client.instanceId.trim() && view.connected === true && view.instanceId === client.instanceId && view.agent?.id ? view : empty;
}
export function currentSession(view: ViewState) {
  return view.connected && view.sessionId ? view.sessions.find(s => s.id === view.sessionId && s.agent_id === view.agent?.id) : undefined;
}
export type Intent = {kind: 'send'; text: string; context?: TurnContext} | {kind: 'cancel'} | {kind: 'open'; id: string} | {kind: 'create'};
/** Re-check against the latest snapshot; do not send a stale composer to a new conversation. */
export async function act(client: AssistantClient | undefined, rendered: ViewState, intent: Intent): Promise<void> {
  const latest = client && scoped(client, client.getSnapshot());
  if (!client || !latest?.connected || !latest.agent || !rendered.connected || rendered.instanceId !== latest.instanceId || rendered.agent?.id !== latest.agent.id || rendered.sessionId !== latest.sessionId) throw new Error('会话连接已更改，请重试。');
  const instance = latest.instanceId, session = currentSession(latest);
  if (intent.kind === 'cancel' && session && latest.canCancel === true && latest.pending?.key && latest.pending.key === rendered.pending?.key) return client.cancel(instance, session.id, latest.pending.key);
  if (!latest.pending && !rendered.pending) {
    if (intent.kind === 'create' && latest.canCreate === true) return client.createSession(instance, latest.agent.id);
    if (intent.kind === 'open' && latest.sessions.some(s => s.id === intent.id && s.agent_id === latest.agent?.id)) return client.openSession(instance, intent.id);
    if (intent.kind === 'send' && session && latest.canSend === true && intent.text.trim()) {
      if (!intent.context) return client.send(instance, session.id, intent.text.trim());
      const context = checkHandoffTurn(intent.text, intent.context, instance, latest.composer, rendered.composer);
      if (!latest.composer) throw new Error('当前宿主不支持引用或附件。');
      return client.send(instance, session.id, intent.text.trim(), context);
    }
  }
  throw new Error('当前会话不允许此操作。');
}
