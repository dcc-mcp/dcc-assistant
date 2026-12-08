import { createRoot } from 'react-dom/client';
import { Assistant } from './Assistant.js';
import type { AssistantClient } from './client.js';
export type { AssistantClient, ViewState, Agent, Session, Message } from './client.js';
export type { PublicDetail, HostNotice, ConversationMode } from './presentation.js';
export function mountAssistant(container: Element, client?: AssistantClient) {
  const root = createRoot(container);
  root.render(<Assistant client={client} />);
  return () => root.unmount();
}
