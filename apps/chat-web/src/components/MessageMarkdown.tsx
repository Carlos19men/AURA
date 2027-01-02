import 'katex/dist/katex.min.css';
import type { AnchorHTMLAttributes } from 'react';
import ReactMarkdown from 'react-markdown';
import type { Components } from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

const SAFE_LINK_TARGET = '_blank';
const SAFE_LINK_REL = 'noopener noreferrer';
// Group 1 skips fenced code; group 2 keeps list indentation and blockquote markers.
const DISPLAY_MATH_LINE_PATTERN =
  /(`{3,}[\s\S]*?`{3,}|~{3,}[\s\S]*?~{3,})|^([ \t>]*)\$\$([^$\r\n]+)\$\$[ \t]*$/gm;
// "20 y US" in "$20 y US$30" is money: digits followed by words and no math symbol.
const MONEY_PATTERN = /^\d[^\\^_=+<>]*\s[^\\^_=+<>]*$/;
const INLINE_MATH_PATTERN =
  /(`{3,}[\s\S]*?`{3,}|~{3,}[\s\S]*?~{3,}|`[^`]*`|\$\$[\s\S]*?\$\$|\\\$)|\$((?:\\.|[^\s$\\\r\n])(?:(?:\\.|[^$\\\r\n])*(?:\\.|[^\s$\\\r\n]))?)\$(?!\d)/g;

// \[ or \] alone on its line, the multiline form of display math.
const BRACKET_LINE_PATTERN = /(`{3,}[\s\S]*?`{3,}|~~~[\s\S]*?~~~)|^([ \t>]*)\\[[\]][ \t]*$/gm;
// Single-line \(x\) and \[x\]. Digits only, as in \[1\], is an escaped citation.
const BRACKET_MATH_PATTERN =
  /(`{3,}[\s\S]*?`{3,}|~~~[\s\S]*?~~~|`[^`]*`)|\\(?:\((.+?)\\\)|\[(.+?)\\\])/g;

function normalizeDelimiters(content: string): string {
  return content
    .replace(BRACKET_LINE_PATTERN, (match, code: string | undefined, prefix: string) =>
      code === undefined ? `${prefix}$$` : match,
    )
    .replace(BRACKET_MATH_PATTERN, (match, code?: string, inline?: string, block?: string) => {
      const expr = (inline ?? block)?.trim();
      return code !== undefined || !expr || /^\d+$/.test(expr) ? match : `$$${expr}$$`;
    });
}

function preprocessMath(content: string): string {
  const expanded = normalizeDelimiters(content).replace(
    DISPLAY_MATH_LINE_PATTERN,
    (match, code: string | undefined, prefix: string, expr: string) =>
      code === undefined ? `${prefix}$$\n${prefix}${expr}\n${prefix}$$` : match,
  );

  return expanded.replace(
    INLINE_MATH_PATTERN,
    (match, skipped: string | undefined, expr: string) =>
      skipped !== undefined || MONEY_PATTERN.test(expr) ? match : `$$${expr}$$`,
  );
}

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
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }]]}
      rehypePlugins={[rehypeKatex]}
      components={MARKDOWN_COMPONENTS}
    >
      {preprocessMath(content)}
    </ReactMarkdown>
  );
}
