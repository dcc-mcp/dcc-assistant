import type { HostPolicy, HostSpecialty } from '../conversation/HostTheme.js';
import { publishedImages, replyImagesFor, type PublishedImage } from '../conversation/images.js';
import type { PersonaState } from '../conversation/Persona.js';
import { currentDetails, projectTranscript, publicReply, validRun } from '../presentation.js';
import type { PublicDetail, TranscriptBlock } from '../conversation/transcript-types.js';

export type AssistantProfile = 'classic' | 'fold' | 'chick';
export type RunPhase = 'thinking' | 'searching' | 'executing' | 'waiting' | 'speaking';
export type RunOutcome = 'success' | 'failed';

export const personaLabels: Record<PersonaState, string> = {
  idle: '', thinking: '思考中', searching: '正在搜索', executing: '正在执行',
  waiting: '正在等待', success: '已完成', failed: '操作失败', speaking: '正在回复',
  mcp: '正在调用 MCP 工具', cua: '正在执行 CUA 操作',
};

export function isBusyState(state: PersonaState) {
  return state !== 'idle' && state !== 'waiting' && state !== 'success' && state !== 'failed';
}

/** Only the host's current, authorized run can supply active operations. */
export interface PortraitPending {
  blocks?: readonly TranscriptBlock[];
  key: string;
  attempt?: number;
  phase?: RunPhase;
  assistantMessageId?: string;
  text?: string;
  images?: readonly PublishedImage[];
  publicDetails?: readonly PublicDetail[];
}

export interface AssistantIdentity {
  profile?: AssistantProfile;
  skin?: AssistantProfile;
  avatar?: unknown;
  id?: string;
  name?: string | null;
  role?: HostSpecialty;
}

/** Normalize only former stock captions. Host-owned IDs and custom names stay intact. */
export function buddyDisplayName(name?: string | null): string {
  if (typeof name !== 'string' || !name.trim() || /^(?:DCC(?:-MCP)? (?:Assistant|Body|Buddy)|Agent Buddy)$/i.test(name.trim())) return 'DCC Buddy';
  return name;
}

function profileOf(value: unknown): AssistantProfile | undefined {
  if (typeof value !== 'string') return;
  switch (value.trim().toLowerCase()) {
    case 'classic': case 'voxy.l': case '小l': case 'xiao l': case 'xiaol': case '方糖':
      return 'classic';
    case 'fold': case 'voxy.x': case '小x': case 'xiao x': case 'xiaox': case '折角团': case '团团':
      return 'fold';
    case 'chick': case 'voxy.c': case '小c': case 'xiao c': case 'xiaoc':
      return 'chick';
  }
}

export function assistantProfile(agent: AssistantIdentity, host?: HostPolicy): AssistantProfile {
  return profileOf(agent.profile) ?? profileOf(agent.skin) ?? profileOf(agent.avatar) ??
    profileOf(agent.id) ?? profileOf(agent.name) ?? host?.defaultProfile ?? 'classic';
}

// A host specialty is only a presentation hint. Lead stays the default protocol role.
const roles: Record<HostSpecialty, string> = {
  lead: '主助手', model: '建模', rig: '绑定', skin: '蒙皮', anim: '动画',
  param: '调参', lookdev: '材质灯光', code: '代码文档',
};
export function assistantRole(role?: HostSpecialty, host?: HostPolicy) {
  const id = role && Object.hasOwn(roles, role) ? role : 'lead';
  const specialty = id === 'lead' && host ? host.specialty : id;
  const label = id === specialty ? roles[id] : roles[id] + ' · ' + roles[specialty];
  return {id, specialty, label};
}

function toolState(detail: Extract<PublicDetail, {kind: 'tool'}>): PersonaState {
  // A name is display text, never a transport declaration.
  const protocol = Object.hasOwn(detail, 'protocol') ? detail.protocol : undefined;
  const transport = Object.hasOwn(detail, 'tool_transport') ? detail.tool_transport : undefined;
  const category = Object.hasOwn(detail, 'category') ? detail.category : undefined;
  if (category === 'search') return 'searching';
  if ((transport !== undefined && transport !== 'mcp') ||
      (protocol !== undefined && protocol !== 'mcp' && protocol !== 'cua')) return 'executing';
  if (category === 'command' || category === 'file') return 'executing';
  if (transport === 'mcp' && !(Object.hasOwn(detail, 'callId') && detail.callId) &&
      !(Object.hasOwn(detail, 'tool_id') && detail.tool_id)) return 'executing';
  if (protocol === 'cua' || category === 'cua') return 'cua';
  if (transport === 'mcp' || protocol === 'mcp') return 'mcp';
  return 'executing';
}

function activityState(pending: PortraitPending, sessionId?: string): PersonaState | undefined {
  const details = currentDetails(pending, sessionId);
  let active: PersonaState | undefined;
  let latest: string | undefined;
  for (let i = details.length - 1; i >= 0; i--) {
    const detail = details[i];
    if (detail.kind !== 'tool' && detail.kind !== 'command') continue;
    latest ??= detail.status;
    if (detail.status !== 'running') continue;
    const state = detail.kind === 'tool' ? toolState(detail) : 'executing';
    if (state === 'cua') return state;
    if (!active || state === 'mcp' || (state === 'searching' && active === 'executing')) active = state;
  }
  return active ?? (latest === 'failed' ? 'failed' : latest === 'pending' ? 'waiting' : undefined);
}

export interface PortraitActivity {
  sessionId?: string;
  messages?: Parameters<typeof replyImagesFor>[1];
  pending?: PortraitPending;
  notice?: 'approval' | 'error';
  outcome?: RunOutcome;
}

/** No prompt, transcript, activity fence or unstructured step label is an input. */
export function personaState({ pending, notice, outcome, sessionId, messages = [] }: PortraitActivity): PersonaState {
  if (notice === 'error') return 'failed';
  if (notice === 'approval') return 'waiting';
  if (!pending) return outcome === 'success' || outcome === 'failed' ? outcome : 'idle';
  if (!validRun(pending)) return 'idle';
  if (pending.phase === 'waiting') return 'waiting';
  const activity = activityState(pending, sessionId);
  if (activity) return activity;
  switch (pending.phase) {
    case 'thinking': case 'searching': case 'executing': case 'speaking': return pending.phase;
  }
  const blocks = projectTranscript(pending.blocks, sessionId, pending);
  if (blocks) {
    // Only the existing currentDetails path can authorize a working pet.
    // Transcript-only calls can indicate generic execution, never protocol.
    if (pending.publicDetails === undefined) {
      const calls = blocks.flatMap(block => block.kind === 'activity' &&
        (block.detail.kind === 'tool' || block.detail.kind === 'command') ? [block.detail.status] : []);
      if (calls.includes('running')) return 'executing';
      if (calls.at(-1) === 'failed') return 'failed';
      if (calls.at(-1) === 'pending') return 'waiting';
    }
    return blocks.some(block => block.kind === 'text' || block.kind === 'images') ? 'speaking' : 'thinking';
  }
  const visible = (pending.text && publicReply(pending.text).trim()) || publishedImages(replyImagesFor(pending, messages)).length;
  return visible ? 'speaking' : 'thinking';
}
