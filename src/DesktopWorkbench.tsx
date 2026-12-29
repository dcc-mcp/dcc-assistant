import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Assistant } from './Assistant.js';
import { ActivityDots } from './conversation/ActivityDots.js';
import { type AssistantClient, scoped } from './client.js';
import { workbenchUrl, type WorkbenchBinding } from './workbench-link.js';
import { connectInputs, currentLink } from './workbench-input.js';

/**
 * Keep the native transport in the reviewed outer document. The inner frame
 * runs Desktop's real personal workbench and uses its own same-origin client.
 * Only explicitly negotiated native input capabilities may cross the frame.
 */
function DesktopFrame({binding, client}: {binding: WorkbenchBinding; client:AssistantClient}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [attempt,setAttempt] = useState(0);
  const [status,setStatus] = useState<'loading'|'checking'|'ready'|'delayed'>('loading');
  const url = workbenchUrl(binding);
  useEffect(() => {
    let confirmed = false;
    if (!frame.current) return;
    const release = connectInputs(frame.current, binding, client, url.origin, () => confirmed);
    const wait = window.setTimeout(() => setStatus(last => last === 'ready' ? last : 'delayed'), 4500);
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
      allow="clipboard-write 'src'; clipboard-read 'none'"
      onLoad={() => setStatus(last => last === 'loading' ? 'checking' : last)}
      tabIndex={status === 'ready' ? 0 : -1} />
    {status !== 'ready' && <div role="status">
      {status !== 'delayed' ? <span className="dc-connection-status">
        <ActivityDots />{status === 'loading' ? '正在打开对话' : '正在核对当前场景'}
      </span> : <>
        <p>还在等待当前场景。可以继续在编辑器中工作。</p>
        <button type="button" onClick={() => { setStatus('loading'); setAttempt(n => n + 1); }}>重新连接</button>
      </>}
    </div>}
  </div>;
}

export function DesktopWorkbench({client, linked = false}: {client: AssistantClient; linked?: boolean}) {
  const watch = useCallback((notify: () => void) => client.subscribe(notify), [client]);
  const read = useCallback(() => scoped(client, client.getSnapshot()), [client]);
  const view = useSyncExternalStore(watch, read, read);
  const link = view.workbench;
  const [retained, setRetained] = useState<WorkbenchBinding>();
  const [sessionInstance, setSessionInstance] = useState<string | undefined>(() =>
    view.sessionId ? client.instanceId : undefined);
  useEffect(() => {
    if (link && link !== retained) setRetained(link);
    else if (view.connected && !link && retained) setRetained(undefined);
    if (view.sessionId && sessionInstance !== client.instanceId) {
      setSessionInstance(client.instanceId);
    } else if (view.connected && link && !view.sessionId && sessionInstance) {
      setSessionInstance(undefined);
    }
  }, [link, retained, view.connected, view.sessionId, sessionInstance, client.instanceId]);
  const active = link ?? retained;
  const hasConversation = Boolean(view.sessionId || sessionInstance === client.instanceId);
  if (linked && !active && !hasConversation) {
    return <section className="dc-desktop-panel" aria-label="DCC Buddy">
      <div className="dc-link-offline" role="status">
        <span className="dc-connection-status">
          <ActivityDots />{view.connected ? '正在等待匹配的工作台' : '正在连接 DCC Buddy'}
        </span>
        <p>请确认桌面端已启动。连接后会自动打开对话。</p>
      </div>
    </section>;
  }
  if (!active || active.instanceId !== client.instanceId || hasConversation) return <Assistant client={client} />;
  return <section className="dc-desktop-panel" aria-label="DCC Buddy">
    {link && <div className="dc-linked-frame">
      <DesktopFrame key={[link.instanceId,link.hostPid,link.port,link.webSha256].join('/')} binding={link} client={client} />
    </div>}
    {!link && <div className="dc-link-offline" role="status">客户端已断开，正在等待重新连接…</div>}
  </section>;
}
