import { useAui } from '@assistant-ui/react';
import { useEffect, useRef, useState } from 'react';
import { AgentVoiceButton } from '@auroraview/agent-ui/composer-controls';
import { newRecordingId, preferredLanguage, type DictationCapability, type DictationTransport } from '../dictation.js';
import { appendTranscript, nativeRecognitionError } from './speechRecognition.js';
import { startDictation, type DraftUpdate } from './dictation-driver.js';

export interface DictationProps {
  sessionId: string;
  preferredLocale?: 'zh-CN' | 'en-US';
  capability: DictationCapability;
  transport: DictationTransport;
  disabled: boolean;
  onActiveChange: (active: boolean) => void;
}

const idle: DraftUpdate = { phase:'idle', live:'' };

export function Dictation({sessionId, capability, transport, disabled, onActiveChange, preferredLocale}: DictationProps) {
  const { composer } = useAui();
  const [status, setStatus] = useState(idle);
  const recording = useRef<ReturnType<typeof startDictation> | undefined>(undefined);
  const generation = useRef(0);
  const onActive = useRef(onActiveChange);
  onActive.current = onActiveChange;
  useEffect(() => {
    setStatus(idle);
    return () => {
      generation.current++;
      const previous = recording.current;
      recording.current = undefined;
      if (previous) {
        previous.cancel();
        onActive.current(false);
      }
    };
  }, [sessionId, transport]);

  useEffect(() => {
    if (disabled) recording.current?.cancel();
  }, [disabled]);

  useEffect(() => {
    const cancelHidden = () => {
      if (document.visibilityState === 'hidden') recording.current?.cancel();
    };
    document.addEventListener('visibilitychange', cancelHidden);
    return () => document.removeEventListener('visibilitychange', cancelHidden);
  }, []);

  const active = status.phase !== 'idle';
  const waiting = status.phase === 'finishing' || status.phase === 'cancelling';
  const label = status.phase==='starting' ? '取消启动听写' : waiting ? '正在停止听写' : active ? '停止听写' : '开始听写';
  function toggle() {
    if (disabled || waiting) return;
    if (recording.current) {
      if (status.phase === 'starting') recording.current.cancel();
      else recording.current.finish();
      return;
    }
    const id = newRecordingId();
    const language = preferredLanguage(capability, preferredLocale ?? navigator.language);
    if (!id || !language) {setStatus({...idle,error:'unavailable'});return;}
    const current = ++generation.current;
    onActive.current(true);
    recording.current = startDictation(transport,sessionId,id,language,next=>{
      if (current !== generation.current) return;
      if (next.phase === 'idle') {
        recording.current = undefined;
        onActive.current(false);
        if (next.final) {
          const previous = composer.getState().text;
          const joined = appendTranscript(previous,next.final);
          if (joined !== previous) composer.setText(joined,{origin:'user'});
        }
      }
      setStatus(next);
    });
  }
  return <span className="cm-dictation" data-dictation-state={status.phase}>
    <AgentVoiceButton state={waiting?'stopping':status.phase==='starting'?'starting':active?'listening':'idle'}
      className="cm-dictation-button" label={label} title={active ? label : '本地语音转文字 · 仅添加到草稿'}
      disabled={disabled} onClick={event=>{if (event.isTrusted) toggle();}}
      onKeyDown={event=>{
        if (active && event.key==='Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          recording.current?.cancel();
        }
      }}/>
    {(active || status.error) && <span className="cm-dictation-popover">
      {active && <span className="cm-dictation-status" role="status">
        {status.phase === 'starting' ? '正在启动听写' : waiting ? '正在结束听写' : '正在聆听'}
      </span>}
      {!!status.live && <span className="cm-dictation-partial" aria-live="polite">{status.live}</span>}
      {active && <button type="button" className="cm-dictation-cancel" onClick={()=>recording.current?.cancel()}>取消</button>}
      {status.error && <><span role="alert">{nativeRecognitionError(status.error)}</span>
        <button type="button" onClick={()=>setStatus(idle)}>关闭</button></>}
    </span>}
  </span>;
}
