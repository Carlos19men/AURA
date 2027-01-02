import { useCallback, useId, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ChatApiError,
  listMaterialShares,
  revokeMaterialShare,
  shareMaterial,
} from '../api/chat-api-client';
import type { MaterialShareItem } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';
import { Bone } from './Skeleton';

/** Props for {@link MaterialShareControl}. */
export interface MaterialShareControlProps {
  materialId: string;
}

/** Toggleable sharing panel for a student's own SyncNotes material. */
export function MaterialShareControl({ materialId }: MaterialShareControlProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [items, setItems] = useState<MaterialShareItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();

  const loadShares = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await listMaterialShares(materialId);
      setItems(response.data.items);
    } catch {
      setError(CONVERSATION_COPY.SHARE_ERROR_GENERIC);
    } finally {
      setIsLoading(false);
    }
  }, [materialId]);

  const handleToggle = (): void => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    if (nextOpen) {
      void loadShares();
    }
  };

  const handleShare = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await shareMaterial(materialId, trimmed);
      setEmail('');
      await loadShares();
    } catch (err) {
      if (err instanceof ChatApiError && err.status === 404) {
        setError(CONVERSATION_COPY.SHARE_ERROR_USER_NOT_FOUND);
      } else {
        setError(CONVERSATION_COPY.SHARE_ERROR_GENERIC);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRevoke = async (granteeId: string): Promise<void> => {
    setError(null);
    try {
      await revokeMaterialShare(materialId, granteeId);
      setItems((prev) => prev.filter((item) => item.granteeId !== granteeId));
    } catch {
      setError(CONVERSATION_COPY.SHARE_ERROR_GENERIC);
    }
  };

  return (
    <div className="share">
      <button
        type="button"
        className="button button-text"
        onClick={handleToggle}
        aria-expanded={isOpen}
      >
        {CONVERSATION_COPY.SHARE_BUTTON}
      </button>

      {isOpen ? (
        <div className="share-panel">
          <form className="input-row" onSubmit={(event) => void handleShare(event)}>
            <label className="field-label" htmlFor={inputId}>
              {CONVERSATION_COPY.SHARE_EMAIL_LABEL}
            </label>
            <input
              id={inputId}
              className="input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={CONVERSATION_COPY.SHARE_EMAIL_PLACEHOLDER}
              required
              disabled={isSubmitting}
            />
            <button
              type="submit"
              className="button button-primary"
              disabled={isSubmitting || email.trim().length === 0}
            >
              {CONVERSATION_COPY.SHARE_SUBMIT_BUTTON}
            </button>
          </form>

          {error ? (
            <p className="error-text" role="alert">
              {error}
            </p>
          ) : null}

          <h4 className="field-label">{CONVERSATION_COPY.SHARE_LIST_HEADING}</h4>
          {isLoading ? (
            <p className="helper-text">
              <Bone width={24} />
            </p>
          ) : items.length === 0 ? (
            <p className="helper-text">{CONVERSATION_COPY.SHARE_LIST_EMPTY}</p>
          ) : (
            <ul className="share-list">
              {items.map((item) => (
                <li key={item.granteeId}>
                  <span>{item.granteeName ?? item.granteeId}</span>
                  <button
                    type="button"
                    className="button button-text"
                    onClick={() => void handleRevoke(item.granteeId)}
                  >
                    {CONVERSATION_COPY.SHARE_REVOKE_BUTTON}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
