import {
  SYNCNOTES_ALLOWED_EXTENSIONS,
  SYNCNOTES_ALLOWED_MEDIA_TYPES,
  SYNCNOTES_IMPORT_PURPOSES,
} from './presentation/dto/import-material.dto.js';
import {
  DEFAULT_LIST_MATERIALS_LIMIT,
  MAX_LIST_MATERIALS_LIMIT,
  MIN_LIST_MATERIALS_LIMIT,
  SYNCNOTES_MATERIAL_ACCESS_ROLES,
  SYNCNOTES_MATERIAL_FORMATS,
  SYNCNOTES_MATERIAL_SORT_FIELDS,
  SYNCNOTES_MATERIAL_SORT_ORDERS,
  SYNCNOTES_MATERIAL_SOURCE_TYPES,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
} from './presentation/dto/list-materials.dto.js';
import {
  SYNCNOTES_APPROVED_AGENT_OPERATION_IDS,
  SYNCNOTES_INTERNAL_OPERATION_IDS,
  SyncnotesApprovedAgentOperationId,
  SyncnotesApprovedOperationArgMap,
  SyncnotesCatalogOperationId,
  SyncnotesChatContractError,
  SyncnotesChatOperationDefinition,
  SyncnotesInternalOperationId,
} from './chat-contract.types.js';

export const SYNCNOTES_BASE_PATH = '/api/v1/syncnotes';

const ARBITRARY_URL_PATTERN =
  /(?:^[a-z][a-z0-9+.-]*:\/\/)|(?:^\/\/)|(?:\bhttps?:\/\/)|(?:\bftp:\/\/)|(?:\bfile:\/\/)/i;
const PATH_TRAVERSAL_PATTERN = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AUTHORIZED_OPERATION_STATUS_PATH_PATTERN =
  /^\/api\/v1\/syncnotes\/operations\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export const SYNCNOTES_CHAT_OPERATION_CATALOG: Readonly<
  Record<SyncnotesCatalogOperationId, SyncnotesChatOperationDefinition>
> = Object.freeze({
  syncnotes_incorporar_material: {
    operationId: 'syncnotes_incorporar_material',
    alias: 'syncnotes_incorporar_material',
    method: 'POST',
    pathTemplate: `${SYNCNOTES_BASE_PATH}/materials/import`,
    exposedToAgent: true,
    modality: 'async',
    paginated: false,
    confirmationPolicy: 'not_required',
    requiredScope: 'syncnotes:write',
    idempotencyRequired: true,
    summary:
      'Valida, registra y encola una referencia autorizada (documentId) para incorporación privada asíncrona.',
    inputSchemaRef: '#/components/schemas/ImportMaterialDto',
    outputSchemaRef: '#/components/schemas/ImportMaterialAcceptedDto',
    successStatus: 202,
    allowedErrorStatuses: [401, 403, 409, 413, 415, 422, 503],
  },
  syncnotes_listar_materiales: {
    operationId: 'syncnotes_listar_materiales',
    alias: 'syncnotes_listar_materiales',
    method: 'GET',
    pathTemplate: `${SYNCNOTES_BASE_PATH}/materials`,
    exposedToAgent: true,
    modality: 'sync',
    paginated: true,
    confirmationPolicy: 'not_required',
    requiredScope: 'syncnotes:read',
    idempotencyRequired: false,
    summary:
      'Lista materiales académicos autorizados con filtros combinables AND y paginación por cursor opaco.',
    inputSchemaRef: '#/components/schemas/ListMaterialsQueryDto',
    outputSchemaRef: '#/components/schemas/ListMaterialsResponseDto',
    successStatus: 200,
    allowedErrorStatuses: [401, 403, 422, 503],
  },
  syncnotes_consultar_material: {
    operationId: 'syncnotes_consultar_material',
    alias: 'syncnotes_consultar_material',
    method: 'GET',
    pathTemplate: `${SYNCNOTES_BASE_PATH}/materials/{materialId}`,
    exposedToAgent: true,
    modality: 'sync',
    paginated: false,
    confirmationPolicy: 'not_required',
    requiredScope: 'syncnotes:read',
    idempotencyRequired: false,
    summary:
      'Consulta la ficha autorizada de un material con sus versiones y fuentes trazables.',
    inputSchemaRef: '#/components/schemas/MaterialDetailQueryDto',
    outputSchemaRef: '#/components/schemas/MaterialDetailResponseDto',
    successStatus: 200,
    allowedErrorStatuses: [401, 403, 404, 503],
  },
  syncnotes_consultar_apuntes: {
    operationId: 'syncnotes_consultar_apuntes',
    alias: 'syncnotes_consultar_apuntes',
    method: 'POST',
    pathTemplate: `${SYNCNOTES_BASE_PATH}/consultas`,
    exposedToAgent: true,
    modality: 'sync',
    paginated: false,
    confirmationPolicy: 'not_required',
    requiredScope: 'syncnotes:read',
    idempotencyRequired: false,
    summary:
      'Responde consultas extractivas con citas verificables o declara insuficiencia explícita de evidencia.',
    inputSchemaRef: '#/components/schemas/ConsultationRequestDto',
    outputSchemaRef: '#/components/schemas/ConsultationResponseDto',
    successStatus: 200,
    allowedErrorStatuses: [401, 403, 404, 422, 503],
  },
  syncnotes_retirar_material: {
    operationId: 'syncnotes_retirar_material',
    alias: 'syncnotes_retirar_material',
    method: 'DELETE',
    pathTemplate: `${SYNCNOTES_BASE_PATH}/materials/{materialId}`,
    exposedToAgent: true,
    modality: 'sync',
    paginated: false,
    confirmationPolicy: 'explicit',
    requiredScope: 'syncnotes:write',
    idempotencyRequired: false,
    summary:
      'Retira lógicamente un material de estudio (estado REVOKED) con confirmación explícita y versión esperada.',
    inputSchemaRef: '#/components/schemas/RetireMaterialQueryDto',
    outputSchemaRef: '#/components/schemas/RetireMaterialResponseDto',
    successStatus: 200,
    allowedErrorStatuses: [401, 403, 404, 409, 422, 503],
  },
  syncnotes_consultar_operacion: {
    operationId: 'syncnotes_consultar_operacion',
    alias: 'syncnotes_consultar_operacion',
    method: 'GET',
    pathTemplate: `${SYNCNOTES_BASE_PATH}/operations/{operationId}`,
    exposedToAgent: false,
    modality: 'sync',
    paginated: false,
    confirmationPolicy: 'not_required',
    requiredScope: 'syncnotes:read',
    idempotencyRequired: false,
    summary:
      'Ruta interna de seguimiento para consultar el estado persistido de una operación asíncrona.',
    inputSchemaRef: 'operationId',
    outputSchemaRef: '#/components/schemas/OperationStatusDto',
    successStatus: 200,
    allowedErrorStatuses: [401, 403, 404, 503],
  },
  syncnotes_consultar_contenido: {
    operationId: 'syncnotes_consultar_contenido',
    alias: 'syncnotes_consultar_contenido',
    method: 'GET',
    pathTemplate: `${SYNCNOTES_BASE_PATH}/materials/{materialId}/content`,
    exposedToAgent: false,
    modality: 'sync',
    paginated: false,
    confirmationPolicy: 'not_required',
    requiredScope: 'syncnotes:read',
    idempotencyRequired: false,
    summary:
      'Ruta protegida de contenido (destino de citas); no se expone como herramienta general del agente.',
    inputSchemaRef: '#/components/schemas/MaterialContentQueryDto',
    outputSchemaRef: '#/components/schemas/MaterialContentResponseDto',
    successStatus: 200,
    allowedErrorStatuses: [401, 403, 404, 422, 503],
  },
  syncnotes_salud: {
    operationId: 'syncnotes_salud',
    alias: 'syncnotes_salud',
    method: 'GET',
    pathTemplate: SYNCNOTES_BASE_PATH,
    exposedToAgent: false,
    modality: 'sync',
    paginated: false,
    confirmationPolicy: 'not_required',
    requiredScope: 'syncnotes:read',
    idempotencyRequired: false,
    summary: 'Endpoint operativo interno de salud; no expuesto al agente.',
    inputSchemaRef: 'none',
    outputSchemaRef: 'health',
    successStatus: 200,
    allowedErrorStatuses: [503],
  },
});

const APPROVED_OPERATION_SET = new Set<string>(
  SYNCNOTES_APPROVED_AGENT_OPERATION_IDS,
);
const INTERNAL_OPERATION_SET = new Set<string>(SYNCNOTES_INTERNAL_OPERATION_IDS);

export function getApprovedChatToolCatalog(): SyncnotesChatOperationDefinition[] {
  return SYNCNOTES_APPROVED_AGENT_OPERATION_IDS.map(
    (operationId) => SYNCNOTES_CHAT_OPERATION_CATALOG[operationId],
  );
}

export function isApprovedChatOperationId(
  operationId: string,
): operationId is SyncnotesApprovedAgentOperationId {
  return APPROVED_OPERATION_SET.has(operationId);
}

export function isInternalSyncnotesOperationId(
  operationId: string,
): operationId is SyncnotesInternalOperationId {
  return INTERNAL_OPERATION_SET.has(operationId);
}

export function assertApprovedChatOperation(
  operationId: string,
): SyncnotesChatOperationDefinition {
  const normalized = operationId.trim();

  if (ARBITRARY_URL_PATTERN.test(normalized) || normalized.includes('/')) {
    throw new SyncnotesChatContractError(
      'ARBITRARY_URL_FORBIDDEN',
      `Arbitrary URLs or raw paths are not allowed as chat operations: "${operationId}"`,
      { operationId },
    );
  }

  if (isInternalSyncnotesOperationId(normalized)) {
    throw new SyncnotesChatContractError(
      'INTERNAL_ROUTE_NOT_EXPOSED',
      `Internal SyncNotes operation "${normalized}" is not exposed as a general chat tool`,
      { operationId: normalized },
    );
  }

  if (!isApprovedChatOperationId(normalized)) {
    throw new SyncnotesChatContractError(
      'OPERATION_NOT_APPROVED',
      `Operation "${normalized}" is not in the approved SyncNotes chat catalog`,
      { operationId: normalized },
    );
  }

  return SYNCNOTES_CHAT_OPERATION_CATALOG[normalized];
}

export function assertNoArbitraryUrl(value: string, fieldName: string): void {
  if (
    ARBITRARY_URL_PATTERN.test(value) ||
    PATH_TRAVERSAL_PATTERN.test(value)
  ) {
    throw new SyncnotesChatContractError(
      'ARBITRARY_URL_FORBIDDEN',
      `Field "${fieldName}" must not contain arbitrary URLs or path traversal segments`,
      { fieldName },
    );
  }
}

export function validateAuthorizedStatusUrl(
  statusUrl: string,
  expectedOperationId?: string,
): { operationId: string; path: string } {
  if (typeof statusUrl !== 'string' || statusUrl.trim().length === 0) {
    throw new SyncnotesChatContractError(
      'INVALID_STATUS_URL',
      'statusUrl must be a non-empty relative SyncNotes operation path',
    );
  }

  const trimmed = statusUrl.trim();
  assertNoArbitraryUrl(trimmed, 'statusUrl');

  const match = AUTHORIZED_OPERATION_STATUS_PATH_PATTERN.exec(trimmed);
  if (!match) {
    throw new SyncnotesChatContractError(
      'INVALID_STATUS_URL',
      `statusUrl "${trimmed}" does not match the authorized SyncNotes operations path`,
      { statusUrl: trimmed },
    );
  }

  const extractedOperationId = match[1];
  if (
    expectedOperationId !== undefined &&
    extractedOperationId.toLowerCase() !== expectedOperationId.toLowerCase()
  ) {
    throw new SyncnotesChatContractError(
      'INVALID_STATUS_URL',
      'statusUrl operationId does not match the accepted operationId',
      { expectedOperationId, extractedOperationId },
    );
  }

  return {
    operationId: extractedOperationId,
    path: trimmed,
  };
}

function assertNonEmptyString(
  value: unknown,
  fieldName: string,
  maxLength = 256,
): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new SyncnotesChatContractError(
      'INVALID_OPERATION_ARGUMENTS',
      `Field "${fieldName}" must be a non-empty string`,
      { fieldName },
    );
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new SyncnotesChatContractError(
      'INVALID_OPERATION_ARGUMENTS',
      `Field "${fieldName}" exceeds maximum length of ${maxLength}`,
      { fieldName, maxLength },
    );
  }
  return trimmed;
}

function assertUuid(value: unknown, fieldName: string): string {
  const normalized = assertNonEmptyString(value, fieldName, 64);
  if (!UUID_PATTERN.test(normalized)) {
    throw new SyncnotesChatContractError(
      'INVALID_OPERATION_ARGUMENTS',
      `Field "${fieldName}" must be a valid UUID`,
      { fieldName },
    );
  }
  return normalized;
}

function assertAllowedEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fieldName: string,
): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new SyncnotesChatContractError(
      'INVALID_OPERATION_ARGUMENTS',
      `Field "${fieldName}" must be one of: ${allowed.join(', ')}`,
      { fieldName, allowed },
    );
  }
  return value as T;
}

export function validateChatOperationArguments<
  TOp extends SyncnotesApprovedAgentOperationId,
>(
  operationId: TOp,
  args: SyncnotesApprovedOperationArgMap[TOp],
): SyncnotesApprovedOperationArgMap[TOp] {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    throw new SyncnotesChatContractError(
      'INVALID_OPERATION_ARGUMENTS',
      `Arguments for "${operationId}" must be a JSON object`,
      { operationId },
    );
  }

  switch (operationId) {
    case 'syncnotes_incorporar_material': {
      const input =
        args as SyncnotesApprovedOperationArgMap['syncnotes_incorporar_material'];
      const documentId = assertNonEmptyString(
        input.documentId,
        'documentId',
        128,
      );
      assertNoArbitraryUrl(documentId, 'documentId');
      assertNonEmptyString(input.subjectId, 'subjectId', 128);
      assertNonEmptyString(input.periodId, 'periodId', 128);
      assertAllowedEnum(input.purpose, SYNCNOTES_IMPORT_PURPOSES, 'purpose');
      const fileName = assertNonEmptyString(input.fileName, 'fileName', 255);
      assertNoArbitraryUrl(fileName, 'fileName');

      if (
        typeof input.fileSize !== 'number' ||
        !Number.isInteger(input.fileSize) ||
        input.fileSize <= 0
      ) {
        throw new SyncnotesChatContractError(
          'INVALID_OPERATION_ARGUMENTS',
          'Field "fileSize" must be a positive integer in bytes',
          { fieldName: 'fileSize' },
        );
      }

      if (input.mediaType === undefined && input.extension === undefined) {
        throw new SyncnotesChatContractError(
          'INVALID_OPERATION_ARGUMENTS',
          'At least one of "mediaType" or "extension" must be provided',
        );
      }
      if (input.mediaType !== undefined) {
        assertAllowedEnum(
          input.mediaType,
          SYNCNOTES_ALLOWED_MEDIA_TYPES,
          'mediaType',
        );
      }
      if (input.extension !== undefined) {
        assertAllowedEnum(
          input.extension,
          SYNCNOTES_ALLOWED_EXTENSIONS,
          'extension',
        );
      }
      if (input.metadata !== undefined) {
        for (const [key, val] of Object.entries(input.metadata)) {
          if (typeof val === 'string') {
            assertNoArbitraryUrl(val, `metadata.${key}`);
          }
        }
      }
      return args;
    }

    case 'syncnotes_listar_materiales': {
      const input =
        args as SyncnotesApprovedOperationArgMap['syncnotes_listar_materiales'];
      if (input.subjectId !== undefined) {
        assertNonEmptyString(input.subjectId, 'subjectId', 128);
      }
      if (input.periodId !== undefined) {
        assertNonEmptyString(input.periodId, 'periodId', 128);
      }
      if (input.documentId !== undefined) {
        const docId = assertNonEmptyString(input.documentId, 'documentId', 128);
        assertNoArbitraryUrl(docId, 'documentId');
      }
      if (input.search !== undefined) {
        assertNonEmptyString(input.search, 'search', 200);
      }
      if (input.format !== undefined) {
        assertAllowedEnum(input.format, SYNCNOTES_MATERIAL_FORMATS, 'format');
      }
      if (input.sourceType !== undefined) {
        assertAllowedEnum(
          input.sourceType,
          SYNCNOTES_MATERIAL_SOURCE_TYPES,
          'sourceType',
        );
      }
      if (input.accessRole !== undefined) {
        assertAllowedEnum(
          input.accessRole,
          SYNCNOTES_MATERIAL_ACCESS_ROLES,
          'accessRole',
        );
      }
      if (input.versionStatus !== undefined) {
        assertAllowedEnum(
          input.versionStatus,
          SYNCNOTES_MATERIAL_VERSION_STATUSES,
          'versionStatus',
        );
      }
      if (input.sortBy !== undefined) {
        assertAllowedEnum(
          input.sortBy,
          SYNCNOTES_MATERIAL_SORT_FIELDS,
          'sortBy',
        );
      }
      if (input.sortOrder !== undefined) {
        assertAllowedEnum(
          input.sortOrder,
          SYNCNOTES_MATERIAL_SORT_ORDERS,
          'sortOrder',
        );
      }
      if (input.limit !== undefined) {
        if (
          typeof input.limit !== 'number' ||
          !Number.isInteger(input.limit) ||
          input.limit < MIN_LIST_MATERIALS_LIMIT ||
          input.limit > MAX_LIST_MATERIALS_LIMIT
        ) {
          throw new SyncnotesChatContractError(
            'INVALID_OPERATION_ARGUMENTS',
            `Field "limit" must be an integer between ${MIN_LIST_MATERIALS_LIMIT} and ${MAX_LIST_MATERIALS_LIMIT} (default ${DEFAULT_LIST_MATERIALS_LIMIT})`,
            { fieldName: 'limit' },
          );
        }
      }
      if (input.cursor !== undefined) {
        assertNonEmptyString(input.cursor, 'cursor', 2048);
      }
      return args;
    }

    case 'syncnotes_consultar_material': {
      const input =
        args as SyncnotesApprovedOperationArgMap['syncnotes_consultar_material'];
      assertUuid(input.materialId, 'materialId');
      return args;
    }

    case 'syncnotes_consultar_apuntes': {
      const input =
        args as SyncnotesApprovedOperationArgMap['syncnotes_consultar_apuntes'];
      assertNonEmptyString(input.question, 'question', 2000);
      if (input.subjectId !== undefined) {
        assertNonEmptyString(input.subjectId, 'subjectId', 128);
      }
      if (input.periodId !== undefined) {
        assertNonEmptyString(input.periodId, 'periodId', 128);
      }
      if (input.materialId !== undefined) {
        assertUuid(input.materialId, 'materialId');
      }
      return args;
    }

    case 'syncnotes_retirar_material': {
      const input =
        args as SyncnotesApprovedOperationArgMap['syncnotes_retirar_material'];
      assertUuid(input.materialId, 'materialId');
      if (
        typeof input.expectedVersion !== 'number' ||
        !Number.isInteger(input.expectedVersion) ||
        input.expectedVersion < 1
      ) {
        throw new SyncnotesChatContractError(
          'INVALID_OPERATION_ARGUMENTS',
          'Field "expectedVersion" must be a positive integer (>= 1)',
          { fieldName: 'expectedVersion' },
        );
      }
      if (input.confirm !== undefined && input.confirm !== true) {
        throw new SyncnotesChatContractError(
          'INVALID_OPERATION_ARGUMENTS',
          'Field "confirm", when provided, must be true',
          { fieldName: 'confirm' },
        );
      }
      return args;
    }
  }
}
