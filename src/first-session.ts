import type { AssistantClient, ViewState } from './client.js';
import { scoped } from './client.js';

/**
 * A new, empty native grant needs a real session before the Desktop composer
 * can discover its projects, attachments and models. A reconnect never retries
 * a create, transfers a draft or sends a message.
 */
export class FirstSession {
  private readonly seen = new WeakSet<AssistantClient>();

  claim(client: AssistantClient | undefined, rendered: ViewState): boolean {
    if (!client || this.seen.has(client) || !rendered.connected || !rendered.agent) return false;
    const current = scoped(client, client.getSnapshot());
    if (!current.connected || current.agent?.id !== rendered.agent.id ||
        current.instanceId !== rendered.instanceId) return false;
    if ([current, rendered].some(state => state.sessionId || state.previousSessionId ||
        state.sessions.length || state.messages.length || state.pending || state.outcome || state.notice)) {
      this.seen.add(client);
      return false;
    }
    if (!current.canCreate || !rendered.canCreate) return false;
    this.seen.add(client);
    return true;
  }
}
