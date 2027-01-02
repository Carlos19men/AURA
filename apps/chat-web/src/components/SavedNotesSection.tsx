import { useCallback, useEffect, useId, useState } from 'react';
import {
  getMaterialOriginalUrl,
  listSyncnotesMaterials,
  retireMaterial,
} from '../api/chat-api-client';
import type { SyncnotesMaterialItem } from '../api/chat-api.types';
import { CONVERSATION_COPY, RETIRE_NOTE_COPY } from '../constants/copy';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';
import { ErrorState } from './ErrorState';
import { FileTile } from './FileTile';
import { Icon } from './Icon';
import { MaterialShareControl } from './MaterialShareControl';
import { SkeletonRows } from './Skeleton';

/** Props for {@link SavedNotesSection}. */
export interface SavedNotesSectionProps {
  /** Changes when a note is added, to load the list again. */
  refreshKey?: number;
  onRetired?: (materialId: string) => void;
}

/** The student's own notes, which can be shared or withdrawn, and those shared with them. */
export function SavedNotesSection({ refreshKey = 0, onRetired }: SavedNotesSectionProps) {
  const ownHeadingId = useId();
  const sharedHeadingId = useId();
  const [items, setItems] = useState<SyncnotesMaterialItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingRetire, setPendingRetire] = useState<SyncnotesMaterialItem | null>(null);
  const [isRetiring, setIsRetiring] = useState(false);
  const [retireError, setRetireError] = useState<string | null>(null);

  const loadNotes = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await listSyncnotesMaterials();
      setItems(response.items);
    } catch {
      setError(CONVERSATION_COPY.SHARED_LIST_ERROR);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes, refreshKey]);

  const closeDialog = useCallback((): void => {
    setPendingRetire(null);
    setRetireError(null);
  }, []);

  const confirmRetire = async (): Promise<void> => {
    if (!pendingRetire?.version) {
      return;
    }
    const { materialId, version } = pendingRetire;
    setIsRetiring(true);
    setRetireError(null);
    try {
      await retireMaterial(materialId, version);
      setItems((previous) => previous.filter((item) => item.materialId !== materialId));
      closeDialog();
      onRetired?.(materialId);
    } catch {
      setRetireError(RETIRE_NOTE_COPY.ERROR);
    } finally {
      setIsRetiring(false);
    }
  };

  const ownItems = items.filter((item) => item.ownedByMe !== false);
  const sharedItems = items.filter((item) => item.ownedByMe === false);

  if (isLoading) {
    return (
      <SkeletonRows
        label={CONVERSATION_COPY.SHARED_LIST_LOADING}
        leading={<span className="file-tile bone" />}
      />
    );
  }
  if (error) {
    return (
      <ErrorState
        message={error}
        onRetry={() => void loadNotes()}
        retryLabel={CONVERSATION_COPY.SHARED_LIST_RETRY}
      />
    );
  }

  return (
    <>
      <section className="section" aria-labelledby={ownHeadingId}>
        <h2 id={ownHeadingId} className="section-title">
          {CONVERSATION_COPY.OWN_SECTION_TITLE}
        </h2>
        {ownItems.length === 0 ? (
          <p className="helper-text">{CONVERSATION_COPY.OWN_LIST_EMPTY}</p>
        ) : (
          <ul className="item-list" aria-labelledby={ownHeadingId}>
            {ownItems.map((item) => (
              <li key={item.materialId} className="item item-row item-wrap">
                <FileTile fileName={item.title} />
                <span className="item-text item-title">{item.title}</span>
                <div className="actions">
                  <MaterialShareControl materialId={item.materialId} />
                  {item.version ? (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`${RETIRE_NOTE_COPY.BUTTON}: ${item.title}`}
                      title={RETIRE_NOTE_COPY.BUTTON}
                      onClick={() => setPendingRetire(item)}
                    >
                      <Icon name="trash" />
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-labelledby={sharedHeadingId}>
        <h2 id={sharedHeadingId} className="section-title">
          {CONVERSATION_COPY.SHARED_SECTION_TITLE}
        </h2>
        {sharedItems.length === 0 ? (
          <p className="helper-text">{CONVERSATION_COPY.SHARED_LIST_EMPTY}</p>
        ) : (
          <ul className="item-list" aria-labelledby={sharedHeadingId}>
            {sharedItems.map((item) => (
              <li key={item.materialId} className="item item-row">
                <FileTile fileName={item.title} />
                <div className="item-text">
                  <span className="item-title">{item.title}</span>
                  {item.contributorName ? (
                    <p className="helper-text">
                      {CONVERSATION_COPY.SHARE_CONTRIBUTED_BY} {item.contributorName}
                    </p>
                  ) : null}
                </div>
                <div className="actions">
                  <a
                    className="button button-text"
                    href={getMaterialOriginalUrl(item.materialId)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {CONVERSATION_COPY.SHARE_OPEN_ORIGINAL}
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {pendingRetire ? (
        <ConfirmDeleteDialog
          itemName={pendingRetire.title}
          copy={RETIRE_NOTE_COPY}
          isDeleting={isRetiring}
          error={retireError}
          onCancel={closeDialog}
          onConfirm={() => void confirmRetire()}
        />
      ) : null}
    </>
  );
}
