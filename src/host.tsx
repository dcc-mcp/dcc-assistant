import './embedded-web-compat.js';
import { createRoot } from 'react-dom/client';
import { Assistant } from './Assistant.js';
import type { AssistantClient } from './client.js';
import { createHostClient, type AssistantHostTransport } from './host-client.js';
import type { AssistantSurface } from './host-presentation.js';
export type { AssistantClient, ViewState, Agent, Session, Message } from './client.js';
export type { AssistantHostTransport, HostIntent } from './host-client.js';
export type { PublicDetail, HostNotice, ConversationMode } from './presentation.js';
export type { AssistantSurface } from './host-presentation.js';
export type { ComposerCapabilities, TurnContext } from './composer.js';
export type { HandoffInstance, HandoffTarget, IncomingHandoff, HandoffReceipt } from './handoff.js';

const mounts = new WeakMap<Element, { close: () => void; connected: boolean }>();

export function mountAssistant(container: Element, client?: AssistantClient) {
  return mount(container, client);
}

function mount(container: Element, client?: AssistantClient, dispose?: () => void, surface?: AssistantSurface) {
  const previous = mounts.get(container);
  if (previous?.connected && !client) return () => {};
  previous?.close();
  const root = createRoot(container);
  const current = {
    connected: !!client,
    close() {
      if (mounts.get(container) !== current) return;
      mounts.delete(container);
      root.unmount();
      dispose?.();
    },
  };
  mounts.set(container, current);
  root.render(<Assistant client={client} surface={surface} />);
  return current.close;
}

/** The native host passes a transport confined to one authorized instance. */
export function mountHostAssistant(
  container: Element,
  instanceId: string,
  transport: AssistantHostTransport,
  options?: { surface?: AssistantSurface },
) {
  const connection = createHostClient(instanceId, transport);
  return mount(container, connection.client, connection.dispose, options?.surface);
}
