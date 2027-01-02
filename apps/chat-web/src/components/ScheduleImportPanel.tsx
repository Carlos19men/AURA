import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChatApiError,
  ChatApiErrorKind,
  confirmScheduleImport,
  getLatestScheduleImport,
  getNotesImportOptions,
  getScheduleImportDraft,
  getScheduleOperationStatus,
  startScheduleImport,
  uploadDocument,
} from '../api/chat-api-client';
import {
  ClassModality,
  DocumentPurpose,
  type AcademicOptionItem,
  type ConfirmedAcademicLoadResponse,
  type ScheduleDraft,
  type ScheduleDraftClass,
  type ScheduleImportSummary,
} from '../api/chat-api.types';
import {
  canConfirmScheduleClasses,
  DAY_OF_WEEK_OPTIONS,
  getIssuesForClass,
  hasFieldWarning,
  resolveScheduleErrorMessage,
  SCHEDULE_ERROR_MESSAGES,
  toConfirmedScheduleClass,
  validateScheduleDraftClass,
} from '../utils/schedule-draft';

const POLL_INTERVAL_MS = 2_000;
const MAX_POLL_ATTEMPTS = 20;

export interface ScheduleImportPanelProps {
  initialDocumentId?: string;
  initialDocumentName?: string;
  onSessionExpired?: () => void;
}

/**
 * Interactive student workflow to upload a schedule PDF, monitor extraction,
 * fix doubtful/missing fields without auto-confirming, explicitly confirm,
 * and recover the active import after page reloads.
 */
export function ScheduleImportPanel({
  initialDocumentId,
  initialDocumentName,
  onSessionExpired,
}: ScheduleImportPanelProps) {
  const [periods, setPeriods] = useState<AcademicOptionItem[]>([]);
  const [selectedPeriodId, setSelectedPeriodId] = useState('');
  const [pendingDocId, setPendingDocId] = useState(initialDocumentId ?? '');
  const [pendingDocName, setPendingDocName] = useState(initialDocumentName ?? '');
  const [activeImport, setActiveImport] = useState<ScheduleImportSummary | null>(null);
  const [draft, setDraft] = useState<ScheduleDraft | null>(null);
  const [editableClasses, setEditableClasses] = useState<ScheduleDraftClass[]>([]);
  const [confirmedLoad, setConfirmedLoad] =
    useState<ConfirmedAcademicLoadResponse['data'] | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const pollTimerRef = useRef<number | null>(null);
  const selectedPeriodIdRef = useRef(selectedPeriodId);
  selectedPeriodIdRef.current = selectedPeriodId;

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const handleApiError = useCallback(
    (error: unknown) => {
      if (
        error instanceof ChatApiError &&
        (error.kind === ChatApiErrorKind.UNAUTHORIZED || error.status === 401)
      ) {
        setErrorBanner(SCHEDULE_ERROR_MESSAGES.SESSION_EXPIRED);
        onSessionExpired?.();
        return;
      }
      setErrorBanner(resolveScheduleErrorMessage(error));
    },
    [onSessionExpired],
  );

  const loadDraft = useCallback(
    async (importId: string) => {
      try {
        const response = await getScheduleImportDraft(importId);
        setDraft(response.data);
        setEditableClasses(response.data.classes);
        setStatusMessage(null);
      } catch (error) {
        handleApiError(error);
      }
    },
    [handleApiError],
  );

  const pollOperation = useCallback(
    async (operationId: string, attempt = 0) => {
      stopPolling();
      try {
        const response = await getScheduleOperationStatus(operationId);
        const { status, confirmed, resultRefs, errorMessage } = response.data;
        setActiveImport((prev) =>
          prev ? { ...prev, status: confirmed ? 'confirmed' : status } : prev,
        );

        if (confirmed) {
          const ref = resultRefs[0];
          setConfirmedLoad({
            loadId: ref?.id ?? operationId,
            periodId: selectedPeriodIdRef.current || '',
            version: ref?.version ?? 1,
            confirmedAt: response.meta.generatedAt,
          });
          setStatusMessage(null);
          return;
        }

        if (status === 'needs_input' || status === 'succeeded') {
          await loadDraft(operationId);
          return;
        }

        if (status === 'failed') {
          setErrorBanner(errorMessage || 'La extracción del horario falló.');
          setStatusMessage(null);
          return;
        }

        setStatusMessage('Procesando tu horario académico...');
        if (attempt < MAX_POLL_ATTEMPTS) {
          pollTimerRef.current = window.setTimeout(() => {
            void pollOperation(operationId, attempt + 1);
          }, POLL_INTERVAL_MS);
        }
      } catch (error) {
        handleApiError(error);
      }
    },
    [handleApiError, loadDraft, stopPolling],
  );

  useEffect(() => {
    let mounted = true;
    const bootstrap = async () => {
      setIsLoading(true);
      try {
        const [catalog, latest] = await Promise.all([
          getNotesImportOptions().catch(() => ({ periods: [], subjects: [] })),
          getLatestScheduleImport(),
        ]);
        if (!mounted) {
          return;
        }
        setPeriods(catalog.periods);
        if (catalog.periods.length > 0) {
          setSelectedPeriodId(catalog.periods[0].id);
        }
        if (latest) {
          setActiveImport(latest);
          if (latest.status === 'confirmed') {
            await pollOperation(latest.operationId, MAX_POLL_ATTEMPTS);
          } else if (latest.status === 'needs_input' || latest.status === 'succeeded') {
            await loadDraft(latest.operationId);
          } else if (latest.status === 'queued' || latest.status === 'processing') {
            await pollOperation(latest.operationId, 0);
          } else if (latest.status === 'failed') {
            setErrorBanner(latest.errorMessage || 'La extracción anterior falló.');
          }
        }
      } catch (error) {
        if (mounted) {
          handleApiError(error);
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    };
    void bootstrap();
    return () => {
      mounted = false;
      stopPolling();
    };
  }, [handleApiError, loadDraft, pollOperation, stopPolling]);

  useEffect(() => {
    if (initialDocumentId) {
      setPendingDocId(initialDocumentId);
      setPendingDocName(initialDocumentName ?? 'horario.pdf');
    }
  }, [initialDocumentId, initialDocumentName]);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setErrorBanner(null);
    setStatusMessage('Subiendo PDF del horario...');
    setIsSubmitting(true);
    try {
      const uploaded = await uploadDocument(file, DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT);
      setPendingDocId(uploaded.documentId);
      setPendingDocName(uploaded.fileName);
      if (selectedPeriodId) {
        const started = await startScheduleImport({
          documentId: uploaded.documentId,
          periodId: selectedPeriodId,
        });
        setActiveImport(started);
        setConfirmedLoad(null);
        setDraft(null);
        setEditableClasses([]);
        await pollOperation(started.operationId, 0);
      } else {
        setStatusMessage('PDF subido. Selecciona un período académico para procesar.');
      }
    } catch (error) {
      handleApiError(error);
      setStatusMessage(null);
    } finally {
      setIsSubmitting(false);
      event.target.value = '';
    }
  };

  const handleStartPendingImport = async () => {
    if (!pendingDocId || !selectedPeriodId) {
      return;
    }
    setErrorBanner(null);
    setIsSubmitting(true);
    try {
      const started = await startScheduleImport({
        documentId: pendingDocId,
        periodId: selectedPeriodId,
      });
      setActiveImport(started);
      setConfirmedLoad(null);
      setDraft(null);
      setEditableClasses([]);
      await pollOperation(started.operationId, 0);
    } catch (error) {
      handleApiError(error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const updateClassField = <K extends keyof ScheduleDraftClass>(
    index: number,
    field: K,
    value: ScheduleDraftClass[K],
  ) => {
    // Editing a field updates local state only; it never auto-confirms.
    setEditableClasses((previous) =>
      previous.map((row, idx) => (idx === index ? { ...row, [field]: value } : row)),
    );
  };

  const canConfirm = draft !== null && canConfirmScheduleClasses(editableClasses);

  const handleConfirm = async () => {
    if (!draft || !canConfirm) {
      return;
    }
    setErrorBanner(null);
    setIsConfirming(true);
    try {
      const response = await confirmScheduleImport(draft.importId, {
        expectedVersion: draft.version,
        classes: editableClasses.map(toConfirmedScheduleClass),
      });
      setConfirmedLoad(response.data);
      setActiveImport((prev) => (prev ? { ...prev, status: 'confirmed' } : prev));
    } catch (error) {
      handleApiError(error);
    } finally {
      setIsConfirming(false);
    }
  };

  if (isLoading) {
    return <p className="muted">Cargando estado de tu horario...</p>;
  }

  return (
    <section aria-label="Importación de horario académico" className="schedule-import-panel">
      {errorBanner ? (
        <div role="alert" className="banner banner-error">
          {errorBanner}
        </div>
      ) : null}

      {statusMessage ? (
        <div role="status" className="banner banner-info">
          {statusMessage}
        </div>
      ) : null}

      <div className="card">
        <h2>Subir PDF de horario</h2>
        <div className="field-row">
          <label htmlFor="schedule-period-select">Período académico</label>
          <select
            id="schedule-period-select"
            value={selectedPeriodId}
            onChange={(event) => setSelectedPeriodId(event.target.value)}
            disabled={isSubmitting || periods.length === 0}
          >
            {periods.map((period) => (
              <option key={period.id} value={period.id}>
                {period.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field-row">
          <label htmlFor="schedule-pdf-input">Archivo PDF</label>
          <input
            id="schedule-pdf-input"
            type="file"
            accept="application/pdf,.pdf"
            onChange={(event) => {
              void handleFileChange(event);
            }}
            disabled={isSubmitting}
          />
        </div>

        {pendingDocId && !activeImport ? (
          <div className="field-row">
            <span>Archivo listo: {pendingDocName || 'horario.pdf'}</span>
            <button
              type="button"
              onClick={() => {
                void handleStartPendingImport();
              }}
              disabled={isSubmitting || !selectedPeriodId}
            >
              Procesar horario
            </button>
          </div>
        ) : null}
      </div>

      {activeImport ? (
        <p className="muted">
          Importación activa: <strong>{activeImport.documentName}</strong> · Estado:{' '}
          <strong>{activeImport.status}</strong>
        </p>
      ) : null}

      {confirmedLoad ? (
        <div role="status" className="card banner-success">
          <h2>Horario confirmado</h2>
          <p>
            Tu horario quedó confirmado con la versión <strong>v{confirmedLoad.version}</strong>.
          </p>
        </div>
      ) : null}

      {draft && !confirmedLoad ? (
        <div className="card">
          <h2>Revisión de clases extraídas ({editableClasses.length})</h2>
          {draft.issues.length > 0 ? (
            <ul className="schedule-issues-list" aria-label="Campos dudosos">
              {draft.issues.map((issue, idx) => (
                <li key={`${issue.path}-${idx}`}>
                  <strong>{issue.path}:</strong> {issue.message}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="schedule-classes-list">
            {editableClasses.map((row, index) => {
              const validation = validateScheduleDraftClass(row);
              const rowIssues = getIssuesForClass(draft.issues, index);
              return (
                <fieldset key={`class-${index}`} className="schedule-class-card">
                  <legend>
                    Clase {index + 1}
                    {!validation.isValid ? ' — Faltan campos obligatorios' : ''}
                  </legend>

                  {rowIssues.length > 0 ? (
                    <p className="warning-text">
                      {rowIssues.map((issue) => issue.message).join(' · ')}
                    </p>
                  ) : null}

                  <div className="field-grid">
                    <label>
                      Código de materia *
                      <input
                        type="text"
                        aria-invalid={hasFieldWarning(draft.issues, index, 'subjectId', validation)}
                        value={row.subjectId ?? ''}
                        onChange={(e) =>
                          updateClassField(index, 'subjectId', e.target.value || null)
                        }
                      />
                    </label>

                    <label>
                      Nombre de la materia *
                      <input
                        type="text"
                        aria-invalid={hasFieldWarning(draft.issues, index, 'title', validation)}
                        value={row.title}
                        onChange={(e) => updateClassField(index, 'title', e.target.value)}
                      />
                    </label>

                    <label>
                      Día *
                      <select
                        aria-invalid={hasFieldWarning(draft.issues, index, 'dayOfWeek', validation)}
                        value={row.dayOfWeek ?? ''}
                        onChange={(e) =>
                          updateClassField(
                            index,
                            'dayOfWeek',
                            e.target.value ? Number(e.target.value) : null,
                          )
                        }
                      >
                        <option value="">Selecciona un día</option>
                        {DAY_OF_WEEK_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label>
                      Hora inicio (HH:mm) *
                      <input
                        type="text"
                        aria-invalid={hasFieldWarning(
                          draft.issues,
                          index,
                          'startLocalTime',
                          validation,
                        )}
                        value={row.startLocalTime ?? ''}
                        onChange={(e) =>
                          updateClassField(index, 'startLocalTime', e.target.value || null)
                        }
                      />
                    </label>

                    <label>
                      Hora fin (HH:mm) *
                      <input
                        type="text"
                        aria-invalid={hasFieldWarning(
                          draft.issues,
                          index,
                          'endLocalTime',
                          validation,
                        )}
                        value={row.endLocalTime ?? ''}
                        onChange={(e) =>
                          updateClassField(index, 'endLocalTime', e.target.value || null)
                        }
                      />
                    </label>

                    <label>
                      Modalidad
                      <select
                        value={row.modality}
                        onChange={(e) =>
                          updateClassField(index, 'modality', e.target.value as ClassModality)
                        }
                      >
                        <option value={ClassModality.IN_PERSON}>Presencial</option>
                        <option value={ClassModality.ONLINE}>En línea</option>
                        <option value={ClassModality.HYBRID}>Híbrida</option>
                        <option value={ClassModality.UNKNOWN}>Por definir</option>
                      </select>
                    </label>

                    <label>
                      Aula
                      <input
                        type="text"
                        value={row.room ?? ''}
                        onChange={(e) => updateClassField(index, 'room', e.target.value || null)}
                      />
                    </label>

                    <label>
                      Profesor
                      <input
                        type="text"
                        value={row.teacher ?? ''}
                        onChange={(e) =>
                          updateClassField(index, 'teacher', e.target.value || null)
                        }
                      />
                    </label>
                  </div>
                </fieldset>
              );
            })}
          </div>

          <div className="actions-row">
            {!canConfirm ? (
              <p className="warning-text">
                Completa los campos obligatorios marcados antes de confirmar el horario.
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => {
                void handleConfirm();
              }}
              disabled={!canConfirm || isConfirming}
            >
              {isConfirming ? 'Confirmando...' : 'Confirmar horario'}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
