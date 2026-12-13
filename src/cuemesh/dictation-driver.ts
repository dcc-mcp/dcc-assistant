import {dictationIntent,dictationResult,type DictationLanguage,type DictationTransport} from '../dictation.js';
import {applyDictationResult,IDLE_DICTATION,type DictationMachine} from './speechRecognition.js';

export interface DraftUpdate {
  phase: DictationMachine['phase'];
  live: string;
  final?: string;
  error?: string;
}

/** Exactly one in-flight command. Finish drains final recognizer events, cancel discards them. */
export function startDictation(
  transport: DictationTransport, sessionId: string, recordingId: string,
  language: DictationLanguage, update: (value: DraftUpdate) => void,
) {
  let machine: DictationMachine = {sessionId,recordingId,phase:'starting',finalText:''};
  let requested: 'finish' | 'cancel' | undefined;
  let running = false, closed = false, finishSent = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancelNative = () => transport(dictationIntent('cancel',sessionId,recordingId)!).catch(()=>{});
  function end(error?: string, final?: string) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    machine = IDLE_DICTATION;
    update({phase:'idle',live:'',error,final});
  }
  async function send(action: 'start'|'read'|'finish'|'cancel') {
    if (running || closed) return;
    running = true;
    try {
      if (action === 'finish') finishSent = true;
      const intent = dictationIntent(action,sessionId,recordingId,action==='start'?language:undefined);
      if (!intent) return end('invalid_request');
      const result = dictationResult(await transport(intent),recordingId);
      if (closed) return;
      if (!result) {
        await cancelNative();
        return end('invalid_response');
      }
      if (requested === 'cancel' && action !== 'cancel') return;
      if (action === 'cancel' || result.state === 'cancelled') return end();
      if (result.state === 'error') return end(result.error || 'unavailable');
      machine = applyDictationResult(machine, sessionId, result);
      if (machine.phase === 'idle') return end(undefined, machine.finalText);
      update({phase:machine.phase,live:result.text+result.partial});
    } catch {
      if (action !== 'cancel') await cancelNative();
      end('unavailable');
    } finally {
      running = false;
      if (!closed) {
        if (requested==='cancel') void send('cancel');
        else if (requested==='finish' && !finishSent) void send('finish');
        else timer=setTimeout(()=>void send('read'),140);
      }
    }
  }
  function request(action:'finish'|'cancel') {
    if (closed || requested==='cancel' || requested===action) return;
    requested=action;
    clearTimeout(timer);
    machine={...machine,phase:action==='finish'?'finishing':'cancelling'};
    update({phase:machine.phase,live:''});
    if (!running) void send(action);
  }
  update({phase:'starting',live:''});
  void send('start');
  return {finish:()=>request('finish'),cancel:()=>request('cancel')};
}
