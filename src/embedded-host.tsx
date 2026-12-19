import type { KeyboardEvent } from 'react';
import { CornerUpLeft } from 'lucide-react';
import { hostComposerKey, hostPolicy, hostSubmitMode, type HostAppearance } from './conversation/HostTheme.js';
import { dialogPalette } from './dialog-palette.js';
import type { ComposerBehavior } from '@auroraview/agent-ui';

/** Only a scoped client snapshot can select a host. Mono/brand controls stay native. */
export function embeddedHost(host?: HostAppearance) {
  const policy = hostPolicy(host?.id);
  if (!host || !policy) return;
  const mode = hostSubmitMode(policy, host.submitMode);
  const scheme = host.theme === 'dark' || host.theme === 'light' ? host.theme : undefined;
  return {
    policy, mode,
    root: {
      'data-dcc-host': policy.id,
      'data-dcc-theme': scheme,
      'data-dcc-submit': mode,
      style: dialogPalette(policy.id, host),
    },
  };
}
type Embedded = NonNullable<ReturnType<typeof embeddedHost>>;

export function HostReturn({host, onReturn}: {host: Embedded; onReturn: () => void}) {
  const label = '返回 ' + host.policy.name;
  return <button type="button" className="dc-host-return" onClick={onReturn}
    aria-label={label} title={label + (host.policy.reserve.includes('Escape') ? '' : ' (Esc)')}>
    <CornerUpLeft size={16} aria-hidden />
  </button>;
}

export function HostHint({host, action = '发送'}: {host: Embedded; action?: string}) {
  const mod = host.mode === 'ctrlEnter';
  return <span className="dc-host-hint"><span><kbd>{mod ? 'Ctrl / ⌘ + Enter' : 'Enter'}</kbd> {action}</span>
    <span className="dc-host-newline"><kbd>{mod ? 'Enter' : 'Shift + Enter'}</kbd> 换行</span></span>;
}

/** Textarea-local only. The host keeps navigation, drawing, transport and global shortcuts. */
export function composerAction(event: KeyboardEvent<HTMLTextAreaElement>, mode: Embedded['mode'], hostId?: string) {
  if (event.defaultPrevented || event.currentTarget.getAttribute('aria-expanded') === 'true' ||
      event.currentTarget.hasAttribute('aria-controls')) return;
  return hostComposerKey(event.nativeEvent, mode, hostId);
}

export function composerBehavior(host: Embedded, enabled: boolean, onReturn?: () => void): ComposerBehavior {
  return {
    minRows: 1,
    maxRows: 7,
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
