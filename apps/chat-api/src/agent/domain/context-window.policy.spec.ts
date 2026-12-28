import { describe, expect, it } from 'vitest';
import { ChatMessageRole } from '../../conversations/conversations.constants.js';
import type { ConversationMessage } from '../../conversations/domain/conversations.types.js';
import { LlmRole } from '../../providers/domain/llm-provider.types.js';
import { buildBoundedContext } from './context-window.policy.js';

function makeMessage(
  sequence: number,
  role: ChatMessageRole,
  content: string,
): ConversationMessage {
  return {
    id: `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    conversationId: '2f7f3822-2ce4-4b2c-9881-51a653924c72',
    role,
    content,
    sequence,
    createdAt: new Date('2026-12-27T15:00:00.000Z'),
  };
}

describe('buildBoundedContext', () => {
  it('should keep only USER and ASSISTANT messages in chronological order within maxMessages', () => {
    const history: ConversationMessage[] = [
      makeMessage(1, ChatMessageRole.SYSTEM, 'system note'),
      makeMessage(2, ChatMessageRole.USER, 'msg 1'),
      makeMessage(3, ChatMessageRole.ASSISTANT, 'reply 1'),
      makeMessage(4, ChatMessageRole.TOOL, 'tool output'),
      makeMessage(5, ChatMessageRole.USER, 'msg 2'),
    ];

    const result = buildBoundedContext(history, { maxMessages: 2, maxChars: 1000 });

    expect(result).toEqual([
      { role: LlmRole.ASSISTANT, content: 'reply 1' },
      { role: LlmRole.USER, content: 'msg 2' },
    ]);
  });

  it('should drop oldest messages when total characters exceed maxChars', () => {
    const history: ConversationMessage[] = [
      makeMessage(1, ChatMessageRole.USER, '1234567890'),
      makeMessage(2, ChatMessageRole.ASSISTANT, 'abcdefghij'),
      makeMessage(3, ChatMessageRole.USER, 'ultimo'),
    ];

    const result = buildBoundedContext(history, { maxMessages: 10, maxChars: 16 });

    expect(result).toEqual([
      { role: LlmRole.ASSISTANT, content: 'abcdefghij' },
      { role: LlmRole.USER, content: 'ultimo' },
    ]);
  });

  it('should retain and truncate the newest message when it alone exceeds maxChars', () => {
    const history: ConversationMessage[] = [
      makeMessage(1, ChatMessageRole.USER, 'mensaje muy largo que supera el limite'),
    ];

    const result = buildBoundedContext(history, { maxMessages: 10, maxChars: 11 });

    expect(result).toEqual([{ role: LlmRole.USER, content: 'mensaje muy' }]);
  });
});
