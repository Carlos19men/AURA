import { useId, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import type { LaboratoryAvailabilityUploadResponse } from '../api/chat-api.types';

interface RowError {
  row: number;
  field: string;
  message: string;
}

const UPLOAD_URL = '/api/g1/syncacademia/laboratory-availability';

/** Admin-only card to upload occupied laboratory slots from an XLSX spreadsheet. */
export function LaboratoryAvailabilityUploadCard() {
  const headingId = useId();
  const fileInputId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [summary, setSummary] = useState<LaboratoryAvailabilityUploadResponse['data'] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<RowError[]>([]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    setFile(event.target.files?.[0] ?? null);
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
            'No se pudo procesar el archivo.',
        );
        setRowErrors(Array.isArray(errPayload?.details?.errors) ? errPayload.details.errors : []);
        return;
      }

      if (payload && 'data' in payload) {
        setSummary(payload.data);
      }
    } catch {
      setErrorMessage('Error de red al subir el archivo.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <section className="resource-card" aria-labelledby={headingId}>
      <h2 id={headingId} className="academic-resources-heading">
        Disponibilidad de laboratorios
      </h2>
      <p className="helper-text">
        Sube un archivo .xlsx con los bloques ocupados (columnas: laboratorio, sede, dia, desde,
        hasta, motivo y fecha opcional).
      </p>

      <form onSubmit={(event) => void handleSubmit(event)} aria-busy={isUploading}>
        <div className="document-upload-field">
          <label className="message-form-label" htmlFor={fileInputId}>
            Archivo XLSX
          </label>
          <input
            id={fileInputId}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={handleFileChange}
            disabled={isUploading}
          />
        </div>
        <button
          type="submit"
          className="button button-primary"
          disabled={!file || isUploading}
        >
          {isUploading ? 'Subiendo...' : 'Subir disponibilidad'}
        </button>
      </form>

      {errorMessage ? (
        <div role="alert" className="resources-warnings">
          <p className="resources-warning-item">{errorMessage}</p>
          {rowErrors.length > 0 ? (
            <ul>
              {rowErrors.map((err, index) => (
                <li key={`${err.row}-${err.field}-${index}`}>
                  Fila {err.row} ({err.field}): {err.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {summary ? (
        <div aria-live="polite" className="resource-subsection">
          <p className="resource-subsection-title">Carga completada</p>
          <p className="resource-detail-text">
            Filas procesadas: {summary.processedRows}. Laboratorios actualizados:{' '}
            {summary.updatedLaboratories}. Franjas libres: {summary.freeWindowsCount}. Excepciones:{' '}
            {summary.exceptionsCount}.
          </p>
        </div>
      ) : null}
    </section>
  );
}
