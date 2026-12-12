import type { CSSProperties } from 'react';
import { hostTheme, nativeHostStyle, type HostAppearance } from './conversation/HostTheme.js';

/** Pass palette tokens and explicit accessibility sizing, never a host-specific layout. */
export function dialogPalette(id: string, native?: HostAppearance): CSSProperties {
  const theme = hostTheme(id);
  if (!theme) return {};
  const defaults = Object.entries(theme.style).filter(([name, value]) =>
    name === '--dcc-host-scheme' || (typeof value === 'string' && value.startsWith('#')));
  const overrides = native && hostTheme(native.id)?.id === theme.id ? nativeHostStyle(native) : {};
  return {...Object.fromEntries(defaults), ...overrides};
}
