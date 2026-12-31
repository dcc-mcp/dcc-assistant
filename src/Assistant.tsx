import { SessionDrafts, type DraftOwner } from './session-drafts.js';
import { FocusProjectPicker } from './conversation/FocusProjectPicker.js';
import { Dictation } from './cuemesh/Dictation.js';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CodeXml, Plus, Cpu, ChevronDown } from 'lucide-react';
import { RemoteDisplayIcon, ThemeMoonIcon, ThemeSunIcon } from '@auroraview/icons/ui';
import { AgentWorkspace, visiblePanes, type AgentWorkspacePanel } from './agent-ui/workspace.js';
import WorkspaceSidebar from './cuemesh/WorkspaceSidebar.js';
import CueMeshThread from './cuemesh/Thread.js';
import { act, allowsRunInput, canManageWorkspace, currentComposer, currentSession, offline, scoped, submitRunInput, type AssistantClient, type Intent } from './client.js';
import { RunInputDraft, unavailable } from './run-input.js';

import { useConversationMode } from './conversation-mode.js';
import { ReadingOptions } from './ReadingOptions.js';
import { useReadingScale } from './reading-scale.js';
import { scenePrompt } from './scene-prompt.js';
import { applyThemeInstant } from './viewport-input.js';
import { HostFields } from './host-fields.js';
import { composerBehavior, embeddedHost, HostHint, HostReturn } from './embedded-host.js';
import { FirstSession } from './first-session.js';
import { PanelIdentity } from './PanelIdentity.js';
import { FocusArtPortrait } from './conversation/FocusArtPortrait.js';
import { publicNotice } from './presentation.js';
import { AssistantPersona } from './brand/AssistantPersona.js';
import type { PersonaProps } from './conversation/Persona.js';
import { motionFor } from './brand/motion.js';
import { assistantProfile, assistantRole, buddyDisplayName, personaLabels, personaState } from './brand/portrait.js';
import { publishedPictures } from './conversation/images.js';

function ThemeButton() {
  const [light, setLight] = useState(() => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light');
  const label = light ? '切换至深色' : '切换至浅色';
  const Icon = light ? ThemeMoonIcon : ThemeSunIcon;
  return <button type="button" className="cm-icon dc-theme" title={label} aria-label={label} onClick={() => {
    applyThemeInstant(light ? 'dark' : 'light');
    setLight(!light);
  }}><Icon size={16} decorative /></button>;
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
  const preferences = view.preferences;
  const embedded = embeddedHost(view.host && !view.host.theme && preferences
    ? {...view.host, theme: preferences.theme} : view.host);
  const composer = useMemo(() => currentComposer(view), [view]);
  const surface = embedded?.policy.id ?? (composer ? 'desktop' : undefined);
  const [scale, chooseScale] = useReadingScale(surface);
  const notice = session && publicNotice(view.notice);
  const avatar = view.agent?.avatar;
  const custom = useMemo(() => avatar && publishedPictures([avatar])[0], [avatar]);
  const profile = assistantProfile(view.agent ?? {});
  const role = assistantRole(view.agent?.role);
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
  const [drafts] = useState(()=>new SessionDrafts());
  const [interrupted, setInterrupted] = useState<DraftOwner>();
  const owner = useMemo(() => view.connected && view.agent && session
    ? { instanceId:view.instanceId, agentId:view.agent.id, sessionId:session.id } : undefined,
    [view.connected,view.instanceId,view.agent?.id,session?.id]);
  const lastOwner = useRef<DraftOwner | undefined>(undefined);
  useEffect(()=>{
    const last=lastOwner.current;
    if (owner) {
      lastOwner.current=owner;
      setInterrupted(undefined);
    } else if (last && client?.instanceId === last.instanceId && (!view.connected ||
        (view.agent?.id === last.agentId && (!view.previousSessionId || view.previousSessionId === last.sessionId)))) {
      setInterrupted(last);
    }
  },[client,owner,view.connected,view.agent?.id,view.previousSessionId]);
  const restorable = interrupted && !owner && view.connected && view.instanceId===interrupted.instanceId &&
    view.agent?.id===interrupted.agentId && view.canCreate ? interrupted : undefined;
  const errorScope = JSON.stringify([scope, pending?.key, pending?.attempt]);
  const [inputDraft] = useState(() => new RunInputDraft());
  const [supplementBusy, setSupplementBusy] = useState(false);
  const supplementLock = useRef(false);
  const [receipt, setReceipt] = useState<{scope: string; message: string; unsupported: boolean}>();
  const currentReceipt = receipt?.scope === errorScope ? receipt : undefined;
  const [error, setError] = useState<string | null>(null);
  const [recovered, setRecovered] = useState<{sessionId:string;prompt:string}>();
  // Recovery intent survives a failed snapshot read after create. It is cleared only
  // once a matching empty destination appears or the user explicitly cancels it.
  const [pendingRecovery, setPendingRecovery] = useState<DraftOwner>();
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
  // Keep a recovery intent alive across failed reads and polling. It resolves as soon
  // as a matching empty destination session is visible, or when the user cancels it.
  useEffect(()=>{
    if (!pendingRecovery || !client) return;
    const latest=scoped(client,client.getSnapshot());
    const active=currentSession(latest);
    const destination=drafts.recoveryDestination(pendingRecovery,{
      connected:latest.connected, instanceId:latest.instanceId, agentId:latest.agent?.id,
      sessionId:active?.id, hasMessages:latest.messages.length>0, pending:!!latest.pending,
    });
    if (!destination) return;
    const text=drafts.move(pendingRecovery,destination);
    setPendingRecovery(undefined);
    if (text) setRecovered({sessionId:destination.sessionId,prompt:text});
  },[client,pendingRecovery,view,drafts]);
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
  const [speakingIn, setSpeakingIn] = useState<string>();
  const recording = speakingIn === scope;
  const [preparing, setPreparing] = useState(false);
  const [firstSession] = useState(() => new FirstSession());
  useEffect(() => {
    if (panel === 'conversation' && !busy && !interrupted && !pendingRecovery &&
        firstSession.claim(client, view)) {
      setPreparing(true);
      void run({kind:'create'}).catch(noop).finally(() => setPreparing(false));
    }
  }, [client, view, panel, busy, interrupted, pendingRecovery, firstSession]);
  const enabled = !!session && view.canSend && !busy && !pending && !recording && !supplementBusy;
  const canSupplement = !!embedded && !!client?.submitRunInput && allowsRunInput(view) && !currentReceipt?.unsupported;
  const inputNotice = embedded && pending && !settled && !notice &&
    (canSupplement ? currentReceipt?.message : unavailable);
  const hostHint = embedded && <HostHint host={embedded} action={pending ? canSupplement ? '补充' : '结束后发送' : '发送'} />;
  const supplement = async (text: string) => {
    if (!owner || !canSupplement || lock.current || supplementLock.current || recording || !text.trim()) return false;
    supplementLock.current = true;
    setSupplementBusy(true);
    try {
      const result = await inputDraft.submit(text, body => submitRunInput(client, view, body),
        {scope:errorScope, owner, drafts});
      if (!result) return false;
      setReceipt({scope:errorScope, message:result.message, unsupported:!!result.unsupported});
      return result.accepted;
    } finally {
      supplementLock.current = false;
      setSupplementBusy(false);
    }
  };
  const locked = !view.connected || busy || supplementBusy || !!view.pending || recording;
  const newChat = view.canCreate ? () => void run({kind:'create'}).catch(noop) : undefined;
  const returnToHost = embedded && client?.returnHostFocus ? () => void run({kind: 'returnFocus'}).catch(noop) : undefined;
  const workspace = view.workspace?.supported ? view.workspace : undefined;
  const workspaceControls = session && workspace && (client?.chooseWorkspace || client?.clearWorkspace)
    ? <FocusProjectPicker selected={mode === 'coding' ? workspace.selected : undefined} disabled={locked}
        onBrowse={client?.chooseWorkspace && (() => {
          const previousMode = mode;
          const previousWorkspaceId = workspace.selected?.id;
          const expectedInstance = view.instanceId;
          const expectedAgent = view.agent?.id;
          const expectedSession = session.id;
          void run({kind:'chooseWorkspace'}).then(() => {
            if (previousMode === 'coding' || !client) return;
            const latest = scoped(client, client.getSnapshot());
            if (!latest.connected || latest.instanceId !== expectedInstance ||
                latest.agent?.id !== expectedAgent || latest.sessionId !== expectedSession) return;
            const nextWorkspaceId = latest.workspace?.supported ? latest.workspace.selected?.id : undefined;
            if (nextWorkspaceId && nextWorkspaceId !== previousWorkspaceId) chooseMode('coding');
          }).catch(noop);
        })}
        onClear={client?.clearWorkspace && mode === 'coding' && workspace.selected ? () =>
          void run({kind:'clearWorkspace', workspaceId: workspace.selected!.id}).catch(noop) : undefined} />
    : undefined;
  const targetName = embedded?.policy.name ?? '本机电脑';
  const projectBar = session && <div className="dcc-context-row dc-bound-context">
    <span className="dc-instance-chip" title={view.instanceId}>
      <RemoteDisplayIcon size={15} decorative />
      <span className="dc-bound-host" title={targetName}>{targetName}</span>
      {embedded && <small>· {view.instanceId.slice(0, 8)}</small>}
    </span>
    {workspaceControls}
  </div>;
  const models = session && client?.selectModel ? view.modelSelection : undefined;
  const modelPicker = models && <label className="dc-panel-model" title="仅更改当前会话的后续消息">
    <Cpu size={15} aria-hidden />
    <select id="cm-session-model-select" aria-label="当前会话模型" value={models.current} disabled={locked || !view.canSend}
      onChange={event => void run({kind:'selectModel', modelId:event.currentTarget.value,
        expectedModelId:models.current}).catch(noop)}>
      <option value="@default">运行时默认</option>
      {models.models.map(id => <option key={id} value={id}>{id}</option>)}
    </select>
    <ChevronDown size={12} aria-hidden />
  </label>;
  const voice = session && view.dictation && client?.dictation
    ? <Dictation sessionId={session.id} capability={view.dictation} transport={client.dictation}
        preferredLocale={preferences?.dictationLocale}
        disabled={!!pending || busy || supplementBusy || !view.canSend || panel !== 'conversation'}
        onActiveChange={active=>setSpeakingIn(active ? scope : undefined)}/>
    : undefined;
  const fields = embedded && session ? <HostFields key={'context-' + scope} host={view.host} /> : null;
  return <AgentWorkspace className="cm-workbench dc-reading dc-focus-workbench" preset={embedded ? 'dcc' : 'desktop'}
    surfaceProps={embedded?.root} layout={{compactBelow: 760, historyPercent: 17, previewPercent: 18}}
    compactConversation
    toolbar={({compact, slim, depth}) => {
      const visible = visiblePanes(compact, panel);
      return <>
        <div className="dc-thread-heading" data-assistant-role={role.id}>
          <h2 className="cm-title-button" tabIndex={-1} ref={heading}>{displayName}</h2>
          <PanelIdentity key={scope} title={displayName} session={session?.title ?? undefined}
            host={view.connected ? targetName + ' · ' + view.instanceId.slice(0, 8) : undefined}
            portrait={!custom && view.agent?.id === 'dcc-assistant' &&
              !view.agent.profile && !view.agent.skin && !view.agent.avatar &&
              !pending && profile === 'classic'
              ? <span className="dc-focus-avatar" aria-hidden><FocusArtPortrait /></span>
              : portrait(40, !!session && visible.conversation)}
            connected={view.connected} status={!pending ? label : undefined}
            onHistory={compact && !visible.history ? () => setPanel('history') : undefined} />
        </div>
        <div className="dc-head-actions">
          {newChat && !visible.history && !slim && (
            <button className="dc-header-control" aria-label="新对话" title="新对话" type="button"
              disabled={locked} onClick={newChat}><Plus size={19} aria-hidden /></button>)}
          {!slim && visible.conversation && workspace && <button className="dc-header-control dc-code-mode"
            aria-label={mode==='coding'?'切换到简洁模式':'切换到编码模式'}
            title={mode==='coding'?'编码模式 · 切回简洁':'编码模式 · 选择本地工作区'}
            aria-pressed={mode==='coding'} type="button" disabled={busy || recording}
            onClick={()=>chooseMode(mode==='coding'?'simple':'coding')}><CodeXml size={17} aria-hidden /></button>}
          <ReadingOptions mode={mode} chooseMode={chooseMode} disabled={busy || recording} scale={surface ? scale : undefined} chooseScale={chooseScale}>
            {depth !== 'normal' && visible.conversation && fields}
            {hostHint}
          </ReadingOptions>
          {!embedded && <ThemeButton />}
          {embedded && returnToHost && <HostReturn host={embedded} onReturn={returnToHost} />}
        </div>
      </>;
    }}
    notices={(notice || visibleError || restorable || inputNotice) && <div className="cm-notice-region" key={JSON.stringify([scope, notice?.kind, notice?.text])} tabIndex={0} aria-label="宿主消息">
      {inputNotice && <div className="av-run-status" role="status">{inputNotice}</div>}
      {(restorable || pendingRecovery) && <div className="cm-reconnected" role="status">
        <span>已重新连接。旧任务未重发，请重新选择工作区和附件。</span>
        <button type="button" disabled={locked || !!pendingRecovery} onClick={()=>{
          setPendingRecovery(restorable);
          void run({kind:'create'}).catch(noop);
        }}>
          {drafts.read(restorable ?? pendingRecovery!) ? '新建对话并恢复草稿' : '开始新对话'}
        </button>
        {pendingRecovery && <button type="button" disabled={locked} onClick={()=>setPendingRecovery(undefined)}>取消恢复</button>}
      </div>}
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
    {({depth}) => <section className="cm-conversation" aria-label="主对话" data-reading-scale={surface ? scale : undefined}
      data-chat-font={preferences?.chatFont}>
      {depth === 'normal' && fields}
      <CueMeshThread mode={mode} key={scope} memory={owner ? {owner, drafts} : undefined}
        activityDisplay={preferences?.reasoningDisplayMode}
        draft={recovered && recovered.sessionId===session?.id ? recovered : undefined}
        project={projectBar} modelPicker={modelPicker}
        voice={voice} sessionId={session?.id} messages={session ? view.messages : []} pending={pending}
        runState={state} hasAlert={!!notice || visibleError}
        composer={composer}
        emptyPrompt={scenePrompt(embedded?.policy.id ?? view.host?.id, composer?.capabilities.skills)}
        composerBehavior={embedded && composerBehavior(embedded,
          enabled || (canSupplement && !busy && !supplementBusy && !recording), returnToHost)}
        onRunInput={canSupplement ? supplement : undefined}
        inputBusy={busy || recording || supplementBusy}
        enabled={enabled} inputEnabled={!!session && view.canSend && !busy && !supplementBusy}
        canCancel={!!session && !settled && view.canCancel && !busy}
        onSend={(text, context) => run({
          kind: 'send', text, mode,
          context: mode === 'coding' && workspace?.selected && !context?.handoffTargetId && !context?.handoffId
            ? {...context ?? {referenceSessionIds:[], skillIds:[], attachments:[]},
                workspaceId: workspace.selected.id}
            : context,
        })}
        onCancel={() => run({kind:'cancel'}).catch(noop)} onDraftApplied={()=>setRecovered(undefined)} controls={undefined}
        emptyLabel={view.connected ? session ? '今天想做什么？'
          : preparing && !restorable && !visibleError ? '正在准备对话…' : '选择或新建会话'
          : '未连接宿主 · 发送已停用'} />
    </section>}
  </AgentWorkspace>;
}
