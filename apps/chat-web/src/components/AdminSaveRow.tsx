import { useState } from 'react';
import type { FormEvent } from 'react';
import { ADMIN_FORM_COPY } from '../constants/copy';
import type { SourceFields } from '../utils/academic-reference';
import { getSaveErrorMessage } from '../utils/academic-reference';
import { FormField } from './FormField';

/** Runs the save of an administrative form and keeps its state. */
export function useAdminSave(save: () => Promise<void>) {
  const [isSaving, setIsSaving] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (isSaving) {
      return;
    }
    setIsSaving(true);
    setIsSaved(false);
    setError(null);
    try {
      await save();
      setIsSaved(true);
    } catch (saveError) {
      setError(getSaveErrorMessage(saveError));
    } finally {
      setIsSaving(false);
    }
  };

  return { isSaving, isSaved, error, handleSubmit };
}

/** Source of the information, save button and outcome, shared by the administrative forms. */
export function AdminSaveRow({
  source,
  onSourceChange,
  isSaving,
  isSaved,
  error,
}: {
  source: SourceFields;
  onSourceChange: (source: SourceFields) => void;
  isSaving: boolean;
  isSaved: boolean;
  error: string | null;
}) {
  return (
    <>
      <div className="form-grid">
        <FormField
          label={ADMIN_FORM_COPY.SOURCE_TITLE}
          value={source.title}
          onChange={(event) => onSourceChange({ ...source, title: event.target.value })}
          required
        />
        <FormField
          label={ADMIN_FORM_COPY.VALID_FROM}
          type="date"
          value={source.validFrom}
          onChange={(event) => onSourceChange({ ...source, validFrom: event.target.value })}
          required
        />
        <FormField
          label={ADMIN_FORM_COPY.VALID_UNTIL}
          type="date"
          min={source.validFrom}
          value={source.validUntil}
          onChange={(event) => onSourceChange({ ...source, validUntil: event.target.value })}
        />
      </div>
      <button type="submit" className="button button-primary" disabled={isSaving}>
        {isSaving ? ADMIN_FORM_COPY.SAVING : ADMIN_FORM_COPY.SAVE}
      </button>
      {error ? (
        <p className="error-text" role="alert">
          {error}
        </p>
      ) : null}
      {isSaved ? (
        <p className="helper-text" role="status">
          {ADMIN_FORM_COPY.SAVED}
        </p>
      ) : null}
    </>
  );
}
