import {
  NOTION_CODE_LANGUAGE_ALIASES,
  NOTION_DEFAULT_CODE_LANGUAGE,
  NOTION_MAX_CHILDREN_PER_REQUEST,
  NOTION_MAX_RICH_TEXT_LENGTH,
  NOTION_SUPPORTED_CODE_LANGUAGES,
} from './study-guide.constants.js';

/** Notion API text rich_text item capped at 2000 characters. */
export interface NotionRichTextObject {
  type: 'text';
  text: { content: string };
}

/** Minimal Notion block object emitted when publishing Markdown study guides. */
export interface NotionBlockObject {
  object: 'block';
  type: string;
  [key: string]: unknown;
}

const HEADING_1_PREFIX = '# ';
const HEADING_2_PREFIX = '## ';
const HEADING_3_PREFIX = '### ';
const BULLET_PATTERN = /^[-*]\s+(.*)$/;
const NUMBERED_PATTERN = /^\d+\.\s+(.*)$/;
const CODE_FENCE_PATTERN = /^```([A-Za-z0-9_+#-]*)\s*$/;
const EQUATION_FENCE = '$$';

/** Splits text into Notion rich_text items each at most 2000 characters. */
export function splitRichText(text: string): NotionRichTextObject[] {
  if (text.length === 0) {
    return [{ type: 'text', text: { content: '' } }];
  }
  const items: NotionRichTextObject[] = [];
  for (let offset = 0; offset < text.length; offset += NOTION_MAX_RICH_TEXT_LENGTH) {
    items.push({
      type: 'text',
      text: { content: text.slice(offset, offset + NOTION_MAX_RICH_TEXT_LENGTH) },
    });
  }
  return items;
}

/** Normalizes a Markdown fenced code language to a Notion-supported value. */
export function normalizeNotionCodeLanguage(rawLanguage: string): string {
  const normalized = rawLanguage.trim().toLowerCase();
  if (normalized.length === 0) {
    return NOTION_DEFAULT_CODE_LANGUAGE;
  }
  const mapped = NOTION_CODE_LANGUAGE_ALIASES[normalized] ?? normalized;
  return NOTION_SUPPORTED_CODE_LANGUAGES.has(mapped)
    ? mapped
    : NOTION_DEFAULT_CODE_LANGUAGE;
}

function createTextBlock(type: string, content: string): NotionBlockObject {
  return {
    object: 'block',
    type,
    [type]: { rich_text: splitRichText(content) },
  };
}

function createCodeBlock(language: string, code: string): NotionBlockObject {
  return {
    object: 'block',
    type: 'code',
    code: {
      language: normalizeNotionCodeLanguage(language),
      rich_text: splitRichText(code),
    },
  };
}

function createEquationBlock(expression: string): NotionBlockObject {
  return {
    object: 'block',
    type: 'equation',
    equation: { expression: expression.slice(0, NOTION_MAX_RICH_TEXT_LENGTH) },
  };
}

function convertSingleLine(trimmed: string): NotionBlockObject {
  if (trimmed.startsWith(HEADING_3_PREFIX)) {
    return createTextBlock('heading_3', trimmed.slice(HEADING_3_PREFIX.length));
  }
  if (trimmed.startsWith(HEADING_2_PREFIX)) {
    return createTextBlock('heading_2', trimmed.slice(HEADING_2_PREFIX.length));
  }
  if (trimmed.startsWith(HEADING_1_PREFIX)) {
    return createTextBlock('heading_1', trimmed.slice(HEADING_1_PREFIX.length));
  }
  const bulletMatch = BULLET_PATTERN.exec(trimmed);
  if (bulletMatch) {
    return createTextBlock('bulleted_list_item', bulletMatch[1]);
  }
  const numberedMatch = NUMBERED_PATTERN.exec(trimmed);
  if (numberedMatch) {
    return createTextBlock('numbered_list_item', numberedMatch[1]);
  }
  return createTextBlock('paragraph', trimmed);
}

/** Converts Markdown into Notion API blocks (headings, lists, paragraphs, code, equations). */
export function markdownToNotionBlocks(markdown: string): NotionBlockObject[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: NotionBlockObject[] = [];
  let index = 0;

  while (index < lines.length) {
    const trimmed = lines[index].trim();
    if (trimmed.length === 0) {
      index += 1;
      continue;
    }

    const codeMatch = CODE_FENCE_PATTERN.exec(trimmed);
    if (codeMatch) {
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && lines[index].trim() !== '```') {
        codeLines.push(lines[index]);
        index += 1;
      }
      blocks.push(createCodeBlock(codeMatch[1] ?? '', codeLines.join('\n')));
      index += 1;
      continue;
    }

    if (trimmed === EQUATION_FENCE) {
      const eqLines: string[] = [];
      index += 1;
      while (index < lines.length && lines[index].trim() !== EQUATION_FENCE) {
        eqLines.push(lines[index]);
        index += 1;
      }
      const expression = eqLines.join('\n').trim();
      if (expression.length > 0) {
        blocks.push(createEquationBlock(expression));
      }
      index += 1;
      continue;
    }

    blocks.push(convertSingleLine(trimmed));
    index += 1;
  }

  return blocks;
}

/** Splits Notion blocks into chunks of at most 100 children per API request. */
export function chunkNotionBlocks(
  blocks: readonly NotionBlockObject[],
): NotionBlockObject[][] {
  const chunks: NotionBlockObject[][] = [];
  for (let offset = 0; offset < blocks.length; offset += NOTION_MAX_CHILDREN_PER_REQUEST) {
    chunks.push(blocks.slice(offset, offset + NOTION_MAX_CHILDREN_PER_REQUEST));
  }
  return chunks;
}
