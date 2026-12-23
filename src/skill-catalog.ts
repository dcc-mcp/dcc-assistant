import type { ComposerSkill } from './composer.js';

export interface DccSkill {
  id: string;
  status: 'loaded' | 'discovered' | 'unavailable';
  selectable: boolean;
}

const statusLabels = {
  loaded: '已加载',
  discovered: '已安装，按需加载',
  unavailable: '暂不可用',
};

const validId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/;

/** The inventory describes installation state. Only the broker's choices can authorize a read. */
export function normalizeDccSkills(value: unknown, choices: readonly ComposerSkill[]): DccSkill[] {
  if (!Array.isArray(value) || value.length > 1024) return [];
  const allowed = new Set(choices.map(item => item.id));
  const rows = new Map<string, DccSkill>();
  for (const entry of value) {
    const id = entry?.id;
    if (typeof id !== 'string' || !validId.test(id)) continue;
    const status = !rows.has(id) && (entry.status === 'loaded' || entry.status === 'discovered')
      ? entry.status : 'unavailable';
    rows.set(id, {id, status, selectable: status !== 'unavailable' && entry.selectable === true && allowed.has(id)});
  }
  return [...rows.values()];
}

/** A present but unreadable inventory must fail closed rather than look like a legacy host. */
export function hasUnreadableDccSkills(value: unknown): boolean {
  return value !== undefined && (!Array.isArray(value) || value.length > 1024);
}

export interface MenuSkill extends ComposerSkill {
  enabled: boolean;
  group?: string;
}

export function skillOptions(choices: readonly ComposerSkill[], inventory: readonly DccSkill[] = [], query = '') {
  const catalog = new Map(inventory.map(item => [item.id, item]));
  const options: MenuSkill[] = [];
  for (const item of choices) {
    const row = catalog.get(item.id);
    if (row && !row.selectable) continue;
    options.push(row
      ? {...item, group: '当前实例', detail: item.id + ' · ' + statusLabels[row.status], enabled: true}
      : {...item, enabled: true, ...(inventory.length ? {group: '其他可用检查'} : {})});
  }
  for (const row of inventory) {
    if (row.selectable) continue;
    options.push({id: row.id, label: row.id, group: '当前不可选', enabled: false,
      detail: row.status === 'unavailable' ? '依赖或状态未确认' : statusLabels[row.status] + ' · 当前会话没有调用权限'});
  }
  const filter = query.trim().toLowerCase();
  return options.filter(item => !filter || [item.id, item.label, item.detail].some(s => s?.toLowerCase().includes(filter)));
}
