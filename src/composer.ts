import type { Session } from './client.js';

export interface ComposerSkill {
  id: string;
  label: string;
  detail?: string;
}

export interface ComposerCapabilities {
  attachmentBytes: number;
  imageBytes: number;
  skills: readonly ComposerSkill[];
}

export interface TurnAttachment {
  name: string;
  mimeType: string;
  data: string;
  encoding: 'text' | 'base64';
}

export interface TurnContext {
  referenceSessionIds: readonly string[];
  skillIds: readonly string[];
  attachments: readonly TurnAttachment[];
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
export const maxAttachments = 8;
export const maxTextPreview = 3000;
const images = new Set(['image/png', 'image/jpeg', 'image/webp']);
const textExtensions = ['txt', 'md', 'csv', 'json', 'xml', 'yaml', 'yml', 'toml', 'log', 'js', 'ts', 'py', 'rs', 'mel', 'usda', 'ma'];
export const imageAccept = [...images].join(',');
export const textAccept = ['text/*', ...textExtensions.map(ext => '.' + ext)].join(',');

function uniqueItems<T extends {id: string}>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter(item => {
    if (!item.id?.trim() || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export function composerSource(caps: ComposerCapabilities | undefined, sessions: readonly Session[], current?: Session): ComposerSource | undefined {
  if (!current || !caps) return;
  const bytes = (limit: number) => Number.isSafeInteger(limit) && limit > 0 ? limit : 0;
  return {
    capabilities: {
      attachmentBytes: bytes(caps.attachmentBytes),
      imageBytes: bytes(caps.imageBytes),
      skills: uniqueItems(caps.skills ?? []).map(skill => ({...skill, label: skill.label?.trim() || skill.id})),
    },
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

function fileError(file: File, files: readonly File[], caps: ComposerCapabilities) {
  if (!file.name || /[\\/\p{Cc}]/u.test(file.name) || new TextEncoder().encode(file.name).length > 255) {
    return '文件名无效或超过 255 字节，请重命名后重试。';
  }
  const image = isReferenceImage(file);
  if (file.type.startsWith('image/') && !image) return '参考图支持 PNG、JPEG 或 WebP。';
  if (image && files.some(isReferenceImage)) return '每轮支持一张参考图。移除已有图片后可替换。';
  if (!image && !isTextFile(file)) return '文件附件支持 UTF-8 文本、Markdown、CSV、JSON 和源代码。';
  const limit = image ? caps.imageBytes : caps.attachmentBytes;
  if (!Number.isSafeInteger(limit) || limit <= 0) return image ? '当前宿主不支持参考图。' : '当前宿主不支持文件附件。';
  if (!file.size || file.size > limit) return `${image ? '参考图' : '文件'}不能为空，最大 ${fileSizeLabel(limit)}。`;
}

export function acceptFiles(
  input: Iterable<File>,
  existing: readonly File[],
  caps: ComposerCapabilities,
): { files: File[]; error?: string } {
  const files = [...existing];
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
    const data = Array.from(text).slice(0, maxTextPreview).join('');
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

export interface ComposerSelection {
  files: readonly File[];
  references: readonly string[];
  skill?: string;
}

export function selectionError(source: ComposerSource | undefined, selection: ComposerSelection) {
  const {files, references, skill} = selection;
  if (!files.length && !references.length && !skill) return;
  if (!source) return '宿主已停用本轮上下文，请移除已选项。';
  if (skill && !source.capabilities.skills.some(item => item.id === skill)) return '所选 Skill 已不可用，请移除或重新选择。';
  if (references.length > maxReferences || references.some(id => !source.references.some(item => item.id === id))) {
    return '会话引用已失效或超过上限，请检查已选项。';
  }
  return acceptFiles(files, [], source.capabilities).error;
}

export class ComposerInputError extends Error {}

export async function prepareTurn(
  text: string,
  selection: ComposerSelection,
  getSource: () => ComposerSource | undefined,
): Promise<TurnContext | undefined> {
  if (getSource() && new TextEncoder().encode(text.trim()).length > 16 * 1024) {
    throw new ComposerInputError('消息超过 16 KiB，请缩短后发送。');
  }
  const {files, references, skill} = selection;
  if (!files.length && !references.length && !skill) return;
  const check = () => {
    const problem = selectionError(getSource(), selection);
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
  return {attachments, referenceSessionIds: references, skillIds: skill ? [skill] : []};
}
