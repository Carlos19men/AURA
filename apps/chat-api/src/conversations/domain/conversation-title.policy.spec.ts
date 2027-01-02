import { describe, expect, it } from 'vitest';
import { AUTOMATIC_TITLE_MAX_LENGTH } from '../conversations.constants.js';
import { buildAutomaticTitle } from './conversation-title.policy.js';

describe('buildAutomaticTitle', () => {
  it('should join the lines when the question has several', () => {
    expect(buildAutomaticTitle('  ¿Qué es\n  serverless? ')).toBe('¿Qué es serverless?');
  });

  it('should cut without breaking characters when the question is long', () => {
    const title = buildAutomaticTitle('😀'.repeat(AUTOMATIC_TITLE_MAX_LENGTH + 5));

    expect(Array.from(title)).toHaveLength(AUTOMATIC_TITLE_MAX_LENGTH);
    expect(title.endsWith('😀…')).toBe(true);
  });
});
