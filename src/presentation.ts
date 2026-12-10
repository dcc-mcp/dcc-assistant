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

/** Pair equal-length backtick runs left to right into non-overlapping spans within a paragraph. */
function codeSpans(lines: string[], kind: Block[], paragraph: number[], starts: number[], hidden: Range[]): Range[] {
  const runs: {start: number, end: number, length: number, paragraph: number}[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (kind[i] !== 'prose') continue;
    for (const run of lines[i].matchAll(/`+/g)) {
      const start = starts[i] + run.index!;
      // A backtick inside deleted thought text must not open a span on a later line.
      if (hidden.some(h => start >= h.start && start < h.end)) continue;
      runs.push({start, end: start + run[0].length, length: run[0].length, paragraph: paragraph[i]});
    }
  }
  const spans: Range[] = [];
  for (let k = 0; k < runs.length;) {
    const open = runs[k];
    let close = -1;
    for (let j = k + 1; j < runs.length && runs[j].paragraph === open.paragraph; j++) {
      if (runs[j].length === open.length) { close = j; break; }
    }
    if (close < 0) { k++; continue; } // unmatched backtick stays literal text
    spans.push({start: open.start, end: runs[close].end});
    k = close + 1;
  }
  return spans;
}

export function publicReply(text: string): string {
  if (typeof text !== 'string') return '';
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const starts: number[] = [];
  let total = 0;
  for (const line of lines) { starts.push(total); total += line.length + 1; }
  const {kind, paragraph} = blocks(lines);

  // Thought tags are structural only in prose; pair them in source order. Tags inside a
  // valid code span are literal examples and cancel the hidden range they would create.
  const tags: Range[] = [], hidden: Range[] = [];
  const stack: {name: string, start: number}[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (kind[i] !== 'prose') continue;
    for (const token of lines[i].matchAll(thoughtTag)) {
      const start = starts[i] + token.index!, end = start + token[0].length;
      tags.push({start, end});
      const name = token[2].toLowerCase();
      if (!token[1]) stack.push({name, start});
      else if (stack.at(-1)?.name === name) hidden.push({start: stack.pop()!.start, end});
    }
  }
  for (const open of stack) hidden.push({start: open.start, end: total});

  const spans = codeSpans(lines, kind, paragraph, starts, hidden);
  const inSpan = (range: Range) => spans.some(s => range.start >= s.start && range.end <= s.end);
  const deletions = [
    ...hidden.filter(h => !inSpan(h)),
    ...tags.filter(t => !inSpan(t)),
  ].sort((a, b) => a.start - b.start);
  const active = hidden.filter(h => !inSpan(h));

  const output: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], from = starts[i], to = from + line.length;
    if (kind[i] === 'omit') continue;
    if (kind[i] !== 'prose') {
      if (active.some(h => h.start <= from && h.end >= to)) continue;
      output.push(line);
      continue;
    }
    let shown = '', cursor = from;
    for (const d of deletions) {
      if (d.end <= from || d.start >= to) continue;
      const s = Math.max(d.start, from), e = Math.min(d.end, to);
      if (s >= cursor) shown += line.slice(cursor - from, s - from);
      cursor = Math.max(cursor, e);
    }
    shown += line.slice(cursor - from);
    if (shown || !active.some(h => h.start <= from && h.end >= to)) output.push(shown);
  }
  return output.join('\n');
}
