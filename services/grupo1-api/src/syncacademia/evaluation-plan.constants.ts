/** Route segments exposed under /api/v1/syncacademia for evaluation plans. */
export const EvaluationPlanRoute = {
  ROOT: 'evaluation-plans',
  BY_ID: 'evaluation-plans/:planId',
} as const;

/** Route parameter names used by evaluation plan endpoints. */
export const EvaluationPlanParam = {
  PLAN_ID: 'planId',
} as const;

/** OpenAPI operationIds for evaluation plan endpoints. */
export const EvaluationPlanOperationId = {
  CONFIRM: 'syncacademia_confirmar_plan_evaluacion',
  LIST: 'syncacademia_listar_planes_evaluacion',
  DELETE: 'syncacademia_eliminar_plan_evaluacion',
} as const;

/** Validation bounds and formatting defaults for confirmed evaluation plans. */
export const EvaluationPlanLimits = {
  MIN_TEXT_LENGTH: 1,
  MAX_TEXT_LENGTH: 200,
  MIN_EVALUATIONS: 1,
  MAX_EVALUATIONS: 60,
  MIN_WEIGHT: 0,
  MAX_WEIGHT: 100,
  MAX_DOCUMENT_ID_LENGTH: 128,
} as const;

/** Caracas timezone defaults (fixed UTC-04:00, no DST). */
export const EvaluationPlanDefaults = {
  TIME_ZONE: 'America/Caracas',
  CARACAS_UTC_OFFSET: '-04:00',
  END_OF_DAY_TIME: '23:59:59',
  EVALUATION_KIND: 'plan',
  EVALUATION_STATE_SCHEDULED: 'scheduled',
  SOURCE_TITLE: 'Evaluation Plan PDF',
  SOURCE_VERSION: 1,
  COURSE_OFFERING_PREFIX: 'plan-',
  EVALUATION_ID_PREFIX: 'plan-eval-',
} as const;

/** Patterns for validating date and time strings in evaluation plans. */
export const EvaluationPlanPattern = {
  DATE_ISO: /^\d{4}-\d{2}-\d{2}$/,
  TIME_HH_MM: /^([01]\d|2[0-3]):[0-5]\d$/,
} as const;

/** Static error detail messages for evaluation plan operations. */
export const EvaluationPlanErrorDetail = {
  INVALID_PLAN_ID: 'planId must be a valid RFC 4122 UUID.',
  PLAN_NOT_FOUND: 'The requested evaluation plan does not exist.',
  INVALID_DOCUMENT_ID:
    'documentId must be a non-empty safe opaque identifier up to 128 chars.',
  INVALID_COURSE_NAME: 'courseName must be between 1 and 200 characters.',
  INVALID_EVALUATIONS_COUNT:
    'evaluations must contain between 1 and 60 entries.',
  INVALID_EVALUATION_TITLE:
    'Each evaluation title must be between 1 and 200 characters.',
  INVALID_EVALUATION_DATE:
    'Each evaluation date must be a valid calendar date in YYYY-MM-DD format.',
  INVALID_EVALUATION_TIME:
    'Each evaluation time must be null or in 24-hour HH:mm format.',
  INVALID_EVALUATION_WEIGHT:
    'Each evaluation weight must be null or a number between 0 and 100.',
} as const;

/** English OpenAPI summaries and descriptions for evaluation plan endpoints. */
export const EvaluationPlanSwaggerText = {
  CONFIRM_SUMMARY: 'Confirm and save a student evaluation plan.',
  CONFIRM_DESCRIPTION:
    'Stores the confirmed evaluation plan for the authenticated student, ' +
    'replacing any existing plan with the same owner and documentId.',
  CONFIRM_OK_DESCRIPTION: 'Confirmed evaluation plan saved.',
  LIST_SUMMARY: 'List confirmed evaluation plans of the authenticated student.',
  LIST_OK_DESCRIPTION: 'List of confirmed evaluation plans.',
  DELETE_SUMMARY: 'Delete a confirmed evaluation plan.',
  DELETE_OK_DESCRIPTION: 'Evaluation plan deleted.',
} as const;
