import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import type { LaboratoryAvailabilityUploadResponse } from '../api/chat-api.types';
import { LAB_UPLOAD_COPY } from '../constants/copy';
import { FilePicker } from './FilePicker';

interface RowError {
  row: number;
  field: string;
  message: string;
}

const UPLOAD_URL = '/api/g1/syncacademia/laboratory-availability';

/** Admin-only card to upload occupied laboratory slots from an XLSX spreadsheet. */
export function LaboratoryAvailabilityUploadCard() {
  const headingId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [summary, setSummary] = useState<LaboratoryAvailabilityUploadResponse['data'] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<RowError[]>([]);

  const handleFileSelect = (nextFile: File | null): void => {
    setFile(nextFile);
    setSummary(null);
    setErrorMessage(null);
    setRowErrors([]);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!file || isUploading) {
      return;
    }

    setIsUploading(true);
    setSummary(null);
    setErrorMessage(null);
    setRowErrors([]);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await fetch(UPLOAD_URL, {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });
      const payload = (await response.json().catch(() => null)) as
        | LaboratoryAvailabilityUploadResponse
        | { message?: string; details?: { upstreamDetail?: string; errors?: RowError[] } }
        | null;

      if (!response.ok) {
        const errPayload = payload as {
          message?: string;
          details?: { upstreamDetail?: string; errors?: RowError[] };
        } | null;
        setErrorMessage(
          errPayload?.details?.upstreamDetail ??
            errPayload?.message ??
            LAB_UPLOAD_COPY.ERROR_GENERIC,
        );
        setRowErrors(Array.isArray(errPayload?.details?.errors) ? errPayload.details.errors : []);
        return;
      }

      if (payload && 'data' in payload) {
        setSummary(payload.data);
      }
    } catch {
      setErrorMessage(LAB_UPLOAD_COPY.ERROR_NETWORK);
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <section className="section" aria-labelledby={headingId}>
      <h2 id={headingId} className="section-title">
        {LAB_UPLOAD_COPY.TITLE}
      </h2>
      <p className="helper-text">{LAB_UPLOAD_COPY.DESCRIPTION}</p>

      <form className="form" onSubmit={(event) => void handleSubmit(event)} aria-busy={isUploading}>
        <FilePicker
          label={LAB_UPLOAD_COPY.FILE_LABEL}
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          file={file}
          onSelect={handleFileSelect}
          disabled={isUploading}
          isBusy={isUploading}
        />
        {file ? (
          <button type="submit" className="button button-primary" disabled={isUploading}>
            {isUploading ? LAB_UPLOAD_COPY.SUBMIT_BUSY : LAB_UPLOAD_COPY.SUBMIT_BUTTON}
          </button>
        ) : null}
      </form>

      {errorMessage ? (
        <div role="alert" className="error-box">
          <p>{errorMessage}</p>
          {rowErrors.length > 0 ? (
            <ul>
              {rowErrors.map((err, index) => (
                <li key={`${err.row}-${err.field}-${index}`}>
                  {LAB_UPLOAD_COPY.ROW_LABEL} {err.row} ({err.field}): {err.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {summary ? (
        <div aria-live="polite" className="notice">
          <strong>{LAB_UPLOAD_COPY.SUCCESS_TITLE}</strong>
          <dl className="meta-list">
            <dt>{LAB_UPLOAD_COPY.ROWS_LABEL}</dt>
            <dd>{summary.processedRows}</dd>
            <dt>{LAB_UPLOAD_COPY.LABS_LABEL}</dt>
            <dd>{summary.updatedLaboratories}</dd>
            <dt>{LAB_UPLOAD_COPY.WINDOWS_LABEL}</dt>
            <dd>{summary.freeWindowsCount}</dd>
            <dt>{LAB_UPLOAD_COPY.EXCEPTIONS_LABEL}</dt>
            <dd>{summary.exceptionsCount}</dd>
          </dl>
        </div>
      ) : null}
    </section>
  );
}
