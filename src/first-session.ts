import type { AssistantClient, ViewState } from './client.js';
import { scoped } from './client.js';

/**
 * A new, empty native grant needs a real session before the Desktop composer
 * can discover its projects, attachments and models. A reconnect never retries
 * a create, transfers a draft or sends a message.
 *
 * Claim history is retained for the lifetime of each AssistantClient so a
 * component remount cannot automatically retry an unknown create outcome.
 */
const seen = new WeakSet<AssistantClient>();

export class FirstSession {
  claim(client: AssistantClient | undefined, rendered: ViewState): boolean {
    if (!client || seen.has(client) || !rendered.connected || !rendered.agent || rendered.workbench) return false;
    const current = scoped(client, client.getSnapshot());
    if (!current.connected || current.workbench || current.agent?.id !== rendered.agent.id ||
        current.instanceId !== rendered.instanceId) return false;
    if ([current, rendered].some(state => state.sessionId || state.previousSessionId ||
        state.sessions.length || state.messages.length || state.pending || state.outcome || state.notice)) {
      seen.add(client);
      return false;
    }
    if (!current.canCreate || !rendered.canCreate) return false;
    seen.add(client);
    return true;
  }
}
