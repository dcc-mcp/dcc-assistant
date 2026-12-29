import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { FocusIdentity } from './conversation/FocusChat.js';
import { DialogIdentity } from './conversation/DialogFrame.js';

export function PanelIdentity({title, portrait, session, host, connected, status, onHistory}: {
  title: string; portrait: ReactNode; session?: string; host?: string;
  connected: boolean; status?: string; onHistory?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('focusin', closeOutside, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('focusin', closeOutside, true);
    };
  }, [open]);
  return <div ref={root} className="dc-panel-identity" onKeyDown={event => {
    if (event.key !== 'Escape' || !open || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    event.stopPropagation();
    event.preventDefault();
    setOpen(false);
    trigger.current?.focus({preventScroll:true});
  }}>
    <DialogIdentity avatar={portrait}
      title={<FocusIdentity title={title} ref={trigger} aria-label={'当前助理 · ' + title}
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(v => !v)} />}
      status={<span role="status" className="cm-connection-status" data-online={connected}>
        {connected ? '已连接' : '未连接'}{status && ' · ' + status}
      </span>} />
    {open && <div id={id} className="dc-panel-identity-details">
      <strong>{host || 'DCC Buddy'} · {connected ? '已连接' : '未连接'}</strong>
      {session && <span>{session}</span>}
      {onHistory && <button type="button" onClick={() => {setOpen(false); onHistory();}}>会话记录</button>}
    </div>}
  </div>;
}
