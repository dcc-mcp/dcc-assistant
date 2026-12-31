import { DialogIdentity } from '../../src/conversation/DialogFrame.js';
import { createContext, useContext, type ReactNode } from 'react';
import type { HostSpecialty } from '../../src/conversation/HostTheme.js';
import { AssistantPersona } from '../../src/brand/AssistantPersona.js';
import type { PersonaProps, PersonaState } from '../../src/conversation/Persona.js';
import { motionFor } from './motion/index.js';
import { assistantProfile, assistantRole, buddyDisplayName, personaLabels, personaState, type AssistantProfile, type PortraitPending, type RunOutcome } from '../../src/brand/portrait.js';
import { BookOpen, ChevronDown, Link2 } from 'lucide-react';
import { DockLeftIcon, DockRightIcon } from '@auroraview/icons/ui';

/** Only visible stream progress crosses this boundary. Historical steps cannot activate a pet. */
interface StreamProgress {
  state: 'idle' | 'thinking' | 'speaking' | 'failed'; runKey?: string;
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
  const identity = assistantProfile({id: agentId, name: agentDisplayName, profile});
  const assignment = assistantRole(role);
  const expression = workbenchState({status, pending, sessionId, outcome, notice}, stream);
  const sideLabel = sidebarCollapsed ? '展开 DCC Buddy 网关与场景大纲侧栏' : '收起网关侧栏';
  const paneLabel = rightPaneCollapsed ? '展开右侧内置容器' : '收起右侧内置容器';
  return (
    <header data-assistant-role={assignment.id} aria-label={assignment.label} className="dcc-dialog-header">
      <DialogIdentity
        avatar={avatar ?? <AssistantPersona key={JSON.stringify([agentId, sessionId, identity])}
          profile={identity} size={44} state={expression}
          motionPreference={motionPreference}
          motion={sessionId?.trim() ? pose => motion(identity, pose) : undefined} />}
        title={<button type="button" onClick={onToggleProfile} disabled={!onToggleProfile}
          aria-expanded={agentProfileOpen} title={agentDisplayName} className="dcc-profile-trigger">
          <span>{agentDisplayName}</span>
          {onToggleProfile && <ChevronDown size={14} aria-hidden />}
        </button>}
        status={<span role="status" aria-live="polite">{personaLabels[expression]}</span>}
        actions={<>
          <button type="button" onClick={onToggleSidebar} disabled={!onToggleSidebar}
            aria-expanded={!sidebarCollapsed} title={sideLabel} aria-label={'对话 · ' + sideLabel}>
            <DockLeftIcon size={16} decorative />
            <span className="dcc-action-caption">对话</span>
            {instanceCount > 0 && <span className="dcc-instance-count">{instanceCount}</span>}
          </button>
          <button type="button" onClick={onShowMemory} disabled={!onShowMemory}
            title="跨端互通记忆 (MEMORY.md)" aria-label="记忆">
            <BookOpen size={16} aria-hidden />
            <span className="dcc-action-caption">{memoryLines !== undefined ? `${memoryLines}/200` : '记忆'}</span>
          </button>
          <button type="button" onClick={onShowChannels} disabled={!onShowChannels}
            title="飞书 / 钉钉机器人通道" aria-label="频道">
            <Link2 size={16} aria-hidden /><span className="dcc-action-caption">频道</span>
          </button>
          <button type="button" onClick={onToggleRightPane} disabled={!onToggleRightPane}
            aria-expanded={!rightPaneCollapsed} aria-label={paneLabel} title={paneLabel}>
            <DockRightIcon size={16} decorative /><span className="dcc-action-caption">容器</span>
          </button>
        </>}
      />
    </header>
  );
}
