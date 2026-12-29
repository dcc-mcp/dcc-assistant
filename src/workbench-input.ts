import { dictationResult, type DictationLanguage, type DictationResult } from './dictation.js';
import type { WorkbenchBinding } from './workbench-link.js';
import type { AssistantClient } from './client.js';

type LinkInput =
  | {action:'revealFile'; path:string}
  | {action:'selectObject'; scene:string; object:string};

export type WorkbenchInput =
  | LinkInput
  | {action:'capabilities' | 'pickFolder'}
  | {action:'start'; recordingId:string; language:DictationLanguage}
  | {action:'read' | 'finish' | 'cancel'; recordingId:string};

export type NativeInput = WorkbenchInput & Pick<WorkbenchBinding, 'version' | 'port' | 'webSha256'> & {frameId:string};
export type WorkbenchTransport = (request: NativeInput) => Promise<unknown>;
type LinkAction = LinkInput['action'];
interface Features { folder:boolean; languages:DictationLanguage[]; links?:LinkAction[] }
type LinkReceipt = {action:'revealFile'; revealed:true} | {action:'selectObject'; selected:string};
type Output = {directory:string | null} | DictationResult | LinkReceipt;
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

function subset<T extends string>(value:unknown, allowed:readonly T[]): T[] | undefined {
  if (!Array.isArray(value) || value.length > allowed.length) return;
  const items: T[] = [];
  for (const item of value) {
    if (!allowed.includes(item) || items.includes(item)) return;
    items.push(item);
  }
  return items;
}

export function inputFeatures(value: unknown, dccType?: string): Features | undefined {
  if ((!exact(value, 'folder,languages') && !exact(value, 'folder,languages,links')) ||
      typeof value.folder !== 'boolean') return;
  const languages = subset(value.languages, ['zh-CN', 'en-US']);
  if (!languages) return;
  if (!Object.hasOwn(value,'links')) return {folder:value.folder, languages};
  // Only the native owner of the pinned web digest can advertise these actions.
  const links = subset(value.links, ['revealFile', 'selectObject']);
  if (!links) return;
  return {folder:value.folder, languages, links:dccType === undefined || dccType === 'maya'
    ? links : links.filter(action => action !== 'selectObject')};
}

/** Check the literal path before any normalization, decoding or native access. */
function localFile(path: unknown): path is string {
  if (typeof path !== 'string' || path.length > 1024 || !/^[A-Za-z]:[\\/]/.test(path) ||
      (path.includes('/') && path.includes('\\')) ||
      /[:<>"'|?*\p{C}]|[^\S ]|%[\da-f]{2}|…/iu.test(path.slice(2)) ||
      new TextEncoder().encode(path).length > 1024) return false;
  return path.slice(3).split(/[\\/]/).every(part => !!part && !/^\s|[.\s]$/u.test(part) &&
    !/^(?:aux|nul|prn|con|clock\$|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i.test(part));
}

function savedScene(scene: unknown): scene is string {
  return localFile(scene) && /[^\\/]\.m[ab]$/i.test(scene);
}

function exactNode(object: unknown): object is string {
  // Only ASCII segments are valid, so the length is also the UTF-8 byte count.
  if (typeof object !== 'string' || object.length > 256) return false;
  const nodes = object.startsWith('|') ? object.slice(1).split('|') : [object];
  return nodes.every(node => node.split(':').every(part => /^[A-Za-z_][A-Za-z0-9_]*$/.test(part)));
}

export function inputAction(value: unknown): WorkbenchInput | undefined {
  if (exact(value,'action,path') && value.action === 'revealFile' && localFile(value.path)) {
    return {action:'revealFile', path:value.path};
  }
  if (exact(value,'action,object,scene') && value.action === 'selectObject' &&
      savedScene(value.scene) && exactNode(value.object)) {
    return {action:'selectObject', scene:value.scene, object:value.object};
  }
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

function linkReceipt(input:LinkInput, value:unknown): LinkReceipt | undefined {
  if (input.action === 'revealFile') {
    if (exact(value,'action,revealed') && value.action === input.action && value.revealed === true) {
      return {action:input.action, revealed:true};
    }
  } else if (exact(value,'action,selected') && value.action === input.action && value.selected === input.object) {
    return {action:input.action, selected:value.selected};
  }
}

/** One live frame, one microphone and at most one in-flight native operation. */
export class WorkbenchInputs {
  private seen = new Set<string>();
  private recording?: string;
  private busy = false;
  private closed = false;
  constructor(private features: Features, private invoke:(input:WorkbenchInput)=>Promise<unknown>,
    private current:()=>boolean, private activated:()=>boolean) {}

  private async cancel() {
    const recordingId = this.recording;
    this.recording = undefined;
    if (!recordingId) return;
    try { await this.invoke({action:'cancel',recordingId}); } catch { /* Already retired. */ }
  }

  dispose() {
    this.closed = true;
    void this.cancel();
  }

  async run(message:unknown):Promise<Output | undefined> {
    if (!exact(message,'id,input') || !uuid(message.id) || this.closed ||
        this.seen.size >= 16384 || this.seen.has(message.id)) return;
    // A refused request cannot be replayed when the frame becomes ready or idle.
    this.seen.add(message.id);
    if (this.busy || !this.current()) return;
    const action = inputAction(message.input);
    if (!action || !this.current()) return;
    if (action.action === 'revealFile' || action.action === 'selectObject') {
      if (!this.features.links?.includes(action.action) || this.recording || !this.activated()) return;
    } else if (action.action === 'pickFolder') {
      if (!this.features.folder || this.recording || !this.activated()) return;
    } else if (action.action === 'start') {
      if (this.recording || !this.features.languages.includes(action.language) || !this.activated()) return;
      this.recording = action.recordingId;
    } else if (!('recordingId' in action) || this.recording !== action.recordingId) return;
    this.busy = true;
    try {
      const raw = await this.invoke(action);
      if (this.closed || !this.current()) { await this.cancel(); return; }
      if (action.action === 'revealFile' || action.action === 'selectObject') return linkReceipt(action, raw);
      if (!('recordingId' in action)) return projectChoice(raw);
      const result = dictationResult(raw, action.recordingId);
      if (!result) { await this.cancel(); return; }
      if (['ended','cancelled','error'].includes(result.state)) this.recording = undefined;
      return result;
    } catch {
      if (action.action === 'cancel') this.recording = undefined;
      await this.cancel();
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
    const capabilities = inputFeatures(await invoke({action:'capabilities'}).catch(() => undefined), binding.dccType);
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
