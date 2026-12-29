import { ChatMessageRole } from '../../conversations/conversations.constants.js';
import type { ConversationMessage } from '../../conversations/domain/conversations.types.js';
import { LlmMessage, LlmRole } from '../../providers/domain/llm-provider.types.js';

/** Context window limits applied before calling an LLM provider. */
export interface ContextWindowLimits {
  maxMessages: number;
  maxChars: number;
}

function mapRole(role: ChatMessageRole): LlmRole | null {
  if (role === ChatMessageRole.USER) {
    return LlmRole.USER;
  }
  if (role === ChatMessageRole.ASSISTANT) {
    return LlmRole.ASSISTANT;
  }
  return null;
}

/**
 * Selects the most recent USER/ASSISTANT messages that fit within the configured
 * message count and total character budgets, preserving chronological order.
 */
export function buildBoundedContext(
  messages: readonly ConversationMessage[],
  limits: ContextWindowLimits,
): LlmMessage[] {
  const conversational: LlmMessage[] = [];

  for (const message of messages) {
    const mappedRole = mapRole(message.role);
    const trimmed = message.content.trim();
    if (!mappedRole || trimmed.length === 0) {
      continue;
    }
    conversational.push({ role: mappedRole, content: trimmed });
  }

  if (conversational.length === 0 || limits.maxMessages <= 0 || limits.maxChars <= 0) {
    return [];
  }

  const recentSlice = conversational.slice(-limits.maxMessages);
  const selectedReversed: LlmMessage[] = [];
  let remainingChars = limits.maxChars;

  for (let index = recentSlice.length - 1; index >= 0; index -= 1) {
    const candidate = recentSlice[index];

    if (candidate.content.length <= remainingChars) {
      selectedReversed.push(candidate);
      remainingChars -= candidate.content.length;
      continue;
    }

    // Always retain at least the newest message, truncated to the character budget.
    if (selectedReversed.length === 0) {
      selectedReversed.push({
        role: candidate.role,
        content: candidate.content.slice(0, limits.maxChars),
      });
    }
    break;
  }

  return selectedReversed.reverse();
}
