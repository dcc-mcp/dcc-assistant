import type { KeyboardEvent } from 'react';
import { CornerUpLeft } from 'lucide-react';
import { hostComposerKey, hostPolicy, hostSubmitMode, hostTheme, nativeHostStyle, type HostAppearance } from './conversation/HostTheme.js';
import type { ComposerBehavior } from './agent-ui/thread.js';

/** Only a scoped client snapshot can select a host. Mono/brand controls stay native. */
export function embeddedHost(host?: HostAppearance) {
  const theme = hostTheme(host?.id);
  const policy = hostPolicy(host?.id);
  if (!host || !theme || !policy) return;
  const mode = hostSubmitMode(policy, host.submitMode);
  const scheme = host.theme === 'dark' || host.theme === 'light' ? host.theme : undefined;
  return {
    policy, mode,
    root: {
      'data-dcc-host': theme.id,
      'data-dcc-theme': scheme,
      'data-dcc-density': theme.density,
      'data-dcc-surface': theme.surface,
      'data-dcc-input': theme.input,
      'data-dcc-dock': policy.dock,
      'data-dcc-submit': mode,
      'data-dcc-specialty': policy.specialty,
      style: {...theme.style, ...nativeHostStyle(host)},
    },
    layout: {
      compactBelow: policy.compactBelow,
      historyPercent: Math.max(18, Math.min(32, Math.round(policy.width * 60 / policy.compactBelow))),
    },
  };
}
type Embedded = NonNullable<ReturnType<typeof embeddedHost>>;

export function HostPanel({host, onReturn}: {host: Embedded; onReturn?: () => void}) {
  const {name, panel} = host.policy;
  return <div className="dc-host-panel" data-dcc-slot="panel" title={name + " · " + panel}>
    <strong>{name}</strong><span className="dc-host-location">{panel}</span>
    {onReturn && <button type="button" className="dc-host-return" onClick={onReturn}
      aria-label={'返回 ' + name} title={'返回 ' + name + (host.policy.reserve.includes('Escape') ? '' : ' (Esc)')}><CornerUpLeft size={15} aria-hidden /></button>}
  </div>;
}

export function HostHint({host}: {host: Embedded}) {
  const mod = host.mode === 'ctrlEnter';
  return <span className="dc-host-hint"><span><kbd>{mod ? 'Ctrl / ⌘ + Enter' : 'Enter'}</kbd> 发送</span>
    <span className="dc-host-newline"><kbd>{mod ? 'Enter' : 'Shift + Enter'}</kbd> 换行</span></span>;
}

/** Textarea-local only. The host keeps navigation, drawing, transport and global shortcuts. */
export function composerAction(event: KeyboardEvent<HTMLTextAreaElement>, mode: Embedded['mode'], hostId?: string) {
  if (event.defaultPrevented || event.currentTarget.getAttribute('aria-expanded') === 'true' ||
      event.currentTarget.hasAttribute('aria-controls')) return;
  return hostComposerKey(event.nativeEvent, mode, hostId);
}

export function composerBehavior(host: Embedded, enabled: boolean, onReturn?: () => void): ComposerBehavior {
  const bottom = host.policy.dock === 'bottom';
  return {
    minRows: bottom ? 1 : 2,
    maxRows: bottom ? 4 : host.mode === 'ctrlEnter' ? 8 : 6,
    enterKeyHint: host.mode === 'ctrlEnter' ? 'enter' : 'send',
    onKeyDown(event) {
      const action = composerAction(event, host.mode, host.policy.id);
      if (!action || (action === 'return' && !onReturn)) return;
      event.preventDefault();
      event.stopPropagation();
      if (action === 'return') onReturn?.();
      else if (action === 'send' && enabled) event.currentTarget.form?.requestSubmit();
    },
  };
}
