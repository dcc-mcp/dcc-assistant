export const defaultModelId = '@default';

export interface ModelSelection {
  current: string;
  models: readonly string[];
}

export function modelSelection(value: unknown): ModelSelection | undefined {
  if (!value || typeof value !== 'object') return;
  const {current, models} = value as ModelSelection;
  if (!Array.isArray(models) || !models.length || models.length > 128 || new Set(models).size !== models.length) return;
  if (models.some(id => typeof id !== 'string' || !/^[A-Za-z0-9._\/+\[\]:-]{1,160}$/.test(id) || id.includes('://'))) return;
  if (current !== defaultModelId && !models.includes(current)) return;
  return {current, models: [...models]};
}

export function matchesSelection(menu: ModelSelection | undefined, expected: string, next: string) {
  return !!menu && menu.current === expected && (next === defaultModelId || menu.models.includes(next));
}
