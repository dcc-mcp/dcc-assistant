export type DictationLanguage = 'zh-CN' | 'en-US';
export type DictationAction = 'start' | 'read' | 'finish' | 'cancel';
export type DictationState =
  | 'starting'
  | 'listening'
  | 'finishing'
  | 'ended'
  | 'cancelled'
  | 'error';

export interface DictationCapability {
  supported: true;
  languages: readonly DictationLanguage[];
}

export interface DictationIntent {
  type: 'dictation';
  action: DictationAction;
  sessionId: string;
  recordingId: string;
  language?: DictationLanguage;
}

export interface DictationResult {
  recordingId: string;
  state: DictationState;
  text: string;
  partial: string;
  error?: string;
}

export type DictationTransport = (intent: DictationIntent) => Promise<DictationResult>;

const LANGUAGES: readonly DictationLanguage[] = ['zh-CN', 'en-US'];
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const ERROR_CODE = /^[a-z0-9][a-z0-9_-]{0,63}$/iu;
const MAX_TEXT_LENGTH = 8192;

export function dictationCapability(value: unknown): DictationCapability | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const capability = value as Record<string, unknown>;
  if (capability.supported !== true || !Array.isArray(capability.languages)) return undefined;
  if (Object.keys(capability).some(key => key !== 'supported' && key !== 'languages')) return undefined;
  const languages = capability.languages.filter(
    (language): language is DictationLanguage => LANGUAGES.includes(language as DictationLanguage),
  );
  if (languages.length !== capability.languages.length || !languages.length) return undefined;
  return { supported: true, languages: LANGUAGES.filter(language => languages.includes(language)) };
}

export function dictationLanguage(value: unknown): DictationLanguage {
  return typeof value === 'string' && value.toLowerCase().startsWith('en') ? 'en-US' : 'zh-CN';
}

function randomUuid(): string | undefined {
  const source = typeof globalThis === 'undefined' ? undefined : globalThis.crypto;
  if (!source) return undefined;
  if (typeof source.randomUUID === 'function') {
    const id = source.randomUUID();
    return UUID_V4.test(id) ? id : undefined;
  }
  if (typeof source.getRandomValues !== 'function') return undefined;
  const bytes = new Uint8Array(16);
  source.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  return UUID_V4.test(`${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`)
    ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
    : undefined;
}

export function newRecordingId(): string | undefined {
  return randomUuid();
}

export function preferredLanguage(capability: DictationCapability, requested: unknown): DictationLanguage | undefined {
  const preferred = dictationLanguage(requested);
  return capability.languages.includes(preferred) ? preferred : capability.languages[0];
}

export function boundText(value: unknown, limit = MAX_TEXT_LENGTH): string {
  return typeof value === 'string' ? value.slice(0, limit) : '';
}

export function dictationIntent(
  action: DictationAction,
  sessionId: string,
  recordingId: string,
  language?: DictationLanguage,
): DictationIntent | undefined {
  if (!sessionId || !sessionId.trim() || !UUID_V4.test(recordingId)
    || recordingId === '00000000-0000-4000-8000-000000000000') return undefined;
  if (action === 'start') {
    return language && LANGUAGES.includes(language)
      ? {type: 'dictation', action, sessionId, recordingId, language}
      : undefined;
  }
  return language === undefined ? {type: 'dictation', action, sessionId, recordingId} : undefined;
}

export function dictationResult(value: unknown, recordingId: string): DictationResult | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const result = value as Record<string, unknown>;
  const states: readonly DictationState[] = [
    'starting', 'listening', 'finishing', 'ended', 'cancelled', 'error',
  ];
  if (result.recordingId !== recordingId || !states.includes(result.state as DictationState)) {
    return undefined;
  }
  if (
    (result.text !== undefined && typeof result.text !== 'string')
    || (result.partial !== undefined && typeof result.partial !== 'string')
  ) return undefined;
  const cleaned: DictationResult = {
    recordingId,
    state: result.state as DictationState,
    text: boundText(result.text),
    partial: boundText(result.partial),
  };
  if (result.error !== undefined) {
    if (typeof result.error !== 'string' || !ERROR_CODE.test(result.error)) return undefined;
    cleaned.error = result.error.slice(0, 64);
  }
  return cleaned;
}

export { appendTranscript } from './cuemesh/speechRecognition.js';

export function dictationError(code?: string) {
  switch (code) {
    case 'permission_denied': return '麦克风权限未开启，请检查系统权限。';
    case 'no_audio_device': return '未找到可用麦克风，请检查设备连接。';
    case 'start_failed': return '听写未能启动，请检查系统语音设置。';
    case 'recognition_failed': return '语音识别失败，请重试。';
    case 'timeout': return '听写超时，请重试。';
    case 'unavailable': return '当前没有可用的本地听写。';
    case 'session_mismatch': return '听写会话已失效，请重新开始。';
    default: return '听写不可用，请检查宿主连接与系统语音设置。';
  }
}
