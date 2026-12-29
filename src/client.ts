import type { DictationCapability, DictationTransport } from './dictation.js';
import type { ConversationPreferences } from './conversation/preferences.js';
import { hostPolicy, type HostAppearance, type HostSpecialty } from './conversation/HostTheme.js';
import type { PublishedImage } from './conversation/images.js';
import type { PublicDetail, HostNotice, TranscriptBlock } from './presentation.js';
import { validRun, type RunIdentity } from './presentation.js';
import type { AgentPendingTurn } from './agent-ui/thread.js';
import type { AssistantProfile, RunOutcome, RunPhase } from './brand/portrait.js';
import { checkedInspection, checkedTurn, composerSource, type ComposerCapabilities, type TurnContext } from './composer.js';
import { checkedWorkspace, type WorkspaceCapability } from './workspace.js';
import { checkedInputBody, inputReceipt, InputNotSent, type RunInputBody } from './run-input.js';
import { matchesSelection, type ModelSelection } from './model-selection.js';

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
  workbench?: import('./workbench-link.js').WorkbenchBinding;
  connected: boolean;
  instanceId: string;
  agent?: Agent;
  /** The embedding application, independent of chat history and selected tool targets. */
  host?: HostAppearance;
  /** Display defaults from the local workbench. They never grant a capability. */
  preferences?: ConversationPreferences;
  sessions: readonly Session[];
  sessionId?: string;
  messages: Message[];
  pending?: AgentPendingTurn & { phase?: RunPhase };
  /** Host-confirmed outcome for the current session. Clear on a new run or session change. */
  outcome?: RunOutcome;
  /** Pre-approved, safe user-facing notice; supplied by the owning host for the current session. */
  notice?: HostNotice;
  canSend: boolean;
  /** Independent grant for text on the current pending attempt only. */
  canSubmitInput?: boolean;
  canCancel: boolean;
  canCreate: boolean;
  /** Opt-in, session-scoped capabilities. An absent composer retains plain text sends. */
  composer?: ComposerCapabilities;
  modelSelection?: ModelSelection;
  /** Trusted host advertisement for the optional Code-mode workspace picker. */
  workspace?: WorkspaceCapability;
  dictation?: DictationCapability;
  /** Read-only continuity hint. Does not transfer a session, run or capability. */
  previousSessionId?: string;
  reconnected?: true;
}
export interface AssistantClient {
  /** Immutable for the lifetime of the mount. A host change requires unmount/remount. */
  readonly instanceId: string;
  workbenchInput?: import('./workbench-input.js').WorkbenchTransport;
  dictation?: DictationTransport;
  getSnapshot(): ViewState;
  /** An optional, narrow native focus handoff. The host validates the destination. */
  returnHostFocus?(instanceId: string, destination: string): Promise<void>;
  chooseWorkspace?(instanceId: string, sessionId: string): Promise<void>;
  selectModel?(instanceId: string, sessionId: string, modelId: string, expectedModelId: string): Promise<void>;
  clearWorkspace?(instanceId: string, sessionId: string, workspaceId: string): Promise<void>;
  subscribe(onChange: () => void): () => void;
  openSession(instanceId: string, id: string): Promise<void>;
  createSession(instanceId: string, agentId: string): Promise<void>;
  send(instanceId: string, sessionId: string, text: string, context?: TurnContext, mode?: 'coding' | 'simple'): Promise<void>;
  submitRunInput?(instanceId: string, sessionId: string, run: RunIdentity, body: RunInputBody): Promise<unknown>;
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
/** A host able to change a workspace in either direction owns workspace mode isolation. */
export function canManageWorkspace(client: AssistantClient | undefined) {
  return !!client && (!!client.chooseWorkspace || !!client.clearWorkspace);
}
export function sameRun(a?: RunIdentity, b?: RunIdentity) {
  return !!a && !!b && validRun(a) && validRun(b) && a.key === b.key && a.attempt === b.attempt;
}
export function currentComposer(view: ViewState) {
  return composerSource(view.composer, view.sessions, currentSession(view), view.instanceId);
}
export function sendContext(text: string, context: TurnContext | undefined, latest: ViewState,
  rendered: ViewState, mode = 'simple') {
  const source = currentComposer(latest);
  const checked = checkedTurn(text, context, source, latest === rendered ? source : currentComposer(rendered));
  const workspace = checkedWorkspace(context?.workspaceId, mode, latest.workspace, rendered.workspace);
  const inspection = checkedInspection(context?.inspection, context?.skillIds[0], source,
    latest === rendered ? source : currentComposer(rendered),
    Boolean(context && (context.handoffTargetId || context.handoffId)));
  return checked ? {...checked,
    ...(workspace && {workspaceId: workspace}),
    ...(inspection && {inspection}),
  } : undefined;
}
export type Intent =
  | {kind: 'send'; text: string; context?: TurnContext; mode?: 'coding' | 'simple'}
  | {kind: 'cancel'}
  | {kind: 'open'; id: string}
  | {kind: 'create'}
  | {kind: 'returnFocus'}
  | {kind: 'chooseWorkspace'}
  | {kind: 'selectModel'; modelId: string; expectedModelId: string}
  | {kind: 'clearWorkspace'; workspaceId: string};
function checkedView(client: AssistantClient | undefined, rendered: ViewState) {
  const latest = client && scoped(client, client.getSnapshot());
  if (!client || !latest?.connected || !latest.agent || !rendered.connected || rendered.instanceId !== latest.instanceId || rendered.agent?.id !== latest.agent.id || rendered.sessionId !== latest.sessionId ||
      hostPolicy(rendered.host?.id)?.id !== hostPolicy(latest.host?.id)?.id) throw new InputNotSent('会话连接已更改，请重试。');
  return {client, latest, agent:latest.agent};
}

export function allowsRunInput(view: ViewState) {
  return view.canSubmitInput === true && !!currentSession(view) && !!view.pending && validRun(view.pending) &&
    !view.notice && !view.outcome;
}

export async function submitRunInput(binding: AssistantClient | undefined, rendered: ViewState, body: RunInputBody) {
  const {client, latest} = checkedView(binding, rendered);
  const run = latest.pending;
  if (!client.submitRunInput || !run || !allowsRunInput(rendered) || !allowsRunInput(latest) ||
      !sameRun(rendered.pending, run)) throw new InputNotSent('Run input unavailable');
  const receipt = await client.submitRunInput(latest.instanceId, latest.sessionId!,
    {key:run.key, attempt:run.attempt}, checkedInputBody(body));
  return inputReceipt(receipt, run.key);
}

/** Re-check against the latest snapshot; do not send a stale composer to a new conversation. */
export async function act(binding: AssistantClient | undefined, rendered: ViewState, intent: Intent): Promise<void> {
  const {client, latest, agent} = checkedView(binding, rendered);
  const instance = latest.instanceId, session = currentSession(latest);
  if (intent.kind === 'returnFocus') {
    const host = hostPolicy(latest.host?.id);
    if (host && client.returnHostFocus) {
      return client.returnHostFocus(instance, host.focus);
    }
    throw new Error('宿主焦点已更改。');
  }
  if (intent.kind === 'selectModel') {
    const {modelId, expectedModelId} = intent;
    if (!session || !client.selectModel || latest.pending || rendered.pending || !rendered.canSend || !latest.canSend ||
        !matchesSelection(rendered.modelSelection, expectedModelId, modelId) ||
        !matchesSelection(latest.modelSelection, expectedModelId, modelId)) {
      throw new Error('会话或可用模型已更改，请重新选择。');
    }
    return client.selectModel(instance, session.id, modelId, expectedModelId);
  }
  if (intent.kind === 'chooseWorkspace' || intent.kind === 'clearWorkspace') {
    if (latest.pending || rendered.pending || !session) throw new Error('生成中无法更改工作区。');
    if (!latest.workspace?.supported || !rendered.workspace?.supported) throw new Error('宿主不支持工作区选择。');
    if (intent.kind === 'chooseWorkspace') {
      if (!client.chooseWorkspace) throw new Error('宿主不支持工作区选择。');
      return client.chooseWorkspace(instance, session.id);
    }
    const id = rendered.workspace.selected?.id;
    if (!client.clearWorkspace || !id || id !== intent.workspaceId ||
        latest.workspace.selected?.id !== id) throw new Error('工作区已更改，请重新选择。');
    return client.clearWorkspace(instance, session.id, id);
  }
  if (intent.kind === 'cancel' && session && latest.canCancel === true && !latest.outcome && !rendered.outcome && latest.pending &&
      sameRun(latest.pending, rendered.pending)) return client.cancel(instance, session.id, latest.pending.key);
  if (!latest.pending && !rendered.pending) {
    if (intent.kind === 'create' && latest.canCreate === true) return client.createSession(instance, agent.id);
    if (intent.kind === 'open' && latest.sessions.some(s => s.id === intent.id && s.agent_id === latest.agent?.id)) return client.openSession(instance, intent.id);
    if (intent.kind === 'send' && session && latest.canSend === true && rendered.canSend === true && intent.text.trim()) {
      // Preserve indentation and trailing line breaks in code and pasted snippets.
      const text = intent.mode === 'coding' || /[\r\n]/.test(intent.text) ? intent.text : intent.text.trim();
      const context = sendContext(text, intent.context, latest, rendered, intent.mode);
      if (context?.workspaceId) return client.send(instance, session.id, text, context, intent.mode);
      return context ? client.send(instance, session.id, text, context) : client.send(instance, session.id, text);
    }
  }
  throw new Error('当前会话不允许此操作。');
}
