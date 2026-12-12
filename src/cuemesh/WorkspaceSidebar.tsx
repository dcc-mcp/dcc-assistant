import { MessageSquare, Pin, Plus, Search } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { Agent, Session } from '../client.js';

const timestamp = new Intl.DateTimeFormat('zh-CN', {month: 'short', day: 'numeric'});
const formatDate = (value: string) => Number.isFinite(Date.parse(value)) ? timestamp.format(new Date(value)) : '';

export default function WorkspaceSidebar({mainAgent, avatar, roleLabel, sessions, sessionId, locked, onSession, onNew}: {
  mainAgent?: Agent; avatar?: ReactNode; roleLabel?: string; sessions: readonly Session[]; sessionId?: string; locked: boolean;
  onSession: (id: string) => void; onNew?: () => void;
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
  return <aside className="cm-history" aria-label="Agent 侧栏">
    <header className="cm-sidebar-toolbar" aria-label="会话操作">
      <label className="cm-history-search"><Search size={14} aria-hidden="true" />
        <input aria-label="搜索会话" placeholder="搜索会话" value={query} onChange={event => onSearch(event.target.value)} />
      </label>
      <button type="button" className="cm-icon cm-new-chat" aria-label="新对话" title="新对话"
        disabled={locked || !mainAgent || !onNew} onClick={onNew}><Plus size={17} /></button>
    </header>
    <div className="cm-sidebar-scroll">
      {mainAgent && <nav className="cm-primary-agent" aria-label="主 Agent">
        <div className="cm-main-agent" data-main-agent="true">
          {avatar && <span className="cm-main-agent-avatar" aria-hidden>{avatar}</span>}
          <span className="cm-main-agent-copy">
            <strong title={mainAgent.name || mainAgent.id}>{mainAgent.name || mainAgent.id}</strong>
            <small className="cm-main-agent-label"><Pin size={10} aria-hidden />{roleLabel ?? '主助手'}</small>
          </span>
        </div>
      </nav>}
      <nav className="cm-history-list" aria-label="主 Agent 会话">
        <h2 className="cm-history-heading" title="后端未提供父子关系的记录按当前主 Agent 归属显示">主 Agent 会话</h2>
        {!visibleSessions.length && <p>{term ? '没有匹配的会话' : mainAgent ? '此主 Agent 暂无会话' : '暂无主 Agent'}</p>}
        {visibleSessions.map((item) => <button type="button" key={item.id} disabled={locked}
          aria-current={sessionId === item.id ? 'page' : undefined} onClick={() => onSession(item.id)}>
          <MessageSquare size={14} aria-hidden />
          <span><strong title={item.title || item.id}>{item.title || '会话 ' + item.id.slice(-8)}</strong>
            <small>{[mainAgent?.name || item.agent_id, formatDate(item.updated_at)].join(' · ')}</small></span>
        </button>)}
      </nav>
    </div>
  </aside>;
}
