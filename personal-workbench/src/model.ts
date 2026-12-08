/** Presentation only. The host passes already-authorized content, never raw runtime traces or handles. */
export type ChatSkinId = 'codex-minimal' | 'antigravity-studio' | 'graphite-dcc' | 'warm-editorial' | 'compact-td';
export type ReasoningDisplayMode = 'minimal' | 'steps_only' | 'expanded';
export interface ExecutionStep {
  id: string;
  status: 'running' | 'done' | 'failed';
  text: string;
  durationMs?: string;
  file?: {name: string};
}
export interface PersonalTurn {
  id: string;
  userText?: string;
  replyMarkdown: string;
  source?: string;
  quotedText?: string;
  timestamp?: string;
  dccRefs?: readonly string[];
  skillChips?: readonly string[];
  referenceLabels?: readonly string[];
  documents?: readonly {id: string; name: string; previewText?: string; sizeBytes?: number}[];
  /** Optional public, user-visible progress summaries; not private model reasoning. */
  thoughtText?: string;
  thoughtDurationSec?: string;
  steps?: readonly ExecutionStep[];
  streaming?: boolean;
  errorText?: string;
}

/** Structural subset of the shared web client's normalized message. Extra fields aren't forwarded. */
export interface PersonalHistoryMessage {
  id: string;
  role: string;
  content: string;
  context?: { app?: string; attrs?: Record<string, unknown> };
}

function strings(x: unknown): string[] | undefined {
  return Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : undefined;
}

/** Project one session's ordered, append-only history. Never merge equal prompts by text.
 * Prefer the original persisted run identity. Without one, pair only adjacent user → assistant messages.
 * For richer/parallel live data, provide the host's grouped PersonalTurn[] snapshot directly instead.
 */
export function toPersonalTurns(messages: readonly PersonalHistoryMessage[]): PersonalTurn[] {
  const turns: PersonalTurn[] = [];
  const byRun = new Map<string, PersonalTurn>();
  let adjacent: PersonalTurn | undefined;
  for (const msg of messages) {
    if (msg.role !== 'assistant' && msg.role !== 'user') { adjacent = undefined; continue; }
    const attrs = msg.context?.attrs;
    const run = (typeof attrs?.run_id === 'string' && attrs.run_id) || /^msg_(run_[A-Za-z0-9_-]+)_(?:user|assistant)$/.exec(msg.id)?.[1];
    if (msg.role === 'assistant') {
      const target = run ? byRun.get(run) : adjacent;
      if (target) {
        target.replyMarkdown += (target.replyMarkdown ? '\n\n' : '') + msg.content;
      } else {
        const own = {id: msg.id, replyMarkdown: msg.content};
        turns.push(own);
        if (run) byRun.set(run, own);
      }
      adjacent = undefined;
      continue;
    }
    const turn: PersonalTurn = {
      id: msg.id, userText: msg.content, replyMarkdown: '', source: msg.context?.app,
      dccRefs: strings(attrs?.dcc_refs), skillChips: strings(attrs?.skill_chips),
      quotedText: typeof attrs?.quoted_text === 'string' ? attrs.quoted_text : undefined,
    };
    turns.push(turn);
    if (run) byRun.set(run, turn);
    adjacent = run ? undefined : turn;
  }
  return turns;
}
