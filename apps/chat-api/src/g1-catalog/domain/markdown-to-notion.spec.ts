import { describe, expect, it } from 'vitest';
import {
  chunkNotionBlocks,
  markdownToNotionBlocks,
  normalizeNotionCodeLanguage,
  splitRichText,
} from './markdown-to-notion.js';
import {
  NOTION_DEFAULT_CODE_LANGUAGE,
  NOTION_MAX_CHILDREN_PER_REQUEST,
  NOTION_MAX_RICH_TEXT_LENGTH,
} from './study-guide.constants.js';

describe('markdown-to-notion', () => {
  it('should split rich text items when content exceeds 2000 characters', () => {
    const longText = 'a'.repeat(NOTION_MAX_RICH_TEXT_LENGTH * 2 + 123);
    const items = splitRichText(longText);

    expect(items).toHaveLength(3);
    expect(items[0].text.content).toHaveLength(NOTION_MAX_RICH_TEXT_LENGTH);
    expect(items[1].text.content).toHaveLength(NOTION_MAX_RICH_TEXT_LENGTH);
    expect(items[2].text.content).toHaveLength(123);
  });

  it('should normalize supported and unsupported code languages when converting fences', () => {
    expect(normalizeNotionCodeLanguage('ts')).toBe('typescript');
    expect(normalizeNotionCodeLanguage('py')).toBe('python');
    expect(normalizeNotionCodeLanguage('unknown-lang')).toBe(NOTION_DEFAULT_CODE_LANGUAGE);
  });

  it('should convert headings, lists, paragraphs, code, and equations when parsing markdown', () => {
    const markdown = [
      '# Title',
      '## Subtitle',
      '### Detail',
      'A plain paragraph.',
      '- Bullet one',
      '1. Number one',
      '```ts',
      'const x = 1;',
      '```',
      '$$',
      'E = mc^2',
      '$$',
    ].join('\n');

    const blocks = markdownToNotionBlocks(markdown);

    expect(blocks.map((block) => block.type)).toEqual([
      'heading_1',
      'heading_2',
      'heading_3',
      'paragraph',
      'bulleted_list_item',
      'numbered_list_item',
      'code',
      'equation',
    ]);
    expect((blocks[6].code as { language: string }).language).toBe('typescript');
    expect((blocks[7].equation as { expression: string }).expression).toBe('E = mc^2');
  });

  it('should chunk blocks into batches of at most 100 children when exceeding Notion limit', () => {
    const markdown = Array.from({ length: 205 }, (_, i) => `Paragraph ${i + 1}`).join('\n');
    const blocks = markdownToNotionBlocks(markdown);
    const chunks = chunkNotionBlocks(blocks);

    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toHaveLength(NOTION_MAX_CHILDREN_PER_REQUEST);
    expect(chunks[1]).toHaveLength(NOTION_MAX_CHILDREN_PER_REQUEST);
    expect(chunks[2]).toHaveLength(5);
  });
});
