export type MarkdownBlockKind = 'heading' | 'code' | 'formula' | 'paragraph';

export interface MarkdownContentBlock {
  kind: MarkdownBlockKind;
  text: string;
  headingLevel?: number;
  headingPath: string[];
  language?: string;
}

const HEADING_PATTERN = /^(#{1,6})\s+(.+)$/;
const FENCE_START_PATTERN = /^```([a-zA-Z0-9_+-]*)\s*$/;
const FENCE_END_PATTERN = /^```\s*$/;
const FORMULA_SINGLE_LINE_PATTERN = /^\$\$(.+)\$\$$/;

const LANGUAGE_HEURISTICS: ReadonlyArray<{ language: string; pattern: RegExp }> = [
  { language: 'sql', pattern: /^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE TABLE)\b/im },
  { language: 'python', pattern: /^\s*(def\s+\w+\(|import\s+\w+|from\s+\w+\s+import\b)/m },
  { language: 'typescript', pattern: /\b(interface\s+\w+|type\s+\w+\s*=|:\s*(string|number|boolean))\b/ },
  { language: 'javascript', pattern: /\b(const|let|var|function)\s+\w+|=>/ },
  { language: 'json', pattern: /^\s*[{[][\s\S]*[}\]]\s*$/ },
  { language: 'bash', pattern: /^\s*(#!\s*\/bin\/(ba)?sh|sudo\s+|npm\s+|git\s+|curl\s+)/m },
  { language: 'html', pattern: /^\s*<\/?[a-zA-Z][\s\S]*>/ },
];

/** Infers a code language from the fence tag or a lightweight content heuristic. */
export function detectCodeLanguage(fenceTag: string, code: string): string {
  const normalizedTag = fenceTag.trim().toLowerCase();
  if (normalizedTag.length > 0) {
    return normalizedTag;
  }
  for (const entry of LANGUAGE_HEURISTICS) {
    if (entry.pattern.test(code)) {
      return entry.language;
    }
  }
  return 'text';
}

function updateHeadingStack(stack: string[], level: number, title: string): string[] {
  const next = stack.slice(0, Math.max(0, level - 1));
  next[level - 1] = title.trim();
  return next.filter((item) => item.length > 0);
}

/**
 * Parses Markdown into structured content blocks keeping heading hierarchy,
 * fenced code blocks with detected language, and display formulas.
 */
export function parseMarkdownBlocks(markdown: string): MarkdownContentBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownContentBlock[] = [];
  let headingStack: string[] = [];
  let paragraphLines: string[] = [];

  const flushParagraph = (): void => {
    const text = paragraphLines.join('\n').trim();
    if (text.length > 0) {
      blocks.push({ kind: 'paragraph', text, headingPath: [...headingStack] });
    }
    paragraphLines = [];
  };

  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    const fenceMatch = FENCE_START_PATTERN.exec(trimmed);
    if (fenceMatch) {
      flushParagraph();
      const fenceTag = fenceMatch[1] ?? '';
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !FENCE_END_PATTERN.test(lines[index].trim())) {
        codeLines.push(lines[index]);
        index += 1;
      }
      const code = codeLines.join('\n');
      blocks.push({
        kind: 'code',
        text: code,
        language: detectCodeLanguage(fenceTag, code),
        headingPath: [...headingStack],
      });
      index += 1;
      continue;
    }

    const singleFormula = FORMULA_SINGLE_LINE_PATTERN.exec(trimmed);
    if (singleFormula) {
      flushParagraph();
      blocks.push({
        kind: 'formula',
        text: singleFormula[1].trim(),
        headingPath: [...headingStack],
      });
      index += 1;
      continue;
    }

    if (trimmed === '$$') {
      flushParagraph();
      const formulaLines: string[] = [];
      index += 1;
      while (index < lines.length && lines[index].trim() !== '$$') {
        formulaLines.push(lines[index]);
        index += 1;
      }
      blocks.push({
        kind: 'formula',
        text: formulaLines.join('\n').trim(),
        headingPath: [...headingStack],
      });
      index += 1;
      continue;
    }

    const headingMatch = HEADING_PATTERN.exec(trimmed);
    if (headingMatch) {
      flushParagraph();
      const level = headingMatch[1].length;
      const title = headingMatch[2].trim();
      headingStack = updateHeadingStack(headingStack, level, title);
      blocks.push({
        kind: 'heading',
        text: title,
        headingLevel: level,
        headingPath: [...headingStack],
      });
      index += 1;
      continue;
    }

    if (trimmed.length === 0) {
      flushParagraph();
    } else {
      paragraphLines.push(line);
    }
    index += 1;
  }

  flushParagraph();
  return blocks;
}
