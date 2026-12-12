import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Circle, Moon, Plus, Sun } from 'lucide-react';
import { AgentWorkspace, type AgentWorkspacePanel } from './agent-ui/workspace.js';
import WorkspaceSidebar from './cuemesh/WorkspaceSidebar.js';
import CueMeshThread from './cuemesh/Thread.js';
import { act, canManageWorkspace, currentComposer, currentSession, offline, scoped, type AssistantClient, type Intent } from './client.js';

import { useConversationMode } from './conversation-mode.js';
import { readingScales, useReadingScale } from './reading-scale.js';
import { scenePrompt } from './scene-prompt.js';
import { applyThemeInstant } from './viewport-input.js';
import { HostFields } from './host-fields.js';
import { composerBehavior, embeddedHost, HostHint, HostPanel } from './embedded-host.js';
import { publicNotice } from './presentation.js';
import { AssistantPersona } from './brand/AssistantPersona.js';
import type { PersonaProps } from './conversation/Persona.js';
import { motionFor, posterFor } from './brand/motion.js';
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
  const profile = assistantProfile(view.agent ?? {}, embedded?.policy);
  const role = assistantRole(view.agent?.role, embedded?.policy);
  const displayName = buddyDisplayName(view.agent?.name);
  // A different live panel must not flip this conversation into coding mode while a
  // workspace may be attached, whether the host picks, clears, or both.
  const [mode, chooseMode] = useConversationMode(canManageWorkspace(client));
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
    outcome: session && view.outcome,
  });
  const label = notice || visibleError ? '' : personaLabels[state];
  const portrait = (size: number, active = false) => custom
    ? <img className="dc-assistant-portrait" src={custom.src} alt="" width={size} height={size} />
    : <AssistantPersona key={JSON.stringify([view.instanceId, view.agent?.id, session?.id, profile])}
        profile={profile} state={active ? state : 'idle'} size={size}
        poster={active ? posterFor(profile, state) : undefined}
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
  const workspace = view.workspace?.supported ? view.workspace : undefined;
  const workspaceControls = session && mode === 'coding' && workspace && (client?.chooseWorkspace || client?.clearWorkspace)
    ? <span className="cm-workspace-controls" data-dcc-slot="workspace">
        {workspace.selected && <span className="cm-workspace-label" title={workspace.selected.label} aria-live="polite">{workspace.selected.label}</span>}
        <button type="button" aria-label={workspace.selected ? '更换工作区' : '选择工作区'}
          title={workspace.selected ? workspace.selected.label : '选择工作区'} disabled={locked || !client?.chooseWorkspace}
          onClick={() => void run({kind: 'chooseWorkspace'}).catch(noop)}>{workspace.selected ? '更换' : '选择工作区'}</button>
        {workspace.selected && <button type="button" aria-label="移除工作区" title="移除工作区"
          disabled={locked || !client?.clearWorkspace}
          onClick={() => void run({kind: 'clearWorkspace', workspaceId: workspace.selected!.id}).catch(noop)}>移除</button>}
      </span>
    : undefined;
  return <AgentWorkspace className="cm-workbench" preset={embedded ? 'dcc' : 'desktop'}
    surfaceProps={embedded?.root} layout={embedded?.layout ?? {historyPercent: 17, previewPercent: 18}}
    toolbar={<>{!embedded && <span className="dcc-buddy-lockup" role="img" aria-label="DCC Buddy" />}
      {surface && newChat && panel === 'conversation' && <button type="button" className="cm-icon cm-compact-new-chat"
        aria-label="新对话" title="新对话" disabled={locked} onClick={newChat}><Plus size={17} /></button>}
      <label className="cm-mode-picker"><span>对话模式</span><select aria-label="对话模式" value={mode} disabled={busy}
      onChange={event => chooseMode(event.target.value)}><option value="simple">简洁</option><option value="coding">编码</option></select></label>{!embedded && <ThemeButton />}</>}
    notices={(notice || visibleError) && <div className="cm-notice-region" hidden={!(notice || visibleError)} tabIndex={0} aria-label="宿主消息">
      {notice && <p className="cm-chat-error cm-notice" role="alert"><strong>{notice.kind === 'approval' ? '需要在宿主中确认' : '运行错误'}</strong> · {notice.text}</p>}
      {visibleError && <div className="cm-chat-error cm-error" role="alert">操作未完成。请检查宿主连接与会话状态后重试。</div>}
    </div>}
    labels={{ history: '记录', conversation: '对话' }} resizeLabels={{ history: '调整会话侧栏宽度' }}
    selectedPanel={panel} onPanelChange={setPanel}
    history={<WorkspaceSidebar mainAgent={view.agent && {...view.agent, name: displayName}} avatar={portrait(56)} roleLabel={role.label} sessions={view.sessions} sessionId={session?.id}
      locked={locked}
      onSession={id => void run({kind:'open',id}).catch(noop)}
      onNew={newChat} />}>
    <section className="cm-conversation" aria-label="主对话" data-reading-scale={surface ? scale : undefined}>
      {embedded && <HostPanel host={embedded} onReturn={returnToHost} />}
      <header className="cm-chat-header">
        <div className="cm-conversation-identity" data-assistant-role={role.id} title={role.label}>{view.agent ? portrait(40, !!session) : <span className="dc-buddy" aria-hidden />}<div className="cm-chat-heading">
          <h2 className="cm-title-button" tabIndex={-1} ref={heading}>{displayName}</h2>
          {session && <p className="cm-identity-detail">{session.title || session.id}</p>}
        </div></div>
        {surface && <label className="cm-icon cm-reading-scale" title={`对话字号 · ${scale}%`}>
          <span aria-hidden="true">Aa</span>
          <select aria-label="对话字号" value={scale} onChange={event => chooseScale(event.target.value)}>
            {readingScales.map(size => <option key={size} value={size}>{size}%</option>)}
          </select>
        </label>}
        <span role="status" className="cm-connection-status"><Circle size={8} fill="currentColor" className={view.connected ? 'cm-online' : ''} />{view.connected ? '已连接' : '未连接'}{!pending && label && ' · ' + label}</span>
      </header>
      {embedded && session && <HostFields host={view.host} />}
      {workspaceControls}
      <CueMeshThread mode={mode} key={scope} sessionId={session?.id} messages={session ? view.messages : []} pending={pending}
        runState={state} hasAlert={!!notice || visibleError}
        composer={composer}
        emptyPrompt={scenePrompt(embedded?.policy.id ?? view.host?.id, composer?.capabilities.skills)}
        composerBehavior={embedded && composerBehavior(embedded, enabled, returnToHost)}
        enabled={enabled} inputEnabled={!!session && view.canSend && !busy}
        canCancel={!!session && !settled && view.canCancel && !busy}
        onSend={(text, context) => run({
          kind: 'send', text, mode,
          context: mode === 'coding' && workspace?.selected && !context?.handoffTargetId && !context?.handoffId
            ? {...context ?? {referenceSessionIds:[], skillIds:[], attachments:[]},
                workspaceId: workspace.selected.id}
            : context,
        })}
        onCancel={() => run({kind:'cancel'}).catch(noop)} onDraftApplied={noop} controls={embedded ? <HostHint host={embedded} /> : null}
        emptyLabel={view.connected ? session ? '描述任务，开始对话' : '选择或新建会话' : '未连接宿主 · 发送已停用'} emptyAvatar={portrait(72)} />
    </section>
  </AgentWorkspace>;
}
