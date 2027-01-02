import { randomUUID } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { NotesAnswerStatus } from '../../conversations/conversations.constants.js';
import type { MessageCitation } from '../../conversations/domain/conversations.types.js';
import {
  sanitizeCitation,
  sanitizeNotesConsultationOutput,
} from '../../conversations/domain/notes-consultation.sanitizer.js';
import {
  extractImportAcceptedOutput,
  extractOperationStatusOutput,
  resolveSyncnotesImportPurpose,
} from '../../conversations/domain/notes-import.mapper.js';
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
import {
  ACADEMIC_SCHEDULE_IMPORT_PURPOSE,
  AGENT_IMPORT_GUARD_ERROR_MESSAGES,
  AgentImportGuardErrorCode,
  IMPORT_INTENT_VERB_STEMS,
} from '../agent.constants.js';
import type {
  AgentImportReferenceInput,
  ResolvedImportedDocument,
} from './agent.types.js';
import { executeConsultAgenda } from './g1-agenda-tool.js';

const DIACRITICS_REGEX = /[\u0300-\u036f]/g;
const IMPORT_INTENT_PATTERN = new RegExp(`\\b(?:${IMPORT_INTENT_VERB_STEMS.join('|')})`, 'i');

const IMPORT_POLL_ATTEMPTS = 4;
const IMPORT_POLL_DELAY_MS = 200;
const MAX_MATERIAL_CONTENT_CHARS = 200_000;
const CITATION_EXCERPT_MAX_CHARS = 240;
const MAX_REFERENCE_ID_LENGTH = 128;
const MATERIAL_NOT_FOUND = 'MATERIAL_NOT_FOUND';
const MATERIAL_NOT_AUTHORIZED = 'MATERIAL_NOT_AUTHORIZED';
const DOCUMENT_NOT_IMPORTED = 'DOCUMENT_NOT_IMPORTED';
const DOCUMENT_REFERENCE_NOT_FOUND = 'DOCUMENT_REFERENCE_NOT_FOUND';
const TOOL_NOT_ALLOWED = 'TOOL_NOT_ALLOWED';
const TOOL_REQUEST_FAILED = 'TOOL_REQUEST_FAILED';
const TOOL_EXECUTION_FAILED = 'TOOL_EXECUTION_FAILED';
const MATERIAL_NOT_FOUND_MESSAGE =
  'No se pudo consultar el contenido del documento seleccionado en SyncNotes.';
const MATERIAL_NOT_AUTHORIZED_MESSAGE =
  'No se pudo acceder al documento seleccionado por falta de autorizacion.';
const DOCUMENT_NOT_IMPORTED_MESSAGE =
  'No hay un documento importado disponible para esta conversacion. No reintentes sin una referencia valida; usa syncnotes_listar_materiales o syncnotes_consultar_apuntes primero, o importa un documento con syncnotes_incorporar_material.';
const DOCUMENT_REFERENCE_NOT_FOUND_MESSAGE =
  'El documento indicado no pertenece a las importaciones de esta conversacion. No reintentes con la misma referencia invalida; usa syncnotes_listar_materiales o syncnotes_consultar_apuntes primero, u omite documentId para usar el documento actual.';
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
    name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
    description:
      'Consulta las clases personales confirmadas, evaluaciones y fechas academicas del estudiante en zona America/Caracas. El servidor resuelve usuario, periodo activo y zona horaria; no envies userId ni periodId. Indica from y to en formato YYYY-MM-DD (rango maximo 31 dias). Si hasConfirmedSchedule es false o classes esta vacio, di claramente que no hay horario confirmado registrado y no inventes clases.',
    parameters: {
      type: 'object',
      properties: {
        from: {
          type: 'string',
          description: 'Fecha inicial inclusive en formato YYYY-MM-DD (America/Caracas).',
        },
        to: {
          type: 'string',
          description: 'Fecha final inclusive en formato YYYY-MM-DD (America/Caracas).',
        },
      },
    },
  },
  {
    name: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
    description:
      'Lista recursos academicos orientativos (laboratorios, bibliotecas, salas de estudio) con sus horarios semanales orientativos del espacio en weeklyWindows (dayOfWeek ISO 1=lunes..7=domingo, startLocalTime, endLocalTime, timeZone), su fuente (source.title, validFrom, validUntil, validationScope), confirmacion presencial (requiresOnSiteConfirmation) y advertencias (meta.warnings). Al listar recursos o responder por horarios, indica los horarios de weeklyWindows (dia en el idioma del estudiante, rango y zona) y di que no hay horario solo si weeklyWindows esta vacio; cita titulo de fuente, vigencia y confirmacion presencial para cada recurso; si validationScope es project_review indicalo como referencia del proyecto (no institucional, oficial ni actualizado), avisa si la vigencia vencio y vuelve a llamar esta herramienta si preguntan por el origen y no tienes la fuente a mano. No contiene horarios de clases personales del estudiante ni notas.',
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
    description:
      'Lee el contenido estructurado de un documento importado por el estudiante para resumirlo o repasarlo. El servidor resuelve el material; no uses materialId. Si omites documentId se usa el documento actual de la conversacion. Si no conoces un documentId valido, usa syncnotes_listar_materiales o syncnotes_consultar_apuntes primero; no reintentes con la misma referencia invalida.',
    parameters: {
      type: 'object',
      properties: {
        documentId: {
          type: 'string',
          description: 'documentId opcional de los documentos importados de la conversacion.',
        },
      },
    },
  },
  {
    name: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
    description:
      'Responde una pregunta academica de forma extractiva usando solo los apuntes autorizados del estudiante y devuelve citas verificables. No uses materialId; el servidor resuelve el documento actual o el documentId indicado. Si no conoces un documentId valido, omite documentId o usa allDocuments:true o syncnotes_listar_materiales primero; no reintentes con la misma referencia invalida. Los filtros opcionales excluyen los apuntes sin esa etiqueta: usalos solo si el estudiante pide explicitamente restringir por docente, corte, NRC o fechas; nunca para el tema ni el nombre de la materia, que van en question.',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'Pregunta academica del estudiante.' },
        subjectId: { type: 'string', description: 'subjectId exacto devuelto por syncnotes_listar_materiales. No lo inventes a partir del nombre de la materia.' },
        periodId: { type: 'string', description: 'Filtro opcional por periodo academico.' },
        documentId: {
          type: 'string',
          description: 'documentId opcional del documento importado a consultar.',
        },
        allDocuments: {
          type: 'boolean',
          description: 'true para consultar todos los apuntes en lugar del documento actual.',
        },
        maxCitations: { type: 'integer', minimum: 1, maximum: 10 },
        nrc: { type: 'string', description: 'Filtro opcional exacto por NRC.' },
        teacherName: {
          type: 'string',
          description: 'Filtro opcional por docente (contiene, sin distinguir mayusculas).',
        },
        termCut: { type: 'integer', minimum: 1, maximum: 4, description: 'Filtro opcional por corte (1-4).' },
        createdFrom: {
          type: 'string',
          description: 'Fecha ISO inicial inclusive para filtrar por creacion del material.',
        },
        createdTo: {
          type: 'string',
          description: 'Fecha ISO final inclusive para filtrar por creacion del material.',
        },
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
        nrc: { type: 'string', description: 'NRC opcional asociado al material.' },
        teacherName: { type: 'string', description: 'Nombre del docente opcional.' },
        termCut: { type: 'integer', minimum: 1, maximum: 4, description: 'Corte opcional (1-4).' },
        topic: { type: 'string', description: 'Tema opcional asociado al material.' },
      },
      required: ['documentId', 'subjectId', 'periodId'],
    },
  },
];

/** Returns true when a student message explicitly asks to import, incorporate, or add a file. */
export function hasExplicitImportIntent(message: string): boolean {
  const normalized = message.normalize('NFD').replace(DIACRITICS_REGEX, '').toLowerCase();
  return IMPORT_INTENT_PATTERN.test(normalized);
}

/** Returns the tool declarations exposed to the model for the current turn. */
export function getAgentToolDeclarations(allowImport: boolean): readonly LlmToolDeclaration[] {
  if (allowImport) {
    return G1_AGENT_TOOL_DECLARATIONS;
  }
  return G1_AGENT_TOOL_DECLARATIONS.filter(
    (tool) => tool.name !== G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
  );
}

/** Trusted execution context resolved by the backend, never from model arguments. */
export interface G1AgentToolContext {
  user: AuthenticatedUser;
  g1CatalogExecutor: Pick<G1CatalogExecutorService, 'execute'>;
  documentsUseCase: Pick<DocumentsUseCase, 'getDocumentMetadata'>;
  resolveImportedDocument?: (
    documentId?: string,
  ) => Promise<ResolvedImportedDocument | null>;
  persistImportReference?: (input: AgentImportReferenceInput) => Promise<void>;
  allowImport?: boolean;
  deadlineMs: number;
}

/** Sanitized consultation evidence captured when a notes tool succeeds. */
export interface G1AgentToolConsultation {
  answerStatus: string;
  citations: MessageCitation[];
  limitations: string[];
}

/** Tool reference identifiers persisted for diagnostics without message content. */
export interface G1AgentToolAudit {
  documentId: string | null;
  materialId: string | null;
}

/** Normalized tool output returned to the model, plus optional captured citations. */
export interface G1AgentToolResult {
  output: Record<string, unknown>;
  consultation?: G1AgentToolConsultation;
  audit: G1AgentToolAudit;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }
  return `${value.slice(0, Math.max(0, maxLength - 1))}…`;
}

function readToolDocumentId(args: Record<string, unknown>): {
  valid: boolean;
  documentId?: string;
} {
  if (args.documentId === undefined) {
    return { valid: true };
  }
  if (typeof args.documentId !== 'string') {
    return { valid: false };
  }
  const trimmed = args.documentId.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_REFERENCE_ID_LENGTH) {
    return { valid: false };
  }
  return { valid: true, documentId: trimmed };
}

function getUpstreamErrorCode(error: G1CatalogError): string | undefined {
  const upstreamCode = error.details?.upstreamCode;
  return typeof upstreamCode === 'string' ? upstreamCode : undefined;
}

function toToolError(error: unknown): { code: string; message: string } {
  if (error instanceof G1CatalogError) {
    const upstreamCode = getUpstreamErrorCode(error);
    if (error.code === G1CatalogErrorCode.G1_UPSTREAM_ERROR) {
      if (upstreamCode === MATERIAL_NOT_FOUND) {
        return { code: MATERIAL_NOT_FOUND, message: MATERIAL_NOT_FOUND_MESSAGE };
      }
      if (upstreamCode === MATERIAL_NOT_AUTHORIZED) {
        return { code: MATERIAL_NOT_AUTHORIZED, message: MATERIAL_NOT_AUTHORIZED_MESSAGE };
      }
    }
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
    return { code: TOOL_REQUEST_FAILED, message: 'La herramienta rechazo la solicitud.' };
  }
  return {
    code: TOOL_EXECUTION_FAILED,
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

async function persistAgentImport(
  context: G1AgentToolContext,
  document: { documentId: string; fileName: string },
  output: Record<string, unknown>,
): Promise<void> {
  if (!context.persistImportReference) {
    return;
  }
  const accepted = extractImportAcceptedOutput(output);
  if (!accepted) {
    return;
  }
  const finalStatus = extractOperationStatusOutput(output, {
    statusUrl: accepted.statusUrl,
    materialId: accepted.materialId,
    expiresAt: accepted.expiresAt,
  });
  await context.persistImportReference({
    documentId: document.documentId,
    documentName: document.fileName,
    operationId: accepted.operationId,
    statusUrl: finalStatus?.statusUrl ?? accepted.statusUrl,
    materialId: finalStatus?.materialId ?? accepted.materialId,
    status: finalStatus?.status ?? accepted.status,
    errorCode: finalStatus?.errorCode ?? null,
    errorMessage: finalStatus?.errorMessage ?? null,
    expiresAt: finalStatus?.expiresAt ?? accepted.expiresAt,
  });
}

async function executeImportMaterial(
  call: LlmToolCall,
  context: G1AgentToolContext,
  audit: G1AgentToolAudit,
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
  audit.documentId = document.documentId;
  if (document.purpose === ACADEMIC_SCHEDULE_IMPORT_PURPOSE) {
    return {
      error: {
        code: AgentImportGuardErrorCode.SCHEDULE_DOCUMENT_NOT_NOTES,
        message:
          AGENT_IMPORT_GUARD_ERROR_MESSAGES[
            AgentImportGuardErrorCode.SCHEDULE_DOCUMENT_NOT_NOTES
          ],
      },
    };
  }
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
        ...(args.nrc !== undefined ? { nrc: args.nrc } : {}),
        ...(args.teacherName !== undefined ? { teacherName: args.teacherName } : {}),
        ...(args.termCut !== undefined ? { termCut: args.termCut } : {}),
        ...(args.topic !== undefined ? { topic: args.topic } : {}),
      },
    },
    { idempotencyKey: randomUUID() },
  );

  const output = await pollImportOperation(context, accepted);
  const materialId = output.materialId;
  audit.materialId = typeof materialId === 'string' ? materialId : null;
  await persistAgentImport(context, document, output);
  return output;
}

async function resolveDocumentForTool(
  context: G1AgentToolContext,
  requestedDocumentId: string | undefined,
  audit: G1AgentToolAudit,
): Promise<
  | { ok: true; document: ResolvedImportedDocument }
  | { ok: false; error: { code: string; message: string }; notImported?: boolean }
> {
  if (!context.resolveImportedDocument) {
    return {
      ok: false,
      error: { code: DOCUMENT_NOT_IMPORTED, message: DOCUMENT_NOT_IMPORTED_MESSAGE },
    };
  }
  let document: ResolvedImportedDocument | null;
  try {
    document = await context.resolveImportedDocument(requestedDocumentId);
  } catch {
    return {
      ok: false,
      error: {
        code: TOOL_EXECUTION_FAILED,
        message: 'No se pudo comprobar la referencia autorizada del documento.',
      },
      notImported: true,
    };
  }
  if (!document) {
    audit.documentId = requestedDocumentId ?? null;
    return {
      ok: false,
      error: requestedDocumentId
        ? { code: DOCUMENT_REFERENCE_NOT_FOUND, message: DOCUMENT_REFERENCE_NOT_FOUND_MESSAGE }
        : { code: DOCUMENT_NOT_IMPORTED, message: DOCUMENT_NOT_IMPORTED_MESSAGE },
      notImported: true,
    };
  }
  audit.documentId = document.documentId;
  audit.materialId = document.materialId;
  return { ok: true, document };
}

interface PreparedBlock {
  ordinal: number;
  blockId?: string;
  versionId?: string;
  versionNumber?: number;
  locator?: string;
  text: string;
  truncated: boolean;
}

function readOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readLocator(block: Record<string, unknown>): string | undefined {
  const direct = readOptionalString(block.locator);
  if (direct) {
    return direct;
  }
  const sourceLocator = block.sourceLocator;
  if (isPlainRecord(sourceLocator)) {
    return readOptionalString(sourceLocator.locator);
  }
  return undefined;
}

function buildContentToolResult(
  document: ResolvedImportedDocument,
  raw: Record<string, unknown>,
): G1AgentToolResult {
  const title = readOptionalString(raw.title) ?? document.documentName;
  const subjectId = readOptionalString(raw.subjectId);
  const periodId = readOptionalString(raw.periodId);
  const contributorName =
    raw.contributorName === null ? null : readOptionalString(raw.contributorName);
  const rawBlocks = Array.isArray(raw.blocks) ? raw.blocks : [];
  const parsedBlocks = rawBlocks
    .filter(isPlainRecord)
    .map((block, index) => ({
      block,
      ordinal: typeof block.ordinal === 'number' ? block.ordinal : index,
      text: typeof block.text === 'string' ? block.text : '',
    }))
    .sort((left, right) => left.ordinal - right.ordinal);
  const totalBlocks =
    typeof raw.blockCount === 'number' ? Math.max(raw.blockCount, parsedBlocks.length) : parsedBlocks.length;

  const prepared: PreparedBlock[] = [];
  const citations: MessageCitation[] = [];
  let usedChars = 0;
  let scannedBlocks = 0;
  let anyTruncated = false;
  let totalChars = 0;

  for (const { block, ordinal, text } of parsedBlocks) {
    totalChars += text.length;
    const remaining = MAX_MATERIAL_CONTENT_CHARS - usedChars;
    if (remaining <= 0) {
      break;
    }
    scannedBlocks += 1;
    const truncated = text.length > remaining;
    const includedText = truncated ? text.slice(0, remaining) : text;
    usedChars += includedText.length;
    anyTruncated = anyTruncated || truncated;
    if (includedText.trim().length === 0) {
      continue;
    }
    const locator = readLocator(block);
    const blockId = readOptionalString(block.blockId);
    const versionId = readOptionalString(block.versionId);
    const versionNumber =
      typeof block.versionNumber === 'number' ? block.versionNumber : undefined;
    prepared.push({
      ordinal,
      ...(blockId ? { blockId } : {}),
      ...(versionId ? { versionId } : {}),
      ...(versionNumber ? { versionNumber } : {}),
      ...(locator ? { locator } : {}),
      text: includedText,
      truncated,
    });
    const citation = sanitizeCitation({
      materialId: document.materialId,
      ...(blockId ? { blockId } : {}),
      ...(versionId ? { versionId } : {}),
      ...(versionNumber ? { versionNumber } : {}),
      title,
      ...(subjectId ? { subjectId } : {}),
      ...(periodId ? { periodId } : {}),
      ...(locator ? { locator } : {}),
      excerpt: truncateText(includedText, CITATION_EXCERPT_MAX_CHARS),
      documentId: document.documentId,
      ...(contributorName !== undefined ? { contributorName } : {}),
    });
    if (citation) {
      citations.push(citation);
    }
  }

  const omittedBlocks = Math.max(0, totalBlocks - scannedBlocks);
  const complete =
    !anyTruncated && scannedBlocks === totalBlocks && prepared.length > 0 && totalBlocks > 0;
  const limitations: string[] = [];
  if (prepared.length === 0) {
    limitations.push('El documento no tiene contenido de texto extraíble.');
  } else if (!complete) {
    limitations.push(
      `Se recuperó una lectura parcial del documento (${scannedBlocks} de ${totalBlocks} bloques).`,
    );
  }
  const answerStatus =
    prepared.length > 0 ? NotesAnswerStatus.ANSWERED : NotesAnswerStatus.INSUFFICIENT_EVIDENCE;

  return {
    output: {
      document: {
        documentId: document.documentId,
        name: title,
        status: document.status,
        ...(subjectId ? { subjectId } : {}),
        ...(periodId ? { periodId } : {}),
        ...(contributorName !== undefined ? { contributorName } : {}),
        totalBlocks,
      },
      content: {
        complete,
        includedBlocks: prepared.length,
        scannedBlocks,
        omittedBlocks,
        totalChars,
        includedChars: usedChars,
        partial: !complete,
        limitations,
      },
      blocks: prepared.map((block) => ({
        ordinal: block.ordinal,
        ...(block.locator ? { locator: block.locator } : {}),
        text: block.text,
        truncated: block.truncated,
      })),
    },
    consultation: {
      answerStatus,
      citations,
      limitations,
    },
    audit: { documentId: document.documentId, materialId: document.materialId },
  };
}

async function executeReadMaterial(
  call: LlmToolCall,
  context: G1AgentToolContext,
  audit: G1AgentToolAudit,
): Promise<G1AgentToolResult> {
  const requested = readToolDocumentId(call.arguments);
  if (!requested.valid) {
    return {
      output: {
        error: {
          code: G1CatalogErrorCode.G1_INVALID_INPUT,
          message: G1_CATALOG_ERROR_MESSAGES[G1CatalogErrorCode.G1_INVALID_INPUT],
        },
      },
      audit,
    };
  }
  const resolved = await resolveDocumentForTool(context, requested.documentId, audit);
  if (!resolved.ok) {
    return { output: { error: resolved.error }, audit };
  }
  const document = resolved.document;

  try {
    const raw = await executeOperation(
      context,
      G1OperationId.SYNCNOTES_CONSULTAR_CONTENIDO,
      { pathParams: { materialId: document.materialId } },
      { callerContext: G1CallerContext.PLATFORM_INTERNAL },
    );
    return buildContentToolResult(document, raw);
  } catch (error) {
    const toolError = toToolError(error);
    if (toolError.code === MATERIAL_NOT_FOUND || toolError.code === MATERIAL_NOT_AUTHORIZED) {
      const rechecked = await context.resolveImportedDocument?.(
        requested.documentId ?? undefined,
      );
      if (!rechecked) {
        return {
          output: {
            error: {
              code: DOCUMENT_NOT_IMPORTED,
              message: DOCUMENT_NOT_IMPORTED_MESSAGE,
              referenceChecked: true,
            },
          },
          audit,
        };
      }
    }
    return { output: { error: toolError }, audit };
  }
}

async function executeConsultNotes(
  call: LlmToolCall,
  context: G1AgentToolContext,
  audit: G1AgentToolAudit,
): Promise<G1AgentToolResult> {
  const requested = readToolDocumentId(call.arguments);
  if (!requested.valid) {
    return {
      output: {
        error: {
          code: G1CatalogErrorCode.G1_INVALID_INPUT,
          message: G1_CATALOG_ERROR_MESSAGES[G1CatalogErrorCode.G1_INVALID_INPUT],
        },
      },
      audit,
    };
  }

  const consultAll = call.arguments.allDocuments === true;
  let resolvedMaterialId: string | undefined;
  if (!consultAll) {
    const resolved = await resolveDocumentForTool(context, requested.documentId, audit);
    if (resolved.ok) {
      resolvedMaterialId = resolved.document.materialId;
    } else if (requested.documentId) {
      return { output: { error: resolved.error }, audit };
    }
  }

  const body: Record<string, unknown> = {
    question: call.arguments.question,
    ...(call.arguments.subjectId !== undefined ? { subjectId: call.arguments.subjectId } : {}),
    ...(call.arguments.periodId !== undefined ? { periodId: call.arguments.periodId } : {}),
    ...(call.arguments.maxCitations !== undefined
      ? { maxCitations: call.arguments.maxCitations }
      : {}),
    ...(call.arguments.nrc !== undefined ? { nrc: call.arguments.nrc } : {}),
    ...(call.arguments.teacherName !== undefined
      ? { teacherName: call.arguments.teacherName }
      : {}),
    ...(call.arguments.termCut !== undefined ? { termCut: call.arguments.termCut } : {}),
    ...(call.arguments.topic !== undefined ? { topic: call.arguments.topic } : {}),
    ...(call.arguments.createdFrom !== undefined
      ? { createdFrom: call.arguments.createdFrom }
      : {}),
    ...(call.arguments.createdTo !== undefined ? { createdTo: call.arguments.createdTo } : {}),
    ...(resolvedMaterialId ? { materialId: resolvedMaterialId } : {}),
  };

  try {
    const raw = await executeOperation(
      context,
      G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      { body },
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
      audit,
    };
  } catch (error) {
    const toolError = toToolError(error);
    if (
      resolvedMaterialId &&
      (toolError.code === MATERIAL_NOT_FOUND || toolError.code === MATERIAL_NOT_AUTHORIZED)
    ) {
      const rechecked = await context.resolveImportedDocument?.(
        requested.documentId ?? undefined,
      );
      if (!rechecked) {
        return {
          output: {
            error: {
              code: DOCUMENT_NOT_IMPORTED,
              message: DOCUMENT_NOT_IMPORTED_MESSAGE,
              referenceChecked: true,
            },
          },
          audit,
        };
      }
    }
    return { output: { error: toolError }, audit };
  }
}

/** Executes one model-requested tool call against the closed G1 catalog. */
export async function executeG1AgentTool(
  call: LlmToolCall,
  context: G1AgentToolContext,
): Promise<G1AgentToolResult> {
  const audit: G1AgentToolAudit = { documentId: null, materialId: null };
  try {
    switch (call.name) {
      case G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA:
        return {
          output: await executeConsultAgenda(call, context, executeOperation),
          audit,
        };
      case G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS:
        return {
          output: await executeOperation(
            context,
            G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
            { query: call.arguments },
          ),
          audit,
        };
      case G1OperationId.SYNCNOTES_LISTAR_MATERIALES:
        return {
          output: await executeOperation(
            context,
            G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
            { query: call.arguments },
          ),
          audit,
        };
      case G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL:
        return await executeReadMaterial(call, context, audit);
      case G1OperationId.SYNCNOTES_CONSULTAR_APUNTES:
        return await executeConsultNotes(call, context, audit);
      case G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL:
        if (context.allowImport === false) {
          return {
            output: {
              error: {
                code: AgentImportGuardErrorCode.IMPORT_INTENT_REQUIRED,
                message:
                  AGENT_IMPORT_GUARD_ERROR_MESSAGES[
                    AgentImportGuardErrorCode.IMPORT_INTENT_REQUIRED
                  ],
              },
            },
            audit,
          };
        }
        return { output: await executeImportMaterial(call, context, audit), audit };
      default:
        return {
          output: {
            error: {
              code: TOOL_NOT_ALLOWED,
              message: 'La herramienta solicitada no esta disponible.',
            },
          },
          audit,
        };
    }
  } catch (error) {
    return { output: { error: toToolError(error) }, audit };
  }
}
