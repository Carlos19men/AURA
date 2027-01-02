import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import {
  EvaluationMissingField,
  EvaluationWarning,
} from '../evaluation-query.constants.js';
import {
  collectReferenceMissingFields,
  isInstitutionallyCertifiedSource,
  type ReferenceSourceInput,
} from './academic-reference.policy.js';
import type { AgendaEvaluation } from './agenda.types.js';
import type {
  EvaluationPayload,
  EvaluationResponseEnvelope,
  PersistedAcademicEvaluation,
} from './evaluation-query.types.js';
import { isResourceExpired } from './resource-catalog.policy.js';
import {
  ResourceValidationScope,
  SyncacademiaScope,
} from './syncacademia.enums.js';

/**
 * Authorization rule for SA-12 (agreed prior to implementation; no external
 * enrollment provider exists):
 * - Administrators (`syncacademia:admin`) can consult all evaluations.
 * - Students (`syncacademia:read` without `syncacademia:admin`) can only consult
 *   evaluations whose `(periodId, subjectId)` pair belongs to a class of their
 *   active confirmed schedule (`AcademicLoad` with `status = ACTIVE`).
 * - Unauthorized access must return the exact same 404 response as a missing ID.
 */
export function hasAdminEvaluationAccess(scopes: readonly string[]): boolean {
  return scopes.includes(SyncacademiaScope.ADMIN);
}

/** Checks whether a persisted timestamp represents a valid calendar instant. */
export function hasValidEvaluationDate(
  dueAt: Date | null | undefined,
): dueAt is Date {
  return dueAt instanceof Date && !Number.isNaN(dueAt.getTime());
}

/** Builds the canonical OpenAPI `Source` payload from a persisted evaluation. */
export function toEvaluationSourceInput(
  evaluation: PersistedAcademicEvaluation,
): ReferenceSourceInput {
  return {
    sourceId: evaluation.sourceExternalId,
    title: evaluation.sourceTitle,
    documentId: evaluation.sourceDocumentId,
    version: evaluation.sourceVersion,
    reviewedAt: evaluation.reviewedAt.toISOString(),
    validFrom: evaluation.validFrom.toISOString().slice(0, 10),
    validUntil: evaluation.validUntil
      ? evaluation.validUntil.toISOString().slice(0, 10)
      : null,
    validationScope: evaluation.validationScope as ResourceValidationScope,
  };
}

/** Maps a persisted evaluation with a confirmed date into an OpenAPI `Evaluation` item. */
export function mapPersistedEvaluationToPayload(
  evaluation: PersistedAcademicEvaluation,
): EvaluationPayload {
  const source = toEvaluationSourceInput(evaluation);
  return {
    evaluationId: evaluation.externalId,
    subjectId: evaluation.subjectId,
    courseOfferingId: evaluation.courseOfferingId,
    periodId: evaluation.periodId,
    title: evaluation.title,
    dueAt: hasValidEvaluationDate(evaluation.dueAt)
      ? evaluation.dueAt.toISOString()
      : null,
    kind: evaluation.kind,
    weightPercent: evaluation.weightPercent,
    state: evaluation.state,
    version: evaluation.version,
    source,
  };
}

/** Maps a persisted evaluation with a valid `dueAt` into an agenda `AgendaEvaluation`. */
export function mapPersistedEvaluationToAgendaItem(
  evaluation: PersistedAcademicEvaluation & { dueAt: Date },
): AgendaEvaluation {
  const payload = mapPersistedEvaluationToPayload(evaluation);
  return {
    ...payload,
    dueAt: evaluation.dueAt.toISOString(),
  };
}

/**
 * Builds the full `{ data, meta }` envelope for `GET /evaluaciones/{evaluationId}`.
 *
 * Defensively ensures that an evaluation without a valid `dueAt` is never
 * reported as confirmed/complete: it is marked `partial` with `dueAt` listed
 * in `missingFields` and `EVALUATION_DATE_MISSING` emitted in `warnings`.
 */
export function mapPersistedEvaluationToEnvelope(
  evaluation: PersistedAcademicEvaluation,
  requestId: string,
  now: Date = new Date(),
): EvaluationResponseEnvelope {
  const source = toEvaluationSourceInput(evaluation);
  const { missingFields: baseMissing } = collectReferenceMissingFields(
    source,
    { weightPercent: evaluation.weightPercent },
  );

  const missingFields = [...baseMissing];
  const warnings: string[] = [];

  if (!hasValidEvaluationDate(evaluation.dueAt)) {
    missingFields.unshift(EvaluationMissingField.DUE_AT);
    warnings.push(EvaluationWarning.EVALUATION_DATE_MISSING);
  }

  if (!isInstitutionallyCertifiedSource(source)) {
    warnings.push(EvaluationWarning.UNVERIFIED_MANUAL_SOURCE);
  }

  if (isResourceExpired(source.validUntil, now)) {
    warnings.push(EvaluationWarning.EXPIRED_REFERENCE_REGISTERED);
  }

  return {
    data: mapPersistedEvaluationToPayload(evaluation),
    meta: {
      requestId,
      generatedAt: now.toISOString(),
      completeness:
        missingFields.length > 0
          ? ResponseCompleteness.PARTIAL
          : ResponseCompleteness.COMPLETE,
      warnings,
      missingFields,
    },
  };
}
