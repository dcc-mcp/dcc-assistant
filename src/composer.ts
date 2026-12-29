import type { Session } from './client.js';
import { hasUnreadableDccSkills, normalizeDccSkills, type DccSkill } from './skill-catalog.js';
import {
  expiredHandoff, findHandoff, handoffConflict, handoffIds, handoffTextError, hasHandoff,
  sameHandoff, scopedHandoffs, type HandoffCapabilities, type HandoffChoice, type HandoffIds,
} from './handoff.js';

export interface ComposerSkill {
  id: string;
  label: string;
  detail?: string;
  /** Explicit host capability. Without this, no inspection fields are accepted. */
  inspection?: 'structure' | 'modelViews';
}

export interface TurnInspection {
  nodeName?: string;
  attribute?: string;
}

export interface ComposerCapabilities extends HandoffCapabilities {
  attachmentBytes: number;
  imageBytes: number;
  /** Omitted fields retain the limits of older native bridges. */
  maxAttachments?: number;
  maxImages?: number;
  totalAttachmentBytes?: number;
  skills: readonly ComposerSkill[];
  dccSkills?: readonly DccSkill[];
}

export interface TurnAttachment {
  name: string;
  mimeType: string;
  data: string;
  encoding: 'text' | 'base64';
}

export interface TurnContext extends HandoffIds {
  referenceSessionIds: readonly string[];
  skillIds: readonly string[];
  attachments: readonly TurnAttachment[];
  /** Opaque host-selected workspace. Never a path; only in coding mode. */
  workspaceId?: string;
  /** Explicit, bounded scene evidence request for an inspection-capable Skill. */
  inspection?: TurnInspection;
}

export interface ComposerSource {
  capabilities: ComposerCapabilities;
  references: readonly Session[];
}

export function referenceOption(item: Session) {
  return {id: item.id, label: item.title || item.id, detail: item.title ? item.id : undefined};
}

// Desktop's embedded broker accepts one scoped Skill, not the full CueMesh run options.
export const maxReferences = 8;
const legacyAttachmentCount = 8;
const maxTransferFiles = 12;
const maxTransferBytes = 12 * 1024 * 1024;

/** The runtime may reduce any native transport ceiling, including to zero. */
export function attachmentLimits(caps: Pick<ComposerCapabilities, 'maxAttachments' | 'maxImages' | 'totalAttachmentBytes'>) {
  const bound = (n: number | undefined, legacy: number, ceiling: number) =>
    n === undefined ? legacy : Number.isSafeInteger(n) && n > 0 ? Math.min(n, ceiling) : 0;
  const maxAttachments = bound(caps.maxAttachments, legacyAttachmentCount, maxTransferFiles);
  return {
    maxAttachments,
    maxImages: Math.min(maxAttachments, bound(caps.maxImages, 1, maxTransferFiles)),
    ...(caps.totalAttachmentBytes !== undefined && {
      totalAttachmentBytes: bound(caps.totalAttachmentBytes, maxTransferBytes, maxTransferBytes),
    }),
  };
}
export const maxTextPreview = 3000;
const maxMessageBytes = 16 * 1024;
const utf8 = new TextEncoder();
const images = new Set(['image/png', 'image/jpeg', 'image/webp']);
const textExtensions = ['txt', 'md', 'csv', 'json', 'xml', 'yaml', 'yml', 'toml', 'log', 'js', 'ts', 'py', 'rs', 'mel', 'usda', 'ma'];
export const imageAccept = [...images].join(',');
export const textAccept = ['text/*', ...textExtensions.map(ext => '.' + ext)].join(',');

function uniqueItems<T extends {id: string}>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter(item => {
    if (typeof item?.id !== 'string' || !item.id.trim() || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export function composerCapabilities(caps: ComposerCapabilities | undefined, instanceId?: string): ComposerCapabilities | undefined {
  if (!caps || typeof caps !== 'object' || Array.isArray(caps)) return;
  const bytes = (limit: number) => Number.isSafeInteger(limit) && limit > 0 ? limit : 0;
  const declared = Array.isArray(caps.skills) ? uniqueItems<ComposerSkill>(caps.skills) : [];
  const kinds = new Map(declared.map(item => [item.id, inspectionKind(item)]));
  const unreadable = hasUnreadableDccSkills(caps.dccSkills);
  const inventory = normalizeDccSkills(caps.dccSkills, declared);
  const blocked = new Set(unreadable ? declared.map(item => item.id)
    : inventory.filter(item => !item.selectable).map(item => item.id));
  const skills = declared.filter(item => !blocked.has(item.id))
    .map(({id, label, detail}) => ({id, label, detail, inspection: kinds.get(id)}));
  return {
    ...scopedHandoffs(caps, instanceId),
    ...(inventory.length ? {dccSkills: inventory} : {}),
    ...attachmentLimits(caps),
    attachmentBytes: bytes(caps.attachmentBytes),
    imageBytes: bytes(caps.imageBytes),
    skills: skills.map(({id, label, detail, inspection}) => ({
      id, label: typeof label === 'string' && label.trim() ? label.trim() : id,
      ...(typeof detail === 'string' && {detail}),
      ...(inspection && {inspection}),
    })),
  };
}

export function composerSource(caps: ComposerCapabilities | undefined, sessions: readonly Session[], current?: Session, instanceId?: string): ComposerSource | undefined {
  if (!current) return;
  const capabilities = composerCapabilities(caps, instanceId);
  if (!capabilities) return;
  return {
    capabilities,
    references: uniqueItems(sessions.filter(item => item.agent_id === current.agent_id && item.id !== current.id)),
  };
}

export function isReferenceImage(file: File): boolean {
  return images.has(file.type);
}

export function fileSizeLabel(bytes: number) {
  if (bytes >= 1048576 && bytes % 1048576 === 0) return `${bytes / 1048576} MiB`;
  if (bytes >= 1024 && bytes % 1024 === 0) return `${bytes / 1024} KiB`;
  return `${bytes} B`;
}

function validFileName(name: string) {
  return typeof name === 'string' && !!name && !/[\\/\p{Cc}]/u.test(name) && utf8.encode(name).length <= 255;
}

function fileError(file: File, files: readonly File[], caps: ComposerCapabilities) {
  if (!validFileName(file.name)) {
    return '文件名无效或超过 255 字节，请重命名后重试。';
  }
  const image = isReferenceImage(file);
  if (file.type.startsWith('image/') && !image) return '参考图支持 PNG、JPEG 或 WebP。';
  const limits = attachmentLimits(caps);
  if (image && files.filter(isReferenceImage).length >= limits.maxImages) {
    return limits.maxImages ? `本轮最多添加 ${limits.maxImages} 张参考图。` : '当前宿主不支持参考图。';
  }
  if (!image && !isTextFile(file)) return '文件附件支持 UTF-8 文本、Markdown、CSV、JSON 和源代码。';
  const limit = image ? caps.imageBytes : caps.attachmentBytes;
  if (!Number.isSafeInteger(limit) || limit <= 0) return image ? '当前宿主不支持参考图。' : '当前宿主不支持文件附件。';
  if (!file.size || file.size > limit) return `${image ? '参考图' : '文件'}不能为空，最大 ${fileSizeLabel(limit)}。`;
  if (limits.totalAttachmentBytes !== undefined &&
      files.reduce((count, item) => count + item.size, 0) + file.size > limits.totalAttachmentBytes) {
    return `本轮附件合计不能超过 ${fileSizeLabel(limits.totalAttachmentBytes)}。`;
  }
}

export function acceptFiles(
  input: Iterable<File>,
  existing: readonly File[],
  caps: ComposerCapabilities,
): { files: File[]; error?: string } {
  const files = [...existing];
  const {maxAttachments} = attachmentLimits(caps);
  let error: string | undefined;
  for (const file of input) {
    if (files.length >= maxAttachments) {
      error = `一轮最多添加 ${maxAttachments} 个附件。`;
      break;
    }
    const problem = fileError(file, files, caps);
    if (problem) error = problem;
    else files.push(file);
  }
  return {files, error};
}

function isTextFile(file: File) {
  return file.type.startsWith('text/') ||
    ['application/json', 'application/xml', 'application/javascript'].includes(file.type) ||
    textExtensions.some(ext => file.name.toLowerCase().endsWith('.' + ext));
}

export async function encodeAttachment(file: File): Promise<TurnAttachment> {
  if (!isReferenceImage(file)) {
    const text = new TextDecoder('utf-8', {fatal: true}).decode(await file.arrayBuffer());
    if (!text || text.includes('\0')) throw new Error('Invalid text attachment');
    const data = Array.from(text.slice(0, maxTextPreview * 2)).slice(0, maxTextPreview).join('');
    return {name: file.name, mimeType: 'text/plain', encoding: 'text', data};
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return {name: file.name, mimeType: file.type, encoding: 'base64', data: btoa(binary)};
}

export function clipboardFiles(data: DataTransfer): File[] {
  // Some embedded Chromium hosts expose clipboard screenshots only through items.
  if (data.files?.length) return Array.from(data.files);
  return Array.from(data.items ?? []).flatMap(item => {
    const file = item.kind === 'file' && item.getAsFile();
    return file ? [file] : [];
  });
}

export type ComposerKeyAction =
  | {kind: 'none'}
  | {kind: 'open'; menu: 'add' | 'references' | 'skills'}
  | {kind: 'escape'}
  | {kind: 'first'}
  | {kind: 'last'}
  | {kind: 'next'; reverse?: boolean}
  | {kind: 'select'};

/** Trigger keys are explicit and never depend on an IME composition result. */
export function composerMenuKey(key: string, open: boolean, composing = false): ComposerKeyAction {
  if (composing || key === 'Dead' || key === 'Process') return {kind: 'none'};
  if (key === 'Escape' && open) return {kind: 'escape'};
  if (open) {
    if (key === 'Home') return {kind: 'first'};
    if (key === 'End') return {kind: 'last'};
    if (key === 'ArrowDown') return {kind: 'next'};
    if (key === 'ArrowUp') return {kind: 'next', reverse: true};
    if (key === 'Tab') return {kind: 'next'};
    if (key === 'Enter' || key === ' ') return {kind: 'select'};
    return {kind: 'none'};
  }
  if (key === '+' || key === 'Add') return {kind: 'open', menu: 'add'};
  if (key === '@') return {kind: 'open', menu: 'references'};
  if (key === '$') return {kind: 'open', menu: 'skills'};
  return {kind: 'none'};
}

/** Only file/image pastes are intercepted. Plain text stays in the native textarea. */
export function shouldCapturePaste(data: DataTransfer | null | undefined): boolean {
  if (!data) return false;
  return clipboardFiles(data).length > 0 ||
    Array.from(data.items ?? []).some(item => item.kind === 'file');
}

export interface ComposerSelection extends HandoffIds {
  files: readonly File[];
  references: readonly string[];
  skill?: string;
  inspection?: TurnInspection;
}

export const inspectionLabels = {
  structure: '发送时读取大纲、尺寸和属性定义。填写属性名后也会读取值和连接。',
  modelViews: '发送时采集选中网格的几何预览和可用的当前视口截图。截图可能包含其他对象。',
} as const;

const inspectionKinds = new Set(['structure', 'modelViews']);
const literalName = /^[_\p{L}][\p{L}\p{N}_]*$/u;

function checkedInspectionValue(value: unknown, node = false): string | undefined {
  if (value === undefined) return;
  if (typeof value !== 'string' || value.trim() !== value || Array.from(value).length > 512 ||
      (node ? !value.replace(/^\|/, '').split(/[|:]/).every(s => literalName.test(s)) : !literalName.test(value))) {
    throw new ComposerInputError('场景证据输入无效，请重新输入。');
  }
  return value;
}

export function inspectionKind(skill?: ComposerSkill) {
  return skill?.inspection && inspectionKinds.has(skill.inspection) ? skill.inspection : undefined;
}

/** Only an explicitly selected inspection Skill can bind one bounded context. */
export function checkedInspection(value: TurnInspection | undefined, skillId: string | undefined,
  latest: ComposerSource | undefined, rendered: ComposerSource | undefined,
  hasCrossInstance = false): TurnInspection | undefined {
  if (value === undefined) return;
  if (!latest || !rendered || hasCrossInstance) {
    throw new ComposerInputError('跨实例投递不能携带场景证据。');
  }
  const inSkill = (source: ComposerSource) =>
    inspectionKind(source.capabilities.skills.find(item => item.id === skillId));
  const kind = inSkill(latest);
  if (!kind || inSkill(rendered) !== kind) throw new ComposerInputError('Skill 已更改，请重新输入场景证据。');
  const nodeName = checkedInspectionValue(value.nodeName, true);
  const attribute = checkedInspectionValue(value.attribute);
  if (kind !== 'structure' && attribute !== undefined) throw new ComposerInputError('当前 Skill 不支持属性输入。');
  if (!nodeName && !attribute) return;
  return {...(nodeName && {nodeName}), ...(attribute && {attribute})};
}

export function selectionError(source: ComposerSource | undefined, selection: ComposerSelection) {
  const {files, references, skill, inspection} = selection;
  if (hasHandoff(selection)) {
    const choice = findHandoff(source?.capabilities, selection);
    if (!choice) return expiredHandoff;
    const issue = handoffConflict(choice.kind, references.length, skill ? 1 : 0, files.length, files.some(isReferenceImage));
    if (issue) return issue;
    if (inspection && (inspection.nodeName || inspection.attribute)) return '跨实例投递不能携带场景证据。';
  } else if (!files.length && !references.length && !skill && !(inspection?.nodeName || inspection?.attribute)) return;
  if (!source) return '宿主已停用本轮上下文，请移除已选项。';
  const selected = skill ? source.capabilities.skills.find(item => item.id === skill) : undefined;
  if (inspectionKind(selected) && hasHandoff(selection)) return '跨实例交接不能带入场景检查。';
  if (inspectionKind(selected) === 'modelViews' && files.some(isReferenceImage)) {
    return '模型多视图与参考图不能在同一轮使用。';
  }
  if (skill && !selected) return '所选 Skill 已不可用，请移除或重新选择。';
  if (inspection && (inspection.nodeName || inspection.attribute)) {
    if (!inspectionKind(selected)) return '当前 Skill 不支持场景证据。';
    if (inspection.attribute !== undefined && inspectionKind(selected) !== 'structure') return '当前 Skill 不支持属性输入。';
    try {
      checkedInspection(inspection, skill, source, source, hasHandoff(selection));
    } catch (cause) {
      return cause instanceof ComposerInputError ? cause.message : '场景证据输入无效。';
    }
  }
  if (references.length > maxReferences || references.some(id => !source.references.some(item => item.id === id))) {
    return '会话引用已失效或超过上限，请检查已选项。';
  }
  return acceptFiles(files, [], source.capabilities).error;
}

export class ComposerInputError extends Error {}

/**
 * Workspace and composer are independent host capabilities. A turn that carries only a
 * workspace (no Skill, attachment, reference, handoff or inspection) needs no composer source.
 */
function isWorkspaceOnlyContext(context: TurnContext): boolean {
  const empty = (value: unknown) => value === undefined || (Array.isArray(value) && value.length === 0);
  return context.workspaceId !== undefined && empty(context.attachments) && empty(context.skillIds) &&
    empty(context.referenceSessionIds) && !hasHandoff(context) && context.inspection === undefined;
}

function checkMessageSize(text: string, choice?: HandoffChoice) {
  if (choice?.kind === 'target') {
    const problem = handoffTextError(text);
    if (problem) throw new ComposerInputError(problem);
  } else if (utf8.encode(text).length > maxMessageBytes) {
    throw new ComposerInputError('消息超过 16 KiB，请缩短后发送。');
  }
}

function binarySize(data: string) {
  return data.length * 3 / 4 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
}

function checkedAttachment({name, mimeType, encoding, data}: TurnAttachment,
  caps: Pick<ComposerCapabilities, 'attachmentBytes' | 'imageBytes'>): TurnAttachment {
  if (validFileName(name) && typeof data === 'string' && data) {
    if (encoding === 'text' && mimeType === 'text/plain' && !data.includes('\0') &&
        data.length <= maxTextPreview * 2 && Array.from(data).length <= maxTextPreview &&
        utf8.encode(data).length <= caps.attachmentBytes) return {name, mimeType, encoding, data};
    if (encoding === 'base64' && images.has(mimeType) && data.length % 4 === 0 &&
        data.length <= Math.ceil(caps.imageBytes / 3) * 4 && /^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      if (binarySize(data) <= caps.imageBytes) return {name, mimeType, encoding, data};
    }
  }
  throw new ComposerInputError('附件无效或超过宿主限制，请重新选择。');
}

/** Repeat at both dispatch boundaries. Never serialize a display record or its provenance. */
export function checkedTurn(text: string, context: TurnContext | undefined,
  latest: ComposerSource | undefined, rendered: ComposerSource | undefined): TurnContext | undefined {
  if (context === undefined) {
    if (latest) checkMessageSize(text);
    return;
  }
  // A workspace-only turn is valid even when the host exposes no composer at all.
  if (isWorkspaceOnlyContext(context)) {
    const workspace = checkedWorkspaceField(context.workspaceId);
    if (!workspace) throw new ComposerInputError('本地工作区已失效，请重新选择。');
    checkMessageSize(text);
    // Reconstruct a clean record: never forward untrusted extra fields.
    return {attachments: [], skillIds: [], referenceSessionIds: [], workspaceId: workspace};
  }
  if (!latest || !rendered) throw new ComposerInputError('宿主已停用本轮上下文，请移除已选项。');
  const {attachments, skillIds, referenceSessionIds} = context;
  const previousLimits = attachmentLimits(rendered.capabilities);
  const currentLimits = attachmentLimits(latest.capabilities);
  const maxAttachments = Math.min(currentLimits.maxAttachments, previousLimits.maxAttachments);
  const maxImages = Math.min(currentLimits.maxImages, previousLimits.maxImages);
  if (!Array.isArray(attachments) || !Array.isArray(skillIds) || !Array.isArray(referenceSessionIds) ||
      attachments.length > maxAttachments || skillIds.length > 1 || referenceSessionIds.length > maxReferences ||
      new Set(referenceSessionIds).size !== referenceSessionIds.length ||
      attachments.filter(item => item?.encoding === 'base64').length > maxImages) {
    throw new ComposerInputError('本轮上下文无效，请重新选择。');
  }
  const current = findHandoff(latest.capabilities, context);
  if (hasHandoff(context)) {
    const previous = findHandoff(rendered.capabilities, context);
    if (!current || !previous || !sameHandoff(previous, current)) throw new ComposerInputError(expiredHandoff);
    const issue = handoffConflict(current.kind, referenceSessionIds.length, skillIds.length, attachments.length,
      attachments.some(item => item?.encoding === 'base64'));
    if (issue) throw new ComposerInputError(issue);
  }
  checkMessageSize(text, current);
  for (const source of new Set([latest, rendered])) {
    if (skillIds.some(id => !source.capabilities.skills.some(skill => skill.id === id))) {
      throw new ComposerInputError('所选 Skill 已不可用，请移除或重新选择。');
    }
    if (referenceSessionIds.some(id => !source.references.some(item => item.id === id))) {
      throw new ComposerInputError('会话引用已失效，请检查已选项。');
    }
  }
  const limits = {
    attachmentBytes: Math.min(rendered.capabilities.attachmentBytes, latest.capabilities.attachmentBytes),
    imageBytes: Math.min(rendered.capabilities.imageBytes, latest.capabilities.imageBytes),
  };
  const checked: TurnContext = {
    attachments: attachments.map(item => checkedAttachment(item, limits)),
    skillIds: [...skillIds], referenceSessionIds: [...referenceSessionIds], ...handoffIds(current),
  };
  const maxTotal = previousLimits.totalAttachmentBytes === undefined ? currentLimits.totalAttachmentBytes
    : currentLimits.totalAttachmentBytes === undefined ? previousLimits.totalAttachmentBytes
    : Math.min(previousLimits.totalAttachmentBytes, currentLimits.totalAttachmentBytes);
  if (maxTotal !== undefined) {
    let total = 0;
    for (const item of checked.attachments) {
      total += item.encoding === 'base64' ? binarySize(item.data) : utf8.encode(item.data).length;
      if (total > maxTotal) {
        throw new ComposerInputError('附件总大小超过运行时限制，请移除部分附件。');
      }
    }
  }
  const workspace = checkedWorkspaceField(context.workspaceId);
  const chosen = inspectionKind(latest.capabilities.skills.find(s => s.id === skillIds[0]));
  if (chosen && current) throw new ComposerInputError('跨实例交接不能带入场景检查。');
  if (context.workspaceId !== undefined && (!workspace || current)) {
    throw new ComposerInputError('交接不能携带本地工作区，或工作区已失效。');
  }
  if (chosen === 'modelViews' && checked.attachments.some(item => item.encoding === 'base64')) {
    throw new ComposerInputError('模型多视图与参考图不能在同一轮使用。');
  }
  const inspection = checkedInspection(context.inspection, skillIds[0], latest, rendered, hasHandoff(context));
  return {
    ...checked,
    ...(workspace && {workspaceId: workspace}),
    ...(inspection && {inspection}),
  };
}

function checkedWorkspaceField(value: unknown) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
    ? value : undefined;
}

export async function prepareTurn(
  text: string,
  selection: ComposerSelection,
  getSource: () => ComposerSource | undefined,
  selected?: HandoffChoice,
): Promise<TurnContext | undefined> {
  const initial = getSource();
  const choice = selected ?? findHandoff(initial?.capabilities, selection);
  if (hasHandoff(selection) && !choice) throw new ComposerInputError(expiredHandoff);
  if (initial || choice) checkMessageSize(text, choice);
  const {files, references, skill} = selection;
  if (!files.length && !references.length && !skill && !choice && !selection.inspection) return;
  const check = () => {
    const source = getSource();
    if (choice && !sameHandoff(choice, findHandoff(source?.capabilities, selection))) {
      throw new ComposerInputError(expiredHandoff);
    }
    const problem = selectionError(source, selection);
    if (problem) throw new ComposerInputError(problem);
  };
  check();
  let attachments: TurnAttachment[];
  try {
    attachments = await Promise.all(files.map(encodeAttachment));
  } catch {
    throw new ComposerInputError('无法读取附件。请检查文件是否可用，文本需为 UTF-8 编码。');
  }
  // File reads can outlive a capability refresh or a session change.
  check();
  const final = getSource();
  const inspection = checkedInspection(selection.inspection, skill, final, final, hasHandoff(selection));
  return {attachments, referenceSessionIds: references, skillIds: skill ? [skill] : [], ...handoffIds(choice),
    ...(inspection && {inspection})};
}
