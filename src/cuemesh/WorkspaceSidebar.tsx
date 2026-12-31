import { SquarePen, Search } from 'lucide-react';
import { AgentToolIcon } from '@auroraview/agent-ui/icons';
import { useMemo, useState, type ReactNode } from 'react';
import type { Agent, Session } from '../client.js';

const timestamp = new Intl.DateTimeFormat('zh-CN', {month: 'short', day: 'numeric'});
const formatDate = (value: string) => Number.isFinite(Date.parse(value)) ? timestamp.format(new Date(value)) : '';

export default function WorkspaceSidebar({mainAgent, avatar, roleLabel, sessions, sessionId, locked, onSession, onNew, showNew = true}: {
  mainAgent?: Agent; avatar?: ReactNode; roleLabel?: string; sessions: readonly Session[]; sessionId?: string; locked: boolean;
  showNew?: boolean; onSession: (id: string) => void; onNew?: () => void;
}) {
  const [query, onSearch] = useState('');
  const term = query.trim().toLowerCase();
  const visibleSessions = useMemo(() => {
    const seen = new Set<string>();
    return sessions.filter(session => {
      if (session.agent_id !== mainAgent?.id || seen.has(session.id)) return false;
      if (term && ![session.title, session.id].some(value => value?.toLowerCase().includes(term))) return false;
      seen.add(session.id);
      return true;
    });
  }, [sessions, mainAgent?.id, term]);
  return <aside className="cm-history" aria-label="对话历史">
    <header className="cm-sidebar-toolbar" aria-label="会话操作">
      <label className="cm-history-search"><Search size={14} aria-hidden="true" />
        <input aria-label="搜索会话" autoComplete="off" placeholder="搜索会话" value={query} onChange={event => onSearch(event.target.value)} />
      </label>
      {showNew && <button type="button" className="cm-icon cm-new-chat" aria-label="新对话" title="新对话"
        disabled={locked || !mainAgent || !onNew} onClick={onNew}><SquarePen size={17} aria-hidden /></button>}
    </header>
    <div className="cm-sidebar-scroll">
      {mainAgent && <nav className="cm-primary-agent" aria-label="当前助手">
        <div className="cm-main-agent" data-main-agent="true">
          {avatar && <span className="cm-main-agent-avatar" aria-hidden>{avatar}</span>}
          <span className="cm-main-agent-copy">
            <strong title={mainAgent.name || mainAgent.id}>{mainAgent.name || mainAgent.id}</strong>
            <small className="cm-main-agent-label">{roleLabel ?? '主助手'}</small>
          </span>
        </div>
      </nav>}
      <nav className="cm-history-list" aria-label="最近对话">
        <h2 className="cm-history-heading">最近对话</h2>
        {!visibleSessions.length && <p>{term ? '没有匹配的会话' : mainAgent ? '还没有对话' : '等待连接助手'}</p>}
        {visibleSessions.map((item) => <button type="button" key={item.id} disabled={locked}
          aria-current={sessionId === item.id ? 'page' : undefined} onClick={() => onSession(item.id)}>
          <AgentToolIcon name="chat" size={14} decorative />
          <span><strong title={item.title?.trim() || undefined}>{item.title?.trim() || '未命名对话'}</strong>
            <small>{formatDate(item.updated_at)}</small></span>
        </button>)}
      </nav>
    </div>
  </aside>;
}
