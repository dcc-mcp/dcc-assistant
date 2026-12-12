import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// Chat output is data, never an active document or a host navigation target.
export default function Markdown({ content }: { content: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
    a: ({children}) => <span>{children}</span>,
    img: ({alt}) => <span>{alt || '[image]'}</span>,
    table: ({children}) => <div className="cm-reply-table" role="region" aria-label="回复表格" tabIndex={0}>
      <table>{children}</table>
    </div>,
  }}>{content}</ReactMarkdown>;
}
