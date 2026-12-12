import { composerSource } from '../.test-build/composer.js';

export const uuid = n => '142aeb98-1234-4abc-8888-' + String(n).padStart(12,'0');
export const here = {dccType:'maya',instanceId:uuid(1),pid:101};
export const maya = {
  id:uuid(20),dccType:'maya',instanceId:uuid(2),pid:202,
  label:'Maya 2024 · PID 202', detail:'Scene.ma · 142aeb98',
};
export const unreal = {
  id:uuid(30),dccType:'unreal',instanceId:uuid(3),pid:303,
  label:'Unreal 5.5 · PID 303', detail:'Level.umap · 142aeb98',
};
export const incoming = {
  id:uuid(40),label:maya.label,detail:maya.detail,note:'',sha256:'a'.repeat(64),
  clientId:maya.instanceId,contextId:'source-session-2024',recordId:uuid(40),kind:'handoff',
  source:{dccType:maya.dccType,instanceId:maya.instanceId,pid:maya.pid},target:here,
};
export const caps = {
  attachmentBytes:8192,imageBytes:8192,skills:[{id:'maya-scene',label:'读取当前场景'}],
  targets:[maya,unreal],handoffs:[incoming],
  lastHandoff:{id:uuid(50),label:unreal.label,detail:unreal.detail,sha256:'b'.repeat(64),
    clientId:here.instanceId,contextId:'current',recordId:uuid(50),kind:'handoff'},
};
export const current = {id:'current',agent_id:'agent',title:'当前会话',updated_at:'2026-01-01'};
export const session = {...current,id:maya.id,title:'另一个会话'};
export const empty = {files:[],references:[]};
export const blank = {attachments:[],referenceSessionIds:[],skillIds:[]};
export const source = composerSource(caps,[current,session],current,here.instanceId);
export const view = {
  connected:true,instanceId:here.instanceId,agent:{id:'agent'},sessionId:current.id,sessions:[current,session],
  messages:[],canSend:true,canCancel:false,canCreate:true,composer:caps,
};
