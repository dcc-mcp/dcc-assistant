import type { HostPolicy, HostSpecialty } from '../conversation/HostTheme.js';
import { publishedImages, type PublishedImage } from '../conversation/images.js';
import type { PersonaState } from '../conversation/Persona.js';
import { publicReply, type PublicDetail } from '../presentation.js';

export type AssistantProfile = 'classic' | 'fold' | 'chick';
export type RunPhase = 'thinking' | 'searching' | 'executing' | 'waiting' | 'speaking';
export type RunOutcome = 'success' | 'failed';

/** Only the host's current, authorized run can supply active operations. */
export interface PortraitPending {
  key: string;
  attempt?: number;
  phase?: RunPhase;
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

// Legacy identifiers are recognized only in the host's structured running tool field.
const mcpTool = /^mcp__[a-z0-9][a-z0-9_.-]*__[a-z0-9][a-z0-9_.-]*$/i;
const cuaTool = /^(?:dcc[-_]cua|cua)(?:__|[.:/])[a-z0-9][a-z0-9_.-]*$/i;
const searchTools = new Set(['search', 'web_search', 'file_search', 'tool_search', 'webSearch', 'WebSearch', 'Grep', 'Glob']);

function toolState(detail: Record<string, unknown>, name: string): PersonaState {
  // Explicit native transport always wins over an identifier that resembles an MCP name.
  const protocol = Object.hasOwn(detail, 'protocol') ? detail.protocol : undefined;
  const transport = Object.hasOwn(detail, 'tool_transport') ? detail.tool_transport : undefined;
  const category = Object.hasOwn(detail, 'category') ? detail.category : undefined;
  if ((transport !== undefined && transport !== 'mcp') ||
      (protocol !== undefined && protocol !== 'mcp' && protocol !== 'cua')) {
    return category === 'search' ? 'searching' : 'executing';
  }
  if (category === 'command' || category === 'file') return 'executing';
  if (transport === 'mcp' && !Object.hasOwn(detail, 'callId') && !Object.hasOwn(detail, 'tool_id')) return 'executing';
  if (protocol === 'cua' || category === 'cua') return 'cua';
  if (transport === 'mcp' || protocol === 'mcp') return 'mcp';
  if (category === 'search' || searchTools.has(name)) return 'searching';
  if (category !== undefined) return 'executing';
  if (cuaTool.test(name) || (/^mcp__dcc[-_]cua__/i.test(name) && mcpTool.test(name))) return 'cua';
  return mcpTool.test(name) ? 'mcp' : 'executing';
}

function activityState(pending: PortraitPending, sessionId?: string): PersonaState | undefined {
  const details = pending.publicDetails;
  // Never truncate a log into a snapshot that might omit a terminal update.
  if (!Object.hasOwn(pending, 'publicDetails') || !Array.isArray(details) || details.length > 32) return;
  const seen = new Set<string>();
  let active: PersonaState | undefined;
  let latest: PersonaState | undefined;
  for (let i = details.length - 1; i >= 0; i--) {
    const detail = details[i];
    if (!detail || typeof detail !== 'object' || Array.isArray(detail) ||
        !Object.hasOwn(detail, 'kind') || !Object.hasOwn(detail, 'status') ||
        (detail.sessionId !== undefined && detail.sessionId !== sessionId) ||
        (detail.session_id !== undefined && detail.session_id !== sessionId) ||
        (detail.runKey !== undefined && detail.runKey !== pending.key) ||
        (detail.run_id !== undefined && detail.run_id !== pending.key) ||
        (detail.attempt !== undefined && (detail.attempt !== pending.attempt ||
          !Number.isSafeInteger(detail.attempt) || detail.attempt < 0))) continue;
    const tool = detail.kind === 'tool';
    if (!tool && detail.kind !== 'command') continue;
    const field = tool ? 'name' : 'command';
    const name = detail[field];
    if (!Object.hasOwn(detail, field) || typeof name !== 'string' ||
        name.length > (tool ? 512 : 4096) || !name.trim()) continue;
    // Independent calls to the same tool must retire separately. Legacy snapshots have only names.
    const callId = detail.callId !== undefined ? detail.callId : detail.tool_id;
    if (callId !== undefined && (typeof callId !== 'string' || !callId.trim() || callId.length > 256)) continue;
    const key = detail.kind + (callId !== undefined ? ':id:' + callId : ':name:' + name);
    if (seen.has(key)) continue;
    seen.add(key);
    if (seen.size === 1) {
      if (detail.status === 'failed') latest = 'failed';
      if (detail.status === 'pending') latest = 'waiting';
    }
    if (detail.status !== 'running' || detail.endedAt != null) continue;
    const state = tool ? toolState(detail, name) : 'executing';
    if (state === 'cua') return state;
    if (!active || state === 'mcp' || (state === 'searching' && active === 'executing')) active = state;
  }
  return active ?? latest;
}

export interface PortraitActivity {
  sessionId?: string;
  pending?: PortraitPending;
  notice?: 'approval' | 'error';
  outcome?: RunOutcome;
}

/** No prompt, transcript, activity fence or unstructured step label is an input. */
export function personaState({ pending, notice, outcome, sessionId }: PortraitActivity): PersonaState {
  if (notice === 'error') return 'failed';
  if (notice === 'approval') return 'waiting';
  if (!pending) return outcome === 'success' || outcome === 'failed' ? outcome : 'idle';
  if (!Object.hasOwn(pending, 'key') || typeof pending.key !== 'string' || !pending.key.trim()) return 'idle';
  if (pending.phase === 'waiting') return 'waiting';
  const activity = activityState(pending, sessionId);
  if (activity) return activity;
  switch (pending.phase) {
    case 'thinking': case 'searching': case 'executing': case 'speaking': return pending.phase;
  }
  const visible = (pending.text && publicReply(pending.text).trim()) || publishedImages(pending.images).length;
  return visible ? 'speaking' : 'thinking';
}
