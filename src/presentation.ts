import type { AgentActivity, AgentActivityStatus } from './agent-ui/activity-model.js';

/** Only a trusted host may publish these human-readable projections. Never pass a raw model event. */
export type PublicDetail =
  | { kind: 'summary'; text: string }
  | { kind: 'tool'; name: string; status: AgentActivityStatus }
  | { kind: 'command'; command: string; status: AgentActivityStatus; exitCode?: number }
  | { kind: 'diff'; path: string; patch: string; status: AgentActivityStatus };
export type ConversationMode = 'simple' | 'coding';
export const MODE_KEY = 'dcc-assistant:conversation-mode:v1';
export const readMode = (value: unknown): ConversationMode => value === 'coding' ? 'coding' : 'simple';
export type HostNotice = { kind: 'approval' | 'error'; text: string };

const statuses = new Set<unknown>(['pending', 'running', 'completed', 'failed', 'cancelled']);
const bounded = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length <= limit && !!value.trim();

/** Copy approved scalar fields only. Never stringify nested metadata, tool arguments, logs or results. */
export function publicDetails(value: unknown): { summaries: string[]; activities: AgentActivity[] } {
  const summaries: string[] = [], activities: AgentActivity[] = [];
  if (!Array.isArray(value)) return { summaries, activities };
  for (const entry of value.slice(0, 32)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    if (entry.kind === 'summary') {
      if (bounded(entry.text, 2048)) summaries.push(entry.text);
      continue;
    }
    if (!statuses.has(entry.status)) continue;
    const status = entry.status as AgentActivityStatus;
    if (entry.kind === 'tool' && bounded(entry.name, 512)) activities.push({kind:'tool', status, name:entry.name});
    if (entry.kind === 'command' && bounded(entry.command, 4096)) {
      const activity: AgentActivity = {kind:'command', status, command:entry.command};
      if (Number.isSafeInteger(entry.exitCode)) activity.exitCode = entry.exitCode;
      activities.push(activity);
    }
    if (entry.kind === 'diff' && bounded(entry.path, 2048) && bounded(entry.patch, 65536)) {
      activities.push({kind:'diff', status, path:entry.path, patch:entry.patch});
    }
  }
  return {summaries, activities};
}
export function publicNotice(value: unknown): HostNotice | undefined {
  if (!value || typeof value !== 'object' || !('kind' in value) || !('text' in value)) return;
  if ((value.kind === 'approval' || value.kind === 'error') && bounded(value.text,2048)) return {kind:value.kind,text:value.text};
}

// The producer MUST send only final/streamed user-visible response text. Private provider streams
// are not an input to this UI. Drop legacy fenced envelopes, even malformed/incomplete ones,
// instead of interpreting them as authorization to expose tools, model state, or raw JSON.
const thoughtTag = /<(\/?)(think|thinking|analysis|reasoning)\b[^>]*>/gi;
const indentedCode = /^(?: {4}|\t)/;
const fenceStart = /^ {0,3}(`{3,}|~{3,})\s*([^\s`~]*)/;
const fenceEnd = /^ {0,3}(`{3,}|~{3,})\s*$/;
const atxHeading = /^ {0,3}#{1,6}(?:\s|$)/;
const hiddenFence = /^(?:auroraview-[\w-]+|dcc-plan|cuemesh-[\w-]+|think|thinking|reasoning|analysis|chain-of-thought)$/i;

type Range = {start: number; end: number};
type Block = 'omit' | 'verbatim' | 'blank' | 'prose';

/**
 * Classify lines into Markdown blocks. Fences and four-space indented blocks are literal;
 * headings, blank lines and block starts delimit paragraphs so an inline span cannot cross them.
 * A run of indented lines stays one code block until a non-indented line arrives.
 */
function blocks(lines: string[]): {kind: Block[]; paragraph: number[]} {
  const kind: Block[] = [], paragraph: number[] = [];
  let fence: {char: string, length: number, omit: boolean} | null = null;
  let indented = false, blank = true, next = true, id = -1;
  for (const line of lines) {
    if (fence) {
      kind.push(fence.omit ? 'omit' : 'verbatim');
      paragraph.push(-1);
      const close = fenceEnd.exec(line);
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) {
        fence = null; blank = true; next = true;
      }
      continue;
    }
    const open = fenceStart.exec(line);
    if (open) {
      const omit = hiddenFence.test(open[2]);
      fence = {char: open[1][0], length: open[1].length, omit};
      kind.push(omit ? 'omit' : 'verbatim');
      paragraph.push(-1);
      indented = false; blank = false; next = true;
      continue;
    }
    if (indentedCode.test(line) && (blank || indented)) {
      kind.push('verbatim');
      paragraph.push(-1);
      indented = true; blank = false; next = true;
      continue;
    }
    indented = false;
    if (!line.trim()) {
      kind.push('blank');
      paragraph.push(-1);
      blank = true; next = true;
      continue;
    }
    if (next) { id++; next = false; }
    kind.push('prose');
    paragraph.push(id);
    blank = false;
    if (atxHeading.test(line)) next = true;
  }
  return {kind, paragraph};
}

type Token = {
  start: number; end: number; tick: boolean;
  paragraph: number; length: number; name: string; closing: boolean; key: string;
};

/**
 * Resolve inline code spans and hidden thought ranges in one source-order walk. Code spans and
 * tags consumed by an earlier span or hidden range are literal, so neither can suppress later
 * real content. An unmatched opening tag fails closed to the end of the text.
 */
function parseTokens(lines: string[], kind: Block[], paragraph: number[], starts: number[], end: number) {
  const tokens: Token[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (kind[i] !== 'prose') continue;
    const line = lines[i], from = starts[i], p = paragraph[i];
    for (const run of line.matchAll(/`+/g)) {
      const at = run.index!, length = run[0].length;
      // A backtick run alone on its line is a block marker, not an inline delimiter; two
      // such lone ticks must not pair across a hidden block and protect it from the filter.
      if (!line.slice(0, at).trim() && !line.slice(at + length).trim()) continue;
      tokens.push({start: from + at, end: from + at + length, tick: true, paragraph: p,
        length, name: '', closing: false, key: `${p}:${length}`});
    }
    for (const tag of line.matchAll(thoughtTag)) {
      tokens.push({start: from + tag.index!, end: from + tag.index! + tag[0].length, tick: false,
        paragraph: p, length: 0, name: tag[2].toLowerCase(), closing: !!tag[1], key: ''});
    }
  }
  tokens.sort((a, b) => a.start - b.start);

  // A tick is an opening delimiter only when a matching run follows in its paragraph.
  const later = new Set<string>(), canOpen: boolean[] = [];
  for (let i = tokens.length - 1; i >= 0; i--) {
    const t = tokens[i];
    canOpen[i] = t.tick && later.has(t.key);
    if (t.tick) later.add(t.key);
  }

  const spans: Range[] = [], hidden: Range[] = [], tags: Range[] = [];
  let openTick: Token | null = null;
  const tagStack: {name: string; start: number}[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.tick) {
      if (tagStack.length) continue;                 // literal: deleted thought text
      if (openTick) {
        if (openTick.key === t.key) { spans.push({start: openTick.start, end: t.end}); openTick = null; }
        continue;                                    // literal inside an open span
      }
      if (canOpen[i]) openTick = t;
      continue;
    }
    if (openTick) continue;                          // literal: thought example inside code
    if (!t.closing) {
      tagStack.push({name: t.name, start: t.start});
      tags.push({start: t.start, end: t.end});
    } else if (tagStack.at(-1)?.name === t.name) {
      const open = tagStack.pop()!;
      hidden.push({start: open.start, end: t.end});
      tags.push({start: t.start, end: t.end});
    } else tags.push({start: t.start, end: t.end});  // stray closing marker
  }
  for (const open of tagStack) hidden.push({start: open.start, end});
  return {spans, hidden, tags};
}

/** Keep ranges that lie fully outside the literal code spans. Both inputs are sorted. */
function outsideCode(ranges: Range[], spans: Range[]): Range[] {
  const kept: Range[] = [];
  let si = 0;
  for (const range of ranges) {
    while (si < spans.length && spans[si].end <= range.start) si++;
    if (si < spans.length && spans[si].start <= range.start && range.end <= spans[si].end) continue;
    kept.push(range);
  }
  return kept;
}

export function publicReply(text: string): string {
  if (typeof text !== 'string') return '';
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const starts: number[] = [];
  let total = 0;
  for (const line of lines) { starts.push(total); total += line.length + 1; }
  const {kind, paragraph} = blocks(lines);

  // Resolve literal code spans first in the source-order walk, then drop thought-tag ranges
  // outside them; an unmatched opening tag still fails closed so nothing private is published.
  const {spans, hidden, tags} = parseTokens(lines, kind, paragraph, starts, total);
  const active = outsideCode(hidden, spans);
  const deletions = [...active, ...outsideCode(tags, spans)].sort((a, b) => a.start - b.start);

  const output: string[] = [];
  let di = 0, ai = 0; // monotonic cursors over the sorted deletion / hidden ranges
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], from = starts[i], to = from + line.length;
    while (di < deletions.length && deletions[di].end <= from) di++;
    while (ai < active.length && active[ai].end <= from) ai++;
    const wholeHidden = ai < active.length && active[ai].start <= from && active[ai].end >= to;
    if (kind[i] === 'omit' || wholeHidden) continue;
    if (kind[i] !== 'prose') { output.push(line); continue; }
    let shown = '', cursor = from;
    for (let j = di; j < deletions.length && deletions[j].start < to; j++) {
      const d = deletions[j], s = Math.max(d.start, from), e = Math.min(d.end, to);
      if (s >= cursor) shown += line.slice(cursor - from, s - from);
      cursor = Math.max(cursor, e);
    }
    shown += line.slice(cursor - from);
    if (shown || !wholeHidden) output.push(shown);
  }
  return output.join('\n');
}
