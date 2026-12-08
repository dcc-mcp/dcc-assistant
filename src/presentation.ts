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

/** Only backtick runs that pair with a same-length run form a valid inline code span on a line. */
function inlineCodeSpans(line: string): [number, number][] {
  const open: { index: number; length: number }[] = [];
  const spans: [number, number][] = [];
  for (const run of line.matchAll(/`+/g)) {
    const token = { index: run.index!, length: run[0].length };
    const match = open.findIndex((value) => value.length === token.length);
    if (match < 0) open.push(token);
    else {
      spans.push([open[match].index, token.index + token.length]);
      open.splice(match, 1);
    }
  }
  return spans;
}

export function publicReply(text: string): string {
  if (typeof text !== 'string') return '';
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const output: string[] = [];
  let fence = '', omit = false;
  const hidden: string[] = [];
  for (const line of lines) {
    if (fence) {
      if (!omit) output.push(line);
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) { fence = ''; omit = false; }
      continue;
    }
    const open = !hidden.length && /^ {0,3}(`{3,}|~{3,})\s*([^\s`~]*)/.exec(line);
    if (open) {
      fence = open[1];
      omit = /^(?:auroraview-[\w-]+|dcc-plan|cuemesh-[\w-]+|think|thinking|reasoning|analysis|chain-of-thought)$/i.test(open[2]);
      if (!omit) output.push(line);
      continue;
    }
    // Four-space indentation is a literal code block, not a provider stream: keep its examples verbatim.
    if (indentedCode.test(line) && !hidden.length) { output.push(line); continue; }
    // Pair spans within the line; a lone backtick is literal text, not an open span that hides the next fence.
    const code = hidden.length ? [] : inlineCodeSpans(line);
    const literal = (index: number) => code.some(([start, end]) => index >= start && index < end);
    let shown = '', from = 0;
    for (const token of line.matchAll(thoughtTag)) {
      const at = token.index!, value = token[0];
      if (!hidden.length) shown += line.slice(from, at);
      if (!hidden.length && literal(at)) shown += value;
      else if (token[1] === '/') {
        if (hidden.at(-1) === token[2].toLowerCase()) hidden.pop();
      } else hidden.push(token[2].toLowerCase());
      from = at + value.length;
    }
    if (!hidden.length) shown += line.slice(from);
    if (shown || !hidden.length) output.push(shown);
  }
  return output.join('\n');
}
