import { useId, useRef } from 'react';
import type { ChangeEvent, FormEvent, MouseEvent } from 'react';
import { Link } from 'react-router';
import { MESSAGE_CONTENT_MAX_LENGTH } from '../constants/config';
import { CONVERSATION_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { Icon } from './Icon';

/** Props for the {@link MessageForm} component. */
export interface MessageFormProps {
  draft: string;
  onDraftChange: (nextDraft: string) => void;
  onSubmit: (content: string) => Promise<boolean>;
  onStop: () => void;
  isSending: boolean;
  isBlocked?: boolean;
}

/** Message composer. The next message can be written while the previous one is being answered. */
export function MessageForm({
  draft,
  onDraftChange,
  onSubmit,
  onStop,
  isSending,
  isBlocked = false,
}: MessageFormProps) {
  const inputId = useId();
  const submittingRef = useRef(false);

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (isBlocked) {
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
      await onSubmit(trimmed);
    } finally {
      submittingRef.current = false;
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void submit();
  };

  const handleStop = (event: MouseEvent<HTMLButtonElement>): void => {
    // The second click of a double click on "send" lands here and must not stop the answer.
    if (event.detail < 2) {
      onStop();
    }
  };

  const isEmptyDraft = draft.trim().length === 0;
  const actionLabel = isSending ? CONVERSATION_COPY.STOP_BUTTON : CONVERSATION_COPY.SEND_BUTTON;

  return (
    <form className="composer" onSubmit={handleSubmit} aria-busy={isSending}>
      <Link
        to={ROUTES.MATERIALS}
        className="icon-button"
        aria-label={CONVERSATION_COPY.COMPOSER_ATTACH}
        title={CONVERSATION_COPY.COMPOSER_ATTACH}
      >
        <Icon name="attach" />
      </Link>
      <label className="visually-hidden" htmlFor={inputId}>
        {CONVERSATION_COPY.FORM_LABEL}
      </label>
      <input
        id={inputId}
        className="composer-input"
        type="text"
        value={draft}
        onChange={handleInputChange}
        placeholder={CONVERSATION_COPY.INPUT_PLACEHOLDER}
        maxLength={MESSAGE_CONTENT_MAX_LENGTH}
        readOnly={isBlocked}
        // Sending the first message moves the composer; the cursor moves with it.
        autoFocus={isSending}
      />
      <button
        type={isSending ? 'button' : 'submit'}
        className="composer-send"
        disabled={!isSending && (isEmptyDraft || isBlocked)}
        aria-label={actionLabel}
        title={actionLabel}
        onClick={isSending ? handleStop : undefined}
      >
        <Icon name={isSending ? 'stop' : 'send'} />
      </button>
    </form>
  );
}
