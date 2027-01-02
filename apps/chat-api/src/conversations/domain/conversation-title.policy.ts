import { AUTOMATIC_TITLE_MAX_LENGTH } from '../conversations.constants.js';

/** Title of a conversation taken from its first question, on one line and short enough to list. */
export function buildAutomaticTitle(question: string): string {
  const singleLine = question.trim().replace(/\s+/g, ' ');
  const characters = Array.from(singleLine);
  return characters.length > AUTOMATIC_TITLE_MAX_LENGTH
    ? `${characters
        .slice(0, AUTOMATIC_TITLE_MAX_LENGTH - 1)
        .join('')
        .trimEnd()}…`
    : singleLine;
}
