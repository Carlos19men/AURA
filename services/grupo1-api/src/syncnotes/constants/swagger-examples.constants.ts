/** Swagger tag and extension constants for SyncNotes. */
export const SYNCNOTES_SWAGGER_TAG = 'SyncNotes';

/** OpenAPI extension keys used by SyncNotes endpoints. */
export const SyncnotesSwaggerExtension = {
  AGENT: 'x-agent',
  CONFIRMATION_POLICY: 'x-confirmation-policy',
  CONFIRMATION_EXPLICIT: 'explicit',
} as const;

/** Agent aliases registered under the x-agent OpenAPI extension. */
export const SyncnotesAgentAlias = {
  CONSULT_NOTES: 'syncnotes_consultar_apuntes',
  CONSULT_CONTENT: 'syncnotes_consultar_contenido',
  RETIRE_MATERIAL: 'syncnotes_retirar_material',
} as const;

/** OpenAPI example values used in DTOs and controller responses. */
export const SyncnotesSwaggerExample = {
  MATERIAL_ID: '00000000-0000-4000-8000-000000000001',
  OWNER_ID: '00000000-0000-4000-8000-000000000101',
  OWNER_EXTERNAL_ID: 'student-example-01',
  OWNER_DISPLAY_NAME: 'Estudiante Ejemplo',
  SOURCE_ID: '00000000-0000-4000-8000-000000000201',
  OPERATION_ID: '00000000-0000-4000-8000-000000000010',
  VERSION_ID: '00000000-0000-4000-8000-000000000302',
  BLOCK_ID: '00000000-0000-4000-8000-000000000401',
  DOCUMENT_ID: 'document-001',
  DOCUMENT_ID_XLSX: 'document-002',
  SUBJECT_ID: 'subject-calculo-1',
  PERIOD_ID: 'period-2026-1',
  TITLE_PDF: 'Apuntes de Cálculo I',
  TITLE_XLSX: 'Tabla de ejercicios',
  SEARCH_TERM: 'Cálculo',
  FILE_NAME_PDF: 'apuntes-calculo-1.pdf',
  FILE_NAME_XLSX: 'ejercicios-calculo-1.xlsx',
  FILE_SIZE_PDF: 245760,
  FILE_SIZE_XLSX: 65536,
  PAGE_COUNT_PDF: 12,
  SHEET_COUNT_XLSX: 2,
  QUESTION_SUPPORTED: '¿Qué relaciona el teorema fundamental del cálculo?',
  QUESTION_DTO: '¿Qué explica el teorema fundamental del cálculo?',
  QUESTION_INSUFFICIENT: '¿Cuáles son las fases de la mitosis celular?',
  EXCERPT_SAMPLE:
    'El teorema fundamental del cálculo relaciona derivación e integración.',
  ANSWER_SAMPLE:
    'Según "Apuntes de Cálculo I" (page:1#block:1): ' +
    'El teorema fundamental del cálculo relaciona derivación e integración.',
  ANSWER_INSUFFICIENT:
    'Evidencia insuficiente en los materiales autorizados para responder ' +
    'la pregunta.',
  PARTIAL_LIMITATION:
    'Cobertura parcial: 1 material autorizado en el alcance no está ' +
    'disponible para consulta ("Guía Complementaria" ' +
    '[fuente en procesamiento]); la respuesta puede estar incompleta.',
  INSUFFICIENT_LIMITATION_1:
    'Los fragmentos autorizados consultados no contienen evidencia ' +
    'suficiente para responder la pregunta sin inventar información.',
  INSUFFICIENT_LIMITATION_2:
    'Información faltante en el material autorizado para los términos ' +
    'consultados: fases, mitosis, celular.',
  CREATED_AT: '2026-12-12T10:00:00.000Z',
  STARTED_AT: '2026-12-12T10:00:01.000Z',
  COMPLETED_AT: '2026-12-12T10:00:02.000Z',
  UPDATED_AT: '2026-12-12T10:05:00.000Z',
  EXPIRES_AT: '2026-12-19T10:00:00.000Z',
  VERSION_CREATED_AT: '2026-12-12T10:01:00.000Z',
  VERSION_V2_CREATED_AT: '2026-12-12T10:02:00.000Z',
  RETIRED_AT: '2026-12-14T14:30:00.000Z',
  EVENT_OCCURRED_AT: '2026-12-14T16:30:00.000Z',
  CHECKSUM_V1: 'sha256-example-checksum',
  CHECKSUM_V2: 'sha256-example-v2',
  LOCATOR_PDF: 'page:1#block:1',
  LOCATOR_READABLE: 'page 1, block 1',
  CURSOR_TOKEN: 'opaque-cursor-token-example',
  CONFIRMATION_ID: 'confirm-retire-001',
  IDEMPOTENCY_KEY_RETIRE: 'idem-retire-001',
  REQUEST_ID: 'req-00000000-0000-4000-8000-000000000001',
  EVENT_ID: 'evt-sn-8f1c9a2e4b6d0f3a7c5e1b9d2a4c6e8f',
  CORRELATION_ID: 'corr-00000000-0000-4000-8000-000000000099',
  EVENT_OPERATION_ID: '00000000-0000-4000-8000-000000000201',
  PROBLEM_TYPE_CONFLICT: 'urn:aura:syncnotes:problem:conflict',
  PROBLEM_DETAIL_IDEMPOTENCY:
    'Idempotency-Key was already used for a different import request payload',
  MATERIAL_URL:
    '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001',
  CONTENT_URL:
    '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content',
  CONTENT_URL_V1:
    '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001' +
    '/content?versionNumber=1',
  CONTENT_URL_V2:
    '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001' +
    '/content?versionNumber=2',
  OPERATION_URL:
    '/api/v1/syncnotes/operations/00000000-0000-4000-8000-000000000010',
  IMPORT_PATH: '/api/v1/syncnotes/materials/import',
  LANGUAGE_ES: 'es',
  KIND_PARAGRAPH: 'paragraph',
  FORMAT_PDF: 'pdf',
  EXT_PDF: '.pdf',
  EXT_XLSX: '.xlsx',
  PURPOSE_STUDY: 'study',
  PURPOSE_COURSE_MATERIAL: 'course_material',
  DERIVED_PRODUCTS_NOTE:
    'Derived study products (guides/transcriptions) are not enabled in this ' +
    'phase; any future derived product referencing this material must remain ' +
    'blocked while status is REVOKED.',
  PURGE_POLICY_SUMMARY:
    'Logical retirement applied immediately (status REVOKED). Physical purge ' +
    'of internal records and external originals is not performed by this ' +
    'endpoint and remains pending platform custody and retention policy.',
} as const;
