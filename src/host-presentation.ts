const surfaces = {
  desktop: { name: 'DCC Assistant', sceneAction: undefined },
  maya: { name: 'Maya 助手', sceneAction: { skill: 'maya-scene', label: '读取当前场景', subject: '场景文件名和对象数量' } },
  houdini: { name: 'Houdini 助手', sceneAction: { skill: 'houdini-scene', label: '检查当前 HIP', subject: 'HIP 文件名和当前场景的节点概况' } },
  '3dsmax': { name: '3ds Max 助手', sceneAction: { skill: '3dsmax-scene', label: '检查 Max 场景', subject: '场景文件名和节点数量' } },
  unreal: { name: 'Unreal 助手', sceneAction: { skill: 'unreal-level', label: '检查当前关卡', subject: '关卡名和 Actor 数量' } },
  blender: { name: 'Blender 助手', sceneAction: { skill: 'blender-scene', label: '读取当前场景', subject: '场景名称和对象数量' } },
} as const;

export type AssistantSurface = keyof typeof surfaces;

export function hostPresentation(value: AssistantSurface | undefined, skills: readonly {id: string}[] = []) {
  const surface = value && Object.prototype.hasOwnProperty.call(surfaces, value) ? value : 'desktop';
  const {name, sceneAction} = surfaces[surface];
  // The generic Desktop preview has no surface override. Only a known scene Skill
  // can supply its starter, and a named host must match its own profile.
  const candidates = surface === 'desktop' ? Object.values(surfaces).map(profile => profile.sceneAction) : [sceneAction];
  const available = candidates.filter(action => action && skills.some(item => item.id === action.skill));
  return {surface, name, sceneAction: available.length === 1 ? available[0] : undefined};
}
