export type WebResultPolicy = 'accept' | 'final-only' | 'reject';

export interface RecognitionResult {
  isFinal: boolean;
  [index: number]: { transcript: string } | undefined;
}

export interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}

export interface RecognitionStatus {
  state: 'idle' | 'starting' | 'listening' | 'stopping';
  text: string;
  partial: string;
  notice: string;
}

const cjkBoundary = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u;
const noLeadingSpace = /^[,.;:!?%)\]}，。；：！？、）》】]/u;
const noTrailingSpace = /[([{（【《]$/u;

function needsSpace(left: string, right: string) {
  if (/\s/u.test(left) || /\s/u.test(right)) return false;
  if (noLeadingSpace.test(right) || noTrailingSpace.test(left)) return false;
  if (cjkBoundary.test(left) && cjkBoundary.test(right)) return false;
  return true;
}

export function appendTranscript(current: string, transcript: string) {
  const next = transcript.trim();
  if (!next) return current;
  if (!current) return next;
  return `${current}${needsSpace(current.slice(-1), next[0] ?? '') ? ' ' : ''}${next}`;
}

function joinTranscripts(parts: string[]) {
  return parts.reduce(appendTranscript, '');
}

export function recognitionText(event: RecognitionEvent) {
  const final: string[] = [];
  const interim: string[] = [];
  for (let index = 0; index < event.results.length; index += 1) {
    const result = event.results[index];
    const text = result?.[0]?.transcript ?? '';
    if (result?.isFinal) {
      if (index >= event.resultIndex) final.push(text);
    } else interim.push(text);
  }
  return { final: joinTranscripts(final), interim: joinTranscripts(interim) };
}

export function recognitionError(error: string) {
  switch (error) {
    case 'aborted': return '';
    case 'not-allowed': return '麦克风权限未开启，请检查系统权限。';
    case 'service-not-allowed': return '语音识别服务不可用，请检查系统设置。';
    case 'audio-capture': return '未找到可用麦克风，请检查设备连接。';
    case 'network': return '无法连接语音识别服务，请检查网络或 WebView2 版本。';
    case 'no-speech': return '没有听到语音，请重试。';
    case 'language-not-supported': return '当前语言不受语音识别服务支持。';
    default: return '语音识别失败，请检查麦克风和系统支持。';
  }
}

export function recognitionStartError(error: unknown) {
  if (!error || typeof error !== 'object') return '无法启动语音输入';
  const failure = error as { error?: unknown; name?: unknown };
  const code = typeof failure.error === 'string' ? failure.error : '';
  const name = typeof failure.name === 'string' ? failure.name : '';
  if (code === 'not-allowed' || code === 'service-not-allowed'
    || name === 'NotAllowedError' || name === 'SecurityError') {
    return '麦克风权限未开启，请检查系统权限。';
  }
  if (code === 'network' || name === 'NetworkError') return '无法连接语音识别服务，请检查网络或 WebView2 版本。';
  if (name === 'AbortError') return '';
  if (name === 'InvalidStateError') return '语音输入已在运行，请稍后重试。';
  if (name === 'NotSupportedError') return '当前系统的 WebView 不支持语音识别。';
  return '无法启动语音输入';
}

/** Shared host-dictation notice texts, derived from Desktop's native recognition errors. */
export function nativeRecognitionError(error: string) {
  switch (error) {
    case 'no_recognizer': return '系统没有安装当前语言的本地听写引擎。';
    case 'permission_denied': return 'Windows 麦克风权限未开启，请在系统隐私设置中允许应用访问麦克风。';
    case 'no_audio_device': return '未找到可用的 Windows 麦克风设备，请检查默认输入设备。';
    case 'start_failed': return 'Windows 本地听写未能启动，请检查系统语音和麦克风设置。';
    case 'start_timeout': return 'Windows 本地听写启动超时，请检查系统语音设置后重试。';
    case 'recognition_ended': return 'Windows 本地听写意外结束，请重试；已经识别的文字会保留。';
    case 'recognition_failed': return '本地语音识别失败，请重试。';
    case 'finish_timeout': return '本地听写未在超时前结束，请重试。';
    default: return '本地听写不可用，请检查麦克风和系统语音设置。';
  }
}

export interface DictationMachine {
  recordingId?: string;
  sessionId?: string;
  phase: 'idle' | 'starting' | 'listening' | 'finishing' | 'cancelling';
  finalText: string;
}

export const IDLE_DICTATION: DictationMachine = {
  phase: 'idle', finalText: '',
};

/** UI state projection remains separate from the transport lifecycle. */
export function dictationStatus(machine: DictationMachine, notice = ''): RecognitionStatus {
  const phase = machine.phase === 'finishing' ? 'stopping' : machine.phase;
  return {state: phase === 'cancelling' ? 'idle' : phase, text: '', partial: '', notice};
}

/** Finish still polls to ended. Cancel never contributes text. */
export function applyDictationResult(
  machine: DictationMachine,
  sessionId: string,
  result: {state: 'starting' | 'listening' | 'finishing' | 'ended' | 'cancelled' | 'error'; text: string; partial: string; error?: string},
): DictationMachine {
  const scoped = machine.recordingId && machine.sessionId === sessionId;
  if (!scoped || machine.phase === 'idle') return machine;
  if (result.state === 'error' || result.state === 'cancelled') return IDLE_DICTATION;
  if (result.state === 'ended') {
    return machine.phase === 'finishing'
      ? {...IDLE_DICTATION, finalText: result.text}
      : IDLE_DICTATION;
  }
  if (machine.phase === 'starting' && result.state === 'listening') {
    return {...machine, phase: 'listening'};
  }
  return machine;
}

/** Apply one scoped result to a UI snapshot. Stale fragments never leave this reducer. */
export function reduceDictationStatus(
  current: RecognitionStatus,
  result: {state: 'starting' | 'listening' | 'finishing' | 'ended' | 'cancelled' | 'error'; text: string; partial: string; error?: string},
): RecognitionStatus {
  if (result.state === 'error') {
    return { ...current, state: 'idle', text: '', partial: '', notice: nativeRecognitionError(result.error ?? '') };
  }
  if (result.state === 'cancelled') {
    return { ...current, state: 'idle', text: '', partial: '', notice: '' };
  }
  if (result.state === 'ended') {
    return { ...current, state: 'idle', text: result.text, partial: '', notice: '' };
  }
  return {
    state: result.state === 'finishing' ? 'stopping' : result.state === 'starting' ? 'starting' : 'listening',
    text: current.text,
    partial: result.partial,
    notice: '',
  };
}
