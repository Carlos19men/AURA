import { useCallback, useEffect, useId, useState } from 'react';
import { getMaterialOriginalUrl, listSyncnotesMaterials } from '../api/chat-api-client';
import type { SyncnotesMaterialItem } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';
import { LoadingState } from './LoadingState';

/**
 * Lists SyncNotes materials shared with the authenticated student (`ownedByMe === false`),
 * showing contributor attribution and a direct link to the original uploaded file.
 */
export function SharedMaterialsSection() {
  const headingId = useId();
  const [items, setItems] = useState<SyncnotesMaterialItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSharedMaterials = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await listSyncnotesMaterials();
      const shared = response.data.items.filter((item) => item.ownedByMe === false);
      setItems(shared);
    } catch {
      setError(CONVERSATION_COPY.SHARED_LIST_ERROR);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSharedMaterials();
  }, [loadSharedMaterials]);

  return (
    <section className="notes-import-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="notes-import-heading">
        {CONVERSATION_COPY.SHARED_SECTION_TITLE}
      </h2>

      {isLoading ? <LoadingState message={CONVERSATION_COPY.SHARED_LIST_LOADING} /> : null}
      {!isLoading && error ? (
        <div className="error-box">
          <p className="helper-text">{error}</p>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => void loadSharedMaterials()}
          >
            {CONVERSATION_COPY.SHARED_LIST_RETRY}
          </button>
        </div>
      ) : null}
      {!isLoading && !error && items.length === 0 ? (
        <p className="helper-text">{CONVERSATION_COPY.SHARED_LIST_EMPTY}</p>
      ) : null}
      {!isLoading && !error && items.length > 0 ? (
        <ul className="import-list" aria-labelledby={headingId}>
          {items.map((item) => (
            <li key={item.materialId} className="import-item">
              <div className="import-item-header">
                <span className="import-document-name">{item.title}</span>
              </div>
              {item.contributorName ? (
                <p className="helper-text">
                  {CONVERSATION_COPY.SHARE_CONTRIBUTED_BY} {item.contributorName}
                </p>
              ) : null}
              <div className="import-item-actions">
                <a
                  className="button button-secondary"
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
      ) : null}
    </section>
  );
}
