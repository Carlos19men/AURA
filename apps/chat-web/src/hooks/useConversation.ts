import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChatApiError,
  ChatApiErrorKind,
  consultNotes as consultNotesApi,
  createConversation,
  deleteConversation as deleteConversationApi,
  createNotesImport,
  getConversation,
  listConversations,
  listNotesImports,
  refreshNotesImportStatus,
  renameConversation as renameConversationApi,
  sendConversationMessage,
  stopConversationAnswer,
} from '../api/chat-api-client';
import {
  ChatMessageRole,
  DocumentErrorCode,
  G1ErrorCode,
  LlmErrorCode,
} from '../api/chat-api.types';
import type {
  ConsultNotesInput,
  ConsultNotesResponse,
  ConversationMessage,
  ConversationSummary,
  ImportReference,
  NotesImportInput,
} from '../api/chat-api.types';
import { CONVERSATION_COPY, LIMIT_COPY } from '../constants/copy';
import { RATE_LIMIT_CODE } from '../utils/rate-limit';
import { applyProgress, createLiveTurn, type LiveTurn } from '../utils/live-turn';

/** Holds the live turn of a conversation that chat-api has not created yet. */
const NEW_CONVERSATION_KEY = '';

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
  MESSAGE_RATE_LIMIT_EXCEEDED: LIMIT_COPY.REACHED,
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
  [RATE_LIMIT_CODE]: LIMIT_COPY.REACHED,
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

function getExplicitConsultErrorMessage(error: unknown): string {
  if (!(error instanceof ChatApiError)) {
    return CONVERSATION_COPY.CONSULT_ERROR;
  }

  if (error.kind === ChatApiErrorKind.VALIDATION) {
    return CONVERSATION_COPY.CONSULT_VALIDATION_ERROR;
  }

  if (error.status === 403) {
    return CONVERSATION_COPY.CONSULT_FORBIDDEN;
  }

  if (error.status === 504) {
    return CONVERSATION_COPY.CONSULT_TIMEOUT;
  }

  if (error.status === 503) {
    if (error.code && CONSULT_ERROR_COPY_BY_CODE[error.code]) {
      return CONSULT_ERROR_COPY_BY_CODE[error.code];
    }
    return CONVERSATION_COPY.CONSULT_UNAVAILABLE;
  }

  if (error.code && CONSULT_ERROR_COPY_BY_CODE[error.code]) {
    return CONSULT_ERROR_COPY_BY_CODE[error.code];
  }

  return CONVERSATION_COPY.CONSULT_ERROR;
}

const IMPORT_ERROR_COPY_BY_CODE: Record<string, string> = {
  [RATE_LIMIT_CODE]: LIMIT_COPY.REACHED,
  [DocumentErrorCode.DOCUMENT_NOT_FOUND]: CONVERSATION_COPY.IMPORT_DOCUMENT_NOT_FOUND,
  [DocumentErrorCode.DOCUMENT_EXPIRED]: CONVERSATION_COPY.IMPORT_DOCUMENT_NOT_FOUND,
  IMPORT_NOT_FOUND: CONVERSATION_COPY.IMPORT_NOT_FOUND,
  IMPORT_INVALID_ID: CONVERSATION_COPY.IMPORT_VALIDATION_ERROR,
  [G1ErrorCode.G1_INVALID_INPUT]: CONVERSATION_COPY.IMPORT_VALIDATION_ERROR,
  [G1ErrorCode.G1_OPERATION_NOT_ALLOWED]: CONVERSATION_COPY.IMPORT_FORBIDDEN,
  [G1ErrorCode.G1_OPERATION_FORBIDDEN_FOR_CALLER]: CONVERSATION_COPY.IMPORT_FORBIDDEN,
  [G1ErrorCode.DELEGATED_SCOPE_FORBIDDEN]: CONVERSATION_COPY.IMPORT_FORBIDDEN,
  [G1ErrorCode.G1_UPSTREAM_TIMEOUT]: CONVERSATION_COPY.IMPORT_TIMEOUT,
  [G1ErrorCode.G1_UPSTREAM_UNAVAILABLE]: CONVERSATION_COPY.IMPORT_UNAVAILABLE,
  [G1ErrorCode.G1_OPERATION_NOT_ENABLED]: CONVERSATION_COPY.IMPORT_UNAVAILABLE,
  [G1ErrorCode.G1_DESTINATION_NOT_CONFIGURED]: CONVERSATION_COPY.IMPORT_NOT_CONFIGURED,
  [G1ErrorCode.DELEGATED_AUTH_NOT_CONFIGURED]: CONVERSATION_COPY.IMPORT_NOT_CONFIGURED,
};

function getExplicitImportErrorMessage(error: unknown, action: 'create' | 'refresh'): string {
  const fallback =
    action === 'create'
      ? CONVERSATION_COPY.IMPORT_CREATE_ERROR
      : CONVERSATION_COPY.IMPORT_REFRESH_ERROR;

  if (!(error instanceof ChatApiError)) {
    return fallback;
  }

  if (error.code && IMPORT_ERROR_COPY_BY_CODE[error.code]) {
    return IMPORT_ERROR_COPY_BY_CODE[error.code];
  }

  if (error.kind === ChatApiErrorKind.VALIDATION) {
    return CONVERSATION_COPY.IMPORT_VALIDATION_ERROR;
  }

  if (error.status === 403) {
    return CONVERSATION_COPY.IMPORT_FORBIDDEN;
  }

  if (error.status === 504) {
    return CONVERSATION_COPY.IMPORT_TIMEOUT;
  }

  if (error.status === 503) {
    return CONVERSATION_COPY.IMPORT_UNAVAILABLE;
  }

  if (error.kind === ChatApiErrorKind.NOT_FOUND) {
    return action === 'create'
      ? CONVERSATION_COPY.IMPORT_DOCUMENT_NOT_FOUND
      : CONVERSATION_COPY.IMPORT_NOT_FOUND;
  }

  return fallback;
}

function sortImportsByCreatedAtDesc(items: readonly ImportReference[]): ImportReference[] {
  return [...items].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

function upsertImportReference(
  items: readonly ImportReference[],
  incoming: ImportReference,
): ImportReference[] {
  const byId = new Map<string, ImportReference>();
  for (const item of items) {
    byId.set(item.importId, item);
  }
  byId.set(incoming.importId, incoming);
  return sortImportsByCreatedAtDesc(Array.from(byId.values()));
}

/** Public state and actions exposed by {@link useConversation}. */
export interface UseConversationResult {
  loadStatus: LoadStatus;
  conversations: ConversationSummary[];
  activeConversationId: string | null;
  isCreatingConversation: boolean;
  messages: ConversationMessage[];
  lastConsultation: ConsultNotesResponse | null;
  imports: ImportReference[];
  sessionExpired: boolean;
  isSending: boolean;
  liveTurn: LiveTurn | null;
  isConsulting: boolean;
  isCreatingImport: boolean;
  refreshingImportId: string | null;
  isReconciling: boolean;
  needsReconciliation: boolean;
  sendError: string | null;
  consultError: string | null;
  importError: string | null;
  retryLoad: () => void;
  selectConversation: (conversationId: string) => Promise<void>;
  startNewConversation: () => Promise<void>;
  renameConversation: (conversationId: string, title: string) => Promise<boolean>;
  deleteConversation: (conversationId: string) => Promise<boolean>;
  stopAnswer: () => Promise<void>;
  /** Drops a withdrawn note from the imports on screen. */
  forgetMaterial: (materialId: string) => void;
  sendMessage: (content: string) => Promise<boolean>;
  consultNotes: (input: ConsultNotesInput) => Promise<boolean>;
  createImport: (input: NotesImportInput) => Promise<boolean>;
  refreshImport: (importId: string) => Promise<boolean>;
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
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [isCreatingConversation, setIsCreatingConversation] = useState(false);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [lastConsultation, setLastConsultation] = useState<ConsultNotesResponse | null>(null);
  const [imports, setImports] = useState<ImportReference[]>([]);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [liveTurn, setLiveTurn] = useState<LiveTurn | null>(null);
  const [isConsulting, setIsConsulting] = useState(false);
  const [isCreatingImport, setIsCreatingImport] = useState(false);
  const [refreshingImportId, setRefreshingImportId] = useState<string | null>(null);
  const [isReconciling, setIsReconciling] = useState(false);
  const [needsReconciliation, setNeedsReconciliation] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [consultError, setConsultError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const conversationIdRef = useRef<string | null>(null);
  const messagesRef = useRef<ConversationMessage[]>([]);
  const importsRef = useRef<ImportReference[]>([]);
  const inFlightRef = useRef(false);
  const sendingIdsRef = useRef<Set<string>>(new Set());
  const liveTurnsRef = useRef<Map<string, LiveTurn>>(new Map());
  const creatingImportRef = useRef(false);
  const refreshingImportIdRef = useRef<string | null>(null);
  const sessionExpiredRef = useRef(false);
  const needsReconciliationRef = useRef(false);
  const pendingReconcileRef = useRef<PendingReconciliation | null>(null);
  // Bumped on every explicit navigation so slower, older loads cannot take over the screen.
  const navigationTokenRef = useRef(0);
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

  const replaceImports = useCallback((next: readonly ImportReference[]): void => {
    const ordered = sortImportsByCreatedAtDesc(next);
    importsRef.current = ordered;
    if (isMountedRef.current) {
      setImports(ordered);
    }
  }, []);

  const clearPendingReconciliation = useCallback((): void => {
    pendingReconcileRef.current = null;
    needsReconciliationRef.current = false;
    if (isMountedRef.current) {
      setNeedsReconciliation(false);
    }
  }, []);

  /**
   * Lists a conversation created implicitly by an action and shows it, unless the
   * student already moved to another conversation while it was being created.
   */
  const registerImplicitConversation = useCallback((created: ConversationSummary): void => {
    const shouldActivate = conversationIdRef.current === null;
    if (shouldActivate) {
      conversationIdRef.current = created.id;
    }
    if (!isMountedRef.current) {
      return;
    }
    if (shouldActivate) {
      setActiveConversationId(created.id);
    }
    setConversations((previous) => [created, ...previous.filter((item) => item.id !== created.id)]);
  }, []);

  /** Shows the title the server takes from the first question. */
  const refreshTitles = useCallback(async (): Promise<void> => {
    const updated = await listConversations().catch(() => null);
    if (updated && isMountedRef.current) {
      setConversations(updated);
    }
  }, []);

  const syncSendingState = useCallback((): void => {
    const activeId = conversationIdRef.current;
    const isActiveSending =
      activeId !== null ? sendingIdsRef.current.has(activeId) : inFlightRef.current;
    if (isMountedRef.current) {
      setIsSending(isActiveSending);
      setLiveTurn(liveTurnsRef.current.get(activeId ?? NEW_CONVERSATION_KEY) ?? null);
    }
  }, []);

  const expireSession = useCallback((): void => {
    conversationIdRef.current = null;
    sendingIdsRef.current.clear();
    liveTurnsRef.current.clear();
    if (isMountedRef.current) {
      setLiveTurn(null);
      setActiveConversationId(null);
      setConversations([]);
      setIsSending(false);
    }
    replaceMessages([]);
    replaceImports([]);
    clearPendingReconciliation();
    refreshingImportIdRef.current = null;
    sessionExpiredRef.current = true;
    if (isMountedRef.current) {
      setLastConsultation(null);
      setSessionExpired(true);
      setSendError(null);
      setConsultError(null);
      setImportError(null);
      setRefreshingImportId(null);
      setLoadStatus(LoadStatus.ERROR);
    }
  }, [clearPendingReconciliation, replaceImports, replaceMessages]);

  const loadConversationDetail = useCallback(
    async (conversationId: string, isCurrent: () => boolean): Promise<void> => {
      const detail = await getConversation(conversationId);
      if (!isCurrent()) {
        return;
      }

      conversationIdRef.current = detail.id;
      setActiveConversationId(detail.id);
      replaceMessages(detail.messages);
      sessionExpiredRef.current = false;
      setSessionExpired(false);

      try {
        const persistedImports = await listNotesImports(detail.id);
        if (!isCurrent()) {
          return;
        }
        replaceImports(persistedImports);
      } catch (importListError) {
        if (!isCurrent()) {
          return;
        }
        if (isUnauthorizedError(importListError)) {
          expireSession();
          return;
        }
        replaceImports([]);
        setImportError(CONVERSATION_COPY.IMPORT_LIST_ERROR);
      }

      setLoadStatus(LoadStatus.READY);
    },
    [expireSession, replaceImports, replaceMessages],
  );

  useEffect(() => {
    let active = true;
    const navigationToken = navigationTokenRef.current;
    const isCurrent = (): boolean => active && navigationTokenRef.current === navigationToken;

    const load = async (): Promise<void> => {
      setLoadStatus(LoadStatus.LOADING);
      setLastConsultation(null);
      setSendError(null);
      setConsultError(null);
      setImportError(null);
      clearPendingReconciliation();

      try {
        const list = await listConversations();
        if (!active) {
          return;
        }

        if (!isCurrent()) {
          // The student navigated first: refresh the list but keep their conversation open.
          const listedIds = new Set(list.map((item) => item.id));
          setConversations((previous) => [
            ...previous.filter((item) => !listedIds.has(item.id)),
            ...list,
          ]);
          return;
        }

        setConversations(list);

        if (list.length === 0) {
          conversationIdRef.current = null;
          setActiveConversationId(null);
          replaceMessages([]);
          replaceImports([]);
          sessionExpiredRef.current = false;
          setSessionExpired(false);
          setLoadStatus(LoadStatus.READY);
          return;
        }

        await loadConversationDetail(list[0].id, isCurrent);
      } catch (error) {
        if (!active) {
          return;
        }

        if (isUnauthorizedError(error)) {
          expireSession();
          return;
        }

        if (!isCurrent()) {
          return;
        }

        setLoadStatus(LoadStatus.ERROR);
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [
    clearPendingReconciliation,
    expireSession,
    loadConversationDetail,
    reloadToken,
    replaceImports,
    replaceMessages,
  ]);

  const selectConversation = useCallback(
    async (conversationId: string): Promise<void> => {
      if (sessionExpiredRef.current || conversationIdRef.current === conversationId) {
        return;
      }

      navigationTokenRef.current += 1;
      conversationIdRef.current = conversationId;
      setActiveConversationId(conversationId);
      setLoadStatus(LoadStatus.LOADING);
      setLastConsultation(null);
      setSendError(null);
      setConsultError(null);
      setImportError(null);
      clearPendingReconciliation();
      replaceMessages([]);
      replaceImports([]);
      syncSendingState();

      try {
        await loadConversationDetail(
          conversationId,
          () => isMountedRef.current && conversationIdRef.current === conversationId,
        );
      } catch (error) {
        if (!isMountedRef.current || conversationIdRef.current !== conversationId) {
          return;
        }
        if (isUnauthorizedError(error)) {
          expireSession();
          return;
        }
        setLoadStatus(LoadStatus.ERROR);
      }
    },
    [
      clearPendingReconciliation,
      expireSession,
      loadConversationDetail,
      replaceImports,
      replaceMessages,
      syncSendingState,
    ],
  );

  const startNewConversation = useCallback(async (): Promise<void> => {
    if (sessionExpiredRef.current || isCreatingConversation) {
      return;
    }

    navigationTokenRef.current += 1;
    const navigationToken = navigationTokenRef.current;
    setIsCreatingConversation(true);
    setSendError(null);
    setConsultError(null);
    setImportError(null);
    clearPendingReconciliation();

    try {
      const created = await createConversation();
      if (!isMountedRef.current) {
        return;
      }
      setConversations((previous) => [
        created,
        ...previous.filter((item) => item.id !== created.id),
      ]);
      if (navigationTokenRef.current !== navigationToken) {
        return;
      }
      conversationIdRef.current = created.id;
      setActiveConversationId(created.id);
      setLastConsultation(null);
      syncSendingState();
      replaceMessages([]);
      replaceImports([]);
      setLoadStatus(LoadStatus.READY);
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }
      if (isUnauthorizedError(error)) {
        expireSession();
        return;
      }
      if (navigationTokenRef.current !== navigationToken) {
        return;
      }
      setLoadStatus(LoadStatus.ERROR);
    } finally {
      if (isMountedRef.current) {
        setIsCreatingConversation(false);
      }
    }
  }, [
    clearPendingReconciliation,
    expireSession,
    isCreatingConversation,
    replaceImports,
    replaceMessages,
    syncSendingState,
  ]);

  const renameConversation = useCallback(
    async (conversationId: string, title: string): Promise<boolean> => {
      try {
        const renamed = await renameConversationApi(conversationId, title);
        setConversations((previous) =>
          previous.map((item) => (item.id === conversationId ? renamed : item)),
        );
        return true;
      } catch (error) {
        if (isUnauthorizedError(error)) {
          expireSession();
        }
        return false;
      }
    },
    [expireSession],
  );

  const deleteConversation = useCallback(
    async (conversationId: string): Promise<boolean> => {
      try {
        await deleteConversationApi(conversationId);
      } catch (error) {
        if (isUnauthorizedError(error)) {
          expireSession();
          return false;
        }
        const wasAlreadyDeleted =
          error instanceof ChatApiError && error.kind === ChatApiErrorKind.NOT_FOUND;
        if (!wasAlreadyDeleted) {
          return false;
        }
      }

      setConversations((previous) => previous.filter((item) => item.id !== conversationId));
      if (conversationIdRef.current === conversationId) {
        navigationTokenRef.current += 1;
        conversationIdRef.current = null;
        setActiveConversationId(null);
        setLastConsultation(null);
        setSendError(null);
        setConsultError(null);
        setImportError(null);
        clearPendingReconciliation();
        replaceMessages([]);
        replaceImports([]);
        syncSendingState();
        setLoadStatus(LoadStatus.READY);
      }
      return true;
    },
    [clearPendingReconciliation, expireSession, replaceImports, replaceMessages, syncSendingState],
  );

  const stopAnswer = useCallback(async (): Promise<void> => {
    const conversationId = conversationIdRef.current;
    if (!conversationId) {
      return;
    }
    try {
      await stopConversationAnswer(conversationId);
    } catch {
      setSendError(CONVERSATION_COPY.STOP_ERROR);
    }
  }, []);

  const forgetMaterial = useCallback(
    (materialId: string): void => {
      replaceImports(importsRef.current.filter((item) => item.materialId !== materialId));
    },
    [replaceImports],
  );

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
        if (!isMountedRef.current || conversationIdRef.current !== pending.conversationId) {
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
        if (!isMountedRef.current || conversationIdRef.current !== pending.conversationId) {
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
      const initialConversationId = conversationIdRef.current;
      if (
        (initialConversationId !== null && sendingIdsRef.current.has(initialConversationId)) ||
        sessionExpiredRef.current ||
        needsReconciliationRef.current
      ) {
        return false;
      }

      if (initialConversationId === null && inFlightRef.current) {
        return false;
      }

      setSendError(null);
      const lastSequence = getMaxSequence(messagesRef.current);
      let conversationId = initialConversationId;
      let targetConversationId: string | null = initialConversationId;

      const liveTurns = liveTurnsRef.current;
      let turnKey = initialConversationId ?? NEW_CONVERSATION_KEY;
      liveTurns.set(turnKey, createLiveTurn(content));
      if (initialConversationId !== null) {
        sendingIdsRef.current.add(initialConversationId);
      } else {
        inFlightRef.current = true;
      }
      syncSendingState();

      try {
        if (!conversationId) {
          const created = await createConversation();
          conversationId = created.id;
          targetConversationId = created.id;
          sendingIdsRef.current.add(created.id);
          inFlightRef.current = false;
          liveTurns.delete(turnKey);
          turnKey = created.id;
          liveTurns.set(turnKey, createLiveTurn(content));
          registerImplicitConversation(created);
          syncSendingState();
        }

        const resolvedTargetId = conversationId;
        const response = await sendConversationMessage(resolvedTargetId, content, (event) => {
          const turn = liveTurns.get(turnKey);
          if (turn) {
            liveTurns.set(turnKey, applyProgress(turn, event));
            syncSendingState();
          }
        });
        if (!isMountedRef.current) {
          return true;
        }

        const answeredTurn = liveTurns.get(turnKey);
        if (answeredTurn) {
          liveTurns.set(turnKey, { ...answeredTurn, messageId: response.assistantMessage.id });
        }

        void refreshTitles();
        if (conversationIdRef.current === resolvedTargetId) {
          replaceMessages(
            appendUniqueMessages(messagesRef.current, [
              response.userMessage,
              response.assistantMessage,
            ]),
          );
        }
        return true;
      } catch (error) {
        if (!isMountedRef.current) {
          return false;
        }

        if (isUnauthorizedError(error)) {
          expireSession();
          return false;
        }

        // Ignore stale errors from a conversation the user already navigated away from.
        if (targetConversationId !== null && conversationIdRef.current !== targetConversationId) {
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
        if (!liveTurns.get(turnKey)?.messageId) {
          liveTurns.delete(turnKey);
        }
        if (targetConversationId !== null) {
          sendingIdsRef.current.delete(targetConversationId);
        } else {
          inFlightRef.current = false;
        }
        syncSendingState();
      }
    },
    [
      expireSession,
      reconcileWithServer,
      refreshTitles,
      registerImplicitConversation,
      replaceMessages,
      syncSendingState,
    ],
  );

  const consultNotes = useCallback(
    async (input: ConsultNotesInput): Promise<boolean> => {
      const trimmedQuestion = input.question.trim();
      if (
        !trimmedQuestion ||
        inFlightRef.current ||
        sessionExpiredRef.current ||
        needsReconciliationRef.current
      ) {
        return false;
      }

      inFlightRef.current = true;
      setIsConsulting(true);
      setConsultError(null);
      setLastConsultation(null);

      let conversationId = conversationIdRef.current;

      try {
        if (!conversationId) {
          const created = await createConversation();
          conversationId = created.id;
          registerImplicitConversation(created);
        }

        const response = await consultNotesApi(conversationId, {
          ...input,
          question: trimmedQuestion,
        });
        if (!isMountedRef.current) {
          return true;
        }

        void refreshTitles();
        if (conversationIdRef.current === conversationId) {
          replaceMessages(
            appendUniqueMessages(messagesRef.current, [
              response.userMessage,
              response.assistantMessage,
            ]),
          );
          setLastConsultation({
            userMessage: response.userMessage,
            assistantMessage: response.assistantMessage,
          });
        }
        return true;
      } catch (error) {
        if (!isMountedRef.current) {
          return false;
        }

        if (isUnauthorizedError(error)) {
          expireSession();
          return false;
        }

        // Ignore stale errors from a conversation the user already navigated away from.
        if (conversationIdRef.current !== conversationId) {
          return false;
        }

        if (
          error instanceof ChatApiError &&
          error.kind === ChatApiErrorKind.NOT_FOUND &&
          error.code === 'CONVERSATION_NOT_FOUND'
        ) {
          conversationIdRef.current = null;
          setConsultError(CONVERSATION_COPY.CONSULT_CONVERSATION_GONE);
          return false;
        }

        setConsultError(getExplicitConsultErrorMessage(error));
        return false;
      } finally {
        inFlightRef.current = false;
        if (isMountedRef.current) {
          setIsConsulting(false);
        }
      }
    },
    [expireSession, refreshTitles, registerImplicitConversation, replaceMessages],
  );

  const createImport = useCallback(
    async (input: NotesImportInput): Promise<boolean> => {
      const trimmedDocumentId = input.documentId.trim();
      const trimmedSubjectId = input.subjectId.trim();
      const trimmedPeriodId = input.periodId.trim();
      if (
        !trimmedDocumentId ||
        !trimmedSubjectId ||
        !trimmedPeriodId ||
        creatingImportRef.current ||
        sessionExpiredRef.current ||
        needsReconciliationRef.current
      ) {
        return false;
      }

      creatingImportRef.current = true;
      setIsCreatingImport(true);
      setImportError(null);

      let conversationId = conversationIdRef.current;

      try {
        if (!conversationId) {
          const created = await createConversation();
          conversationId = created.id;
          registerImplicitConversation(created);
        }

        const createdImport = await createNotesImport(conversationId, {
          documentId: trimmedDocumentId,
          subjectId: trimmedSubjectId,
          periodId: trimmedPeriodId,
          ...(input.purpose !== undefined ? { purpose: input.purpose } : {}),
        });
        if (!isMountedRef.current) {
          return true;
        }

        if (conversationIdRef.current === conversationId) {
          replaceImports(upsertImportReference(importsRef.current, createdImport));
        }
        return true;
      } catch (error) {
        if (!isMountedRef.current) {
          return false;
        }

        if (isUnauthorizedError(error)) {
          expireSession();
          return false;
        }

        // Ignore stale errors from a conversation the user already navigated away from.
        if (conversationIdRef.current !== conversationId) {
          return false;
        }

        if (
          error instanceof ChatApiError &&
          error.kind === ChatApiErrorKind.NOT_FOUND &&
          error.code === 'CONVERSATION_NOT_FOUND'
        ) {
          conversationIdRef.current = null;
          setImportError(CONVERSATION_COPY.IMPORT_CONVERSATION_GONE);
          return false;
        }

        setImportError(getExplicitImportErrorMessage(error, 'create'));
        return false;
      } finally {
        creatingImportRef.current = false;
        if (isMountedRef.current) {
          setIsCreatingImport(false);
        }
      }
    },
    [expireSession, registerImplicitConversation, replaceImports],
  );

  const refreshImport = useCallback(
    async (importId: string): Promise<boolean> => {
      const conversationId = conversationIdRef.current;
      if (
        !importId ||
        !conversationId ||
        refreshingImportIdRef.current !== null ||
        sessionExpiredRef.current
      ) {
        return false;
      }

      refreshingImportIdRef.current = importId;
      setRefreshingImportId(importId);
      setImportError(null);

      try {
        const refreshed = await refreshNotesImportStatus(conversationId, importId);
        if (!isMountedRef.current) {
          return true;
        }

        if (conversationIdRef.current === conversationId) {
          replaceImports(upsertImportReference(importsRef.current, refreshed));
        }
        return true;
      } catch (error) {
        if (!isMountedRef.current) {
          return false;
        }

        if (isUnauthorizedError(error)) {
          expireSession();
          return false;
        }

        // Ignore stale errors from a conversation the user already navigated away from.
        if (conversationIdRef.current !== conversationId) {
          return false;
        }

        setImportError(getExplicitImportErrorMessage(error, 'refresh'));
        return false;
      } finally {
        refreshingImportIdRef.current = null;
        if (isMountedRef.current) {
          setRefreshingImportId(null);
        }
      }
    },
    [expireSession, replaceImports],
  );

  return {
    loadStatus,
    conversations,
    activeConversationId,
    isCreatingConversation,
    messages,
    lastConsultation,
    imports,
    sessionExpired,
    isSending,
    liveTurn,
    isConsulting,
    isCreatingImport,
    refreshingImportId,
    isReconciling,
    needsReconciliation,
    sendError,
    consultError,
    importError,
    retryLoad,
    selectConversation,
    startNewConversation,
    renameConversation,
    deleteConversation,
    stopAnswer,
    forgetMaterial,
    sendMessage,
    consultNotes,
    createImport,
    refreshImport,
    reconcilePendingSend,
  };
}
