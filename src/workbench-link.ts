import { hostPolicy } from './conversation/HostTheme.js';

/** This is an identity hint from the native grant. It contains no credential or URL. */
export interface WorkbenchBinding {
  version: 1;
  port: number;
  hostPid: number;
  instanceId: string;
  dccType: string;
  webSha256: string;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const keys = ['dccType','hostPid','instanceId','port','version','webSha256'];

export function verifiedLink(value: unknown, instanceId: string, surface: string): WorkbenchBinding | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).sort().join(',') !== keys.join(',')) return;
  const v = value as WorkbenchBinding;
  if (v.version !== 1 || !Number.isSafeInteger(v.port) || v.port < 1 || v.port > 65535 ||
      !Number.isSafeInteger(v.hostPid) || v.hostPid < 1 || v.hostPid > 0xffffffff ||
      typeof v.webSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(v.webSha256) ||
      v.instanceId !== instanceId || !uuid.test(instanceId) || /^0+$/.test(instanceId.replaceAll('-', '')) ||
      typeof v.dccType !== 'string' || !hostPolicy(v.dccType) || hostPolicy(v.dccType)?.id !== surface) return;
  return Object.freeze({...v});
}

export function workbenchUrl(binding: WorkbenchBinding) {
  const url = new URL('http://127.0.0.1:' + binding.port + '/');
  url.search = new URLSearchParams({
    workbench:'personal', surface:'auroraview', dcc:binding.dccType,
    instanceId:binding.instanceId, dccPid:String(binding.hostPid),
  }).toString();
  return url;
}
