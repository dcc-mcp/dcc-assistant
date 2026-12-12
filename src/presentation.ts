import { stripControlMarkersFromSource } from './control-markers.js';
import type { AgentActivity, AgentActivityStatus } from './agent-ui/activity-model.js';

/** Only a trusted host may publish these human-readable projections. Never pass a raw model event. */
interface DetailScope {
  sessionId?: string;
  runKey?: string;
  attempt?: number;
}

export type PublicDetail = DetailScope & (
  | { kind: 'summary'; text: string }
  | { kind: 'tool'; name: string; status: AgentActivityStatus;
      protocol?: 'mcp' | 'cua' | 'native'; category?: 'search' | 'cua' | 'command' | 'file';
      callId?: string;
      tool_transport?: 'mcp' | 'native'; tool_id?: string }
  | { kind: 'command'; command: string; status: AgentActivityStatus; exitCode?: number; callId?: string }
  | { kind: 'diff'; path: string; patch: string; status: AgentActivityStatus });
export type ConversationMode = 'simple' | 'coding';
export const MODE_KEY = 'dcc-assistant:conversation-mode:v1';
export const readMode = (value: unknown): ConversationMode => value === 'coding' ? 'coding' : 'simple';
export type HostNotice = { kind: 'approval' | 'error'; text: string };

const statuses = new Set<unknown>(['pending', 'running', 'completed', 'failed', 'cancelled']);
const bounded = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length <= limit && !!value.trim();

export interface RunIdentity {
  key: string;
  attempt?: number;
}

export function validRun(run: RunIdentity) {
  return Object.hasOwn(run, 'key') && typeof run.key === 'string' && !!run.key.trim() &&
    (run.attempt === undefined || (Number.isSafeInteger(run.attempt) && run.attempt >= 0));
}

function matchesSession(entry: Record<string, unknown>, sessionId?: string) {
  return (entry.sessionId === undefined || entry.sessionId === sessionId) &&
    (entry.session_id === undefined || entry.session_id === sessionId);
}

/** Resolve identities before publicDetails removes private routing fields. Never put these records in the thread store. */
export function currentDetails(run: RunIdentity & {publicDetails?: readonly PublicDetail[]},
  sessionId?: string, persisted?: readonly PublicDetail[]): PublicDetail[] {
  if (!validRun(run)) return [];
  const live = Object.hasOwn(run, 'publicDetails') ? run.publicDetails : undefined;
  const records = live === undefined ? persisted : live;
  if (!Array.isArray(records)) return [];
  const seen = new Set<string>();
  const result: PublicDetail[] = [];
  for (let i = Math.min(records.length, 32) - 1; i >= 0; i--) {
    const entry = records[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || !Object.hasOwn(entry, 'kind') ||
        !matchesSession(entry, sessionId) ||
        (entry.runKey !== undefined && entry.runKey !== run.key) ||
        (entry.run_id !== undefined && entry.run_id !== run.key) ||
        (entry.attempt !== undefined && entry.attempt !== run.attempt)) continue;
    if (entry.kind === 'summary' || entry.kind === 'diff') {
      if (entry.kind === 'diff' && (live === undefined || records.length > 32 ||
          entry.endedAt != null || entry.ended_at != null) &&
          (entry.status === 'running' || entry.status === 'pending')) continue;
      result.push(entry);
      continue;
    }
    // An oversized log might put the terminal event beyond the display limit.
    if (records.length > 32 || (entry.kind !== 'tool' && entry.kind !== 'command') ||
        !Object.hasOwn(entry, 'status') || !statuses.has(entry.status)) continue;
    const field = entry.kind === 'tool' ? 'name' : 'command';
    const name = entry[field];
    const id = entry.callId !== undefined ? entry.callId : entry.tool_id;
    if (id !== undefined && !bounded(id, 256)) continue;
    const hasName = Object.hasOwn(entry, field) && bounded(name, field === 'name' ? 512 : 4096);
    if (!hasName && id === undefined) continue;
    const identity = entry.kind + (id === undefined ? ':name:' + name : ':id:' + id);
    if (seen.has(identity)) continue;
    seen.add(identity);
    // An ID-only completion retires the call without inventing a public label.
    if (!hasName || ((entry.status === 'running' || entry.status === 'pending') &&
        (entry.endedAt != null || entry.ended_at != null))) continue;
    if (live === undefined && (entry.status === 'running' || entry.status === 'pending')) continue;
    result.push(entry);
  }
  return result.reverse();
}

/** Copy approved scalar fields only. Never stringify nested metadata, tool arguments, logs or results. */
export function publicDetails(value: unknown, sessionId?: string): { summaries: string[]; activities: AgentActivity[] } {
  const summaries: string[] = [], activities: AgentActivity[] = [];
  if (!Array.isArray(value)) return { summaries, activities };
  for (const entry of value.slice(0, 32)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || !Object.hasOwn(entry, 'kind') ||
        (sessionId !== undefined && !matchesSession(entry, sessionId))) continue;
    if (entry.kind === 'summary') {
      if (Object.hasOwn(entry, 'text') && bounded(entry.text, 2048)) summaries.push(entry.text);
      continue;
    }
    if (!Object.hasOwn(entry, 'status') || !statuses.has(entry.status)) continue;
    const status = entry.status as AgentActivityStatus;
    if (entry.kind === 'tool' && Object.hasOwn(entry, 'name') && bounded(entry.name, 512)) activities.push({kind:'tool', status, name:entry.name});
    if (entry.kind === 'command' && Object.hasOwn(entry, 'command') && bounded(entry.command, 4096)) {
      const activity: AgentActivity = {kind:'command', status, command:entry.command};
      if (Object.hasOwn(entry, 'exitCode') && Number.isSafeInteger(entry.exitCode)) activity.exitCode = entry.exitCode;
      activities.push(activity);
    }
    if (entry.kind === 'diff' && Object.hasOwn(entry, 'path') && Object.hasOwn(entry, 'patch') &&
        bounded(entry.path, 2048) && bounded(entry.patch, 65536)) {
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

/** Sort and merge overlapping or adjacent ranges into a disjoint list ordered by start. */
function mergeRanges(ranges: Range[]): Range[] {
  if (!ranges.length) return [];
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Range[] = [{...sorted[0]}];
  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1], next = sorted[i];
    if (next.start <= last.end) last.end = Math.max(last.end, next.end);
    else merged.push({...next});
  }
  return merged;
}

/**
 * Pair backtick runs in source order into non-overlapping code spans: an opening run pairs with
 * the next equal-length run in its paragraph, and any runs between them are literal content. A
 * run only opens a span when a closing run exists ahead, so an unmatched tick stays literal and
 * cannot protect a later thought tag. Grouping by length and pairing each group independently
 * would produce overlapping spans that leak hidden text.
 */
function codeSpans(lines: string[], kind: Block[], paragraph: number[], starts: number[]): Range[] {
  const runs: {start: number; end: number; length: number; paragraph: number}[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (kind[i] !== 'prose') continue;
    const line = lines[i], from = starts[i];
    for (const run of line.matchAll(/`+/g)) {
      const at = run.index!, length = run[0].length;
      // A backtick run alone on its line is a block marker, not an inline delimiter.
      if (!line.slice(0, at).trim() && !line.slice(at + length).trim()) continue;
      runs.push({start: from + at, end: from + at + length, length, paragraph: paragraph[i]});
    }
  }
  const spans: Range[] = [];
  for (let i = 0; i < runs.length;) {
    const open = runs[i];
    let close = -1;
    for (let j = i + 1; j < runs.length && runs[j].paragraph === open.paragraph; j++) {
      if (runs[j].length === open.length) { close = j; break; }
    }
    if (close < 0) { i++; continue; } // unmatched backtick stays literal
    spans.push({start: open.start, end: runs[close].end});
    i = close + 1;                    // runs inside the span are literal; never re-pair them
  }
  return spans;
}

/** Pair thought tags outside code spans; an unmatched opening tag fails closed to the end. */
function thoughtRanges(lines: string[], kind: Block[], starts: number[], spans: Range[], end: number) {
  const tags: Range[] = [], hidden: Range[] = [];
  const stack: {name: string; start: number}[] = [];
  let si = 0;
  for (let i = 0; i < lines.length; i++) {
    if (kind[i] !== 'prose') continue;
    const from = starts[i];
    for (const token of lines[i].matchAll(thoughtTag)) {
      const start = from + token.index!, stop = start + token[0].length;
      while (si < spans.length && spans[si].end <= start) si++;
      if (si < spans.length && spans[si].start <= start && stop <= spans[si].end) continue; // literal example
      tags.push({start, end: stop});
      const name = token[2].toLowerCase();
      if (!token[1]) stack.push({name, start});
      else if (stack.at(-1)?.name === name) {
        const open = stack.pop()!;
        hidden.push({start: open.start, end: stop});
      }
    }
  }
  for (const open of stack) hidden.push({start: open.start, end});
  return {tags, hidden: mergeRanges(hidden)};
}

export function publicReply(text: string): string {
  if (typeof text !== 'string') return '';
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const starts: number[] = [];
  let total = 0;
  for (const line of lines) { starts.push(total); total += line.length + 1; }
  const {kind, paragraph} = blocks(lines);

  // Code spans are literal, so resolve them once; thought tags outside them decide what to hide.
  // Merging and sorting every range keeps the monotonic cursors correct even with nesting.
  const spans = codeSpans(lines, kind, paragraph, starts);
  const {tags, hidden} = thoughtRanges(lines, kind, starts, spans, total);
  const deletions = mergeRanges([...hidden, ...tags]);

  const output: string[] = [];
  let di = 0, hi = 0; // monotonic cursors over the disjoint, sorted deletion / hidden ranges
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], from = starts[i], to = from + line.length;
    while (di < deletions.length && deletions[di].end <= from) di++;
    while (hi < hidden.length && hidden[hi].end <= from) hi++;
    const wholeHidden = hi < hidden.length && hidden[hi].start <= from && hidden[hi].end >= to;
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
  return stripControlMarkersFromSource(output.join('\n'));
}
