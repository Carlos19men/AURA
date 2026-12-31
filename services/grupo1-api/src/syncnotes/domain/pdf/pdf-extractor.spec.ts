import { describe, expect, it } from 'vitest';
import { stripNulCharacters } from './pdf-extractor.js';

describe('stripNulCharacters', () => {
  it('should remove NUL characters when they appear in nested text', () => {
    const extraction = { title: 'Pl\u0000an', blocks: [{ text: '20\u0000%' }], pageCount: 1 };

    expect(stripNulCharacters(extraction)).toEqual({
      title: 'Plan',
      blocks: [{ text: '20%' }],
      pageCount: 1,
    });
  });
});
