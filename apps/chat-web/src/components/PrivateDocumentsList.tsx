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
import { FileTile } from './FileTile';
import { Icon } from './Icon';
import { SkeletonRows } from './Skeleton';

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

/** "PDF, 12 dic 2026", plus the status only when the file is not available. */
function formatDocumentDetails(item: DocumentListItem): string {
  const details = [formatDocumentType(item.extension), formatDocumentDate(item.createdAt)];
  if (item.status !== DocumentStatus.AVAILABLE) {
    details.push(item.status);
  }
  return details.join(', ');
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
    <section className="section" aria-labelledby={headingId}>
      <h2 id={headingId} className="section-title">
        {MATERIALS_LIST_COPY.TITLE}
      </h2>
      {isLoading ? (
        <SkeletonRows
          label={MATERIALS_LIST_COPY.LOADING}
          count={4}
          leading={<span className="file-tile bone" />}
        />
      ) : null}

      {loadError ? <ErrorState message={loadError} onRetry={loadInitial} /> : null}

      {!isLoading && !loadError && items.length === 0 ? (
        <p className="helper-text">{MATERIALS_LIST_COPY.EMPTY}</p>
      ) : null}

      {!isLoading && items.length > 0 ? (
        <ul className="item-list" aria-labelledby={headingId}>
          {items.map((item) => (
            <li key={item.documentId} className="item item-row">
              <FileTile fileName={item.fileName} />
              <div className="item-text">
                <span className="item-title">{item.fileName}</span>
                <span className="helper-text">{formatDocumentDetails(item)}</span>
              </div>
              <div className="actions">
                {onImport ? (
                  <button
                    type="button"
                    className="button button-text"
                    onClick={() => onImport(item)}
                  >
                    {MATERIALS_LIST_COPY.IMPORT_BUTTON}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="icon-button"
                  aria-label={MATERIALS_LIST_COPY.DELETE_BUTTON}
                  title={MATERIALS_LIST_COPY.DELETE_BUTTON}
                  onClick={() => {
                    setDeleteError(null);
                    setPendingDelete(item);
                  }}
                >
                  <Icon name="trash" />
                </button>
              </div>
            </li>
          ))}
        </ul>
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
          itemName={pendingDelete.fileName}
          copy={MATERIALS_LIST_COPY}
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
