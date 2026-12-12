import { createContext, useContext, type ReactNode } from 'react';
import type { HostPolicy, HostSpecialty } from '../../src/conversation/HostTheme.js';
import { AssistantPersona } from '../../src/brand/AssistantPersona.js';
import type { PersonaProps, PersonaState } from '../../src/conversation/Persona.js';
import { motionFor, posterFor } from './motion/index.js';
import { assistantProfile, assistantRole, buddyDisplayName, isBusyState, personaLabels, personaState, type AssistantProfile, type PortraitPending, type RunOutcome } from '../../src/brand/portrait.js';
import { BookOpen, ChevronDown, Link2, PanelLeft, PanelRight } from 'lucide-react';

/** Only visible stream progress crosses this boundary. Historical steps cannot activate a pet. */
interface StreamProgress {
  state: 'idle' | 'thinking' | 'speaking' | 'failed'; policy?: HostPolicy; runKey?: string;
  attempt?: number;
  ended?: boolean;
}
export const StreamExpression = createContext<StreamProgress>({state:'idle'});

export interface PersonalWorkbenchHeaderProps {
  agentDisplayName: string;
  agentId?: string;
  sessionId?: string;
  profile?: AssistantProfile;
  role?: HostSpecialty;
  /** Current scoped run only. Omit on disconnect, approval, error or completion. */
  pending?: PortraitPending;
  outcome?: RunOutcome;
  notice?: 'approval' | 'error';
  /** Optional pre-authorized, host-owned identity mark. No vendor assets are included. */
  avatar?: ReactNode;
  /** Override the packaged atlases for a selected session. Return undefined for a still. */
  motion?: (profile: AssistantProfile, state: PersonaState) => string | undefined;
  /** Follow the OS unless the user explicitly chose on or off. */
  motionPreference?: PersonaProps['motionPreference'];
  /** Omit unknown status rather than fabricating an online indicator. */
  status?: 'idle' | 'running';
  instanceCount?: number;
  memoryLines?: number;
  sidebarCollapsed?: boolean;
  rightPaneCollapsed?: boolean;
  agentProfileOpen?: boolean;
  onToggleSidebar?: () => void;
  onToggleProfile?: () => void;
  onToggleRightPane?: () => void;
  onShowMemory?: () => void;
  onShowChannels?: () => void;
}

export function workbenchState(
  {status, pending, sessionId, outcome, notice}: Partial<PersonalWorkbenchHeaderProps>,
  stream: StreamProgress,
): PersonaState {
  if (notice === 'error') return 'failed';
  if (notice === 'approval') return 'waiting';
  if (outcome || status === 'idle') return personaState({outcome});
  const matches = (!stream.runKey || stream.runKey === pending?.key) &&
    (stream.attempt === undefined || stream.attempt === pending?.attempt);
  if (stream.ended && stream.runKey && matches) return stream.state;
  if (stream.state === 'failed' && !stream.ended) return 'failed';
  const current = stream.ended || matches ? pending : undefined;
  const state = personaState({pending: current, sessionId});
  if (state === 'thinking' && !current?.phase && stream.state === 'speaking') return 'speaking';
  if (state !== 'idle') return state;
  if (stream.ended) return status === 'running' ? 'thinking' : 'idle';
  return stream.state !== 'idle' ? stream.state : status === 'running' ? 'thinking' : 'idle';
}

/** Optional CenterChatPane header slot. Navigation is presentation intent, not a host API. */
export function PersonalWorkbenchHeader({agentDisplayName: savedName, agentId, sessionId, profile, role, pending, outcome, notice, avatar, status, instanceCount = 0, memoryLines,
  motion = motionFor, motionPreference, sidebarCollapsed = true, rightPaneCollapsed = true, agentProfileOpen = false,
  onToggleSidebar, onToggleProfile, onToggleRightPane, onShowMemory, onShowChannels}: PersonalWorkbenchHeaderProps) {
  const agentDisplayName = buddyDisplayName(savedName);
  const stream = useContext(StreamExpression);
  const {policy} = stream;
  const identity = assistantProfile({id: agentId, name: agentDisplayName, profile}, policy);
  const assignment = assistantRole(role, policy);
  const expression = workbenchState({status, pending, sessionId, outcome, notice}, stream);
  return (
      <header data-assistant-role={assignment.id} data-dcc-specialty={assignment.specialty} aria-label={assignment.label} className="grid h-[64px] shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-[var(--dcc-divider)] px-3 select-none sm:h-[70px] sm:px-4">
        {/* Left: DCC Gateway Context Drawer Toggle + Live Gateway Pill */}
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onToggleSidebar}
            disabled={!onToggleSidebar}
            aria-expanded={!sidebarCollapsed}
            title={!onToggleSidebar ? undefined : sidebarCollapsed ? '展开 DCC Buddy 网关与场景大纲侧栏' : '收起网关侧栏'}
            className={`inline-flex h-[30px] items-center gap-1.5 rounded-[9px] border px-2.5 text-[12px] font-medium transition-colors ${
              !sidebarCollapsed
                ? 'border-[var(--dcc-border-strong)] bg-[var(--dcc-active)] text-[var(--dcc-text)]'
                : 'border-[var(--dcc-card-border)] bg-[var(--dcc-card)] text-[var(--dcc-secondary)] hover:text-[var(--dcc-text)]'
            }`}
          >
            <PanelLeft size={13.5} />
            <span>对话</span>
            {instanceCount > 0 && (
              <span className="ml-0.5 inline-flex items-center gap-1 border-l border-[var(--dcc-divider)] pl-1.5 font-mono-tabular text-[10.5px] text-[var(--dcc-muted)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
                <span>{instanceCount}</span>
              </span>
            )}
          </button>
        </div>

        <span className="sr-only" role="status" aria-live="polite">{personaLabels[expression]}</span>
        {/* The host owns the avatar override and the profile action. */}
        <button
          type="button"
          onClick={onToggleProfile}
          disabled={!onToggleProfile}
          aria-expanded={agentProfileOpen}
          title={agentDisplayName}
          className="group flex flex-col items-center justify-center gap-1 px-4 py-1"
        >
          <span
            className={`relative grid h-[46px] w-[46px] place-items-center rounded-full border bg-[var(--dcc-card)] motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:scale-[1.06] ${
              agentProfileOpen
                ? 'border-[var(--dcc-focus-border)] ring-2 ring-[var(--dcc-active)]'
                : 'border-[var(--dcc-border-strong)]'
            }`}
          >
            {avatar ?? <AssistantPersona key={JSON.stringify([agentId, sessionId, identity])}
              profile={identity} size={44} state={expression}
              motionPreference={motionPreference}
              poster={sessionId?.trim() && motion === motionFor ? posterFor(identity, expression) : undefined}
              motion={sessionId?.trim() ? pose => motion(identity, pose) : undefined} />}
            {status && (expression === 'idle' || isBusyState(expression)) && <span
              className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[var(--dcc-canvas)] ${
                isBusyState(expression) ? 'bg-[#3b82f6]' : 'bg-[#22c55e]'
              }`}
            />}
          </span>
          <span className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold leading-none tracking-[-0.01em] text-[var(--dcc-text)]">
            <span>{agentDisplayName}</span>
            <ChevronDown size={10.5} className="text-[var(--dcc-muted)]" />
          </span>
        </button>

        {/* Right: Memory Gauge + IM Channel + Right Built-in Container Toggle */}
        <div className="flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={onShowMemory}
            disabled={!onShowMemory}
            title="跨端互通记忆 (MEMORY.md)"
            className="hidden h-[28px] items-center gap-1.5 rounded-full border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] px-2.5 font-mono-tabular text-[11px] text-[var(--dcc-secondary)] transition-colors hover:border-[var(--dcc-border-strong)] hover:text-[var(--dcc-text)] sm:inline-flex"
          >
            <BookOpen size={11.5} />
            <span>
              {memoryLines !== undefined ? `${memoryLines}/200` : '记忆'}
            </span>
          </button>

          <button
            type="button"
            onClick={onShowChannels}
            disabled={!onShowChannels}
            title="飞书 / 钉钉机器人通道"
            className="hidden h-[28px] items-center gap-1 rounded-full border border-[var(--dcc-card-border)] bg-[var(--dcc-card)] px-2.5 text-[11.5px] text-[var(--dcc-secondary)] transition-colors hover:border-[var(--dcc-border-strong)] hover:text-[var(--dcc-text)] md:inline-flex"
          >
            <Link2 size={12} />
            <span>频道</span>
          </button>

          <button
            type="button"
            onClick={onToggleRightPane}
            disabled={!onToggleRightPane}
            aria-expanded={!rightPaneCollapsed}
            title={!onToggleRightPane ? undefined : rightPaneCollapsed ? '展开右侧内置容器' : '收起右侧内置容器'}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${
              !rightPaneCollapsed
                ? 'border-[var(--dcc-border-strong)] bg-[var(--dcc-active)] text-[var(--dcc-text)]'
                : 'border-[var(--dcc-card-border)] bg-[var(--dcc-card)] text-[var(--dcc-secondary)] hover:text-[var(--dcc-text)]'
            }`}
          >
            <PanelRight size={13} />
            <span className="hidden sm:inline">容器</span>
          </button>
        </div>
      </header>
  );
}
