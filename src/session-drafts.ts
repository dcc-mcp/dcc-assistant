/** Text stays in this mount. Files, images, host references and native grants never enter it. */
export interface DraftOwner {
  instanceId: string;
  agentId: string;
  sessionId: string;
}
const ownerKey = (owner: DraftOwner) => JSON.stringify([owner.instanceId, owner.agentId, owner.sessionId]);

export class SessionDrafts {
  private readonly values = new Map<string, string>();
  private readonly capacity = 16;

  read(owner: DraftOwner): string {
    return this.values.get(ownerKey(owner)) ?? '';
  }
  write(owner: DraftOwner, text: string) {
    const key = ownerKey(owner);
    this.values.delete(key);
    if (!text || text.length > 65536) return;
    if (this.values.size >= this.capacity) this.values.delete(this.values.keys().next().value!);
    this.values.set(key, text);
  }
  /** An explicit user action may recover unsent text into an empty replacement session. */
  move(source: DraftOwner, destination: DraftOwner): string | undefined {
    if (source.instanceId !== destination.instanceId || source.agentId !== destination.agentId ||
        source.sessionId === destination.sessionId || this.read(destination)) return;
    const text = this.read(source);
    if (!text) return;
    this.write(source,'');
    this.write(destination,text);
    return text;
  }
}
