const LOW_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface WorkspaceSelection {
  id: string;
  label: string;
}

export interface WorkspaceCapability {
  supported: true;
  selected?: WorkspaceSelection;
}

export class WorkspaceError extends Error {}

/** Only a trusted host snapshot can advertise a selectable workspace. */
export function workspaceCapability(value: unknown): WorkspaceCapability | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const record = value as Record<string, unknown>;
  if (record.supported !== true) return;
  if (!Object.hasOwn(record, 'selected')) return {supported: true};
  const selected = record.selected;
  if (!selected || typeof selected !== 'object' || Array.isArray(selected)) return;
  const item = selected as Record<string, unknown>;
  const {id, label} = item;
  if (typeof id !== 'string' || !workspaceId(id) || typeof label !== 'string' ||
      !label.trim() || label.startsWith('.') || label.length > 96 || /[\\/:\u0000-\u001f\u007f]/.test(label)) return;
  return {supported: true, selected: {id, label}};
}

/** A workspace id is an opaque handle. Never infer one from text or retain a path. */
export function workspaceId(value: unknown): string | undefined {
  return typeof value === 'string' && LOW_UUID.test(value) && /[1-9a-f]/.test(value) ? value : undefined;
}

/** Only an explicitly selected workspace in coding mode can enter a turn context. */
export function checkedWorkspace(
  value: unknown,
  mode: string,
  latest: WorkspaceCapability | undefined,
  rendered: WorkspaceCapability | undefined,
): string | undefined {
  if (value === undefined) return;
  if (mode !== 'coding' || !latest?.selected || !rendered?.selected ||
      latest.selected.id !== rendered.selected.id || value !== latest.selected.id) {
    throw new WorkspaceError('工作区已更改，请重新选择。');
  }
  return value;
}
