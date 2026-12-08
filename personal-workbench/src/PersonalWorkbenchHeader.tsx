import type { ReactNode } from 'react';
import { BookOpen, ChevronDown, Link2, PanelLeft, PanelRight } from 'lucide-react';

export interface PersonalWorkbenchHeaderProps {
  agentDisplayName: string;
  /** Optional pre-authorized, host-owned identity mark. No vendor assets are included. */
  avatar?: ReactNode;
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

/** Optional CenterChatPane header slot. Navigation is presentation intent, not a host API. */
export function PersonalWorkbenchHeader({agentDisplayName, avatar, status, instanceCount = 0, memoryLines,
  sidebarCollapsed = true, rightPaneCollapsed = true, agentProfileOpen = false,
  onToggleSidebar, onToggleProfile, onToggleRightPane, onShowMemory, onShowChannels}: PersonalWorkbenchHeaderProps) {
  return (
      <header className="grid h-[64px] shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-[var(--dcc-divider)] px-3 select-none sm:h-[70px] sm:px-4">
        {/* Left: DCC Gateway Context Drawer Toggle + Live Gateway Pill */}
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onToggleSidebar}
            disabled={!onToggleSidebar}
            aria-expanded={!sidebarCollapsed}
            title={!onToggleSidebar ? undefined : sidebarCollapsed ? '展开 DCC-MCP 网关与场景大纲侧栏' : '收起网关侧栏'}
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

        {/* Center: Prominent Animated Personal Agent Mascot Stage (Clicks toggle Right-Docked Agent Sidebar!) */}
        <button
          type="button"
          onClick={onToggleProfile}
          disabled={!onToggleProfile}
          aria-expanded={agentProfileOpen}
          title={agentDisplayName}
          className="group flex flex-col items-center justify-center gap-1 px-4 py-1"
        >
          <span
            className={`relative grid h-[46px] w-[46px] place-items-center rounded-full border bg-[var(--dcc-card)] transition-transform duration-150 group-hover:scale-[1.06] ${
              agentProfileOpen
                ? 'border-[var(--dcc-focus-border)] ring-2 ring-[var(--dcc-active)]'
                : 'border-[var(--dcc-border-strong)]'
            }`}
          >
            {avatar ?? agentDisplayName.slice(0, 1)}
            {status && <span
              className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-[var(--dcc-canvas)] ${
                status === 'running' ? 'bg-[#3b82f6]' : 'bg-[#22c55e]'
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
