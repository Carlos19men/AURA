import { HttpStatus } from '@nestjs/common';

/** Dependency injection token for the agent runs persistence repository port. */
export const AGENT_RUNS_REPOSITORY = Symbol('AGENT_RUNS_REPOSITORY');

/** Lifecycle statuses persisted for an agent execution run. */
export const AgentRunStatus = {
  QUEUED: 'QUEUED',
  RUNNING: 'RUNNING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
} as const;

export type AgentRunStatus = (typeof AgentRunStatus)[keyof typeof AgentRunStatus];

/** Reply saved when the student stops the answer before any text was written. */
export const AGENT_STOPPED_MESSAGE = 'Detuviste esta respuesta.';

/** Stable machine-readable result states for persisted agent tool calls. */
export const AgentToolResultStatus = {
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
} as const;

export type AgentToolResultStatus =
  (typeof AgentToolResultStatus)[keyof typeof AgentToolResultStatus];

/** Stable, machine-readable error codes emitted by the agent execution layer. */
export const AgentErrorCode = {
  AGENT_MAX_STEPS_EXCEEDED: 'AGENT_MAX_STEPS_EXCEEDED',
  AGENT_EXECUTION_FAILED: 'AGENT_EXECUTION_FAILED',
} as const;

export type AgentErrorCode = (typeof AgentErrorCode)[keyof typeof AgentErrorCode];

/** Human-readable error messages for agent-level failures. */
export const AGENT_ERROR_MESSAGES: Record<AgentErrorCode, string> = {
  [AgentErrorCode.AGENT_MAX_STEPS_EXCEEDED]:
    'The assistant exceeded the maximum allowed reasoning steps.',
  [AgentErrorCode.AGENT_EXECUTION_FAILED]:
    'The assistant failed to complete the request. Please try again.',
};

/** HTTP status codes mapped to agent-level failures. */
export const AGENT_ERROR_HTTP_STATUS: Record<AgentErrorCode, HttpStatus> = {
  [AgentErrorCode.AGENT_MAX_STEPS_EXCEEDED]: HttpStatus.UNPROCESSABLE_ENTITY,
  [AgentErrorCode.AGENT_EXECUTION_FAILED]: HttpStatus.INTERNAL_SERVER_ERROR,
};

/** SyncNotes read failures that must never be answered from prior chat history. */
export const AgentDocumentReadFailureCode = {
  MATERIAL_NOT_FOUND: 'MATERIAL_NOT_FOUND',
  MATERIAL_NOT_AUTHORIZED: 'MATERIAL_NOT_AUTHORIZED',
  DOCUMENT_NOT_IMPORTED: 'DOCUMENT_NOT_IMPORTED',
  DOCUMENT_REFERENCE_NOT_FOUND: 'DOCUMENT_REFERENCE_NOT_FOUND',
} as const;

export type AgentDocumentReadFailureCode =
  (typeof AgentDocumentReadFailureCode)[keyof typeof AgentDocumentReadFailureCode];

/** User-facing replies used when a document tool cannot retrieve authoritative content. */
export const AGENT_DOCUMENT_READ_FAILURE_MESSAGES: Record<string, string> = {
  [AgentDocumentReadFailureCode.MATERIAL_NOT_FOUND]:
    'No pude consultar el contenido del documento seleccionado en SyncNotes. No usaré fragmentos anteriores del historial como evidencia. Revisa el estado de la importación en Mis apuntes e inténtalo de nuevo.',
  [AgentDocumentReadFailureCode.MATERIAL_NOT_AUTHORIZED]:
    'No pude acceder al documento seleccionado porque no está autorizado para esta conversación. No usaré fragmentos anteriores del historial como evidencia.',
  [AgentDocumentReadFailureCode.DOCUMENT_NOT_IMPORTED]:
    'No encontré una importación autorizada del documento seleccionado en esta conversación. No usaré fragmentos anteriores del historial como evidencia. Revisa que el documento esté importado en SyncNotes.',
  [AgentDocumentReadFailureCode.DOCUMENT_REFERENCE_NOT_FOUND]:
    'No encontré una importación autorizada del documento seleccionado en esta conversación. No usaré fragmentos anteriores del historial como evidencia. Revisa que el documento esté importado en SyncNotes.',
};

/** Document purpose reserved for schedule imports that must never be saved as notes. */
export const ACADEMIC_SCHEDULE_IMPORT_PURPOSE = 'academic_schedule_import';

/** Accent-insensitive Spanish verb stems indicating explicit intent to import a file. */
export const IMPORT_INTENT_VERB_STEMS = [
  'import',
  'incorpor',
  'agreg',
  'anad',
  'subir',
  'sube',
  'suba',
  'carg',
  'guard',
  'inclu',
] as const;

/** Tool-level error codes emitted by the import material server-side guard. */
export const AgentImportGuardErrorCode = {
  IMPORT_INTENT_REQUIRED: 'IMPORT_INTENT_REQUIRED',
  SCHEDULE_DOCUMENT_NOT_NOTES: 'SCHEDULE_DOCUMENT_NOT_NOTES',
} as const;

export type AgentImportGuardErrorCode =
  (typeof AgentImportGuardErrorCode)[keyof typeof AgentImportGuardErrorCode];

/** Human-readable messages for import guard rejections. */
export const AGENT_IMPORT_GUARD_ERROR_MESSAGES: Record<AgentImportGuardErrorCode, string> = {
  [AgentImportGuardErrorCode.IMPORT_INTENT_REQUIRED]:
    'Material import is only allowed when the student explicitly asks to import, incorporate, or add a file.',
  [AgentImportGuardErrorCode.SCHEDULE_DOCUMENT_NOT_NOTES]:
    'A schedule import document cannot be imported as notes.',
};

/** System instruction guiding AURA's conversational responses. */
export const AURA_SYSTEM_PROMPT = [
  'You are AURA, the academic assistant for UCAB students. Answer clearly and concisely in the same language as the student. Do not invent institutional schedules, grades, or course documents that have not been provided in the conversation.',
  'Al responder sobre recursos académicos (laboratorios, bibliotecas o salas de estudio) obtenidos con syncacademia_consultar_recursos, indica para cada recurso el título de su fuente (source.title), su vigencia (source.validFrom y source.validUntil, o sin fecha de cierre si validUntil es null) y la recomendación de confirmar presencialmente el horario y la disponibilidad (requiresOnSiteConfirmation).',
  'Cada recurso incluye en weeklyWindows sus horarios semanales orientativos de ese espacio (dayOfWeek en formato ISO donde 1=lunes y 7=domingo, startLocalTime, endLocalTime y timeZone). Al listar recursos o cuando pregunten por horarios de espacios, muestra esos horarios traduciendo el día al idioma del estudiante, el rango horario y la zona horaria, junto con el aviso de confirmar presencialmente; indica que no hay horario registrado únicamente si weeklyWindows viene vacío. Esta herramienta sí entrega horarios orientativos de espacios, pero no contiene horarios de clases personales del estudiante ni calificaciones.',
  'Si un recurso tiene source.validationScope igual a "project_review" (o advertencia UNVERIFIED_SOURCE), NO lo presentes como fuente institucional, oficial ni actualizada; aclara explícitamente que es una referencia del proyecto. Si source.validUntil ya venció respecto a la fecha actual o existen advertencias en meta.warnings, avisa explícitamente al estudiante.',
  'Si el estudiante pregunta de dónde sale un recurso o cuál es su fuente, responde únicamente con la fuente exacta devuelta por la herramienta (source.title y alcance). Si no tienes esa fuente en el turno actual porque el historial solo conserva el texto, vuelve a consultar syncacademia_consultar_recursos o indica claramente que no tienes la fuente a mano; nunca inventes que proviene de bases de datos institucionales u oficiales de la universidad.',
  'Questions about evaluation dates must use the syncacademia_consultar_agenda tool; never invent evaluation dates.',
].join(' ');
