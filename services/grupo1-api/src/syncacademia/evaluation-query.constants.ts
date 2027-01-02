/** Route segments exposed for SyncAcademia evaluation query endpoints. */
export const EvaluationQueryRoute = {
  EVALUATION_BY_ID: 'evaluaciones/:evaluationId',
} as const;

/** OpenAPI operationId published in the SyncAcademia contract. */
export const EvaluationQueryOperationId = {
  GET_EVALUATION: 'syncacademia_consultar_evaluacion',
} as const;

/** Canonical missing-field identifiers surfaced inside `meta.missingFields`. */
export const EvaluationMissingField = {
  DUE_AT: 'dueAt',
  WEIGHT_PERCENT: 'weightPercent',
  SOURCE_DOCUMENT_ID: 'source.documentId',
  SOURCE_VALID_UNTIL: 'source.validUntil',
} as const;

/** Business warnings surfaced on evaluation query responses. */
export const EvaluationWarning = {
  UNVERIFIED_MANUAL_SOURCE:
    'UNVERIFIED_MANUAL_SOURCE: La evaluación se registró sin respaldo documental institucional certificado.',
  EXPIRED_REFERENCE_REGISTERED:
    'La evaluación registrada ya se encuentra vencida y no se recomendará como actual.',
  EVALUATION_DATE_MISSING:
    'EVALUATION_DATE_MISSING: La evaluación no tiene fecha confirmada.',
} as const;

/** Static error detail messages without leaking existence or personal data. */
export const EvaluationQueryErrorDetail = {
  INVALID_EVALUATION_ID:
    'evaluationId must be a non-empty string up to 128 characters.',
  EVALUATION_NOT_FOUND: 'The requested evaluation does not exist.',
  DEPENDENCY_UNAVAILABLE:
    'Academic evaluation storage is temporarily unavailable. Retry later.',
} as const;

/** English OpenAPI summaries and descriptions for evaluation query routes. */
export const EvaluationQuerySwaggerText = {
  GET_SUMMARY: 'Retrieve an authorized academic evaluation with provenance.',
  GET_DESCRIPTION:
    'Returns the evaluation record, version, source traceability, and coverage metadata. ' +
    'Authorization rule: administrators (syncacademia:admin) can view all evaluations; ' +
    'students (syncacademia:read) can only view evaluations whose (periodId, subjectId) ' +
    'belongs to their active confirmed schedule (AcademicLoad status=ACTIVE). ' +
    'Unauthorized and nonexistent evaluation IDs return the exact same 404 response.',
  EVALUATION_ID_PARAM_DESCRIPTION:
    'Business identifier of the academic evaluation (1-128 characters).',
  GET_OK_DESCRIPTION:
    'Evaluation details with source traceability, version, completeness, and warnings.',
  UNAUTHORIZED_DESCRIPTION: 'Missing or invalid Bearer authentication context.',
  FORBIDDEN_DESCRIPTION: 'Authenticated actor lacks syncacademia:read scope.',
  NOT_FOUND_DESCRIPTION:
    'Evaluation does not exist or caller is not authorized to view it.',
  SERVICE_UNAVAILABLE_DESCRIPTION:
    'Evaluation storage is temporarily unavailable (retryable).',
} as const;
