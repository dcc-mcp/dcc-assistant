import type { ComposerSkill } from './composer.js';

// Only the host's advertised Skill can enable a starter. Never infer a surface from chat text.
const starters = [
  {surface: 'maya', skill: 'maya-scene', label: '读取当前场景', subject: '场景文件名和对象数量'},
  {surface: 'houdini', skill: 'houdini-scene', label: '检查当前 HIP', subject: 'HIP 文件名和当前场景的节点概况'},
  {surface: '3dsmax', skill: '3dsmax-scene', label: '检查 Max 场景', subject: '场景文件名和节点数量'},
  {surface: 'unreal', skill: 'unreal-level', label: '检查当前关卡', subject: '关卡名和 Actor 数量'},
  {surface: 'blender', skill: 'blender-scene', label: '读取当前场景', subject: '场景名称和对象数量'},
];

export function scenePrompt(surface: string | undefined, skills: readonly ComposerSkill[] = []) {
  const available = starters.filter(item =>
    (!surface || surface === 'desktop' || item.surface === surface) && skills.some(skill => skill.id === item.skill));
  if (available.length !== 1) return;
  const {skill, label, subject} = available[0];
  return {skill, label, text: `请使用当前已绑定的 DCC 实例，只读获取${subject}，直接返回结果。不要切换实例或修改场景。`};
}
