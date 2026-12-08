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
const fenceOpen = /^ {0,3}(`{3,}|~{3,})/;

/** Markdown treats an unmatched backtick as literal text, so only open a span when it can close. */
function hasClosingRun(lines: string[], lineIndex: number, from: number, length: number): boolean {
  for (let i = lineIndex; i < lines.length; i++) {
    // A blank line, indented block or fence ends the paragraph and cannot host a closing run.
    if (i > lineIndex && (!lines[i].trim() || indentedCode.test(lines[i]) || fenceOpen.test(lines[i]))) return false;
    for (const run of lines[i].slice(i === lineIndex ? from : 0).matchAll(/`+/g)) {
      if (run[0].length === length) return true;
    }
  }
  return false;
}

export function publicReply(text: string): string {
  if (typeof text !== 'string') return '';
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const output: string[] = [];
  let fence = '', omit = false;
  let inlineTicks = 0;       // length of an open inline code span, spanning lines within a paragraph
  const hidden: string[] = [];
  let afterBlank = true;     // an indented code block can only start at a block boundary
  for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
    const line = lines[lineNumber];
    if (fence) {
      if (!omit) output.push(line);
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) { fence = ''; omit = false; }
      continue;
    }
    // Fences are block-level and interrupt any open paragraph or inline span.
    const open = !hidden.length && /^ {0,3}(`{3,}|~{3,})\s*([^\s`~]*)/.exec(line);
    if (open) {
      fence = open[1];
      omit = /^(?:auroraview-[\w-]+|dcc-plan|cuemesh-[\w-]+|think|thinking|reasoning|analysis|chain-of-thought)$/i.test(open[2]);
      inlineTicks = 0;
      if (!omit) output.push(line);
      afterBlank = false;
      continue;
    }
    if (!line.trim()) {
      inlineTicks = 0; // a paragraph boundary ends an inline span
      afterBlank = true;
      if (!hidden.length) output.push(line);
      continue;
    }
    // Four-space indentation is a code block only at a block start; a lazy paragraph
    // continuation stays prose, so its examples cannot smuggle thought tags through.
    if (afterBlank && !hidden.length && !inlineTicks && indentedCode.test(line)) {
      output.push(line);
      afterBlank = false;
      continue;
    }
    afterBlank = false;
    if (hidden.length) inlineTicks = 0;

    // Pair backtick runs left to right into non-overlapping spans; runs of a different
    // length inside an open span are literal content. Spans may cross lines, matching
    // Markdown inline code, so examples survive while unmatched ticks stay harmless.
    const literal: [number, number][] = [];
    if (!hidden.length) {
      let start = inlineTicks ? 0 : -1;
      for (const run of line.matchAll(/`+/g)) {
        const at = run.index!, length = run[0].length;
        if (inlineTicks) {
          if (length === inlineTicks) {
            literal.push([start, at + length]);
            inlineTicks = 0;
            start = -1;
          }
        } else if (hasClosingRun(lines, lineNumber, at + length, length)) {
          inlineTicks = length; start = at;
        }
      }
      if (inlineTicks && start >= 0) literal.push([start, line.length]);
    }

    let shown = '', from = 0;
    for (const token of line.matchAll(thoughtTag)) {
      const at = token.index!, value = token[0];
      if (!hidden.length) shown += line.slice(from, at);
      if (!hidden.length && literal.some(([s, e]) => at >= s && at < e)) shown += value;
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
