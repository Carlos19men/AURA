import { useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { MESSAGE_CONTENT_MAX_LENGTH } from '../constants/config';
import { CONVERSATION_COPY } from '../constants/copy';

/** Props for the {@link MessageForm} component. */
export interface MessageFormProps {
  onSubmit: (content: string) => Promise<boolean>;
  isSending: boolean;
}

/** Message composer that blocks duplicate submissions and preserves drafts on error. */
export function MessageForm({ onSubmit, isSending }: MessageFormProps) {
  const inputId = useId();
  const [draft, setDraft] = useState('');
  const submittingRef = useRef(false);

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    setDraft(event.target.value);
  };

  const submit = async (): Promise<void> => {
    const trimmed = draft.trim();
    if (!trimmed || isSending || submittingRef.current) {
      return;
    }

    submittingRef.current = true;
    try {
      const sent = await onSubmit(trimmed);
      if (sent) {
        setDraft('');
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
  const isDisabled = isEmptyDraft || isSending;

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
          readOnly={isSending}
        />
        <button type="submit" className="button button-primary" disabled={isDisabled}>
          {isSending ? CONVERSATION_COPY.SEND_BUTTON_BUSY : CONVERSATION_COPY.SEND_BUTTON}
        </button>
      </div>
    </form>
  );
}
