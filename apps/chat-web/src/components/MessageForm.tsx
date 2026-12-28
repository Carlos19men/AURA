import { useId, useRef } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { MESSAGE_CONTENT_MAX_LENGTH } from '../constants/config';
import { CONVERSATION_COPY } from '../constants/copy';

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
      if (sent) {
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

  return (
    <form className="message-form" onSubmit={handleSubmit} aria-busy={isSending}>
      <label className="message-form-label" htmlFor={inputId}>
        {CONVERSATION_COPY.FORM_LABEL}
      </label>
      <div className="message-form-row">
        <input
          id={inputId}
          className="message-input"
          type="text"
          value={draft}
          onChange={handleInputChange}
          placeholder={CONVERSATION_COPY.INPUT_PLACEHOLDER}
          maxLength={MESSAGE_CONTENT_MAX_LENGTH}
          readOnly={isReadOnly}
        />
        <button type="submit" className="button button-primary" disabled={isDisabled}>
          {isSending ? CONVERSATION_COPY.SEND_BUTTON_BUSY : CONVERSATION_COPY.SEND_BUTTON}
        </button>
      </div>
    </form>
  );
}
