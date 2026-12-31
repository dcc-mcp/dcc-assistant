import { exactDccKey, resolveDccMeta } from '@auroraview/agent-ui/icons-catalog';

// A source may be a free-form label. Avoid matching "unity" inside "community"
// or "max" inside "maxwell" while keeping embedded product names and versions.
function sourceHost(source: string) {
  const host = resolveDccMeta(source);
  if (!host || exactDccKey(source)) return host;
  const tokens = [host.id, host.name, host.shortName, ...host.aliases];
  const match = tokens.some(token => {
    if (token.length < 3) return false;
    const literal = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${literal}(?:\\d+(?:\\.\\d+)*)?\\b`, 'i').test(source);
  });
  return match ? host : undefined;
}

export function formatSourceBadge(
  source?: string,
  currentSurface = 'desktop',
): { label: string; dccApp?: string } | null {
  if (!source) return null;
  const low = source.trim().toLowerCase();
  if (!low) return null;
  if (low === 'desktop') {
    return currentSurface !== 'desktop' ? { label: '桌面主控台同步' } : null;
  }
  if (low === 'feishu') return { label: '飞书同步' };
  if (low === 'dingtalk') return { label: '钉钉同步' };
  if (low === 'wecom') return { label: '企微同步' };
  if (low === 'schedule') return { label: '定时触发' };
  if (low === 'proactive') return { label: '主动巡检' };
  if (low === 'autonomy') return { label: '自主推进' };

  const host = sourceHost(low);
  if (!host) return { label: source };
  const shortName = host.name.replace(/^(?:Autodesk|Adobe|SideFX|Foundry|Maxon)\s+/i, '');
  return {
    label: host.id === exactDccKey(currentSurface) ? `${shortName} 当前面板` : `${shortName} 面板同步`,
    dccApp: host.id,
  };
}
