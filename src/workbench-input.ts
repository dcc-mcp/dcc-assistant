import { dictationResult, type DictationLanguage, type DictationResult } from './dictation.js';
import type { WorkbenchBinding } from './workbench-link.js';
import type { AssistantClient } from './client.js';

export type WorkbenchInput =
  | {action:'capabilities' | 'pickFolder'}
  | {action:'start'; recordingId:string; language:DictationLanguage}
  | {action:'read' | 'finish' | 'cancel'; recordingId:string};

export type NativeInput = WorkbenchInput & Pick<WorkbenchBinding, 'version' | 'port' | 'webSha256'> & {frameId:string};
export type WorkbenchTransport = (request: NativeInput) => Promise<unknown>;
interface Features { folder:boolean; languages:DictationLanguage[] }
type Output = {directory:string | null} | DictationResult;
const uuid = (v:unknown): v is string => typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v) &&
  v !== '00000000-0000-4000-8000-000000000000';

function exact(value:unknown, names:string): value is Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length === names.split(',').length && keys.sort().join(',') === names;
}

export function currentLink(client: AssistantClient, binding: WorkbenchBinding) {
  const view = client.getSnapshot();
  const link = view.workbench;
  return !!link && view.connected && !!view.agent && !view.pending && !view.sessionId &&
    !view.sessions.length && view.instanceId === binding.instanceId && client.instanceId === binding.instanceId &&
    link.instanceId === binding.instanceId && link.dccType === binding.dccType && link.hostPid === binding.hostPid &&
    link.port === binding.port && link.webSha256 === binding.webSha256 && link.version === binding.version;
}

export function inputFeatures(value: unknown): Features | undefined {
  if (!exact(value, 'folder,languages') || typeof value.folder !== 'boolean' || !Array.isArray(value.languages) ||
      value.languages.length > 2 || value.languages.some(v => v !== 'zh-CN' && v !== 'en-US') ||
      new Set(value.languages).size !== value.languages.length) return;
  return {folder:value.folder, languages:[...value.languages]};
}

export function inputAction(value: unknown): WorkbenchInput | undefined {
  if (exact(value, 'action') && value.action === 'pickFolder') return {action:'pickFolder'};
  if (exact(value,'action,language,recordingId') && value.action === 'start' && uuid(value.recordingId) &&
      (value.language === 'zh-CN' || value.language === 'en-US')) {
    return {action:'start', recordingId:value.recordingId, language:value.language};
  }
  if (exact(value,'action,recordingId') && uuid(value.recordingId) &&
      (value.action === 'read' || value.action === 'cancel' || value.action === 'finish')) {
    return {action:value.action, recordingId:value.recordingId};
  }
}

export function projectChoice(value:unknown): {directory:string | null} | undefined {
  if (!exact(value,'directory')) return;
  const path = value.directory;
  if (path === null) return {directory:null};
  if (typeof path !== 'string' || path.length > 4096 || !/^[A-Za-z]:[\\/]/.test(path) ||
      /[:<>"|?*\x00-\x1f\x7f]/.test(path.slice(2))) return;
  const parts = path.slice(3).split(/[\\/]/);
  if (parts.some(part => !part || /[. ]$/.test(part) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) return;
  return {directory:path};
}

/** One live frame, one microphone and at most one in-flight native operation. */
export class WorkbenchInputs {
  private seen = new Set<string>();
  private recording?: string;
  private busy = false;
  private closed = false;
  constructor(private features: Features, private invoke:(input:WorkbenchInput)=>Promise<unknown>,
    private current:()=>boolean, private activated:()=>boolean) {}

  private cancel() {
    const recordingId = this.recording;
    this.recording = undefined;
    if (recordingId) void this.invoke({action:'cancel',recordingId}).catch(() => {});
  }

  dispose() {
    this.closed = true;
    this.cancel();
  }

  async run(message:unknown):Promise<Output | undefined> {
    if (!exact(message,'id,input') || !uuid(message.id) || this.closed || this.busy ||
        this.seen.size >= 16384 || this.seen.has(message.id) || !this.current()) return;
    this.seen.add(message.id);
    const action = inputAction(message.input);
    if (!action || !this.current()) return;
    if (action.action === 'pickFolder') {
      if (!this.features.folder || this.recording || !this.activated()) return;
    } else if (action.action === 'start') {
      if (this.recording || !this.features.languages.includes(action.language) || !this.activated()) return;
      this.recording = action.recordingId;
    } else if (!('recordingId' in action) || this.recording !== action.recordingId) return;
    this.busy = true;
    try {
      const raw = await this.invoke(action);
      if (this.closed || !this.current()) { this.cancel(); return; }
      if (!('recordingId' in action)) return projectChoice(raw);
      const result = dictationResult(raw, action.recordingId);
      if (!result) { this.cancel(); return; }
      if (['ended','cancelled','error'].includes(result.state)) this.recording = undefined;
      return result;
    } catch {
      if (action.action === 'cancel') this.recording = undefined;
      this.cancel();
      return;
    } finally {
      this.busy = false;
    }
  }
}

export function connectInputs(frame: HTMLIFrameElement, binding: WorkbenchBinding, client: AssistantClient,
  origin: string, ready:()=>boolean) {
  let generation = 0;
  let close = () => {};
  let lastFrame = '';
  const connect = async (event:MessageEvent) => {
    const peer = frame.contentWindow;
    const data: unknown = event.data;
    if (!peer || !client.workbenchInput || !event.isTrusted || event.source !== peer || event.origin !== origin ||
        !exact(data, 'frameId,hostPid,instanceId,type,version') || data.type !== 'dcc-buddy:workbench-connect' ||
        data.version !== 1 || data.instanceId !== binding.instanceId || data.hostPid !== binding.hostPid ||
        !uuid(data.frameId) || data.frameId === lastFrame || !currentLink(client, binding)) return;
    const token = ++generation;
    close();
    lastFrame = data.frameId;
    const { version, port, webSha256, instanceId, hostPid } = binding;
    const frameId = data.frameId;
    const live = () => generation === token && frame.contentWindow === peer && currentLink(client, binding);
    const invoke = (action:WorkbenchInput) => client.workbenchInput!({version,port,webSha256,frameId,...action});
    const capabilities = inputFeatures(await invoke({action:'capabilities'}).catch(() => undefined));
    if (!live() || !capabilities) return;
    const inputs = new WorkbenchInputs(capabilities, invoke, () => live() && ready(), () =>
      document.visibilityState === 'visible' && document.activeElement === frame &&
      document.hasFocus() && navigator.userActivation?.isActive === true);
    const {port1, port2} = new MessageChannel();
    close = () => { port1.close(); inputs.dispose(); };
    port1.onmessage = async e => {
      if (!e.isTrusted || !live() || !uuid(e.data?.id)) return;
      const value = await inputs.run(e.data);
      if (live()) port1.postMessage(value ? {id:e.data.id,ok:true,value} : {id:e.data.id,ok:false});
    };
    peer.postMessage({type:'dcc-buddy:workbench-connected',version,instanceId,hostPid,frameId,capabilities}, origin, [port2]);
  };
  window.addEventListener('message', connect);
  return () => {
    generation++;
    window.removeEventListener('message', connect);
    close();
  };
}
