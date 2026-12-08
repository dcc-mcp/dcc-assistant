import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { Circle, MessageSquare } from 'lucide-react';
import { AgentWorkspace, type AgentWorkspacePanel } from './agent-ui/workspace.js';
import WorkspaceSidebar from './cuemesh/WorkspaceSidebar.js';
import CueMeshThread from './cuemesh/Thread.js';
import { act, currentSession, offline, scoped, type AssistantClient, type Intent } from './client.js';

const noop = () => {};
const noSkills = new Map<string, unknown>();
export function Assistant({client}: {client?: AssistantClient}) {
  const watch = useCallback((fn: () => void) => client ? client.subscribe(fn) : noop, [client]);
  const read = useCallback(() => client ? scoped(client, client.getSnapshot()) : offline(), [client]);
  const view = useSyncExternalStore(watch, read, read);
  const session = currentSession(view);
  const [panel, setPanel] = useState<AgentWorkspacePanel>('conversation');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const run = async (intent: Intent) => {
    if (lock.current) throw new Error('正在处理');
    lock.current = true; setBusy(true); setError('');
    try { await act(client, view, intent); if (intent.kind === 'open' || intent.kind === 'create') setPanel('conversation'); }
    catch (cause) { setError('操作未完成。请检查宿主连接与会话状态后重试。'); throw cause; }
    finally { lock.current = false; setBusy(false); }
  };
  return <AgentWorkspace className="cm-workbench" layout={{historyPercent: 17, previewPercent: 18}}
    labels={{ history: 'Agent', conversation: '对话' }} resizeLabels={{ history: '调整会话侧栏宽度' }}
    selectedPanel={panel} onPanelChange={setPanel}
    history={<WorkspaceSidebar mainAgent={view.agent} sessions={view.sessions} sessionId={session?.id}
      locked={!view.connected || busy || !!view.pending}
      onSession={id => void run({kind:'open',id}).catch(noop)}
      onNew={view.canCreate ? () => void run({kind:'create'}).catch(noop) : undefined} />}>
    <section className="cm-conversation" aria-label="主对话">
      <header className="cm-chat-header">
        <div className="cm-conversation-identity"><div className="cm-chat-heading">
          <h2 className="cm-title-button">{view.agent?.name || 'DCC Assistant'}</h2>
          {session && <p className="cm-identity-detail">{session.title || session.id}</p>}
        </div></div>
        <span role="status" className="cm-connection-status"><Circle size={8} fill="currentColor" className={view.connected ? 'cm-online' : ''} />{view.connected ? '已连接' : '未连接'}</span>
      </header>
      {error && <div className="cm-chat-error cm-error" role="alert">{error}</div>}
      <CueMeshThread key={`${view.instanceId}:${session?.id ?? ''}`} messages={session ? view.messages : []} pending={session ? view.pending : undefined}
        enabled={!!session && view.canSend && !busy && !view.pending} inputEnabled={!!session && view.canSend && !busy}
        canCancel={!!session && view.canCancel && !busy} onSend={text => run({kind:'send', text})}
        onCancel={() => run({kind:'cancel'}).catch(noop)} onDraftApplied={noop} generatedSkillIds={noSkills} controls={null}
        emptyLabel={view.connected ? session ? '描述任务，开始对话' : '选择或新建会话' : '未连接宿主 · 发送已停用'} emptyAvatar={<MessageSquare size={26} aria-hidden />} />
    </section>
  </AgentWorkspace>;
}
