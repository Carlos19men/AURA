import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import {
  AcademicReferenceErrorDetail,
  AcademicReferenceWarning,
  MAX_WEIGHT_PERCENT,
  MIN_WEIGHT_PERCENT,
  ReferenceMissingField,
} from '../academic-reference.constants.js';
import {
  validateValidityRange,
  isResourceExpired,
  type PolicyValidationResult,
} from './resource-catalog.policy.js';
import {
  AcademicEvaluationState,
  AuthContextMode,
  ResourceValidationScope,
} from './syncacademia.enums.js';

/** Source provenance payload shared across administrative reference records. */
export interface ReferenceSourceInput {
  sourceId: string;
  title: string;
  documentId: string | null;
  version: number;
  reviewedAt: string;
  validFrom: string;
  validUntil: string | null;
  validationScope: ResourceValidationScope;
}

/** Evaluation payload matching the `Evaluation` OpenAPI schema. */
export interface EvaluationRecordInput {
  evaluationId: string;
  subjectId: string;
  courseOfferingId: string;
  periodId: string;
  title: string;
  dueAt: string;
  kind: string;
  weightPercent: number | null;
  state: AcademicEvaluationState;
  version: number;
  source: ReferenceSourceInput;
}

/** Academic date payload matching the `AcademicDate` OpenAPI schema. */
export interface AcademicDateRecordInput {
  academicDateId: string;
  title: string;
  startAt: string;
  endAt: string;
  campus: string;
  nonTeaching: boolean;
  source: ReferenceSourceInput;
}

const VALID_EVALUATION_STATES = new Set<string>([
  AcademicEvaluationState.SCHEDULED,
  AcademicEvaluationState.CANCELLED,
]);

function isNonEmptyString(value: string): boolean {
  return value.trim().length > 0;
}

function isValidIsoTimestamp(value: string): boolean {
  return !Number.isNaN(Date.parse(value));
}

/** Validates source metadata fields and validity date range. */
export function validateReferenceSource(
  source: ReferenceSourceInput,
): PolicyValidationResult {
  if (!isNonEmptyString(source.sourceId) || !isNonEmptyString(source.title)) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.EMPTY_REQUIRED_FIELD,
    };
  }

  if (!Number.isInteger(source.version) || source.version < 1) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.INVALID_SOURCE_VERSION,
    };
  }

  if (!isValidIsoTimestamp(source.reviewedAt)) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.INVALID_REVIEWED_AT,
    };
  }

  const validity = validateValidityRange(source.validFrom, source.validUntil);
  if (!validity.valid) {
    return validity;
  }

  const hasDocumentId =
    typeof source.documentId === 'string' && source.documentId.trim().length > 0;
  if (
    source.validationScope === ResourceValidationScope.INSTITUTIONAL_DOCUMENT &&
    !hasDocumentId
  ) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.INSTITUTIONAL_DOCUMENT_REQUIRED,
    };
  }

  return { valid: true };
}

/** Validates domain invariants for an administrative evaluation reference write. */
export function validateEvaluationRecord(
  referenceId: string,
  expectedVersion: number,
  record: EvaluationRecordInput,
): PolicyValidationResult {
  if (record.evaluationId !== referenceId) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.EVALUATION_ID_MISMATCH,
    };
  }

  const requiredStrings = [
    record.subjectId,
    record.courseOfferingId,
    record.periodId,
    record.title,
    record.kind,
  ];
  if (!requiredStrings.every(isNonEmptyString)) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.EMPTY_REQUIRED_FIELD,
    };
  }

  if (!isValidIsoTimestamp(record.dueAt)) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.INVALID_DUE_AT,
    };
  }

  if (
    record.weightPercent !== null &&
    (typeof record.weightPercent !== 'number' ||
      !Number.isFinite(record.weightPercent) ||
      record.weightPercent < MIN_WEIGHT_PERCENT ||
      record.weightPercent > MAX_WEIGHT_PERCENT)
  ) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.INVALID_WEIGHT_PERCENT,
    };
  }

  if (!VALID_EVALUATION_STATES.has(record.state)) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.INVALID_EVALUATION_STATE,
    };
  }

  if (record.version !== expectedVersion + 1) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.EVALUATION_VERSION_MISMATCH,
    };
  }

  return validateReferenceSource(record.source);
}

/** Validates domain invariants for an administrative academic date reference write. */
export function validateAcademicDateRecord(
  referenceId: string,
  record: AcademicDateRecordInput,
): PolicyValidationResult {
  if (record.academicDateId !== referenceId) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.ACADEMIC_DATE_ID_MISMATCH,
    };
  }

  if (!isNonEmptyString(record.title) || !isNonEmptyString(record.campus)) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.EMPTY_REQUIRED_FIELD,
    };
  }

  const startMs = Date.parse(record.startAt);
  const endMs = Date.parse(record.endAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs > endMs) {
    return {
      valid: false,
      detail: AcademicReferenceErrorDetail.INVALID_DATE_RANGE,
    };
  }

  return validateReferenceSource(record.source);
}

/** Determines whether a source has verified institutional backing. */
export function isInstitutionallyCertifiedSource(
  source: ReferenceSourceInput,
): boolean {
  const hasDocumentId =
    typeof source.documentId === 'string' && source.documentId.trim().length > 0;
  return (
    source.validationScope === ResourceValidationScope.INSTITUTIONAL_DOCUMENT &&
    hasDocumentId
  );
}

/** Collects missing nullable/optional provenance fields for `meta.missingFields`. */
export function collectReferenceMissingFields(
  source: ReferenceSourceInput,
  options: { weightPercent?: number | null } = {},
): { completeness: ResponseCompleteness; missingFields: string[] } {
  const missingFields: string[] = [];

  if (options.weightPercent === null) {
    missingFields.push(ReferenceMissingField.WEIGHT_PERCENT);
  }

  const hasDocumentId =
    typeof source.documentId === 'string' && source.documentId.trim().length > 0;
  if (!hasDocumentId) {
    missingFields.push(ReferenceMissingField.SOURCE_DOCUMENT_ID);
  }

  if (source.validUntil === null) {
    missingFields.push(ReferenceMissingField.SOURCE_VALID_UNTIL);
  }

  return {
    completeness:
      missingFields.length > 0
        ? ResponseCompleteness.PARTIAL
        : ResponseCompleteness.COMPLETE,
    missingFields,
  };
}

/** Builds warnings for uncertified manual loads, expired references, or local doubles. */
export function buildAcademicReferenceWarnings(
  source: ReferenceSourceInput,
  confirmationMode: AuthContextMode,
  now: Date,
): string[] {
  const warnings: string[] = [];
  if (!isInstitutionallyCertifiedSource(source)) {
    warnings.push(AcademicReferenceWarning.UNVERIFIED_MANUAL_SOURCE);
  }
  if (isResourceExpired(source.validUntil, now)) {
    warnings.push(AcademicReferenceWarning.EXPIRED_REFERENCE_REGISTERED);
  }
  if (confirmationMode === AuthContextMode.LOCAL_DOUBLE) {
    warnings.push(AcademicReferenceWarning.LOCAL_CONFIRMATION_DOUBLE);
  }
  return warnings;
}
