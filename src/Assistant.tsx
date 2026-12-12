import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Moon, Sun, SquarePen } from 'lucide-react';
import { AgentWorkspace, visiblePanes, type AgentWorkspacePanel } from './agent-ui/workspace.js';
import WorkspaceSidebar from './cuemesh/WorkspaceSidebar.js';
import CueMeshThread from './cuemesh/Thread.js';
import { act, currentComposer, currentSession, offline, scoped, type AssistantClient, type Intent } from './client.js';

import { useConversationMode } from './conversation-mode.js';
import { ReadingOptions } from './ReadingOptions.js';
import { useReadingScale } from './reading-scale.js';
import { scenePrompt } from './scene-prompt.js';
import { applyThemeInstant } from './viewport-input.js';
import { HostFields } from './host-fields.js';
import { composerBehavior, embeddedHost, HostHint, HostReturn } from './embedded-host.js';
import { DialogIdentity } from './conversation/DialogFrame.js';
import { publicNotice } from './presentation.js';
import { AssistantPersona } from './brand/AssistantPersona.js';
import type { PersonaProps } from './conversation/Persona.js';
import { motionFor } from './brand/motion.js';
import { assistantProfile, assistantRole, buddyDisplayName, personaLabels, personaState } from './brand/portrait.js';
import { publishedPictures } from './conversation/images.js';

function ThemeButton() {
  const [light, setLight] = useState(() => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light');
  const label = light ? '切换至深色' : '切换至浅色';
  return <button type="button" className="cm-icon dc-theme" title={label} aria-label={label} onClick={() => {
    applyThemeInstant(light ? 'dark' : 'light');
    setLight(!light);
  }}>{light ? <Moon size={16} /> : <Sun size={16} />}</button>;
}

const noop = () => {};
export function Assistant({client, motionPreference}: {
  client?: AssistantClient;
  motionPreference?: PersonaProps['motionPreference'];
}) {
  const watch = useCallback((fn: () => void) => client ? client.subscribe(fn) : noop, [client]);
  const read = useCallback(() => client ? scoped(client, client.getSnapshot()) : offline(), [client]);
  const view = useSyncExternalStore(watch, read, read);
  const session = currentSession(view);
  const embedded = embeddedHost(view.host);
  const composer = useMemo(() => currentComposer(view), [view]);
  const surface = embedded?.policy.id ?? (composer ? 'desktop' : undefined);
  const [scale, chooseScale] = useReadingScale(surface);
  const notice = session && publicNotice(view.notice);
  const avatar = view.agent?.avatar;
  const custom = useMemo(() => avatar && publishedPictures([avatar])[0], [avatar]);
  const profile = assistantProfile(view.agent ?? {});
  const role = assistantRole(view.agent?.role);
  const displayName = buddyDisplayName(view.agent?.name);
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
  const pending = session ? view.pending : undefined;
  const scope = JSON.stringify([view.instanceId, view.agent?.id, session?.id]);
  const errorScope = JSON.stringify([scope, pending?.key, pending?.attempt]);
  const [error, setError] = useState<string | null>(null);
  const visibleError = !notice && error === errorScope;
  // A terminal snapshot can still carry the last fragment until history catches up.
  const settled = view.outcome === 'success' || view.outcome === 'failed';
  const state = personaState({
    pending: settled ? undefined : pending, sessionId: session?.id, messages: view.messages,
    notice: visibleError ? 'error' : notice?.kind,
    outcome: session ? view.outcome : undefined,
  });
  const label = notice || visibleError ? '' : personaLabels[state];
  const portrait = (size: number, active = false) => custom
    ? <img className="dc-assistant-portrait" src={custom.src} alt="" width={size} height={size} />
    : <AssistantPersona key={JSON.stringify([view.instanceId, view.agent?.id, session?.id, profile])}
        profile={profile} state={active ? state : 'idle'} size={size}
        motionPreference={active ? motionPreference : 'off'}
        motion={active ? pose => motionFor(profile, pose) : undefined} />;
  const run = async (intent: Intent) => {
    if (lock.current) throw new Error('正在处理');
    lock.current = true; setBusy(true); setError(null);
    try {
      await act(client, view, intent);
      if ((intent.kind === 'open' || intent.kind === 'create') && panel === 'history') {
        returnFocus.current = true; setPanel('conversation');
      }
    }
    catch (cause) { setError(errorScope); throw cause; }
    finally { lock.current = false; setBusy(false); }
  };
  const enabled = !!session && view.canSend && !busy && !pending;
  const locked = !view.connected || busy || !!view.pending;
  const newChat = view.canCreate ? () => void run({kind:'create'}).catch(noop) : undefined;
  const returnToHost = embedded && client?.returnHostFocus ? () => void run({kind: 'returnFocus'}).catch(noop) : undefined;
  const fields = embedded && session ? <HostFields key={'context-' + scope} host={view.host} /> : null;
  return <AgentWorkspace className="cm-workbench dc-reading" preset={embedded ? 'dcc' : 'desktop'}
    surfaceProps={embedded?.root} layout={{compactBelow: 760, historyPercent: 17, previewPercent: 18}}
    compactConversation
    toolbar={({compact, slim, depth}) => {
      const visible = visiblePanes(compact, panel);
      return <>
        {!embedded && !view.agent && <span className="dcc-buddy-lockup" role="img" aria-label="DCC Buddy" />}
        <div className="dc-thread-heading" data-assistant-role={role.id}>
          <DialogIdentity
            avatar={view.agent ? portrait(40, !!session && visible.conversation) : <span className="dc-buddy" aria-hidden />}
            title={<h2 className="cm-title-button" tabIndex={-1} ref={heading} title={session?.title || displayName}>{displayName}</h2>}
            status={<span role="status" className="cm-connection-status" data-online={view.connected}>
              {view.connected ? '已连接' : '未连接'}{!pending && label && ' · ' + label}
            </span>}
          />
        </div>
        <div className="dc-head-actions">
          {newChat && !visible.history && !slim && (
            <button className="dc-header-control" aria-label="新对话" title="新对话" type="button"
              disabled={locked} onClick={newChat}><SquarePen size={17} aria-hidden /></button>)}
          <ReadingOptions mode={mode} chooseMode={chooseMode} scale={surface ? scale : undefined} chooseScale={chooseScale}>
            {depth !== 'normal' && visible.conversation && fields}
            {embedded && (slim || depth !== 'normal') && <HostHint host={embedded} />}
          </ReadingOptions>
          {!embedded && <ThemeButton />}
          {embedded && returnToHost && <HostReturn host={embedded} onReturn={returnToHost} />}
        </div>
      </>;
    }}
    notices={(notice || visibleError) && <div className="cm-notice-region" key={JSON.stringify([scope, notice?.kind, notice?.text])} tabIndex={0} aria-label="宿主消息">
      {notice && <p className="cm-chat-error cm-notice" role="alert"><strong>{notice.kind === 'approval' ? '需要在宿主中确认' : '运行错误'}</strong> · {notice.text}</p>}
      {visibleError && <div className="cm-chat-error cm-error" role="alert">操作未完成。请检查宿主连接与会话状态后重试。</div>}
    </div>}
    labels={{ history: '记录', conversation: '对话' }} resizeLabels={{ history: '调整会话侧栏宽度' }}
    selectedPanel={panel} onPanelChange={setPanel}
    history={({compact}) => <WorkspaceSidebar showNew={visiblePanes(compact, panel).history}
      mainAgent={view.agent && {...view.agent, name: displayName}} avatar={portrait(56)} roleLabel={role.label} sessions={view.sessions} sessionId={session?.id}
      locked={locked}
      onSession={id => void run({kind:'open',id}).catch(noop)}
      onNew={newChat} />}>
    {({depth}) => <section className="cm-conversation" aria-label="主对话" data-reading-scale={surface ? scale : undefined}>
      {depth === 'normal' && fields}
      <CueMeshThread mode={mode} key={scope} sessionId={session?.id} messages={session ? view.messages : []} pending={pending}
        runState={state} hasAlert={!!notice || visibleError}
        composer={composer}
        emptyPrompt={scenePrompt(embedded?.policy.id ?? view.host?.id, composer?.capabilities.skills)}
        composerBehavior={embedded && composerBehavior(embedded, enabled, returnToHost)}
        enabled={enabled} inputEnabled={!!session && view.canSend && !busy}
        canCancel={!!session && !settled && view.canCancel && !busy} onSend={(text, context) => run({kind:'send', text, context})}
        onCancel={() => run({kind:'cancel'}).catch(noop)} onDraftApplied={noop} controls={embedded ? <HostHint host={embedded} /> : null}
        emptyLabel={view.connected ? session ? '描述任务，开始对话' : '选择或新建会话' : '未连接宿主 · 发送已停用'} />
    </section>}
  </AgentWorkspace>;
}
