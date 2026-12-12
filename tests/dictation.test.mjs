import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  appendTranscript,
  boundText,
  dictationCapability,
  dictationError,
  dictationIntent,
  dictationLanguage,
  dictationResult,
  newRecordingId,
  preferredLanguage,
} from '../.test-build/dictation.js';
import {
  applyDictationResult,
  IDLE_DICTATION,
  nativeRecognitionError,
  recognitionError,
  recognitionStartError,
  recognitionText,
  reduceDictationStatus,
} from '../.test-build/cuemesh/speechRecognition.js';
import { Dictation } from '../.test-build/cuemesh/Dictation.js';

const ID = '11111111-2222-4333-a444-555555555555';

test('only a complete advertised capability opens dictation', () => {
  assert.deepEqual(dictationCapability({supported: true, languages: ['zh-CN', 'en-US']}), {
    supported: true, languages: ['zh-CN', 'en-US'],
  });
  for (const value of [
    undefined, null, 'zh-CN', [], {supported: false, languages: ['zh-CN']},
    {supported: true}, {supported: true, languages: []},
    {supported: true, languages: ['zh-CN', 'fr-FR']},
    {supported: true, languages: ['zh-CN'], url: 'https://example.invalid'},
  ]) assert.equal(dictationCapability(value), undefined);
  assert.equal(dictationCapability({supported: true, languages: ['zh-CN'], url: 'x'}), undefined);
});

test('intent shape is strict and language appears only on start', () => {
  assert.deepEqual(dictationIntent('start', 'session', ID, 'zh-CN'), {
    type: 'dictation', action: 'start', sessionId: 'session', recordingId: ID, language: 'zh-CN',
  });
  assert.deepEqual(dictationIntent('read', 'session', ID), {
    type: 'dictation', action: 'read', sessionId: 'session', recordingId: ID,
  });
  assert.equal(dictationIntent('start', 'session', ID), undefined);
  assert.equal(dictationIntent('start', 'session', ID, 'fr-FR'), undefined);
  assert.equal(dictationIntent('read', 'session', ID, 'zh-CN'), undefined);
  assert.equal(dictationIntent('read', '', ID), undefined);
  assert.equal(dictationIntent('read', 'session', ID.toUpperCase()), undefined);
  assert.equal(dictationIntent('read', 'session', '00000000-0000-4000-8000-000000000000'), undefined);
  assert.equal(dictationIntent('read', 'session', '11111111-2222-3333-a444-555555555555'), undefined);
  assert.equal(dictationLanguage('en-GB'), 'en-US');
  assert.equal(dictationLanguage('zh-TW'), 'zh-CN');
  assert.equal(preferredLanguage({supported: true, languages: ['zh-CN']}, 'en-US'), 'zh-CN');
  assert.equal(preferredLanguage({supported: true, languages: ['en-US']}, 'zh-CN'), 'en-US');
  assert.equal(preferredLanguage({supported: true, languages: ['zh-CN', 'en-US']}, 'en-GB'), 'en-US');
});


test('recording IDs use Web Crypto and never Math.random', async t => {
  const id = newRecordingId();
  assert.match(id ?? '', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
  const source = await readFile(new URL('../src/dictation.ts', import.meta.url), 'utf8');
  assert.match(source, /getRandomValues/u);
  assert.doesNotMatch(source, /Math\.random/u);
  const cryptoRef = globalThis.crypto;
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues(values) { values.fill(0xff); return values; } } });
  t.after(() => Object.defineProperty(globalThis, 'crypto', { configurable: true, value: cryptoRef }));
  assert.equal(newRecordingId(), 'ffffffff-ffff-4fff-bfff-ffffffffffff');
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
  assert.equal(newRecordingId(), undefined);
});

test('result validation bounds text and rejects foreign recordings or arbitrary strings', () => {
  const result = dictationResult({
    recordingId: ID, state: 'listening', text: 'a'.repeat(9000), partial: 'b'.repeat(9000),
  }, ID);
  assert.equal(result?.text.length, 8192);
  assert.equal(result?.partial.length, 8192);
  assert.equal(dictationResult({recordingId: ID, state: 'listening'}, ID)?.error, undefined);
  assert.equal(dictationResult({recordingId: ID, state: 'listening', error: 'stop;drop'}, ID), undefined);
  assert.equal(dictationResult({recordingId: ID, state: 'unknown'}, ID), undefined);
  assert.equal(dictationResult({recordingId: 'other', state: 'ended'}, ID), undefined);
  assert.equal(dictationResult({recordingId: ID, state: 'ended', text: 5}, ID), undefined);
  assert.equal(boundText(7), '');
});


test('state machine finishes after polling and never keeps cancelled text', () => {
  const active = {recordingId: ID, sessionId: 'session', phase: 'listening', finalText: ''};
  const finishing = {...active, phase: 'finishing'};
  const polled = applyDictationResult(finishing, 'session', {
    state: 'listening', text: '', partial: '仍可显示',
  });
  assert.equal(polled.phase, 'finishing');
  const ended = applyDictationResult(polled, 'session', {
    state: 'ended', text: '最终文本', partial: '旧片段',
  });
  assert.equal(ended.phase, 'idle');
  assert.equal(ended.finalText, '最终文本');
  assert.deepEqual(IDLE_DICTATION, {phase: 'idle', finalText: ''});
  const cancelled = applyDictationResult(
    {...active, phase: 'cancelling'}, 'session',
    {state: 'cancelled', text: '丢弃', partial: '丢弃'},
  );
  assert.equal(cancelled.phase, 'idle');
  assert.equal(cancelled.finalText, '');
  const errored = applyDictationResult(active, 'session', {
    state: 'error', text: '丢弃', partial: '', error: 'timeout',
  });
  assert.equal(errored.finalText, '');
  assert.equal(applyDictationResult(active, 'other', {
    state: 'ended', text: '越界', partial: '',
  }), active);
});

test('status reducer keeps final text scoped and clears transient evidence', () => {
  const listening = reduceDictationStatus(
    {state: 'idle', text: '', partial: '', notice: ''},
    {state: 'listening', text: 'ignored', partial: '正在说', error: 'stop'},
  );
  assert.equal(listening.state, 'listening');
  assert.equal(listening.text, '');
  assert.equal(listening.partial, '正在说');
  assert.equal(listening.notice, '');
  const ended = reduceDictationStatus(listening, {
    state: 'ended', text: '最终文本', partial: '旧片段',
  });
  assert.equal(ended.state, 'idle');
  assert.equal(ended.text, '最终文本');
  assert.equal(ended.partial, '');
  const cancelled = reduceDictationStatus(ended, {state: 'cancelled', text: 'x', partial: 'y'});
  assert.equal(cancelled.text, '');
  assert.equal(cancelled.partial, '');
  const failed = reduceDictationStatus(cancelled, {
    state: 'error', text: '', partial: '', error: 'permission_denied',
  });
  assert.match(failed.notice, /权限/);
});

test('Desktop transcript helpers are preserved without network or audio APIs', () => {
  assert.equal(appendTranscript('', '  你好  '), '你好');
  assert.equal(appendTranscript('hello', 'world'), 'hello world');
  assert.equal(appendTranscript('你好', '世界'), '你好世界');
  assert.equal(appendTranscript('hello,', ' world'), 'hello, world');
  assert.deepEqual(recognitionText({
    resultIndex: 1,
    results: [
      {isFinal: true, 0: {transcript: '旧'}},
      {isFinal: true, 0: {transcript: '新'}},
      {isFinal: false, 0: {transcript: '临时'}},
    ],
  }), {final: '新', interim: '临时'});
  assert.match(recognitionError('not-allowed'), /权限/);
  assert.match(recognitionStartError({name: 'NotAllowedError'}), /权限/);
  assert.match(nativeRecognitionError('no_audio_device'), /麦克风/);
  assert.match(dictationError('session_mismatch'), /失效/);
});

test('the component has no browser recognition or upload surface', async () => {
  const source = await readFile(new URL('../src/cuemesh/Dictation.tsx', import.meta.url), 'utf8');
  assert.match(source, /export function Dictation/);
  assert.match(source, /AgentVoiceButton/);
  assert.doesNotMatch(source, /SpeechRecognition|getUserMedia|MediaRecorder|fetch\(|XMLHttpRequest|WebSocket|file:|https?:/);
  const capability = dictationCapability({supported: true, languages: ['zh-CN', 'en-US']});
  const html = renderToStaticMarkup(createElement(Dictation, {
    sessionId: 'session', capability, transport: async () => {
      throw new Error('render must not call transport');
    }, disabled: false, onActiveChange: () => {},
  }));
  assert.match(html, /cm-dictation-button/);
  assert.match(html, /开始听写/);
  assert.doesNotMatch(html, /正在聆听/);
});
