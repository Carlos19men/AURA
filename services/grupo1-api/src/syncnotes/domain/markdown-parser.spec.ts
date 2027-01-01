import { detectCodeLanguage, parseMarkdownBlocks } from './markdown-parser.js';

describe('markdown-parser', () => {
  it('should detect code language from fence tag or heuristic when tag is missing', () => {
    expect(detectCodeLanguage('TypeScript', 'const x = 1;')).toBe('typescript');
    expect(detectCodeLanguage('', 'def hello():\n  return 1')).toBe('python');
    expect(detectCodeLanguage('', 'SELECT * FROM users;')).toBe('sql');
    expect(detectCodeLanguage('', 'plain line')).toBe('text');
  });

  it('should preserve heading hierarchy, code blocks, formulas, and paragraphs when parsing', () => {
    const md = [
      '# Chapter 1',
      '',
      'Intro paragraph.',
      '',
      '## Section A',
      '',
      '```python',
      'print("hi")',
      '```',
      '',
      '$$',
      'a^2 + b^2 = c^2',
      '$$',
      '',
      '```',
      'SELECT id FROM notes;',
      '```',
    ].join('\n');

    const blocks = parseMarkdownBlocks(md);
    expect(blocks).toHaveLength(6);
    expect(blocks[0]).toEqual({
      kind: 'heading',
      text: 'Chapter 1',
      headingLevel: 1,
      headingPath: ['Chapter 1'],
    });
    expect(blocks[1]).toEqual({
      kind: 'paragraph',
      text: 'Intro paragraph.',
      headingPath: ['Chapter 1'],
    });
    expect(blocks[2]).toEqual({
      kind: 'heading',
      text: 'Section A',
      headingLevel: 2,
      headingPath: ['Chapter 1', 'Section A'],
    });
    expect(blocks[3]).toEqual({
      kind: 'code',
      text: 'print("hi")',
      language: 'python',
      headingPath: ['Chapter 1', 'Section A'],
    });
    expect(blocks[4]).toEqual({
      kind: 'formula',
      text: 'a^2 + b^2 = c^2',
      headingPath: ['Chapter 1', 'Section A'],
    });
    expect(blocks[5]).toEqual({
      kind: 'code',
      text: 'SELECT id FROM notes;',
      language: 'sql',
      headingPath: ['Chapter 1', 'Section A'],
    });
  });
});
