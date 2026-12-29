import { randomUUID } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import type { MessageCitation } from '../../conversations/domain/conversations.types.js';
import { sanitizeNotesConsultationOutput } from '../../conversations/domain/notes-consultation.sanitizer.js';
import { resolveSyncnotesImportPurpose } from '../../conversations/domain/notes-import.mapper.js';
import type { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import type { G1CatalogExecutorService } from '../../g1-catalog/application/g1-catalog-executor.service.js';
import type { G1OperationInput } from '../../g1-catalog/domain/g1-operation.types.js';
import { G1CatalogError } from '../../g1-catalog/domain/g1-operation.types.js';
import {
  G1_CATALOG_ERROR_MESSAGES,
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
  SYNCACADEMIA_ALLOWED_RESOURCE_KINDS,
  SYNCNOTES_ALLOWED_ACCESS_ROLES,
  SYNCNOTES_ALLOWED_FORMATS,
  SYNCNOTES_ALLOWED_PURPOSES,
  SYNCNOTES_ALLOWED_SORT_FIELDS,
  SYNCNOTES_ALLOWED_SORT_ORDERS,
  SYNCNOTES_ALLOWED_SOURCE_TYPES,
  SYNCNOTES_ALLOWED_VERSION_STATUSES,
} from '../../g1-catalog/g1-catalog.constants.js';
import type {
  LlmToolCall,
  LlmToolDeclaration,
} from '../../providers/domain/llm-provider.types.js';

const IMPORT_POLL_ATTEMPTS = 4;
const IMPORT_POLL_DELAY_MS = 200;
const OPERATION_SUMMARY_KEYS = [
  'operationId',
  'status',
  'statusUrl',
  'materialId',
  'expiresAt',
  'error',
  'resultRefs',
] as const;

/** Tools exposed to the model: only enabled, non-destructive G1 agent operations. */
export const G1_AGENT_TOOL_DECLARATIONS: readonly LlmToolDeclaration[] = [
  {
    name: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
    description:
      'Lista recursos academicos institucionales orientativos (laboratorios, bibliotecas, salas de estudio). No contiene horarios personales ni notas.',
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: [...SYNCACADEMIA_ALLOWED_RESOURCE_KINDS],
          description: 'Tipo de recurso academico.',
        },
        campus: { type: 'string', description: 'Campus o sede.' },
        capability: { type: 'string', description: 'Capacidad o caracteristica requerida.' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Maximo de resultados.' },
        cursor: { type: 'string', description: 'Cursor de paginacion de una consulta previa.' },
      },
    },
  },
  {
    name: G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
    description:
      'Lista los materiales de apuntes autorizados del estudiante con filtros opcionales.',
    parameters: {
      type: 'object',
      properties: {
        subjectId: { type: 'string', description: 'Identificador de la materia.' },
        periodId: { type: 'string', description: 'Identificador del periodo academico.' },
        format: { type: 'string', enum: [...SYNCNOTES_ALLOWED_FORMATS] },
        sourceType: { type: 'string', enum: [...SYNCNOTES_ALLOWED_SOURCE_TYPES] },
        documentId: { type: 'string', description: 'Identificador del documento privado.' },
        search: { type: 'string', description: 'Texto a buscar en titulos y contenido.' },
        accessRole: { type: 'string', enum: [...SYNCNOTES_ALLOWED_ACCESS_ROLES] },
        versionStatus: { type: 'string', enum: [...SYNCNOTES_ALLOWED_VERSION_STATUSES] },
        sortBy: { type: 'string', enum: [...SYNCNOTES_ALLOWED_SORT_FIELDS] },
        sortOrder: { type: 'string', enum: [...SYNCNOTES_ALLOWED_SORT_ORDERS] },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
        cursor: { type: 'string', description: 'Cursor de paginacion de una consulta previa.' },
      },
    },
  },
  {
    name: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
    description: 'Obtiene la ficha, versiones y fuentes de un material de apuntes del estudiante.',
    parameters: {
      type: 'object',
      properties: {
        materialId: { type: 'string', description: 'Identificador del material.' },
      },
      required: ['materialId'],
    },
  },
  {
    name: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
    description:
      'Responde una pregunta academica de forma extractiva usando solo los apuntes autorizados del estudiante y devuelve citas verificables.',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'Pregunta academica del estudiante.' },
        subjectId: { type: 'string', description: 'Filtro opcional por materia.' },
        periodId: { type: 'string', description: 'Filtro opcional por periodo academico.' },
        materialId: { type: 'string', description: 'Filtro opcional por material.' },
        maxCitations: { type: 'integer', minimum: 1, maximum: 10 },
      },
      required: ['question'],
    },
  },
  {
    name: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
    description:
      'Importa a SyncNotes un documento privado reciente del estudiante para poder consultarlo como apuntes. Usa el documentId listado en el contexto.',
    parameters: {
      type: 'object',
      properties: {
        documentId: { type: 'string', description: 'documentId del documento privado del estudiante.' },
        subjectId: { type: 'string', description: 'Identificador de la materia.' },
        periodId: { type: 'string', description: 'Identificador del periodo academico.' },
        purpose: {
          type: 'string',
          enum: [...SYNCNOTES_ALLOWED_PURPOSES],
          description: 'Proposito opcional de la importacion.',
        },
      },
      required: ['documentId', 'subjectId', 'periodId'],
    },
  },
];

/** Trusted execution context resolved by the backend, never from model arguments. */
export interface G1AgentToolContext {
  user: AuthenticatedUser;
  g1CatalogExecutor: Pick<G1CatalogExecutorService, 'execute'>;
  documentsUseCase: Pick<DocumentsUseCase, 'getDocumentMetadata'>;
  deadlineMs: number;
}

/** Sanitized consultation evidence captured when the notes tool succeeds. */
export interface G1AgentToolConsultation {
  answerStatus: string;
  citations: MessageCitation[];
  limitations: string[];
}

/** Normalized tool output returned to the model, plus optional captured citations. */
export interface G1AgentToolResult {
  output: Record<string, unknown>;
  consultation?: G1AgentToolConsultation;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function toToolError(error: unknown): { code: string; message: string } {
  if (error instanceof G1CatalogError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (
      isPlainRecord(response) &&
      typeof response.code === 'string' &&
      typeof response.message === 'string'
    ) {
      return { code: response.code, message: response.message };
    }
    return { code: 'TOOL_REQUEST_FAILED', message: 'La herramienta rechazo la solicitud.' };
  }
  return {
    code: 'TOOL_EXECUTION_FAILED',
    message: 'La herramienta no pudo completar la solicitud.',
  };
}

function summarizeOperation(data: Record<string, unknown>): Record<string, unknown> {
  const summary: Record<string, unknown> = {};
  for (const key of OPERATION_SUMMARY_KEYS) {
    if (data[key] !== undefined) {
      summary[key] = data[key];
    }
  }
  return summary;
}

function isTerminalStatus(status: unknown): boolean {
  return (
    typeof status === 'string' && ['succeeded', 'failed'].includes(status.toLowerCase())
  );
}

async function executeOperation(
  context: G1AgentToolContext,
  operationId: G1OperationId,
  input: G1OperationInput,
  options?: { callerContext?: G1CallerContext; idempotencyKey?: string },
): Promise<Record<string, unknown>> {
  const execution = await context.g1CatalogExecutor.execute<Record<string, unknown>>({
    operationId,
    callerContext: options?.callerContext ?? G1CallerContext.AGENT,
    user: context.user,
    input,
    ...(options?.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}),
  });
  return execution.data;
}

async function pollImportOperation(
  context: G1AgentToolContext,
  accepted: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const operationId =
    typeof accepted.operationId === 'string' && accepted.operationId.trim().length > 0
      ? accepted.operationId
      : null;
  if (!operationId || isTerminalStatus(accepted.status)) {
    return summarizeOperation(accepted);
  }

  let current = accepted;
  for (let attempt = 0; attempt < IMPORT_POLL_ATTEMPTS; attempt += 1) {
    if (isTerminalStatus(current.status)) {
      break;
    }
    if (Date.now() + IMPORT_POLL_DELAY_MS >= context.deadlineMs) {
      break;
    }
    await delay(IMPORT_POLL_DELAY_MS);
    try {
      const polled = await executeOperation(
        context,
        G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
        { pathParams: { operationId } },
        { callerContext: G1CallerContext.PLATFORM_INTERNAL },
      );
      current = { ...accepted, ...polled };
    } catch {
      break;
    }
  }

  return summarizeOperation(current);
}

async function executeImportMaterial(
  call: LlmToolCall,
  context: G1AgentToolContext,
): Promise<Record<string, unknown>> {
  const args = call.arguments;
  const rawDocumentId = args.documentId;
  if (typeof rawDocumentId !== 'string' || rawDocumentId.trim().length === 0) {
    return {
      error: {
        code: G1CatalogErrorCode.G1_INVALID_INPUT,
        message: G1_CATALOG_ERROR_MESSAGES[G1CatalogErrorCode.G1_INVALID_INPUT],
      },
    };
  }

  const document = await context.documentsUseCase.getDocumentMetadata(
    rawDocumentId.trim(),
    context.user.userId,
  );
  const purpose = resolveSyncnotesImportPurpose(
    typeof args.purpose === 'string' ? args.purpose : undefined,
    document.purpose,
  );

  const accepted = await executeOperation(
    context,
    G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
    {
      body: {
        documentId: document.documentId,
        subjectId: args.subjectId,
        periodId: args.periodId,
        purpose,
        fileName: document.fileName,
        fileSize: document.sizeBytes,
        mediaType: document.mediaType,
        extension: document.extension,
      },
    },
    { idempotencyKey: randomUUID() },
  );

  return pollImportOperation(context, accepted);
}

/** Executes one model-requested tool call against the closed G1 catalog. */
export async function executeG1AgentTool(
  call: LlmToolCall,
  context: G1AgentToolContext,
): Promise<G1AgentToolResult> {
  try {
    switch (call.name) {
      case G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS:
        return {
          output: await executeOperation(
            context,
            G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
            { query: call.arguments },
          ),
        };
      case G1OperationId.SYNCNOTES_LISTAR_MATERIALES:
        return {
          output: await executeOperation(
            context,
            G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
            { query: call.arguments },
          ),
        };
      case G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL:
        return {
          output: await executeOperation(
            context,
            G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
            { pathParams: { materialId: call.arguments.materialId } },
          ),
        };
      case G1OperationId.SYNCNOTES_CONSULTAR_APUNTES: {
        const raw = await executeOperation(
          context,
          G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
          { body: call.arguments },
        );
        const sanitized = sanitizeNotesConsultationOutput(raw);
        return {
          output: {
            answerStatus: sanitized.answerStatus,
            answer: sanitized.answer,
            citations: sanitized.citations,
            limitations: sanitized.limitations,
          },
          consultation: {
            answerStatus: sanitized.answerStatus,
            citations: sanitized.citations,
            limitations: sanitized.limitations,
          },
        };
      }
      case G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL:
        return { output: await executeImportMaterial(call, context) };
      default:
        return {
          output: {
            error: {
              code: 'TOOL_NOT_ALLOWED',
              message: 'La herramienta solicitada no esta disponible.',
            },
          },
        };
    }
  } catch (error) {
    return { output: { error: toToolError(error) } };
  }
}
