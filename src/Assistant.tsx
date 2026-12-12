import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Circle, Moon, Sun } from 'lucide-react';
import { AgentWorkspace, type AgentWorkspacePanel } from './agent-ui/workspace.js';
import WorkspaceSidebar from './cuemesh/WorkspaceSidebar.js';
import CueMeshThread from './cuemesh/Thread.js';
import { act, currentSession, offline, scoped, type AssistantClient, type Intent } from './client.js';

import { useConversationMode } from './conversation-mode.js';
import { applyThemeInstant } from './viewport-input.js';
import { publicNotice } from './presentation.js';

function ThemeButton() {
  const [light, setLight] = useState(() => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light');
  const label = light ? '切换至深色' : '切换至浅色';
  return <button type="button" className="cm-icon dc-theme" title={label} aria-label={label} onClick={() => {
    applyThemeInstant(light ? 'dark' : 'light');
    setLight(!light);
  }}>{light ? <Moon size={16} /> : <Sun size={16} />}</button>;
}

const noop = () => {};
export function Assistant({client}: {client?: AssistantClient}) {
  const watch = useCallback((fn: () => void) => client ? client.subscribe(fn) : noop, [client]);
  const read = useCallback(() => client ? scoped(client, client.getSnapshot()) : offline(), [client]);
  const view = useSyncExternalStore(watch, read, read);
  const session = currentSession(view);
  const notice = session && publicNotice(view.notice);
  const [mode, chooseMode] = useConversationMode();
  const [panel, setPanel] = useState<AgentWorkspacePanel>('conversation');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (panel === 'conversation' && returnFocus.current) {
      returnFocus.current = false;
      heading.current?.focus({preventScroll: true});
    }
  }, [panel]);
  const [error, setError] = useState<{instance: string; session?: string} | null>(null);
  const visibleError = error && error.instance === view.instanceId && error.session === session?.id;
  const run = async (intent: Intent) => {
    if (lock.current) throw new Error('正在处理');
    lock.current = true; setBusy(true); setError(null);
    try {
      await act(client, view, intent);
      if ((intent.kind === 'open' || intent.kind === 'create') && panel === 'history') {
        returnFocus.current = true; setPanel('conversation');
      }
    }
    catch (cause) { setError({instance: view.instanceId, session: session?.id}); throw cause; }
    finally { lock.current = false; setBusy(false); }
  };
  return <AgentWorkspace className="cm-workbench" layout={{historyPercent: 17, previewPercent: 18}}
    toolbar={<><span className="dc-family" role="img" aria-label="DCC-MCP" /><label className="cm-mode-picker"><span>对话模式</span><select aria-label="对话模式" value={mode}
      onChange={event => chooseMode(event.target.value)}><option value="simple">简洁</option><option value="coding">编码</option></select></label><ThemeButton /></>}
    notices={(notice || visibleError) && <div className="cm-notice-region" hidden={!(notice || visibleError)} tabIndex={0} aria-label="宿主消息">
      {notice && <p className="cm-chat-error cm-notice" role="alert"><strong>{notice.kind === 'approval' ? '需要在宿主中确认' : '运行错误'}</strong> · {notice.text}</p>}
      {visibleError && <div className="cm-chat-error cm-error" role="alert">操作未完成。请检查宿主连接与会话状态后重试。</div>}
    </div>}
    labels={{ history: '记录', conversation: '对话' }} resizeLabels={{ history: '调整会话侧栏宽度' }}
    selectedPanel={panel} onPanelChange={setPanel}
    history={<WorkspaceSidebar mainAgent={view.agent} sessions={view.sessions} sessionId={session?.id}
      locked={!view.connected || busy || !!view.pending}
      onSession={id => void run({kind:'open',id}).catch(noop)}
      onNew={view.canCreate ? () => void run({kind:'create'}).catch(noop) : undefined} />}>
    <section className="cm-conversation" aria-label="主对话">
      <header className="cm-chat-header">
        <div className="cm-conversation-identity"><span className="dc-buddy" aria-hidden /><div className="cm-chat-heading">
          <h2 className="cm-title-button" tabIndex={-1} ref={heading}>{view.agent?.name || 'DCC Buddy'}</h2>
          {session && <p className="cm-identity-detail">{session.title || session.id}</p>}
        </div></div>
        <span role="status" className="cm-connection-status"><Circle size={8} fill="currentColor" className={view.connected ? 'cm-online' : ''} />{view.connected ? '已连接' : '未连接'}</span>
      </header>
      <CueMeshThread mode={mode} key={`${view.instanceId}:${session?.id ?? ''}`} messages={session ? view.messages : []} pending={session ? view.pending : undefined}
        enabled={!!session && view.canSend && !busy && !view.pending} inputEnabled={!!session && view.canSend && !busy}
        canCancel={!!session && view.canCancel && !busy} onSend={text => run({kind:'send', text})}
        onCancel={() => run({kind:'cancel'}).catch(noop)} onDraftApplied={noop} controls={null}
        emptyLabel={view.connected ? session ? '描述任务，开始对话' : '选择或新建会话' : '未连接宿主 · 发送已停用'} emptyAvatar={<span className="dc-buddy" />} />
    </section>
  </AgentWorkspace>;
}
