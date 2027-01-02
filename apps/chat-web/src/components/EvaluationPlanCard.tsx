import { useCallback, useEffect, useId, useState } from 'react';
import {
  ChatApiError,
  ChatApiErrorKind,
  deleteEvaluationPlan,
  extractEvaluationPlan,
  listEvaluationPlans,
  saveEvaluationPlan,
  uploadDocument,
} from '../api/chat-api-client';
import { DocumentPurpose, EvaluationPlanIssueCode } from '../api/chat-api.types';
import type {
  EvaluationPlan,
  EvaluationPlanItemInput,
  ExtractedEvaluationItem,
} from '../api/chat-api.types';
import { EVALUATION_PLAN_COPY } from '../constants/copy';
import { formatCaracasDateTime } from '../utils/agenda-week';
import { getErrorMessage } from '../utils/rate-limit';
import { FilePicker } from './FilePicker';
import { Icon } from './Icon';
import { LoadingState } from './LoadingState';
import { SkeletonRows } from './Skeleton';

const ACCEPTED_PDF_TYPES = '.pdf,application/pdf';
const MAX_EVALUATIONS = 60;
const MIN_WEIGHT = 0;
const MAX_WEIGHT = 100;

const ISSUE_MESSAGES: Record<string, string> = {
  [EvaluationPlanIssueCode.MISSING_DATE]: EVALUATION_PLAN_COPY.ISSUE_MISSING_DATE,
  [EvaluationPlanIssueCode.DATE_OUT_OF_RANGE]: EVALUATION_PLAN_COPY.ISSUE_DATE_OUT_OF_RANGE,
  [EvaluationPlanIssueCode.WEIGHT_TOTAL_NOT_100]: EVALUATION_PLAN_COPY.ISSUE_WEIGHT_TOTAL_NOT_100,
  [EvaluationPlanIssueCode.NO_EVALUATIONS_FOUND]: EVALUATION_PLAN_COPY.ISSUE_NO_EVALUATIONS_FOUND,
};

interface DraftEvaluationRow {
  key: string;
  title: string;
  date: string;
  time: string;
  weight: string;
  issues: string[];
}

interface DraftPlanState {
  documentId: string;
  courseName: string;
  rows: DraftEvaluationRow[];
  issues: string[];
}

/** Props for {@link EvaluationPlanCard}. */
export interface EvaluationPlanCardProps {
  onSessionExpired: () => void;
  onChanged: () => void;
}

function getIssueMessage(code: string): string {
  return ISSUE_MESSAGES[code] ?? code;
}

function toDraftRow(item: ExtractedEvaluationItem, index: number): DraftEvaluationRow {
  return {
    key: `row-${Date.now()}-${index}`,
    title: item.title,
    date: item.date ?? '',
    time: item.time ?? '',
    weight: item.weight === null ? '' : String(item.weight),
    issues: item.issues,
  };
}

function createEmptyRow(index: number): DraftEvaluationRow {
  return {
    key: `new-row-${Date.now()}-${index}`,
    title: '',
    date: '',
    time: '',
    weight: '',
    issues: [],
  };
}

function toItemInput(row: DraftEvaluationRow): EvaluationPlanItemInput {
  const trimmedWeight = row.weight.trim();
  const parsedWeight = trimmedWeight === '' ? null : Number(trimmedWeight);
  return {
    title: row.title.trim(),
    date: row.date.trim(),
    time: row.time.trim() === '' ? null : row.time.trim(),
    weight:
      parsedWeight !== null &&
      Number.isFinite(parsedWeight) &&
      parsedWeight >= MIN_WEIGHT &&
      parsedWeight <= MAX_WEIGHT
        ? parsedWeight
        : null,
  };
}

function canConfirmDraft(draft: DraftPlanState): boolean {
  if (draft.courseName.trim().length === 0 || draft.rows.length === 0) {
    return false;
  }
  return draft.rows.every((row) => row.title.trim().length > 0 && row.date.trim().length > 0);
}

function isUnauthorized(error: unknown): boolean {
  return error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED;
}

/** Card allowing students to upload a course plan PDF, review extracted evaluations, and manage confirmed plans. */
export function EvaluationPlanCard({ onSessionExpired, onChanged }: EvaluationPlanCardProps) {
  const courseInputId = useId();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [plans, setPlans] = useState<EvaluationPlan[]>([]);
  const [draft, setDraft] = useState<DraftPlanState | null>(null);
  const [isLoadingPlans, setIsLoadingPlans] = useState(true);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingPlanId, setDeletingPlanId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadPlans = useCallback(async (): Promise<void> => {
    try {
      const response = await listEvaluationPlans();
      setPlans(response.data.items);
    } catch (error: unknown) {
      if (isUnauthorized(error)) {
        onSessionExpired();
        return;
      }
      setErrorMessage(EVALUATION_PLAN_COPY.ERROR_LOAD_PLANS);
    } finally {
      setIsLoadingPlans(false);
    }
  }, [onSessionExpired]);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  const handleFileSelect = (file: File | null): void => {
    setSelectedFile(file);
    setErrorMessage(null);
  };

  const handleExtract = useCallback(async (): Promise<void> => {
    if (!selectedFile) {
      setErrorMessage(EVALUATION_PLAN_COPY.ERROR_INVALID_FILE);
      return;
    }
    setErrorMessage(null);
    setIsExtracting(true);
    try {
      const stored = await uploadDocument(selectedFile, DocumentPurpose.STUDY);
      const extracted = await extractEvaluationPlan(stored.documentId);
      setDraft({
        documentId: extracted.data.documentId,
        courseName: extracted.data.courseName,
        rows: extracted.data.evaluations.map(toDraftRow),
        issues: extracted.data.issues,
      });
    } catch (error: unknown) {
      if (isUnauthorized(error)) {
        onSessionExpired();
        return;
      }
      setErrorMessage(getErrorMessage(error, EVALUATION_PLAN_COPY.ERROR_EXTRACT));
    } finally {
      setIsExtracting(false);
    }
  }, [selectedFile, onSessionExpired]);

  const updateRow = (key: string, patch: Partial<DraftEvaluationRow>): void => {
    setDraft((prev) => {
      if (!prev) {
        return prev;
      }
      return {
        ...prev,
        rows: prev.rows.map((row) => (row.key === key ? { ...row, ...patch } : row)),
      };
    });
  };

  const removeRow = (key: string): void => {
    setDraft((prev) => {
      if (!prev) {
        return prev;
      }
      return {
        ...prev,
        rows: prev.rows.filter((row) => row.key !== key),
      };
    });
  };

  const addRow = (): void => {
    setDraft((prev) => {
      if (!prev || prev.rows.length >= MAX_EVALUATIONS) {
        return prev;
      }
      return {
        ...prev,
        rows: [...prev.rows, createEmptyRow(prev.rows.length)],
      };
    });
  };

  const handleConfirm = useCallback(async (): Promise<void> => {
    if (!draft || !canConfirmDraft(draft)) {
      return;
    }
    setErrorMessage(null);
    setIsSaving(true);
    try {
      const response = await saveEvaluationPlan({
        documentId: draft.documentId,
        courseName: draft.courseName.trim(),
        evaluations: draft.rows.map(toItemInput),
      });
      setPlans((prev) => [
        response.data,
        ...prev.filter((item) => item.planId !== response.data.planId),
      ]);
      setDraft(null);
      setSelectedFile(null);
      onChanged();
    } catch (error: unknown) {
      if (isUnauthorized(error)) {
        onSessionExpired();
        return;
      }
      setErrorMessage(EVALUATION_PLAN_COPY.ERROR_SAVE);
    } finally {
      setIsSaving(false);
    }
  }, [draft, onChanged, onSessionExpired]);

  const handleConfirmDelete = useCallback(
    async (planId: string): Promise<void> => {
      setErrorMessage(null);
      setDeletingPlanId(planId);
      try {
        await deleteEvaluationPlan(planId);
        setPlans((prev) => prev.filter((item) => item.planId !== planId));
        setConfirmDeleteId(null);
        onChanged();
      } catch (error: unknown) {
        if (isUnauthorized(error)) {
          onSessionExpired();
          return;
        }
        setErrorMessage(EVALUATION_PLAN_COPY.ERROR_DELETE);
      } finally {
        setDeletingPlanId(null);
      }
    },
    [onChanged, onSessionExpired],
  );

  const isConfirmDisabled = !draft || isSaving || !canConfirmDraft(draft);

  return (
    <section className="section" aria-label={EVALUATION_PLAN_COPY.TITLE}>
      <div className="item-header">
        <div>
          <h2 className="section-title">{EVALUATION_PLAN_COPY.TITLE}</h2>
          <p className="helper-text">{EVALUATION_PLAN_COPY.DESCRIPTION}</p>
        </div>
      </div>

      <FilePicker
        label={EVALUATION_PLAN_COPY.FILE_LABEL}
        accept={ACCEPTED_PDF_TYPES}
        file={selectedFile}
        onSelect={handleFileSelect}
        disabled={isExtracting || isSaving}
        isBusy={isExtracting}
      />
      {selectedFile && !draft ? (
        <button
          type="button"
          className="button button-primary"
          onClick={handleExtract}
          disabled={isExtracting || isSaving}
        >
          {isExtracting ? EVALUATION_PLAN_COPY.EXTRACT_BUSY : EVALUATION_PLAN_COPY.EXTRACT_BUTTON}
        </button>
      ) : null}
      {isExtracting ? <LoadingState message={EVALUATION_PLAN_COPY.EXTRACTING} /> : null}

      {draft ? (
        <div className="form">
          <div className="input-row">
            <label className="field-label" htmlFor={courseInputId}>
              {EVALUATION_PLAN_COPY.COURSE_NAME_LABEL}
            </label>
            <input
              id={courseInputId}
              type="text"
              className="input"
              placeholder={EVALUATION_PLAN_COPY.COURSE_NAME_PLACEHOLDER}
              value={draft.courseName}
              onChange={(event) =>
                setDraft((prev) => (prev ? { ...prev, courseName: event.target.value } : prev))
              }
              disabled={isSaving}
            />
          </div>

          {draft.issues.length > 0 ? (
            <ul className="notice" role="status" aria-live="polite">
              {draft.issues.map((issue) => (
                <li key={issue}>{getIssueMessage(issue)}</li>
              ))}
            </ul>
          ) : null}

          <div className="table-wrapper">
            <table className="table">
              <thead>
                <tr>
                  <th>{EVALUATION_PLAN_COPY.COLUMN_TITLE}</th>
                  <th>{EVALUATION_PLAN_COPY.COLUMN_DATE}</th>
                  <th>{EVALUATION_PLAN_COPY.COLUMN_TIME}</th>
                  <th>{EVALUATION_PLAN_COPY.COLUMN_WEIGHT}</th>
                  <th>{EVALUATION_PLAN_COPY.COLUMN_ACTIONS}</th>
                </tr>
              </thead>
              <tbody>
                {draft.rows.map((row) => (
                  <tr key={row.key}>
                    <td>
                      <input
                        className="input"
                        type="text"
                        aria-label={EVALUATION_PLAN_COPY.COLUMN_TITLE}
                        value={row.title}
                        onChange={(event) => updateRow(row.key, { title: event.target.value })}
                        disabled={isSaving}
                      />
                      {row.issues.map((issue) => (
                        <div key={issue} className="error-text" role="status">
                          {getIssueMessage(issue)}
                        </div>
                      ))}
                    </td>
                    <td>
                      <input
                        className="input"
                        type="date"
                        aria-label={EVALUATION_PLAN_COPY.COLUMN_DATE}
                        value={row.date}
                        onChange={(event) => updateRow(row.key, { date: event.target.value })}
                        disabled={isSaving}
                      />
                    </td>
                    <td>
                      <input
                        className="input"
                        type="time"
                        aria-label={EVALUATION_PLAN_COPY.COLUMN_TIME}
                        value={row.time}
                        onChange={(event) => updateRow(row.key, { time: event.target.value })}
                        disabled={isSaving}
                      />
                    </td>
                    <td>
                      <input
                        className="input"
                        type="number"
                        aria-label={EVALUATION_PLAN_COPY.COLUMN_WEIGHT}
                        min={MIN_WEIGHT}
                        max={MAX_WEIGHT}
                        value={row.weight}
                        onChange={(event) => updateRow(row.key, { weight: event.target.value })}
                        disabled={isSaving}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={EVALUATION_PLAN_COPY.REMOVE_ROW_BUTTON}
                        title={EVALUATION_PLAN_COPY.REMOVE_ROW_BUTTON}
                        onClick={() => removeRow(row.key)}
                        disabled={isSaving}
                      >
                        <Icon name="trash" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={addRow}
              disabled={isSaving || draft.rows.length >= MAX_EVALUATIONS}
            >
              {EVALUATION_PLAN_COPY.ADD_ROW_BUTTON}
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={handleConfirm}
              disabled={isConfirmDisabled}
            >
              {isSaving ? EVALUATION_PLAN_COPY.CONFIRM_BUSY : EVALUATION_PLAN_COPY.CONFIRM_BUTTON}
            </button>
            <button
              type="button"
              className="button button-quiet"
              onClick={() => setDraft(null)}
              disabled={isSaving}
            >
              {EVALUATION_PLAN_COPY.DISCARD_BUTTON}
            </button>
          </div>
          {isConfirmDisabled && !isSaving ? (
            <p className="helper-text">{EVALUATION_PLAN_COPY.CONFIRM_DISABLED_HINT}</p>
          ) : null}
        </div>
      ) : null}

      <div className="form">
        <h3 className="section-title">{EVALUATION_PLAN_COPY.CONFIRMED_HEADING}</h3>
        {isLoadingPlans ? (
          <SkeletonRows label={EVALUATION_PLAN_COPY.CONFIRMED_LOADING} count={2} />
        ) : null}
        {!isLoadingPlans && plans.length === 0 ? (
          <p className="helper-text">{EVALUATION_PLAN_COPY.CONFIRMED_EMPTY}</p>
        ) : null}
        {plans.length > 0 ? (
          <ul className="item-list">
            {plans.map((plan) => (
              <li key={plan.planId} className="item">
                <div className="item-row">
                  <div className="item-text">
                    <strong className="item-title">{plan.courseName}</strong>
                    <span className="agenda-details">
                      <span>
                        {`${plan.evaluations.length} ${EVALUATION_PLAN_COPY.EVALUATIONS_COUNT_SUFFIX}`}
                      </span>
                      <span>{formatCaracasDateTime(plan.confirmedAt)}</span>
                    </span>
                  </div>
                  {confirmDeleteId !== plan.planId ? (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={EVALUATION_PLAN_COPY.DELETE_BUTTON}
                      title={EVALUATION_PLAN_COPY.DELETE_BUTTON}
                      onClick={() => setConfirmDeleteId(plan.planId)}
                      disabled={deletingPlanId === plan.planId}
                    >
                      <Icon name="trash" />
                    </button>
                  ) : null}
                </div>
                {confirmDeleteId === plan.planId ? (
                  <div
                    className="confirm-box"
                    role="alertdialog"
                    aria-label={EVALUATION_PLAN_COPY.DELETE_CONFIRM_TITLE}
                  >
                    <p className="section-title">{EVALUATION_PLAN_COPY.DELETE_CONFIRM_TITLE}</p>
                    <p className="helper-text">{EVALUATION_PLAN_COPY.DELETE_CONFIRM_MESSAGE}</p>
                    <div className="actions">
                      <button
                        type="button"
                        className="button button-danger"
                        onClick={() => handleConfirmDelete(plan.planId)}
                        disabled={deletingPlanId === plan.planId}
                      >
                        {deletingPlanId === plan.planId
                          ? EVALUATION_PLAN_COPY.DELETE_BUSY
                          : EVALUATION_PLAN_COPY.DELETE_CONFIRM_BUTTON}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => setConfirmDeleteId(null)}
                        disabled={deletingPlanId === plan.planId}
                      >
                        {EVALUATION_PLAN_COPY.DELETE_CANCEL_BUTTON}
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {errorMessage ? (
        <p className="error-text" role="alert">
          {errorMessage}
        </p>
      ) : null}
    </section>
  );
}
