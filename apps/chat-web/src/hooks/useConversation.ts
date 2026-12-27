import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChatApiError,
  ChatApiErrorKind,
  createConversation,
  getConversation,
  listConversations,
  sendConversationMessage,
} from '../api/chat-api-client';
import { ChatMessageRole } from '../api/chat-api.types';
import type { ConversationMessage } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';

/** Loading state constants for the active conversation. */
export const LoadStatus = {
  LOADING: 'loading',
  READY: 'ready',
  ERROR: 'error',
} as const;

export type LoadStatus = (typeof LoadStatus)[keyof typeof LoadStatus];

/** Public state and actions exposed by {@link useConversation}. */
export interface UseConversationResult {
  loadStatus: LoadStatus;
  messages: ConversationMessage[];
  sessionExpired: boolean;
  isSending: boolean;
  sendError: string | null;
  retryLoad: () => void;
  sendMessage: (content: string) => Promise<boolean>;
}

function getMaxSequence(messages: readonly ConversationMessage[]): number {
  let max = 0;
  for (const message of messages) {
    if (message.sequence > max) {
      max = message.sequence;
    }
  }
  return max;
}

function appendUniqueMessage(
  messages: readonly ConversationMessage[],
  incoming: ConversationMessage,
): ConversationMessage[] {
  if (messages.some((message) => message.id === incoming.id)) {
    return [...messages];
  }
  return [...messages, incoming];
}

function isUnauthorizedError(error: unknown): boolean {
  return error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED;
}

/**
 * Loads the most recently updated private conversation for the authenticated session
 * and handles message sending with duplicate prevention and ambiguous-failure reconciliation.
 */
export function useConversation(): UseConversationResult {
  const [loadStatus, setLoadStatus] = useState<LoadStatus>(LoadStatus.LOADING);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const conversationIdRef = useRef<string | null>(null);
  const messagesRef = useRef<ConversationMessage[]>([]);
  const inFlightRef = useRef(false);

  const replaceMessages = useCallback((next: ConversationMessage[]): void => {
    messagesRef.current = next;
    setMessages(next);
  }, []);

  useEffect(() => {
    let active = true;

    const load = async (): Promise<void> => {
      setLoadStatus(LoadStatus.LOADING);
      setSessionExpired(false);
      setSendError(null);

      try {
        const conversations = await listConversations();
        if (!active) {
          return;
        }

        if (conversations.length === 0) {
          conversationIdRef.current = null;
          replaceMessages([]);
          setLoadStatus(LoadStatus.READY);
          return;
        }

        const detail = await getConversation(conversations[0].id);
        if (!active) {
          return;
        }

        conversationIdRef.current = detail.id;
        replaceMessages(detail.messages);
        setLoadStatus(LoadStatus.READY);
      } catch (error) {
        if (!active) {
          return;
        }

        if (isUnauthorizedError(error)) {
          setSessionExpired(true);
        }
        setLoadStatus(LoadStatus.ERROR);
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [reloadToken, replaceMessages]);

  const retryLoad = useCallback((): void => {
    setReloadToken((previous) => previous + 1);
  }, []);

  const reconcileAfterAmbiguousFailure = useCallback(
    async (conversationId: string, content: string, lastSequence: number): Promise<boolean> => {
      try {
        const detail = await getConversation(conversationId);
        replaceMessages(detail.messages);

        const wasPersisted = detail.messages.some(
          (message) =>
            message.role === ChatMessageRole.USER &&
            message.content === content &&
            message.sequence > lastSequence,
        );

        if (wasPersisted) {
          return true;
        }

        setSendError(CONVERSATION_COPY.SEND_ERROR);
        return false;
      } catch (reconcileError) {
        if (isUnauthorizedError(reconcileError)) {
          setSessionExpired(true);
          return false;
        }

        setSendError(CONVERSATION_COPY.SEND_ERROR);
        return false;
      }
    },
    [replaceMessages],
  );

  const sendMessage = useCallback(
    async (content: string): Promise<boolean> => {
      if (inFlightRef.current) {
        return false;
      }

      inFlightRef.current = true;
      setIsSending(true);
      setSendError(null);
      setSessionExpired(false);

      const lastSequence = getMaxSequence(messagesRef.current);
      let conversationId = conversationIdRef.current;

      try {
        if (!conversationId) {
          const created = await createConversation();
          conversationId = created.id;
          conversationIdRef.current = created.id;
        }

        const persisted = await sendConversationMessage(conversationId, content);
        replaceMessages(appendUniqueMessage(messagesRef.current, persisted));
        return true;
      } catch (error) {
        if (isUnauthorizedError(error)) {
          setSessionExpired(true);
          return false;
        }

        if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.VALIDATION) {
          setSendError(CONVERSATION_COPY.SEND_VALIDATION_ERROR);
          return false;
        }

        if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.NOT_FOUND) {
          conversationIdRef.current = null;
          setSendError(CONVERSATION_COPY.CONVERSATION_GONE);
          return false;
        }

        const isAmbiguousFailure =
          error instanceof ChatApiError &&
          (error.kind === ChatApiErrorKind.NETWORK || error.kind === ChatApiErrorKind.SERVER);

        if (isAmbiguousFailure && conversationId) {
          return await reconcileAfterAmbiguousFailure(conversationId, content, lastSequence);
        }

        setSendError(CONVERSATION_COPY.SEND_ERROR);
        return false;
      } finally {
        inFlightRef.current = false;
        setIsSending(false);
      }
    },
    [reconcileAfterAmbiguousFailure, replaceMessages],
  );

  return {
    loadStatus,
    messages,
    sessionExpired,
    isSending,
    sendError,
    retryLoad,
    sendMessage,
  };
}
