import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChatApiError,
  ChatApiErrorKind,
  consultNotes as consultNotesApi,
  createConversation,
  getConversation,
  listConversations,
  sendConversationMessage,
} from '../api/chat-api-client';
import { ChatMessageRole, LlmErrorCode } from '../api/chat-api.types';
import type { ConversationMessage } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';

/** Loading state constants for the active conversation. */
export const LoadStatus = {
  LOADING: 'loading',
  READY: 'ready',
  ERROR: 'error',
} as const;

export type LoadStatus = (typeof LoadStatus)[keyof typeof LoadStatus];

interface PendingReconciliation {
  conversationId: string;
  content: string;
  lastSequence: number;
  explicitError?: string;
}

const LLM_ERROR_COPY_BY_CODE: Record<string, string> = {
  [LlmErrorCode.LLM_NOT_CONFIGURED]: CONVERSATION_COPY.LLM_NOT_CONFIGURED,
  [LlmErrorCode.LLM_QUOTA_EXCEEDED]: CONVERSATION_COPY.LLM_QUOTA_EXCEEDED,
  [LlmErrorCode.LLM_TIMEOUT]: CONVERSATION_COPY.LLM_TIMEOUT,
  [LlmErrorCode.LLM_PROVIDER_AUTH_ERROR]: CONVERSATION_COPY.LLM_PROVIDER_AUTH_ERROR,
  [LlmErrorCode.LLM_PROVIDER_UNAVAILABLE]: CONVERSATION_COPY.LLM_PROVIDER_UNAVAILABLE,
  [LlmErrorCode.LLM_EMPTY_RESPONSE]: CONVERSATION_COPY.LLM_EMPTY_RESPONSE,
  [LlmErrorCode.AGENT_MAX_STEPS_EXCEEDED]: CONVERSATION_COPY.AGENT_MAX_STEPS_EXCEEDED,
  [LlmErrorCode.AGENT_EXECUTION_FAILED]: CONVERSATION_COPY.AGENT_EXECUTION_FAILED,
};

function getExplicitLlmErrorMessage(error: unknown): string | null {
  if (!(error instanceof ChatApiError) || !error.code) {
    return null;
  }
  return LLM_ERROR_COPY_BY_CODE[error.code] ?? null;
}

const CONSULT_ERROR_COPY_BY_CODE: Record<string, string> = {
  [G1ErrorCode.G1_INVALID_INPUT]: CONVERSATION_COPY.CONSULT_VALIDATION_ERROR,
  [G1ErrorCode.G1_OPERATION_NOT_ALLOWED]: CONVERSATION_COPY.CONSULT_FORBIDDEN,
  [G1ErrorCode.G1_OPERATION_FORBIDDEN_FOR_CALLER]: CONVERSATION_COPY.CONSULT_FORBIDDEN,
  [G1ErrorCode.DELEGATED_SCOPE_FORBIDDEN]: CONVERSATION_COPY.CONSULT_FORBIDDEN,
  [G1ErrorCode.G1_UPSTREAM_TIMEOUT]: CONVERSATION_COPY.CONSULT_TIMEOUT,
  [G1ErrorCode.G1_UPSTREAM_UNAVAILABLE]: CONVERSATION_COPY.CONSULT_UNAVAILABLE,
  [G1ErrorCode.G1_OPERATION_NOT_ENABLED]: CONVERSATION_COPY.CONSULT_UNAVAILABLE,
  [G1ErrorCode.G1_INVALID_OUTPUT]: CONVERSATION_COPY.CONSULT_INVALID_OUTPUT,
  [G1ErrorCode.G1_DESTINATION_NOT_CONFIGURED]: CONVERSATION_COPY.CONSULT_NOT_CONFIGURED,
  [G1ErrorCode.DELEGATED_AUTH_NOT_CONFIGURED]: CONVERSATION_COPY.CONSULT_NOT_CONFIGURED,
};

/** Public state and actions exposed by {@link useConversation}. */
export interface UseConversationResult {
  loadStatus: LoadStatus;
  messages: ConversationMessage[];
  sessionExpired: boolean;
  isSending: boolean;
  isReconciling: boolean;
  needsReconciliation: boolean;
  sendError: string | null;
  consultError: string | null;
  importError: string | null;
  retryLoad: () => void;
  sendMessage: (content: string) => Promise<boolean>;
  reconcilePendingSend: () => Promise<boolean>;
}

function sortBySequence(messages: readonly ConversationMessage[]): ConversationMessage[] {
  return [...messages].sort((left, right) => left.sequence - right.sequence);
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

function appendUniqueMessages(
  messages: readonly ConversationMessage[],
  incoming: readonly ConversationMessage[],
): ConversationMessage[] {
  const byId = new Map<string, ConversationMessage>();
  for (const message of messages) {
    byId.set(message.id, message);
  }
  for (const message of incoming) {
    byId.set(message.id, message);
  }
  return sortBySequence(Array.from(byId.values()));
}

function isUnauthorizedError(error: unknown): boolean {
  return error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED;
}

/**
 * Loads the most recently updated private conversation for the authenticated session
 * and handles message sending with duplicate prevention, session-expiry isolation,
 * and ambiguous-failure reconciliation.
 */
export function useConversation(): UseConversationResult {
  const [loadStatus, setLoadStatus] = useState<LoadStatus>(LoadStatus.LOADING);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isReconciling, setIsReconciling] = useState(false);
  const [needsReconciliation, setNeedsReconciliation] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [consultError, setConsultError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const conversationIdRef = useRef<string | null>(null);
  const messagesRef = useRef<ConversationMessage[]>([]);
  const inFlightRef = useRef(false);
  const sessionExpiredRef = useRef(false);
  const needsReconciliationRef = useRef(false);
  const pendingReconcileRef = useRef<PendingReconciliation | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const replaceMessages = useCallback((next: readonly ConversationMessage[]): void => {
    const ordered = sortBySequence(next);
    messagesRef.current = ordered;
    if (isMountedRef.current) {
      setMessages(ordered);
    }
  }, []);

  const clearPendingReconciliation = useCallback((): void => {
    pendingReconcileRef.current = null;
    needsReconciliationRef.current = false;
    if (isMountedRef.current) {
      setNeedsReconciliation(false);
    }
  }, []);

  const expireSession = useCallback((): void => {
    conversationIdRef.current = null;
    replaceMessages([]);
    clearPendingReconciliation();
    sessionExpiredRef.current = true;
    if (isMountedRef.current) {
      setSessionExpired(true);
      setSendError(null);
      setLoadStatus(LoadStatus.ERROR);
    }
  }, [clearPendingReconciliation, replaceMessages]);

  useEffect(() => {
    let active = true;

    const load = async (): Promise<void> => {
      setLoadStatus(LoadStatus.LOADING);
      setSendError(null);
      setConsultError(null);
      setImportError(null);
      clearPendingReconciliation();

      try {
        const conversations = await listConversations();
        if (!active) {
          return;
        }

        if (conversations.length === 0) {
          conversationIdRef.current = null;
          replaceMessages([]);
          sessionExpiredRef.current = false;
          setSessionExpired(false);
          setLoadStatus(LoadStatus.READY);
          return;
        }

        const detail = await getConversation(conversations[0].id);
        if (!active) {
          return;
        }

        conversationIdRef.current = detail.id;
        replaceMessages(detail.messages);
        sessionExpiredRef.current = false;
        setSessionExpired(false);
        setLoadStatus(LoadStatus.READY);
      } catch (error) {
        if (!active) {
          return;
        }

        if (isUnauthorizedError(error)) {
          expireSession();
          return;
        }

        setLoadStatus(LoadStatus.ERROR);
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [clearPendingReconciliation, expireSession, reloadToken, replaceMessages]);

  const retryLoad = useCallback((): void => {
    if (inFlightRef.current) {
      return;
    }
    setReloadToken((previous) => previous + 1);
  }, []);

  const reconcileWithServer = useCallback(
    async (pending: PendingReconciliation, isManualRetry: boolean): Promise<boolean> => {
      try {
        const detail = await getConversation(pending.conversationId);
        if (!isMountedRef.current) {
          return false;
        }

        replaceMessages(detail.messages);
        clearPendingReconciliation();

        const wasPersisted = detail.messages.some(
          (message) =>
            message.role === ChatMessageRole.USER &&
            message.content === pending.content &&
            message.sequence > pending.lastSequence,
        );

        if (pending.explicitError) {
          setSendError(pending.explicitError);
          return wasPersisted;
        }

        if (wasPersisted) {
          setSendError(null);
          return true;
        }

        setSendError(
          isManualRetry ? CONVERSATION_COPY.SEND_NOT_PERSISTED : CONVERSATION_COPY.SEND_ERROR,
        );
        return false;
      } catch (reconcileError) {
        if (!isMountedRef.current) {
          return false;
        }

        if (isUnauthorizedError(reconcileError)) {
          expireSession();
          return false;
        }

        if (
          reconcileError instanceof ChatApiError &&
          reconcileError.kind === ChatApiErrorKind.NOT_FOUND
        ) {
          conversationIdRef.current = null;
          clearPendingReconciliation();
          setSendError(CONVERSATION_COPY.CONVERSATION_GONE);
          return false;
        }

        pendingReconcileRef.current = pending;
        needsReconciliationRef.current = true;
        setNeedsReconciliation(true);
        setSendError(
          pending.explicitError
            ? `${pending.explicitError} ${CONVERSATION_COPY.SEND_RECONCILIATION_UNCERTAIN}`
            : CONVERSATION_COPY.SEND_RECONCILIATION_UNCERTAIN,
        );
        return false;
      }
    },
    [clearPendingReconciliation, expireSession, replaceMessages],
  );

  const reconcilePendingSend = useCallback(async (): Promise<boolean> => {
    const pending = pendingReconcileRef.current;
    if (!pending || inFlightRef.current || sessionExpiredRef.current) {
      return false;
    }

    inFlightRef.current = true;
    setIsReconciling(true);
    setSendError(null);

    try {
      return await reconcileWithServer(pending, true);
    } finally {
      inFlightRef.current = false;
      if (isMountedRef.current) {
        setIsReconciling(false);
      }
    }
  }, [reconcileWithServer]);

  const sendMessage = useCallback(
    async (content: string): Promise<boolean> => {
      if (inFlightRef.current || sessionExpiredRef.current || needsReconciliationRef.current) {
        return false;
      }

      inFlightRef.current = true;
      setIsSending(true);
      setSendError(null);

      const lastSequence = getMaxSequence(messagesRef.current);
      let conversationId = conversationIdRef.current;

      try {
        if (!conversationId) {
          const created = await createConversation();
          conversationId = created.id;
          conversationIdRef.current = created.id;
        }

        const response = await sendConversationMessage(conversationId, content);
        if (!isMountedRef.current) {
          return true;
        }

        replaceMessages(
          appendUniqueMessages(messagesRef.current, [
            response.userMessage,
            response.assistantMessage,
          ]),
        );
        return true;
      } catch (error) {
        if (!isMountedRef.current) {
          return false;
        }

        if (isUnauthorizedError(error)) {
          expireSession();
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

        const explicitLlmError = getExplicitLlmErrorMessage(error);
        if (explicitLlmError) {
          if (conversationId) {
            return await reconcileWithServer(
              { conversationId, content, lastSequence, explicitError: explicitLlmError },
              false,
            );
          }
          setSendError(explicitLlmError);
          return false;
        }

        const isAmbiguousFailure =
          error instanceof ChatApiError &&
          (error.kind === ChatApiErrorKind.NETWORK || error.kind === ChatApiErrorKind.SERVER);

        if (isAmbiguousFailure && conversationId) {
          return await reconcileWithServer({ conversationId, content, lastSequence }, false);
        }

        setSendError(CONVERSATION_COPY.SEND_ERROR);
        return false;
      } finally {
        inFlightRef.current = false;
        if (isMountedRef.current) {
          setIsSending(false);
        }
      }
    },
    [expireSession, reconcileWithServer, replaceMessages],
  );

  return {
    loadStatus,
    messages,
    sessionExpired,
    isSending,
    isReconciling,
    needsReconciliation,
    sendError,
    consultError,
    importError,
    retryLoad,
    sendMessage,
    reconcilePendingSend,
  };
}
