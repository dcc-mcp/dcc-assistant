import { hostPolicy, type HostAppearance, type HostSpecialty } from './conversation/HostTheme.js';
import type { PublishedImage } from './conversation/images.js';
import type { PublicDetail, HostNotice, TranscriptBlock } from './presentation.js';
import { validRun, type RunIdentity } from './presentation.js';
import type { AgentPendingTurn } from './agent-ui/thread.js';
import type { AssistantProfile, RunOutcome, RunPhase } from './brand/portrait.js';
import { checkedTurn, composerSource, type ComposerCapabilities, type TurnContext } from './composer.js';

/** Presentation contract: the trusted host, not this page, owns auth, lifetime and authorization. */
export interface Agent {
  id: string;
  name?: string | null;
  /** Explicit Studio selection takes precedence over the agent's identity. */
  profile?: AssistantProfile;
  /** Explicit host role. The selected portrait must not change permissions or routing. */
  role?: HostSpecialty;
  /** Optional host-approved user avatar, published as raster bytes only. */
  avatar?: PublishedImage | AssistantProfile;
  skin?: AssistantProfile;
}
export interface Session { id: string; agent_id: string; title?: string | null; updated_at: string }
export interface Message { id: string; role: string; content: string; run_id?: string; attempt?: number; blocks?: readonly TranscriptBlock[]; images?: readonly PublishedImage[]; publicDetails?: readonly PublicDetail[]; context?: { kind?: string; app?: string; attrs?: Record<string, unknown> } }
export interface ViewState {
  connected: boolean;
  instanceId: string;
  agent?: Agent;
  /** The embedding application, independent of chat history and selected tool targets. */
  host?: HostAppearance;
  sessions: readonly Session[];
  sessionId?: string;
  messages: Message[];
  pending?: AgentPendingTurn & { phase?: RunPhase };
  /** Host-confirmed outcome for the current session. Clear on a new run or session change. */
  outcome?: RunOutcome;
  /** Pre-approved, safe user-facing notice; supplied by the owning host for the current session. */
  notice?: HostNotice;
  canSend: boolean;
  canCancel: boolean;
  canCreate: boolean;
  /** Opt-in, session-scoped capabilities. An absent composer retains plain text sends. */
  composer?: ComposerCapabilities;
}
export interface AssistantClient {
  /** Immutable for the lifetime of the mount. A host change requires unmount/remount. */
  readonly instanceId: string;
  getSnapshot(): ViewState;
  /** An optional, narrow native focus handoff. The host validates the destination. */
  returnHostFocus?(instanceId: string, destination: string): Promise<void>;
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
export function sameRun(a?: RunIdentity, b?: RunIdentity) {
  return !!a && !!b && validRun(a) && validRun(b) && a.key === b.key && a.attempt === b.attempt;
}
export function currentComposer(view: ViewState) {
  return composerSource(view.composer, view.sessions, currentSession(view), view.instanceId);
}
export function sendContext(text: string, context: TurnContext | undefined, latest: ViewState, rendered: ViewState) {
  const source = currentComposer(latest);
  return checkedTurn(text, context, source, latest === rendered ? source : currentComposer(rendered));
}
export type Intent = {kind: 'send'; text: string; context?: TurnContext} | {kind: 'cancel'} | {kind: 'open'; id: string} | {kind: 'create'} | {kind: 'returnFocus'};
/** Re-check against the latest snapshot; do not send a stale composer to a new conversation. */
export async function act(client: AssistantClient | undefined, rendered: ViewState, intent: Intent): Promise<void> {
  const latest = client && scoped(client, client.getSnapshot());
  if (!client || !latest?.connected || !latest.agent || !rendered.connected || rendered.instanceId !== latest.instanceId || rendered.agent?.id !== latest.agent.id || rendered.sessionId !== latest.sessionId ||
      hostPolicy(rendered.host?.id)?.id !== hostPolicy(latest.host?.id)?.id) throw new Error('会话连接已更改，请重试。');
  const instance = latest.instanceId, session = currentSession(latest);
  if (intent.kind === 'returnFocus') {
    const host = hostPolicy(latest.host?.id);
    if (host && client.returnHostFocus) {
      return client.returnHostFocus(instance, host.focus);
    }
    throw new Error('宿主焦点已更改。');
  }
  if (intent.kind === 'cancel' && session && latest.canCancel === true && !latest.outcome && !rendered.outcome && latest.pending &&
      sameRun(latest.pending, rendered.pending)) return client.cancel(instance, session.id, latest.pending.key);
  if (!latest.pending && !rendered.pending) {
    if (intent.kind === 'create' && latest.canCreate === true) return client.createSession(instance, latest.agent.id);
    if (intent.kind === 'open' && latest.sessions.some(s => s.id === intent.id && s.agent_id === latest.agent?.id)) return client.openSession(instance, intent.id);
    if (intent.kind === 'send' && session && latest.canSend === true && rendered.canSend === true && intent.text.trim()) {
      const text = intent.text.trim();
      const context = sendContext(text, intent.context, latest, rendered);
      return context ? client.send(instance, session.id, text, context) : client.send(instance, session.id, text);
    }
  }
  throw new Error('当前会话不允许此操作。');
}
