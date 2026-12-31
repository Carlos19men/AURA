import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  ChatApiError,
  ChatApiErrorKind,
  deleteDocument,
  listDocuments,
} from '../api/chat-api-client';
import { DocumentStatus } from '../api/chat-api.types';
import type { DocumentListItem, StoredDocument } from '../api/chat-api.types';
import { MATERIALS_LIST_COPY } from '../constants/copy';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';
import { ErrorState } from './ErrorState';
import { LoadingState } from './LoadingState';

const DOCUMENTS_PAGE_SIZE = 20;
const PDF_EXTENSION = '.pdf';
const XLSX_EXTENSION = '.xlsx';

function formatDocumentType(extension: string): string {
  const normalized = extension.toLowerCase();
  if (normalized === PDF_EXTENSION) {
    return MATERIALS_LIST_COPY.TYPE_PDF;
  }
  if (normalized === XLSX_EXTENSION) {
    return MATERIALS_LIST_COPY.TYPE_XLSX;
  }
  return MATERIALS_LIST_COPY.TYPE_OTHER;
}

function formatDocumentDate(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return isoTimestamp;
  }
  return parsed.toLocaleString('es-VE', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

function formatDocumentStatus(status: DocumentStatus): string {
  if (status === DocumentStatus.AVAILABLE) {
    return MATERIALS_LIST_COPY.STATUS_AVAILABLE;
  }
  return status;
}

/** Props for {@link PrivateDocumentsList}. */
export interface PrivateDocumentsListProps {
  onSessionExpired: () => void;
  latestUploaded?: StoredDocument | null;
  onImport?: (document: DocumentListItem) => void;
}

/**
 * Lists private documents owned by the authenticated user with cursor pagination
 * and an accessible delete confirmation dialog.
 */
export function PrivateDocumentsList({
  onSessionExpired,
  latestUploaded = null,
  onImport,
}: PrivateDocumentsListProps) {
  const headingId = useId();
  const [items, setItems] = useState<DocumentListItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [pendingDelete, setPendingDelete] = useState<DocumentListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadInitial = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setLoadError(null);

    try {
      const response = await listDocuments({ limit: DOCUMENTS_PAGE_SIZE });
      if (!isMountedRef.current) {
        return;
      }
      setItems(response.items);
      setNextCursor(response.nextCursor);
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }
      if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
        onSessionExpired();
        return;
      }
      setLoadError(MATERIALS_LIST_COPY.ERROR);
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [onSessionExpired]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (!latestUploaded) {
      return;
    }
    setItems((prev) => {
      if (prev.some((item) => item.documentId === latestUploaded.documentId)) {
        return prev;
      }
      const nextItem: DocumentListItem = {
        ...latestUploaded,
        status: DocumentStatus.AVAILABLE,
      };
      return [nextItem, ...prev];
    });
  }, [latestUploaded]);

  const handleLoadMore = async (): Promise<void> => {
    if (!nextCursor || isLoadingMore) {
      return;
    }
    setIsLoadingMore(true);
    setLoadError(null);

    try {
      const response = await listDocuments({
        limit: DOCUMENTS_PAGE_SIZE,
        cursor: nextCursor,
      });
      if (!isMountedRef.current) {
        return;
      }
      setItems((prev) => {
        const seen = new Set(prev.map((item) => item.documentId));
        const appended = response.items.filter((item) => !seen.has(item.documentId));
        return [...prev, ...appended];
      });
      setNextCursor(response.nextCursor);
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }
      if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
        onSessionExpired();
        return;
      }
      setLoadError(MATERIALS_LIST_COPY.ERROR);
    } finally {
      if (isMountedRef.current) {
        setIsLoadingMore(false);
      }
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!pendingDelete || isDeleting) {
      return;
    }
    setIsDeleting(true);
    setDeleteError(null);

    try {
      await deleteDocument(pendingDelete.documentId);
      if (!isMountedRef.current) {
        return;
      }
      const deletedId = pendingDelete.documentId;
      setItems((prev) => prev.filter((item) => item.documentId !== deletedId));
      setPendingDelete(null);
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }
      if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
        setPendingDelete(null);
        onSessionExpired();
        return;
      }
      setDeleteError(MATERIALS_LIST_COPY.DELETE_ERROR);
    } finally {
      if (isMountedRef.current) {
        setIsDeleting(false);
      }
    }
  };

  return (
    <section className="document-list-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="document-upload-heading">
        {MATERIALS_LIST_COPY.TITLE}
      </h2>
      <p className="helper-text document-upload-description">{MATERIALS_LIST_COPY.DESCRIPTION}</p>

      {isLoading ? <LoadingState message={MATERIALS_LIST_COPY.LOADING} /> : null}

      {loadError ? (
        <ErrorState message={loadError} onRetry={loadInitial} />
      ) : null}

      {!isLoading && !loadError && items.length === 0 ? (
        <p className="helper-text">{MATERIALS_LIST_COPY.EMPTY}</p>
      ) : null}

      {!isLoading && items.length > 0 ? (
        <div className="document-list-table-wrapper">
          <table className="document-list-table">
            <thead>
              <tr>
                <th scope="col">{MATERIALS_LIST_COPY.COLUMN_NAME}</th>
                <th scope="col">{MATERIALS_LIST_COPY.COLUMN_TYPE}</th>
                <th scope="col">{MATERIALS_LIST_COPY.COLUMN_DATE}</th>
                <th scope="col">{MATERIALS_LIST_COPY.COLUMN_STATUS}</th>
                <th scope="col">{MATERIALS_LIST_COPY.COLUMN_ACTIONS}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.documentId}>
                  <td>{item.fileName}</td>
                  <td>{formatDocumentType(item.extension)}</td>
                  <td>{formatDocumentDate(item.createdAt)}</td>
                  <td>{formatDocumentStatus(item.status)}</td>
                  <td>
                    {onImport ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => {
                          onImport(item);
                        }}
                      >
                        {MATERIALS_LIST_COPY.IMPORT_BUTTON}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => {
                        setDeleteError(null);
                        setPendingDelete(item);
                      }}
                    >
                      {MATERIALS_LIST_COPY.DELETE_BUTTON}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {!isLoading && nextCursor ? (
        <div className="actions">
          <button
            type="button"
            className="button button-secondary"
            onClick={() => void handleLoadMore()}
            disabled={isLoadingMore}
          >
            {isLoadingMore ? MATERIALS_LIST_COPY.LOAD_MORE_BUSY : MATERIALS_LIST_COPY.LOAD_MORE}
          </button>
        </div>
      ) : null}

      {pendingDelete ? (
        <ConfirmDeleteDialog
          fileName={pendingDelete.fileName}
          isDeleting={isDeleting}
          error={deleteError}
          onCancel={() => {
            setDeleteError(null);
            setPendingDelete(null);
          }}
          onConfirm={() => void handleConfirmDelete()}
        />
      ) : null}
    </section>
  );
}
