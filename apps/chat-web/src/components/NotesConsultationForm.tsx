import { useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { CONSULT_QUESTION_MAX_LENGTH } from '../api/chat-api.types';
import type { ConsultNotesInput } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';

/** Props for the {@link NotesConsultationForm} component. */
export interface NotesConsultationFormProps {
  question: string;
  onQuestionChange: (nextQuestion: string) => void;
  onSubmit: (input: ConsultNotesInput) => Promise<boolean>;
  isConsulting: boolean;
  isBlocked?: boolean;
}

/** Accessible form dedicated to querying private SyncNotes materials with verifiable citations. */
export function NotesConsultationForm({
  question,
  onQuestionChange,
  onSubmit,
  isConsulting,
  isBlocked = false,
}: NotesConsultationFormProps) {
  const headingId = useId();
  const inputId = useId();
  const teacherId = useId();
  const termCutId = useId();
  const fromId = useId();
  const toId = useId();
  const submittingRef = useRef(false);
  const [teacherName, setTeacherName] = useState('');
  const [termCut, setTermCut] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (isConsulting || isBlocked) {
      return;
    }
    onQuestionChange(event.target.value);
  };

  const submit = async (): Promise<void> => {
    const trimmed = question.trim();
    if (!trimmed || isConsulting || isBlocked || submittingRef.current) {
      return;
    }

    submittingRef.current = true;
    try {
      const trimmedTeacher = teacherName.trim();
      const parsedTermCut = termCut ? Number(termCut) : undefined;
      const succeeded = await onSubmit({
        question: trimmed,
        ...(trimmedTeacher ? { teacherName: trimmedTeacher } : {}),
        ...(parsedTermCut !== undefined ? { termCut: parsedTermCut } : {}),
        ...(createdFrom ? { createdFrom } : {}),
        ...(createdTo ? { createdTo } : {}),
      });
      if (succeeded) {
        onQuestionChange('');
      }
    } finally {
      submittingRef.current = false;
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void submit();
  };

  const isEmptyQuestion = question.trim().length === 0;
  const isReadOnly = isConsulting || isBlocked;
  const isDisabled = isEmptyQuestion || isConsulting || isBlocked;

  return (
    <section className="notes-consult-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="notes-consult-heading">
        {CONVERSATION_COPY.CONSULT_SECTION_TITLE}
      </h2>
      <p className="helper-text notes-consult-description">
        {CONVERSATION_COPY.CONSULT_SECTION_DESCRIPTION}
      </p>
      <form className="message-form" onSubmit={handleSubmit} aria-busy={isConsulting}>
        <label className="message-form-label" htmlFor={inputId}>
          {CONVERSATION_COPY.CONSULT_FORM_LABEL}
        </label>
        <div className="message-form-row">
          <input
            id={inputId}
            className="message-input"
            type="text"
            value={question}
            onChange={handleInputChange}
            placeholder={CONVERSATION_COPY.CONSULT_INPUT_PLACEHOLDER}
            maxLength={CONSULT_QUESTION_MAX_LENGTH}
            readOnly={isReadOnly}
          />
          <button type="submit" className="button button-secondary" disabled={isDisabled}>
            {isConsulting ? CONVERSATION_COPY.CONSULT_BUTTON_BUSY : CONVERSATION_COPY.CONSULT_BUTTON}
          </button>
        </div>
        <div className="notes-import-grid">
          <div className="document-upload-field">
            <label className="message-form-label" htmlFor={teacherId}>
              {CONVERSATION_COPY.CONSULT_FILTER_TEACHER_LABEL}
            </label>
            <input
              id={teacherId}
              className="message-input"
              type="text"
              value={teacherName}
              onChange={(event) => setTeacherName(event.target.value)}
              readOnly={isReadOnly}
            />
          </div>
          <div className="document-upload-field">
            <label className="message-form-label" htmlFor={termCutId}>
              {CONVERSATION_COPY.CONSULT_FILTER_TERM_CUT_LABEL}
            </label>
            <select
              id={termCutId}
              className="document-upload-select"
              value={termCut}
              onChange={(event) => setTermCut(event.target.value)}
              disabled={isReadOnly}
            >
              <option value="">{CONVERSATION_COPY.CONSULT_FILTER_TERM_CUT_ALL}</option>
              <option value="1">1</option>
              <option value="2">2</option>
              <option value="3">3</option>
              <option value="4">4</option>
            </select>
          </div>
          <div className="document-upload-field">
            <label className="message-form-label" htmlFor={fromId}>
              {CONVERSATION_COPY.CONSULT_FILTER_FROM_LABEL}
            </label>
            <input
              id={fromId}
              className="message-input"
              type="date"
              value={createdFrom}
              onChange={(event) => setCreatedFrom(event.target.value)}
              readOnly={isReadOnly}
            />
          </div>
          <div className="document-upload-field">
            <label className="message-form-label" htmlFor={toId}>
              {CONVERSATION_COPY.CONSULT_FILTER_TO_LABEL}
            </label>
            <input
              id={toId}
              className="message-input"
              type="date"
              value={createdTo}
              onChange={(event) => setCreatedTo(event.target.value)}
              readOnly={isReadOnly}
            />
          </div>
        </div>
      </form>
    </section>
  );
}
