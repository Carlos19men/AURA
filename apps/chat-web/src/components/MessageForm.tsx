import { useId, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { CONVERSATION_COPY } from '../constants/copy';

/** Props for the MessageForm component. */
export interface MessageFormProps {
  onSubmit: (content: string) => void;
}

/** Local-only message composer form that ignores empty submissions. */
export function MessageForm({ onSubmit }: MessageFormProps) {
  const inputId = useId();
  const [draft, setDraft] = useState('');

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    setDraft(event.target.value);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) {
      return;
    }

    onSubmit(trimmed);
    setDraft('');
  };

  const isEmptyDraft = draft.trim().length === 0;

  return (
    <form className="message-form" onSubmit={handleSubmit}>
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
        />
        <button type="submit" className="button button-primary" disabled={isEmptyDraft}>
          {CONVERSATION_COPY.SEND_BUTTON}
        </button>
      </div>
    </form>
  );
}
