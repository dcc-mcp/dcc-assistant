import { MessageSquare, Pin, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import type { Agent, Session } from '../client.js';

const timestamp = new Intl.DateTimeFormat('zh-CN', {month: 'short', day: 'numeric'});
const formatDate = (value: string) => Number.isFinite(Date.parse(value)) ? timestamp.format(new Date(value)) : '';

export default function WorkspaceSidebar({mainAgent, sessions, sessionId, locked, onSession, onNew}: {
  mainAgent?: Agent; sessions: readonly Session[]; sessionId?: string; locked: boolean;
  onSession: (id: string) => void; onNew?: () => void;
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, onSearch] = useState('');
  const term = query.trim().toLowerCase();
  const visibleSessions = sessions.filter((session) => (!mainAgent || session.agent_id === mainAgent.id)
    && (!term || [session.title, session.id].some((part) => part?.toLowerCase().includes(term))));
  return <aside className="cm-history" aria-label="Agent 侧栏">
    <header className="cm-sidebar-toolbar" aria-label="会话操作">
      <button type="button" className="cm-icon cm-sidebar-search-toggle" aria-label="搜索 Agent 或会话"
        aria-expanded={searchOpen || !!query} aria-controls="cm-sidebar-search"
        onClick={() => setSearchOpen((open) => !open)}><Search size={16} /></button>
      <button type="button" className="cm-icon cm-new-chat" aria-label="新对话" title="新对话"
        disabled={locked || !mainAgent || !onNew} onClick={onNew}><Plus size={17} /></button>
    </header>
    {(searchOpen || query) && <label className="cm-history-search" id="cm-sidebar-search"><Search size={14} />
      <input autoFocus aria-label="搜索 Agent 或会话" placeholder="搜索 Agent 或会话" value={query}
        onChange={(event) => onSearch(event.target.value)} />
    </label>}
    <div className="cm-sidebar-scroll">
      {mainAgent && <nav className="cm-primary-agent" aria-label="主 Agent">
        <div className="cm-main-agent" data-main-agent="true">
          <span className="cm-main-agent-copy">
            <strong title={mainAgent.name || mainAgent.id}>{mainAgent.name || mainAgent.id}</strong>
            <small className="cm-main-agent-label"><Pin size={10} aria-hidden />主 Agent</small>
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
