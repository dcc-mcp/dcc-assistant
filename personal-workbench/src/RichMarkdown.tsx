import { Children, isValidElement, memo, useMemo, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Root } from 'mdast';
import { AlertTriangle, Info, Lightbulb, WrapText } from 'lucide-react';

const SYNTAX_TOKEN_RE =
  /(\/\/[^\n]*|#[^\n]*)|("(?:\\.|[^"\\])*"(?:\s*:)?|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\s--?[a-zA-Z0-9][\w-]*)|(\b(?:import|from|def|class|return|async|await|if|elif|else|for|while|try|except|finally|with|as|True|False|None|const|let|var|function|export|interface|type|pub|fn|struct|enum|impl|match|use|mod|mut|echo|curl)\b)|(\b\d+(?:\.\d+)?\b)/g;

function renderHighlightedCodeLine(line: string): ReactNode[] {
  if (!line) return [''];
  const out: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  SYNTAX_TOKEN_RE.lastIndex = 0;
  while ((match = SYNTAX_TOKEN_RE.exec(line)) !== null) {
    if (match.index > lastIndex) {
      out.push(line.slice(lastIndex, match.index));
    }
    const [full, cmt, strOrKey, flag, kw, num] = match;
    const key = `${match.index}_${full.length}`;
    if (cmt) {
      out.push(
        <span key={key} style={{ color: 'var(--dcc-syn-cmt)' }}>
          {full}
        </span>,
      );
    } else if (strOrKey) {
      const isJsonKey = full.trimEnd().endsWith(':');
      out.push(
        <span
          key={key}
          style={{ color: isJsonKey ? 'var(--dcc-syn-key)' : 'var(--dcc-syn-str)' }}
        >
          {full}
        </span>,
      );
    } else if (flag) {
      out.push(
        <span key={key} style={{ color: 'var(--dcc-syn-flag)' }}>
          {full}
        </span>,
      );
    } else if (kw) {
      out.push(
        <span key={key} style={{ color: 'var(--dcc-syn-kw)', fontWeight: 500 }}>
          {full}
        </span>,
      );
    } else if (num) {
      out.push(
        <span key={key} style={{ color: 'var(--dcc-syn-num)' }}>
          {full}
        </span>,
      );
    } else {
      out.push(full);
    }
    lastIndex = match.index + full.length;
  }
  if (lastIndex < line.length) {
    out.push(line.slice(lastIndex));
  }
  return out;
}

function CodeBlockCard({lang, code}: {lang: string; code: string}) {
  const [wrapLines, setWrapLines] = useState(true);
  const lines = useMemo(() => code.split('\n'), [code]);
  const showLineNumbers = lines.length >= 4;

  return (
    <div className="my-3 overflow-hidden rounded-[11px] border border-[var(--dcc-card-border)] bg-[var(--dcc-code-block)]">
      <div className="flex items-center justify-between border-b border-[var(--dcc-divider)] bg-[var(--dcc-pane)] px-3.5 py-1.5 font-mono-tabular text-[11px] text-[var(--dcc-muted)]">
        <span className="uppercase tracking-wider">{lang || 'text'}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setWrapLines((v) => !v)}
            title="切换代码自动换行"
            aria-pressed={wrapLines}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors ${
              wrapLines
                ? 'bg-[var(--dcc-active)] text-[var(--dcc-text)]'
                : 'text-[var(--dcc-muted)] hover:bg-[var(--dcc-hover)] hover:text-[var(--dcc-text)]'
            }`}
          >
            <WrapText size={11.5} />
            <span className="hidden sm:inline">换行</span>
          </button>
        </div>
      </div>
      <pre
        className={`m-0 overflow-x-auto px-3.5 py-3 font-mono-tabular text-[12.5px] leading-[1.64] text-[var(--dcc-text)] ${
          wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
        }`}
      >
        <code>
          {lines.map((ln, idx) => (
            <span key={idx} className="block">
              {showLineNumbers && (
                <span className="mr-3 inline-block w-5 text-right text-[11px] text-[var(--dcc-subtle)] select-none">
                  {idx + 1}
                </span>
              )}
              {renderHighlightedCodeLine(ln)}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}

function flattenChildrenText(children: ReactNode): string {
  const parts: string[] = [];
  Children.forEach(children, (child) => {
    if (typeof child === 'string' || typeof child === 'number') {
      parts.push(String(child));
    } else if (isValidElement<{ children?: ReactNode }>(child) && child.props.children) {
      parts.push(flattenChildrenText(child.props.children));
    }
  });
  return parts.join('');
}

// Render conversation data, never navigation, media requests, active cards or code execution.
const components: Components = {
  pre({children}) {
    if (!isValidElement<{className?: string; children?: ReactNode}>(children)) return <pre>{children}</pre>;
    const lang = (children.props.className || '').match(/language-([\w-]+)/)?.[1] || '';
    return <CodeBlockCard lang={lang} code={flattenChildrenText(children.props.children).replace(/\n$/, '')} />;
  },
  code({children}) {
        return (
          <code className="mx-[1.5px] rounded-[6px] border border-[var(--dcc-code-pill-border)] bg-[var(--dcc-code-pill)] px-[5.5px] py-[1px] font-mono-tabular text-[0.875em] font-medium text-[var(--dcc-text)]">
            {children}
          </code>
        );
      },
  a({children}) { return <span className="text-[var(--dcc-link)]">{children}</span>; },
  img({alt}) { return <span className="text-[var(--dcc-muted)]">[{alt || '图片'}]</span>; },
      table({ children }) {
        return (
          <div className="my-3.5 w-full overflow-x-auto rounded-[11px] border border-[var(--dcc-card-border)] bg-[var(--dcc-canvas)]">
            <table className="w-full min-w-[320px] border-collapse text-left text-[13.5px] leading-[1.58]">
              {children}
            </table>
          </div>
        );
      },

      thead({ children }) {
        return (
          <thead className="border-b border-[var(--dcc-divider)] bg-[var(--dcc-table-head)] text-[12px] text-[var(--dcc-secondary)]">
            {children}
          </thead>
        );
      },

      tbody({ children }) {
        return <tbody className="divide-y divide-[var(--dcc-divider)]">{children}</tbody>;
      },

      tr({ children }) {
        return (
          <tr className="transition-colors even:bg-[var(--dcc-table-stripe)] hover:bg-[var(--dcc-hover)]">
            {children}
          </tr>
        );
      },

      th({ children, style }) {
        return (
          <th
            style={style}
            className="border-r border-[var(--dcc-divider)] px-3.5 py-2.5 font-semibold tracking-[-0.005em] text-[var(--dcc-secondary)] first:whitespace-nowrap last:border-r-0"
          >
            {children}
          </th>
        );
      },

      td({ children, style }) {
        const plain = flattenChildrenText(children).trim();
        const keepKeyCompact = plain.length > 0 && plain.length <= 20;
        return (
          <td
            style={style}
            className={`border-r border-[var(--dcc-divider)] px-3.5 py-2.5 align-top text-[var(--dcc-text)] first:font-medium last:border-r-0 ${
              keepKeyCompact ? 'first:whitespace-nowrap' : ''
            }`}
          >
            {children}
          </td>
        );
      },

      blockquote({ children }) {
        const rawText = flattenChildrenText(children).trim();
        const alertMatch = rawText.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i);
        if (alertMatch) {
          const kind = alertMatch[1].toUpperCase();
          const Icon =
            kind === 'WARNING' || kind === 'CAUTION'
              ? AlertTriangle
              : kind === 'TIP'
                ? Lightbulb
                : Info;
          return (
            <div className="my-3 rounded-[10px] border border-[var(--dcc-border-strong)] bg-[var(--dcc-card)] px-3.5 py-2.5 text-[13.5px] text-[var(--dcc-secondary)]">
              <div className="mb-1 flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold uppercase tracking-wide text-[var(--dcc-text)]">
                <Icon size={13} />
                <span>{kind}</span>
              </div>
              <div>{children}</div>
            </div>
          );
        }
        return (
          <blockquote className="my-3 border-l-2 border-[var(--dcc-border-strong)] pl-3.5 text-[13.8px] text-[var(--dcc-secondary)]">
            {children}
          </blockquote>
        );
      },

      hr() {
        return <hr className="my-4 border-0 border-t border-[var(--dcc-divider)]" />;
      },

      input({ type, checked }) {
        if (type === 'checkbox') {
          return (
            <input
              type="checkbox"
              checked={Boolean(checked)}
              disabled
              readOnly
              className="mt-1 h-3.5 w-3.5 shrink-0 rounded border-[var(--dcc-border-strong)] accent-[var(--dcc-text)]"
            />
          );
        }
        return null;
      },

      strong({ children }) {
        return <strong className="font-semibold text-[var(--dcc-text)]">{children}</strong>;
      },

      del({ children }) {
        return <del className="text-[var(--dcc-muted)] line-through">{children}</del>;
      },
};

// Strip control markers from parsed prose only. Walk the MDAST and edit text nodes;
// code, inlineCode and other node types are never touched, so literal examples inside
// fences (any length), indented blocks and multiline inline code stay verbatim.
const CONTROL_MARKER_RE = /\[(?:AUTONOMY_DONE|AUTONOMY_TASK|MEMORY_REMEMBER):[^\]]*\]/gi;
const HEARTBEAT_ONLY_RE = /^\s*\[HEARTBEAT_OK\]\s*$/gm;

interface AstNode {
  type: string;
  value?: string;
  children?: AstNode[];
}

function stripNodeMarkers(node: AstNode): void {
  if (node.type === 'text' && node.value !== undefined) {
    node.value = node.value
      .replace(CONTROL_MARKER_RE, '')
      .replace(HEARTBEAT_ONLY_RE, '');
    return;
  }
  if (node.children) {
    for (const child of node.children) stripNodeMarkers(child);
  }
}

const stripControlMarkers = () => (tree: Root): void => {
  stripNodeMarkers(tree as unknown as AstNode);
};

export const RichMarkdown = memo(function RichMarkdown({content, variant = 'assistant'}: {content: string; variant?: 'assistant' | 'user'}) {
  const normalizedContent = useMemo(() => (content || '').trim(), [content]);
  if (!normalizedContent) return null;
  return (
    <div className={`dcc-prose ${variant === 'user' ? 'dcc-prose-user' : ''}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, stripControlMarkers]}
        skipHtml
        urlTransform={() => ''}
        components={components}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  );
});
