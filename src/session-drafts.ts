/** Text stays in this mount. Files, images, host references and native grants never enter it. */
export interface DraftOwner {
  instanceId: string;
  agentId: string;
  sessionId: string;
}
const ownerKey = (owner: DraftOwner) => JSON.stringify([owner.instanceId, owner.agentId, owner.sessionId]);

/** Maximum characters retained per draft. Inputs cap at this value so the limit is visible. */
export const maxDraftChars = 65536;

export class SessionDrafts {
  private readonly values = new Map<string, string>();
  private readonly capacity = 16;

  read(owner: DraftOwner): string {
    return this.values.get(ownerKey(owner)) ?? '';
  }
  /**
   * Replace a draft only after the new value validates. An over-limit write leaves the
   * existing draft intact, so a single overlong keystroke can never silently clear it.
   * Returns whether the draft now holds `text`.
   */
  write(owner: DraftOwner, text: string): boolean {
    const key = ownerKey(owner);
    if (!text) {
      this.values.delete(key);
      return true;
    }
    if (text.length > maxDraftChars) return false;
    if (this.values.size >= this.capacity && !this.values.has(key)) {
      this.values.delete(this.values.keys().next().value!);
    }
    this.values.set(key, text);
    return true;
  }
  /**
   * Resolve a recovery intent against the latest snapshot. Returns the destination owner
   * only when a fresh, empty, same-instance/agent replacement session is visible. The
   * caller keeps the intent until this succeeds or the user cancels it.
   */
  recoveryDestination(
    source: DraftOwner,
    snapshot: { connected: boolean; instanceId: string; agentId?: string; sessionId?: string; hasMessages: boolean; pending: boolean },
  ): DraftOwner | undefined {
    const {connected, instanceId, agentId, sessionId, hasMessages, pending} = snapshot;
    if (!connected || !sessionId || !agentId || hasMessages || pending) return;
    if (sessionId === source.sessionId || instanceId !== source.instanceId || agentId !== source.agentId) return;
    return {instanceId, agentId, sessionId};
  }
  /** An explicit user action may recover unsent text into an empty replacement session. */
  move(source: DraftOwner, destination: DraftOwner): string | undefined {
    if (source.instanceId !== destination.instanceId || source.agentId !== destination.agentId ||
        source.sessionId === destination.sessionId || this.read(destination)) return;
    const text = this.read(source);
    if (!text) return;
    this.write(source, '');
    this.write(destination, text);
    return text;
  }
}
