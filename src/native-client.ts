import { dictationCapability, dictationIntent, dictationResult, type DictationTransport } from './dictation.js';
import { allowsRunInput, currentSession, offline, sameRun, scoped, sendContext, type AssistantClient, type ViewState } from './client.js';
import { InputNotSent, runInputRequest, type RunInputRequest } from './run-input.js';
import { composerCapabilities, type TurnContext } from './composer.js';
import { hostPolicy, type HostAppearance } from './conversation/HostTheme.js';
import { validRun } from './presentation.js';
import { ReplyStream, type HostProgress } from './reply-stream.js';
import { workspaceCapability, workspaceId } from './workspace.js';
import { matchesSelection, modelSelection } from './model-selection.js';
import { verifiedLink } from './workbench-link.js';
import { currentLink, type WorkbenchTransport } from './workbench-input.js';
import { conversationPreferences } from './conversation/preferences.js';

/** The four mutations accepted by dcc-assistant-host's WebBridge. Never accept arbitrary native commands. */
export type HostIntent =
  | {type: 'openSession'; sessionId: string}
  | {type: 'createSession'; agentId: string}
  | {type: 'send'; sessionId: string; text: string; context?: TurnContext; mode?: 'coding'}
  | {type: 'cancel'; sessionId: string; runKey: string};

export interface HostTransport {
  read(): Promise<ViewState>;
  workbenchInput?: WorkbenchTransport;
  dictation?: DictationTransport;
  /** Read-only, scoped to a turn already observed in an authoritative snapshot. */
  readProgress?(sessionId: string, runKey: string, attempt?: number): Promise<HostProgress | null>;
  /** Only on explicit generation-capable hosts. Frames must carry `attempt`. */
  progressAttempts?: true;
  dispatch(intent: HostIntent): Promise<unknown>;
  /** Dedicated authenticated host operation, separate from legacy dispatch. */
  postRunInput?(request: RunInputRequest): Promise<unknown>;
  /** Optional separate host capability. Never sent through the four-intent bridge. */
  returnHostFocus?(instanceId: string, destination: string): Promise<void>;
  /** Narrow native directory picker. No path or permission crosses the bridge. */
  chooseWorkspace?(sessionId: string): Promise<void>;
  selectModel?(sessionId: string, modelId: string, expectedModelId: string): Promise<void>;
  clearWorkspace?(sessionId: string, workspaceId: string): Promise<void>;
}
export interface HostMountOptions {
  /** A thin native kit waits for Desktop instead of showing a temporary standalone chat. */
  linked?: boolean;
  /** Immutable application identity supplied by the verified native document bootstrap. */
  surface: string;
  appearance?: HostAppearance;
  /** Only the owning Qt widget supplies this hint. Null resets a prior correction. */
  qtDisplay?: {logicalDpiX: number; devicePixelRatio: number} | null;
}

const identifier = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 256 && !!value.trim();

function nativeView(client: AssistantClient, surface: string, initial: HostAppearance | undefined, value: ViewState): ViewState {
  if (!value || scoped(client, value) !== value || !identifier(value.agent?.id) ||
      !Array.isArray(value.sessions) || !Array.isArray(value.messages)) return offline();
  const {agent, sessionId, pending} = value;
  const sessions = value.sessions.filter(s => s && s.agent_id === agent.id && identifier(s.id) &&
    (s.title == null || typeof s.title === 'string') && typeof s.updated_at === 'string');
  if (sessionId != null && (!identifier(sessionId) || !sessions.some(s => s.id === sessionId))) return offline();
  if (pending && (!sessionId || !identifier(pending.key) || typeof pending.input !== 'string' ||
      typeof pending.text !== 'string' || (pending.userMessageId != null && !identifier(pending.userMessageId)) ||
      (pending.assistantMessageId != null && !identifier(pending.assistantMessageId)))) return offline();
  const matches = (host: HostAppearance) => hostPolicy(host.id)?.id === surface;
  if (value.host && !matches(value.host)) return offline();
  const appearance = value.host ?? (initial && matches(initial) ? initial : undefined);
  const link = !sessionId && !pending && !sessions.length
    ? verifiedLink(value.workbench, client.instanceId, surface) : undefined;
  const messages = sessionId ? value.messages.filter(message => message && identifier(message.id) &&
    (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string') : [];
  return {
    connected: true, instanceId: client.instanceId, host: {...appearance, id: surface},
    ...(link ? {workbench:link} : {}),
    preferences: conversationPreferences(value.preferences),
    agent, sessions, sessionId: sessionId ?? undefined, messages, pending: pending ?? undefined,
    composer: sessionId ? composerCapabilities(value.composer, client.instanceId) : undefined,
    notice: sessionId ? value.notice : undefined, outcome: sessionId ? value.outcome : undefined,
    canCreate: value.canCreate === true, canSend: !!sessionId && !pending && value.canSend === true,
    canSubmitInput: !!client.submitRunInput && value.canSubmitInput === true && !!pending && validRun(pending) &&
      !value.notice && !value.outcome,
    canCancel: !!pending && !value.outcome && value.canCancel === true && validRun(pending),
    workspace: workspaceCapability(value.workspace),
    ...(sessionId && client.selectModel ? {modelSelection: modelSelection(value.modelSelection)} : {}),
    dictation: sessionId && client.dictation ? dictationCapability(value.dictation) : undefined,
    ...(value.reconnected === true && !sessionId && identifier(value.previousSessionId)
      ? {reconnected:true as const, previousSessionId:value.previousSessionId} : {}),
  };
}

// Native polls return fresh JSON. Preserve the snapshot (and open picker) on an idle read.
function sameData(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left)) return Array.isArray(right) && left.length === right.length &&
    left.every((item, index) => sameData(item, right[index]));
  if (Array.isArray(right)) return false;
  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date && right instanceof Date && left.getTime() === right.getTime();
  }
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameData(a[key], b[key]));
}

/** Only explicit native bindings can create this client. Keep reads serialized with mutations. */
export function createHostClient(instanceId: string, bridge: HostTransport, options: HostMountOptions) {
  const policy = hostPolicy(options?.surface);
  if (!identifier(instanceId) || !policy || typeof bridge?.read !== 'function' || typeof bridge.dispatch !== 'function') {
    throw new Error('Invalid host binding');
  }
  const surface = policy.id;
  let snapshot = offline();
  let closed = false;
  let writing = false;
  let inputPending = false;
  let interruptPreflight: (() => void) | undefined;
  let stopGeneration = 0;
  let recorder: {id:string; session:string; agent:string} | undefined;
  const abortRecorder = () => {
    const active = recorder;
    recorder = undefined;
    if (active && bridge.dictation) {
      const stop = dictationIntent('cancel', active.session, active.id);
      if (stop) void bridge.dictation(stop).catch(() => {});
    }
  };
  let reading: Promise<void> | undefined;
  let readingMode: 'snapshot' | 'progress' | 'preflight' | undefined;
  let queuedSnapshot = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const progressAttempts = bridge.progressAttempts === true;
  const replies = new ReplyStream(progressAttempts);
  const retryDelays = [120, 240, 480, 960, 1600, 3000];
  let failedReads = 0;
  const doc = globalThis.document;
  const listeners = new Set<() => void>();
  const publish = (next: ViewState) => {
    if (closed || sameData(next, snapshot)) return;
    if (recorder && (recorder.session !== next.sessionId || recorder.agent !== next.agent?.id ||
        !next.dictation || !next.connected || next.pending)) abortRecorder();
    snapshot = next;
    for (const notify of listeners) notify();
  };
  const schedule = () => {
    clearTimeout(timer);
    if (closed || writing || !listeners.size) return;
    if (doc?.visibilityState === 'hidden') return;
    const delay = snapshot.connected ? replies.delay(snapshot, !!bridge.readProgress)
      : retryDelays[Math.max(0, failedReads - 1)];
    timer = setTimeout(() => void refresh('progress'), delay);
  };
  function visibilityChanged() {
    if (closed || !listeners.size) return;
    clearTimeout(timer);
    if (doc.visibilityState === 'hidden') {
      queuedSnapshot = false;
      abortRecorder();
    } else if (!writing) {
      // The agent continues on the service. Reconcile one complete snapshot,
      // including grants and approvals, before resuming lightweight progress.
      failedReads = 0;
      void refresh();
    }
  }
  function refresh(mode: 'snapshot' | 'progress' | 'preflight' = 'snapshot'): Promise<void> {
    if (closed) return Promise.resolve();
    if (reading) {
      if (mode === 'snapshot' && readingMode !== 'snapshot') queuedSnapshot = true;
      return reading;
    }
    readingMode = mode;
    clearTimeout(timer);
    // The bridge may never settle. Retire only a supplement's own preflight,
    // leaving normal polling and its capability rechecks serialized.
    let retired = false;
    const interrupted = mode === 'preflight' && new Promise<void>(resolve => {
      interruptPreflight = () => {
        retired = true;
        reading = undefined;
        readingMode = undefined;
        queuedSnapshot = false;
        interruptPreflight = undefined;
        resolve();
      };
    });
    const load = Promise.resolve().then(async () => {
      if (closed || retired) return;
      try {
        // Only the timer can use the light path. Actions need a full snapshot.
        if (mode === 'progress' && bridge.readProgress && replies.canRead(snapshot)) {
          const {sessionId, pending} = snapshot;
          const frame = await (progressAttempts
            ? bridge.readProgress(sessionId!, pending!.key, pending!.attempt)
            : bridge.readProgress(sessionId!, pending!.key)).catch(() => null);
          if (closed || !listeners.size) return;
          const update = replies.accept(snapshot, frame);
          if (update) {
            if (snapshot !== update) publish(update);
            if (!frame?.refresh) return;
          }
        }
        const value = await bridge.read();
        if (!closed && !retired) {
          const next = nativeView(client, surface, options.appearance, value);
          failedReads = next.connected ? 0 : Math.min(failedReads + 1, retryDelays.length);
          replies.observe(snapshot, next);
          publish(next);
        }
      } catch {
        if (retired) return;
        failedReads = Math.min(failedReads + 1, retryDelays.length);
        replies.reset();
        publish(offline());
      }
    });
    reading = (interrupted ? Promise.race([load, interrupted]) : load).finally(() => {
      if (retired) return;
      reading = undefined;
      readingMode = undefined;
      interruptPreflight = undefined;
      const shouldRefresh = queuedSnapshot && !closed && !writing && listeners.size > 0 && doc?.visibilityState !== 'hidden';
      queuedSnapshot = false;
      if (shouldRefresh) void refresh('snapshot');
      else schedule();
    });
    return reading;
  }
  function requireBinding(id: string) {
    if (closed || id !== instanceId || !snapshot.connected || !snapshot.agent) throw new InputNotSent('Host disconnected');
    return snapshot.agent;
  }
  type InputIntent = {type:'runInput'; request:RunInputRequest};
  function dispatch(id: string, intent: InputIntent): Promise<unknown>;
  function dispatch(id: string, intent: HostIntent, mode?: 'coding' | 'simple'): Promise<void>;
  async function dispatch(id: string, intent: HostIntent | InputIntent, mode?: 'coding' | 'simple') {
    const rendered = snapshot;
    const agent = requireBinding(id);
    if (writing || recorder || (inputPending && intent.type !== 'cancel')) throw new InputNotSent('Host operation pending');
    const beforeStop = stopGeneration;
    if (intent.type === 'runInput') inputPending = true;
    else writing = true;
    clearTimeout(timer);
    try {
      // A refresh already in progress may have revoked a capability since the UI last rendered.
      if (reading && !(intent.type === 'cancel' && interruptPreflight)) await reading;
      // Progress-only reads do not report revocations or approval fences.
      if (intent.type === 'runInput' && !writing) await refresh('preflight');
      if (requireBinding(id).id !== agent.id || snapshot.sessionId !== rendered.sessionId ||
          ((snapshot.pending || rendered.pending) && !sameRun(snapshot.pending, rendered.pending))) {
        throw new InputNotSent('Host scope changed');
      }
      const session = currentSession(snapshot);
      if (intent.type === 'runInput') {
        const {request} = intent;
        if (writing || stopGeneration !== beforeStop || !bridge.postRunInput || !allowsRunInput(rendered) || !allowsRunInput(snapshot) ||
            session?.id !== request.sessionId || !sameRun(snapshot.pending, {key:request.runKey, attempt:request.attempt})) {
          throw new InputNotSent('Host run input unavailable');
        }
        try { return await bridge.postRunInput(request); }
        finally { if (!writing) await refresh(); }
      }
      const allowed = intent.type === 'cancel'
        ? snapshot.canCancel && session?.id === intent.sessionId && snapshot.pending?.key === intent.runKey
        : !snapshot.pending && (intent.type === 'createSession'
          ? snapshot.canCreate && intent.agentId === agent.id
          : intent.type === 'openSession'
            ? snapshot.sessions.some(s => s.id === intent.sessionId && s.agent_id === agent.id)
            : rendered.canSend && snapshot.canSend && session?.id === intent.sessionId && !!intent.text.trim() && intent.text.length <= 32768);
      if (!allowed) throw new Error('Host operation unavailable');
      if (intent.type === 'cancel') {
        stopGeneration++;
        interruptPreflight?.();
      }
      let outgoing = intent;
      if (intent.type === 'send') {
        const context = sendContext(intent.text, intent.context, snapshot, rendered, mode);
        if (context) outgoing = {...intent, context, ...(context.workspaceId && mode === 'coding' ? {mode} : {})};
      }
      try { await bridge.dispatch(outgoing); }
      finally { await refresh(); }
    } finally {
      if (intent.type === 'runInput') inputPending = false;
      else writing = false;
      schedule();
    }
  }
  const client: AssistantClient = {
    instanceId,
    getSnapshot: () => snapshot,
    subscribe(notify) {
      if (closed) return () => {};
      listeners.add(notify);
      if (listeners.size === 1) {
        doc?.addEventListener?.('visibilitychange', visibilityChanged);
        if (!writing && doc?.visibilityState !== 'hidden') void refresh();
      }
      return () => {
        listeners.delete(notify);
        if (!listeners.size) {
          clearTimeout(timer);
          doc?.removeEventListener?.('visibilitychange', visibilityChanged);
        }
      };
    },
    openSession: (id, sessionId) => dispatch(id, {type:'openSession', sessionId}),
    createSession: (id, agentId) => dispatch(id, {type:'createSession', agentId}),
    send: (id, sessionId, text, context, mode) => dispatch(id, context === undefined
      ? {type:'send', sessionId, text} : {type:'send', sessionId, text, context}, mode),
    cancel: (id, sessionId, runKey) => dispatch(id, {type:'cancel', sessionId, runKey}),
  };
  if (typeof bridge.workbenchInput === 'function') {
    const send = bridge.workbenchInput.bind(bridge);
    client.workbenchInput = async request => {
      const binding = snapshot.workbench;
      if (!binding || closed || writing || !currentLink(client, binding) ||
          request.port !== binding.port || request.webSha256 !== binding.webSha256 ||
          request.version !== binding.version) throw new Error('Workbench connection changed');
      const result = await send(request);
      if (closed || !currentLink(client, binding)) throw new Error('Stale workbench reply');
      return result;
    };
  }
  if (typeof bridge.postRunInput === 'function') {
    client.submitRunInput = async (id, sessionId, run, body) =>
      dispatch(id, {type:'runInput', request:runInputRequest(sessionId, run, body)});
  }
  if (typeof bridge.dictation === 'function') {
    const invoke = bridge.dictation.bind(bridge);
    client.dictation = async input => {
      const {action, sessionId, recordingId, language} = input;
      const agent = requireBinding(instanceId);
      const command = dictationIntent(action, sessionId, recordingId, language);
      if (!command || !snapshot.dictation || snapshot.sessionId !== sessionId ||
          !['start', 'read', 'finish', 'cancel'].includes(action)) throw new Error('Invalid dictation scope');
      if (action === 'start') {
        if (recorder || writing || snapshot.pending || !snapshot.canSend || !language ||
            !snapshot.dictation.languages.includes(language)) throw new Error('Dictation unavailable');
        recorder = {id:recordingId, session:sessionId, agent:agent.id};
      }
      const owner = recorder;
      if (!owner || owner.id !== recordingId || owner.agent !== agent.id || owner.session !== sessionId) {
        throw new Error('Dictation selection changed');
      }
      try {
        const result = dictationResult(await invoke(command), recordingId);
        if (closed || !result || recorder !== owner || snapshot.sessionId !== sessionId ||
            snapshot.agent?.id !== agent.id) throw new Error('Stale dictation result');
        if (['cancelled','ended','error'].includes(result.state)) recorder = undefined;
        return result;
      } catch (err) {
        if (recorder === owner) abortRecorder();
        throw err;
      }
    };
  }
  if (typeof bridge.returnHostFocus === 'function') {
    client.returnHostFocus = async (id, target) => {
      const rendered = snapshot;
      if (reading) await reading;
      requireBinding(id);
      if (writing || target !== policy.focus || rendered.agent?.id !== snapshot.agent?.id ||
          rendered.sessionId !== snapshot.sessionId) throw new Error('Host focus unavailable');
      await bridge.returnHostFocus!(id, policy.focus);
    };
  }
  async function workspaceAction(
    instance: string,
    session: string,
    clear: boolean,
    expected?: string,
  ) {
    const rendered = snapshot;
    if (writing || recorder) throw new Error('Host operation pending');
    writing = true;
    clearTimeout(timer);
    try {
      if (reading) await reading;
      requireBinding(instance);
      if (snapshot.sessionId !== session || snapshot.pending || rendered.pending ||
          snapshot.agent?.id !== rendered.agent?.id ||
          !snapshot.workspace?.supported || !rendered.workspace?.supported ||
          snapshot.workspace.selected?.id !== rendered.workspace.selected?.id) {
        throw new Error('Host workspace unavailable');
      }
      try {
        if (clear) {
          const selected = rendered.workspace.selected?.id;
          if (!bridge.clearWorkspace || !selected || selected !== expected) throw new Error('Host workspace unavailable');
          await bridge.clearWorkspace(session, selected);
        } else {
          if (!bridge.chooseWorkspace) throw new Error('Host workspace unavailable');
          await bridge.chooseWorkspace(session);
        }
      } finally {
        // A native change may have been applied before a response was lost.
        await refresh();
      }
    } finally {
      writing = false;
      schedule();
    }
  }
  if (typeof bridge.selectModel === 'function') {
    client.selectModel = async (instance, session, modelId, expected) => {
      const rendered = snapshot;
      if (writing || recorder || inputPending) throw new Error('Host operation pending');
      writing = true;
      clearTimeout(timer);
      try {
        if (reading) await reading;
        requireBinding(instance);
        if (!bridge.selectModel || snapshot.agent?.id !== rendered.agent?.id ||
            [rendered, snapshot].some(view => view.agent?.id !== rendered.agent?.id ||
              view.sessionId !== session || view.pending || !view.canSend ||
              !matchesSelection(view.modelSelection, expected, modelId))) {
          throw new Error('Host model selection changed');
        }
        try {
          await bridge.selectModel(session, modelId, expected);
        } finally {
          await refresh();
        }
        if (snapshot.agent?.id !== rendered.agent?.id || snapshot.sessionId !== session ||
            snapshot.modelSelection?.current !== modelId) {
          throw new Error('Host model selection not confirmed');
        }
      } finally {
        writing = false;
        schedule();
      }
    };
  }
  if (typeof bridge.chooseWorkspace === 'function') {
    client.chooseWorkspace = (instance, session) => workspaceAction(instance, session, false);
  }
  if (typeof bridge.clearWorkspace === 'function') {
    client.clearWorkspace = (instance, session, id) =>
      workspaceAction(instance, session, true, workspaceId(id));
  }
  return {
    client,
    dispose() {
      closed = true;
      doc?.removeEventListener?.('visibilitychange', visibilityChanged);
      interruptPreflight?.();
      abortRecorder();
      clearTimeout(timer);
      listeners.clear();
      snapshot = offline();
    },
  };
}
