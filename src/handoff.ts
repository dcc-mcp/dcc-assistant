/** Broker-advertised read-only exchanges. Display data never becomes a routing key. */
export interface HandoffInstance {
  dccType: string;
  instanceId: string;
  pid: number;
}

interface HandoffLabel {
  id: string;
  label: string;
  detail: string;
}

export interface HandoffTarget extends HandoffInstance, HandoffLabel {}
export interface HandoffReceipt extends HandoffLabel {
  sha256: string;
  /** Optional broker provenance. Only the opaque handoff ID enters a turn. */
  clientId?: string;
  contextId?: string;
  recordId?: string;
  kind?: 'handoff';
}
export interface IncomingHandoff extends HandoffReceipt {
  /** Legacy snapshots can carry text. The inbox only presents label and detail. */
  note: string;
  source: HandoffInstance;
  target: HandoffInstance;
}

export interface HandoffCapabilities {
  targets?: readonly HandoffTarget[];
  handoffs?: readonly IncomingHandoff[];
  lastHandoff?: HandoffReceipt;
}

export interface HandoffIds {
  handoffTargetId?: string;
  handoffId?: string;
}

export type HandoffChoice =
  | {kind: 'target'; item: HandoffTarget}
  | {kind: 'handoff'; item: IncomingHandoff};

export const maxHandoffBytes = 2048;
export const targetScope = '对方可按权限引用本轮说明和当前场景只读摘要，不含历史、文件或图片。不切换实例，不调用对方模型或自动运行工具。';
export const incomingScope = '选择并发送后，当前 Agent 才会引用交接摘要。10 分钟内可重复使用，只调用本实例的工具。';

function uuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
    && value !== '00000000-0000-0000-0000-000000000000';
}

function validInstance(instance: HandoffInstance) {
  return uuid(instance?.instanceId) && typeof instance.dccType === 'string' && !!instance.dccType.trim()
    && Number.isSafeInteger(instance.pid) && instance.pid > 0;
}

function validLabel(item: HandoffLabel) {
  return uuid(item?.id) && typeof item.label === 'string' && !!item.label.trim() && typeof item.detail === 'string';
}

function validReceipt(item: HandoffReceipt, sender: string) {
  return validLabel(item) && typeof item.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(item.sha256)
    && (item.kind === undefined || item.kind === 'handoff')
    && (item.clientId === undefined || (uuid(item.clientId) && item.clientId.toLowerCase() === sender.toLowerCase()))
    && (item.recordId === undefined || (uuid(item.recordId) && item.recordId.toLowerCase() === item.id.toLowerCase()))
    && (item.contextId === undefined || typeof item.contextId === 'string');
}

// Reject ambiguous handles rather than making a choice by position or display name.
function entries<T extends HandoffLabel>(items: readonly T[] | undefined, limit: number, valid: (item: T) => boolean) {
  if (!Array.isArray(items)) return [];
  const rows: T[] = items.slice(0, limit).filter(valid);
  return rows.filter(row => rows.filter(other => other.id.toLowerCase() === row.id.toLowerCase()).length === 1);
}

export function scopedHandoffs(caps: HandoffCapabilities | undefined, instanceId?: string): HandoffCapabilities {
  if (!caps || !uuid(instanceId)) return {};
  const local = instanceId.toLowerCase();
  const result: HandoffCapabilities = {};
  if (Array.isArray(caps.targets)) {
    const targets = entries(caps.targets, 7, item => validLabel(item) && validInstance(item)
      && item.instanceId.toLowerCase() !== local);
    result.targets = targets.filter((row, index) =>
      targets.findIndex(other => other.instanceId.toLowerCase() === row.instanceId.toLowerCase()) === index);
  }
  if (Array.isArray(caps.handoffs)) {
    result.handoffs = entries(caps.handoffs, 16, item => validInstance(item?.source) && validInstance(item.target)
      && validReceipt(item, item.source.instanceId)
      && item.source.instanceId.toLowerCase() !== local && item.target.instanceId.toLowerCase() === local
      && typeof item.note === 'string' && new TextEncoder().encode(item.note).length <= maxHandoffBytes)
      .map(item => item.note ? {...item, note: ''} : item);
  }
  if (caps.lastHandoff && validReceipt(caps.lastHandoff, local)) result.lastHandoff = caps.lastHandoff;
  return result;
}

export function handoffIds(choice?: HandoffChoice): HandoffIds {
  if (!choice) return {};
  return choice.kind === 'target' ? {handoffTargetId: choice.item.id} : {handoffId: choice.item.id};
}

export function hasHandoff(ids: HandoffIds) {
  return ids.handoffTargetId !== undefined || ids.handoffId !== undefined;
}

export function findHandoff(caps: HandoffCapabilities | undefined, ids: HandoffIds): HandoffChoice | undefined {
  if (ids.handoffTargetId !== undefined && ids.handoffId === undefined && uuid(ids.handoffTargetId)) {
    const item = caps?.targets?.find(target => target.id === ids.handoffTargetId);
    if (item) return {kind: 'target', item};
  }
  if (ids.handoffId !== undefined && ids.handoffTargetId === undefined && uuid(ids.handoffId)) {
    const item = caps?.handoffs?.find(handoff => handoff.id === ids.handoffId);
    if (item) return {kind: 'handoff', item};
  }
}

function sameInstance(a: HandoffInstance, b: HandoffInstance) {
  return a.instanceId.toLowerCase() === b.instanceId.toLowerCase() && a.dccType === b.dccType && a.pid === b.pid;
}

export function sameHandoff(selected: HandoffChoice, current?: HandoffChoice) {
  if (!current || selected.item.id !== current.item.id) return false;
  if (selected.kind === 'target') return current.kind === 'target' && sameInstance(selected.item, current.item);
  return current.kind === 'handoff' && selected.item.sha256 === current.item.sha256
    && (selected.item.contextId === undefined || current.item.contextId === undefined || selected.item.contextId === current.item.contextId)
    && sameInstance(selected.item.source, current.item.source) && sameInstance(selected.item.target, current.item.target);
}

export const expiredHandoff = '交接已失效或实例已下线。请重新选择，或移除交接后再发送。';

export function handoffConflict(kind: HandoffChoice['kind'], references: number, skills: number, files: number, image: boolean) {
  if (kind === 'target' && (references || skills || files)) return '发给实例时，请先移除会话引用、Skill、文件和图片。';
  if (kind === 'handoff' && (references || image)) return '引用交接时，请先移除会话引用和图片。';
}

export function handoffTextError(text: string) {
  if (!text.trim()) return '请输入要交接的文字。';
  if (new TextEncoder().encode(text.trim()).length > maxHandoffBytes) {
    return '交接文字不能超过 2048 字节（UTF-8），请缩短后再发送。';
  }
}
