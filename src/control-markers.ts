import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import type { Root } from 'mdast';

// Control markers are removed from the raw source, but only outside code-node ranges
// identified by the Markdown parser. This is format-agnostic: markers split across inline
// nodes (e.g. **bold**), case variations, heartbeat lines and code of any fence length
// are all handled by the parser rather than by brittle source regexes.
const CONTROL_MARKER_RE = /\[(?:AUTONOMY_DONE|AUTONOMY_TASK|MEMORY_REMEMBER):[^\]]*\]/gi;
const HEARTBEAT_TOKEN_RE = /\[heartbeat_ok\]/gi;

interface SourceRange {
  start: number;
  end: number;
}

function codeRanges(tree: Root): SourceRange[] {
  const ranges: SourceRange[] = [];
  const walk = (node: { type: string; position?: { start: { offset?: number }; end: { offset?: number } }; children?: unknown[] }) => {
    if (
      (node.type === 'code' || node.type === 'inlineCode') &&
      node.position?.start.offset !== undefined &&
      node.position.end.offset !== undefined
    ) {
      ranges.push({ start: node.position.start.offset, end: node.position.end.offset });
    }
    for (const child of node.children ?? []) walk(child as typeof node);
  };
  walk(tree);
  return ranges.sort((a, b) => a.start - b.start);
}

const parser = unified().use(remarkParse).use(remarkGfm);

/** True when the absolute [start,end) span is the only non-space content on its original line. */
function isStandaloneHeartbeat(content: string, start: number, end: number): boolean {
  const lineStart = content.lastIndexOf('\n', start - 1) + 1;
  let lineEnd = content.indexOf('\n', end);
  if (lineEnd < 0) lineEnd = content.length;
  return content.slice(lineStart, start).trim() === '' && content.slice(end, lineEnd).trim() === '';
}

export function stripControlMarkersFromSource(content: string): string {
  if (!/\[(?:AUTONOMY_DONE:|AUTONOMY_TASK:|MEMORY_REMEMBER:|heartbeat_ok\])/i.test(content)) return content;
  return scrub(content, codeRanges(parser.parse(content) as Root));
}

/** Locate code in each document independently, but match private controls
 * against their combined text so a split control never leaks its suffix. */
export function stripControlDocuments(parts: readonly string[], separator: string): string {
  const code: SourceRange[] = [];
  let offset = 0;
  for (const part of parts) {
    for (const range of codeRanges(parser.parse(part) as Root)) {
      code.push({start: offset + range.start, end: offset + range.end});
    }
    offset += part.length + separator.length;
  }
  return scrub(parts.join(separator), code);
}

function scrub(content: string, code: SourceRange[]): string {
  const inCode = (pos: number) => code.some((r) => pos >= r.start && pos < r.end);

  // Collect deletion ranges against the original offsets, then rebuild by removing them.
  // Replacing markers with equal-length spaces would turn them into Markdown indentation
  // on re-parse, so deletion — not substitution — is required.
  const deletions: SourceRange[] = [];

  CONTROL_MARKER_RE.lastIndex = 0;
  let marker: RegExpExecArray | null;
  while ((marker = CONTROL_MARKER_RE.exec(content)) !== null) {
    if (!inCode(marker.index)) {
      deletions.push({ start: marker.index, end: marker.index + marker[0].length });
    }
  }

  // A heartbeat is removed only when it is the sole content on its original line.
  // Delete that whole line's content but keep the line break; the line is control-only.
  HEARTBEAT_TOKEN_RE.lastIndex = 0;
  let beat: RegExpExecArray | null;
  while ((beat = HEARTBEAT_TOKEN_RE.exec(content)) !== null) {
    const start = beat.index;
    const end = start + beat[0].length;
    if (inCode(start) || !isStandaloneHeartbeat(content, start, end)) continue;
    const lineStart = content.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = content.indexOf('\n', end);
    deletions.push({ start: lineStart, end: lineEnd < 0 ? content.length : lineEnd });
  }

  deletions.sort((a, b) => a.start - b.start);
  let result = '';
  let cursor = 0;
  for (const range of deletions) {
    if (range.start < cursor) continue; // overlapping (e.g. heartbeat line holding a marker)
    result += content.slice(cursor, range.start);
    cursor = range.end;
  }
  result += content.slice(cursor);
  return result.replace(/\s+$/, '');
}
