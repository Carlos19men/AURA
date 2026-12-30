import remarkGfm from 'remark-gfm';
import type { AnchorHTMLAttributes } from 'react';
import ReactMarkdown from 'react-markdown';
import type { Components } from 'react-markdown';

const SAFE_LINK_TARGET = '_blank';
const SAFE_LINK_REL = 'noopener noreferrer';

function SafeMarkdownLink({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a {...props} href={href} target={SAFE_LINK_TARGET} rel={SAFE_LINK_REL}>
      {children}
    </a>
  );
}

const MARKDOWN_COMPONENTS: Components = {
  a: SafeMarkdownLink,
};

/** Props for the {@link MessageMarkdown} component. */
export interface MessageMarkdownProps {
  content: string;
}

/** Renders Markdown safely without raw HTML and opens links in a new tab with safe rel attributes. */
export function MessageMarkdown({ content }: MessageMarkdownProps) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>{content}</ReactMarkdown>;
}
