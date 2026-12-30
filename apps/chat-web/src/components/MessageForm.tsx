import { useEffect, useId, useRef } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Link } from 'react-router';
import { MESSAGE_CONTENT_MAX_LENGTH } from '../constants/config';
import { CONVERSATION_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';

/** Props for the {@link MessageForm} component. */
export interface MessageFormProps {
  draft: string;
  onDraftChange: (nextDraft: string) => void;
  onSubmit: (content: string) => Promise<boolean>;
  isSending: boolean;
  isBlocked?: boolean;
}

/** Message composer that blocks duplicate or unsafe submissions and preserves drafts on error. */
export function MessageForm({
  draft,
  onDraftChange,
  onSubmit,
  isSending,
  isBlocked = false,
}: MessageFormProps) {
  const inputId = useId();
  const submittingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (isSending || isBlocked) {
      return;
    }
    onDraftChange(event.target.value);
  };

  const submit = async (): Promise<void> => {
    const trimmed = draft.trim();
    if (!trimmed || isSending || isBlocked || submittingRef.current) {
      return;
    }

    submittingRef.current = true;
    try {
      const sent = await onSubmit(trimmed);
      if (sent && isMountedRef.current) {
        onDraftChange('');
      }
    } finally {
      submittingRef.current = false;
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void submit();
  };

  const isEmptyDraft = draft.trim().length === 0;
  const isReadOnly = isSending || isBlocked;
  const isDisabled = isEmptyDraft || isSending || isBlocked;
  const sendLabel = isSending ? CONVERSATION_COPY.SEND_BUTTON_BUSY : CONVERSATION_COPY.SEND_BUTTON;

  return (
    <form className="message-form composer-card" onSubmit={handleSubmit} aria-busy={isSending}>
      <label className="visually-hidden" htmlFor={inputId}>
        {CONVERSATION_COPY.FORM_LABEL}
      </label>
      <input
        id={inputId}
        className="message-input composer-input"
        type="text"
        value={draft}
        onChange={handleInputChange}
        placeholder={CONVERSATION_COPY.INPUT_PLACEHOLDER}
        maxLength={MESSAGE_CONTENT_MAX_LENGTH}
        readOnly={isReadOnly}
      />
      <div className="composer-bar">
        <div
          className="composer-chips"
          role="group"
          aria-label={CONVERSATION_COPY.COMPOSER_CHIPS_LABEL}
        >
          <Link to={ROUTES.MATERIALS} className="composer-chip">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 16V4m0 0L7 9m5-5 5 5M5 20h14" />
            </svg>
            <span>{CONVERSATION_COPY.COMPOSER_CHIP_ATTACH}</span>
          </Link>
          <Link to={ROUTES.RESOURCES} className="composer-chip">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zm0 13a3 3 0 0 1 3-3h11" />
            </svg>
            <span>{CONVERSATION_COPY.COMPOSER_CHIP_RESOURCES}</span>
          </Link>
          <Link to={ROUTES.NOTES} className="composer-chip">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4" />
            </svg>
            <span>{CONVERSATION_COPY.COMPOSER_CHIP_NOTES}</span>
          </Link>
        </div>
        <button
          type="submit"
          className="composer-send-button"
          disabled={isDisabled}
          aria-label={sendLabel}
          title={sendLabel}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 19V5m-6 6 6-6 6 6" />
          </svg>
        </button>
      </div>
    </form>
  );
}
