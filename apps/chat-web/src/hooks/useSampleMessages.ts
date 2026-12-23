import { useCallback, useEffect, useState } from 'react';
import { loadSampleMessages, MessageRole } from '../demo/sample-messages';
import type { ChatMessage } from '../demo/sample-messages';

/** Loading state constants for sample conversation messages. */
export const LoadStatus = {
  LOADING: 'loading',
  READY: 'ready',
  ERROR: 'error',
} as const;

/** Union type representing the sample message loading state. */
export type LoadStatus = (typeof LoadStatus)[keyof typeof LoadStatus];

/** Return value of the useSampleMessages hook. */
export interface UseSampleMessagesResult {
  status: LoadStatus;
  messages: ChatMessage[];
  retry: () => void;
  appendMessage: (content: string) => void;
}

/** Loads sample conversation messages and supports appending local user messages. */
export function useSampleMessages(shouldSimulateError: boolean): UseSampleMessagesResult {
  const [status, setStatus] = useState<LoadStatus>(LoadStatus.LOADING);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const fetchDemoMessages = useCallback(async (shouldFail: boolean): Promise<void> => {
    setStatus(LoadStatus.LOADING);

    try {
      const loaded = await loadSampleMessages({ shouldFail });
      setMessages(loaded);
      setStatus(LoadStatus.READY);
    } catch {
      setStatus(LoadStatus.ERROR);
    }
  }, []);

  useEffect(() => {
    void fetchDemoMessages(shouldSimulateError);
  }, [fetchDemoMessages, shouldSimulateError]);

  const retry = (): void => {
    void fetchDemoMessages(false);
  };

  const appendMessage = (content: string): void => {
    const nextMessage: ChatMessage = {
      id: `local-${Date.now()}`,
      role: MessageRole.USER,
      content,
    };

    setMessages((previous) => [...previous, nextMessage]);
  };

  return { status, messages, retry, appendMessage };
}
