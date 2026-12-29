import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Assistant } from './Assistant.js';
import { type AssistantClient, scoped } from './client.js';
import { workbenchUrl, type WorkbenchBinding } from './workbench-link.js';
import { connectInputs, currentLink } from './workbench-input.js';

/**
 * Keep the native transport in the reviewed outer document. The inner frame
 * runs Desktop's real personal workbench and uses its own same-origin client.
 * The only native capabilities are a user-selected folder and dictation.
 */
function DesktopFrame({binding, client}: {binding: WorkbenchBinding; client:AssistantClient}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [attempt,setAttempt] = useState(0);
  const [status,setStatus] = useState<'loading'|'ready'|'delayed'>('loading');
  const url = workbenchUrl(binding);
  useEffect(() => {
    let confirmed = false;
    if (!frame.current) return;
    const release = connectInputs(frame.current, binding, client, url.origin, () => confirmed);
    const wait = window.setTimeout(() => setStatus(last => last === 'ready' ? last : 'delayed'), 15000);
    const ready = (event: MessageEvent) => {
      if (!event.isTrusted || !currentLink(client, binding) ||
          event.origin !== url.origin || !frame.current || event.source !== frame.current.contentWindow ||
          event.data?.type !== 'dcc-buddy:workbench-ready' ||
          event.data?.instanceId !== binding.instanceId || event.data?.hostPid !== binding.hostPid) return;
      confirmed = true;
      clearTimeout(wait);
      setStatus('ready');
    };
    window.addEventListener('message', ready);
    return () => { release(); clearTimeout(wait); window.removeEventListener('message', ready); };
  }, [url.origin,binding.instanceId,binding.hostPid,binding.webSha256,client,attempt]);
  return <div className="dc-desktop-link" data-ready={status === 'ready'}>
    <iframe ref={frame} key={attempt} title="DCC Buddy · 专注助理" src={url.href}
      sandbox="allow-scripts allow-same-origin allow-forms" referrerPolicy="no-referrer"
      tabIndex={status === 'ready' ? 0 : -1} />
    {status !== 'ready' && <div role="status">
      {status === 'loading' ? '正在连接 DCC Buddy…' : <>
        <p>客户端尚未确认当前实例。</p>
        <button type="button" onClick={() => { setStatus('loading'); setAttempt(n => n + 1); }}>重新连接</button>
      </>}
    </div>}
  </div>;
}

export function DesktopWorkbench({client}: {client: AssistantClient}) {
  const watch = useCallback((notify: () => void) => client.subscribe(notify), [client]);
  const read = useCallback(() => scoped(client, client.getSnapshot()), [client]);
  const view = useSyncExternalStore(watch, read, read);
  const link = view.workbench;
  const [retained, setRetained] = useState<WorkbenchBinding>();
  useEffect(() => {
    if (link && link !== retained) setRetained(link);
    else if (view.connected && !link && view.sessionId && retained) setRetained(undefined);
  }, [link,retained,view.connected,view.sessionId]);
  const active = link ?? retained;
  if (!active || active.instanceId !== client.instanceId || view.sessionId) return <Assistant client={client} />;
  return <section className="dc-desktop-panel" aria-label="DCC Buddy">
    {link && <div className="dc-linked-frame">
      <DesktopFrame key={[link.instanceId,link.hostPid,link.port,link.webSha256].join('/')} binding={link} client={client} />
    </div>}
    {!link && <div className="dc-link-offline" role="status">客户端已断开，正在等待重新连接…</div>}
  </section>;
}
