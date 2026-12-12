import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Circle, MessageSquare, Plus } from 'lucide-react';
import { AgentWorkspace, type AgentWorkspacePanel } from './agent-ui/workspace.js';
import WorkspaceSidebar from './cuemesh/WorkspaceSidebar.js';
import CueMeshThread from './cuemesh/Thread.js';
import { act, currentSession, offline, scoped, type AssistantClient, type Intent } from './client.js';

import { useConversationMode } from './conversation-mode.js';
import { readingScales, useReadingScale } from './reading-scale.js';
import { publicNotice } from './presentation.js';
import { hostPresentation, type AssistantSurface } from './host-presentation.js';
import { composerSource } from './composer.js';

const noop = () => {};
export function Assistant({client, surface}: {client?: AssistantClient; surface?: AssistantSurface}) {
  const watch = useCallback((fn: () => void) => client ? client.subscribe(fn) : noop, [client]);
  const read = useCallback(() => client ? scoped(client, client.getSnapshot()) : offline(), [client]);
  const view = useSyncExternalStore(watch, read, read);
  const session = currentSession(view);
  const composer = composerSource(view.composer, view.sessions, session, view.instanceId);
  const presentation = hostPresentation(surface, composer?.capabilities.skills);
  const name = view.agent?.name && view.agent.name !== 'DCC Assistant' ? view.agent.name : presentation.name;
  const sceneAction = presentation.sceneAction;
  const notice = session && publicNotice(view.notice);
  const [mode, chooseMode] = useConversationMode();
  const [scale, chooseScale] = useReadingScale(presentation.surface);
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
  const locked = !view.connected || busy || !!view.pending;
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
  const newChat = view.canCreate ? () => void run({kind:'create'}).catch(noop) : undefined;
  return <AgentWorkspace className={`cm-workbench cm-host-${presentation.surface}`} layout={{historyPercent: 17, previewPercent: 18}}
    toolbar={<div className="cm-assistant-actions">
      <button type="button" className="cm-icon cm-compact-new-chat" aria-label="新对话" title="新对话"
        disabled={locked || !newChat} onClick={newChat}><Plus size={17} /></button>
      <label className="cm-mode-picker"><span>对话模式</span><select aria-label="对话模式" title="对话模式" value={mode}
        onChange={event => chooseMode(event.target.value)}><option value="simple">简洁</option><option value="coding">编码</option></select></label>
    </div>}
    notices={(notice || visibleError) && <div className="cm-notice-region" hidden={!(notice || visibleError)} tabIndex={0} aria-label="宿主消息">
      {notice && <p className="cm-chat-error cm-notice" role="alert"><strong>{notice.kind === 'approval' ? '需要在宿主中确认' : '运行错误'}</strong> · {notice.text}</p>}
      {visibleError && <div className="cm-chat-error cm-error" role="alert">操作未完成。请检查宿主连接与会话状态后重试。</div>}
    </div>}
    labels={{ history: '记录', conversation: '对话' }} resizeLabels={{ history: '调整会话侧栏宽度' }}
    selectedPanel={panel} onPanelChange={setPanel}
    history={<WorkspaceSidebar mainAgent={view.agent} sessions={view.sessions} sessionId={session?.id}
      locked={locked}
      onSession={id => void run({kind:'open',id}).catch(noop)}
      onNew={newChat} />}>
    <section className="cm-conversation" aria-label="主对话" data-reading-scale={scale}>
      <header className="cm-chat-header">
        <div className="cm-conversation-identity"><div className="cm-chat-heading">
          <h2 className="cm-title-button" tabIndex={-1} ref={heading} title={name}>{name}</h2>
          {session && <p className="cm-identity-detail" title={session.title || session.id}>{session.title || '会话 ' + session.id.slice(-8)}</p>}
        </div></div>
        <div className="cm-chat-preferences">
          <label className="cm-reading-scale" title={`对话字号 · ${scale}%`}>
            <span aria-hidden="true">Aa</span>
            <select aria-label="对话字号" value={scale} onChange={event => chooseScale(event.target.value)}>
              {readingScales.map(size => <option key={size} value={size}>{size}%</option>)}
            </select>
          </label>
          <span role="status" className="cm-connection-status"><Circle size={8} fill="currentColor" className={view.connected ? 'cm-online' : ''} />{view.connected ? '已连接' : '未连接'}</span>
        </div>
      </header>
      <CueMeshThread mode={mode} key={JSON.stringify([view.instanceId, view.agent?.id, session?.id])} messages={session ? view.messages : []} pending={session ? view.pending : undefined}
        enabled={!!session && view.canSend && !busy && !view.pending} inputEnabled={!!session && view.canSend && !busy}
        canCancel={!!session && view.canCancel && !busy} onSend={(text, context) => run({kind:'send', text, context})}
        composer={composer}
        onCancel={() => run({kind:'cancel'}).catch(noop)} onDraftApplied={noop} controls={null}
        emptyPrompt={session && sceneAction ? {
          skill: sceneAction.skill,
          label: sceneAction.label,
          text: `请调用当前 DCC 实例的只读场景信息工具，返回${sceneAction.subject}。不要修改场景。`,
        } : undefined}
        emptyLabel={view.connected ? session ? '描述任务，开始对话' : '选择或新建会话' : '未连接宿主 · 发送已停用'} emptyAvatar={<MessageSquare size={26} aria-hidden />} />
    </section>
  </AgentWorkspace>;
}
