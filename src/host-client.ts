import {currentSession, offline, scoped, type AssistantClient, type ViewState} from './client.js';
import { checkHandoffTurn, type TurnContext } from './composer.js';
import { hasHandoff } from './handoff.js';

export type HostIntent =
  | {type: 'openSession'; sessionId: string}
  | {type: 'createSession'; agentId: string}
  | {type: 'send'; sessionId: string; text: string; context?: TurnContext}
  | {type: 'cancel'; sessionId: string; runKey: string};

export interface AssistantHostTransport {
  read(): Promise<ViewState>;
  dispatch(intent: HostIntent): Promise<void>;
}

// The host sends fresh JSON objects on every read. Unchanged conversations
// should retain their React snapshot even when an idle host keeps polling.
function sameData(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left)) {
    return Array.isArray(right) && left.length === right.length
      && left.every((item, i) => sameData(item, right[i]));
  }
  if (Array.isArray(right)) return false;
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && sameData(a[key], b[key]));
}

export function createHostClient(instanceId: string, transport: AssistantHostTransport) {
  let view = offline();
  let disposed = false;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = false;
  let reading = false;
  const listeners = new Set<() => void>();

  const update = (next: ViewState) => {
    if (sameData(view, next)) return;
    view = next;
    listeners.forEach(listener => listener());
  };

  const poll = async () => {
    if (disposed || pending || reading) return;
    reading = true;
    const observedGeneration = generation;
    try {
      const next = await transport.read();
      if (!disposed && generation === observedGeneration && !pending) {
        update(next ? scoped(client, next) : offline());
      }
    } catch {
      if (!disposed && generation === observedGeneration && !pending) update(offline());
    } finally {
      reading = false;
      if (!disposed && !pending) {
        // Refresh after a completed edit even if it raced this response.
        // Keep idle reads within the native identity sample's two-second lifetime.
        const interval = view.connected && !view.pending ? 1200 : 750;
        timer = setTimeout(poll, observedGeneration === generation ? interval : 0);
      }
    }
  };

  const dispatch = async (target: string, intent: HostIntent) => {
    if (disposed || pending || target !== instanceId || !view.connected) {
      throw new Error('会话连接已更改，请重试。');
    }
    if (intent.type === 'send' && intent.context && hasHandoff(intent.context)) {
      if (currentSession(view)?.id !== intent.sessionId || view.canSend !== true || view.pending || !intent.text.trim()) {
        throw new Error('当前会话不可发送。');
      }
      const context = checkHandoffTurn(intent.text, intent.context, instanceId, view.composer, view.composer);
      intent = {...intent, context};
    }
    pending = true;
    clearTimeout(timer);
    generation++;
    try {
      await transport.dispatch(intent);
    } finally {
      generation++;
      pending = false;
      void poll();
    }
  };

  const client: AssistantClient = {
    instanceId,
    getSnapshot: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    openSession: (target, sessionId) => dispatch(target, {type: 'openSession', sessionId}),
    createSession: (target, agentId) => dispatch(target, {type: 'createSession', agentId}),
    send: (target, sessionId, text, context) => dispatch(target, context
      ? {type: 'send', sessionId, text, context}
      : {type: 'send', sessionId, text}),
    cancel: (target, sessionId, runKey) => dispatch(target, {type: 'cancel', sessionId, runKey}),
  };
  void poll();

  return {
    client,
    dispose() {
      disposed = true;
      clearTimeout(timer);
      update(offline());
      listeners.clear();
    },
  };
}
