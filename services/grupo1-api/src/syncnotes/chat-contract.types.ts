import type {
  ConsultationRequestDto,
  ConsultationResponseDto,
} from './presentation/dto/consultation.dto.js';
import type {
  ImportMaterialAcceptedDto,
  ImportMaterialDto,
} from './presentation/dto/import-material.dto.js';
import type {
  ListMaterialsQueryDto,
  ListMaterialsResponseDto,
} from './presentation/dto/list-materials.dto.js';
import type { MaterialDetailResponseDto } from './presentation/dto/material-content.dto.js';
import type { OperationStatusDto } from './presentation/dto/operation-status.dto.js';
import type { RetireMaterialResponseDto } from './presentation/dto/retire-material.dto.js';

export const SYNCNOTES_APPROVED_AGENT_OPERATION_IDS = [
  'syncnotes_incorporar_material',
  'syncnotes_listar_materiales',
  'syncnotes_consultar_material',
  'syncnotes_consultar_apuntes',
  'syncnotes_retirar_material',
] as const;

export type SyncnotesApprovedAgentOperationId =
  (typeof SYNCNOTES_APPROVED_AGENT_OPERATION_IDS)[number];

export const SYNCNOTES_INTERNAL_OPERATION_IDS = [
  'syncnotes_consultar_operacion',
  'syncnotes_consultar_contenido',
  'syncnotes_salud',
] as const;

export type SyncnotesInternalOperationId =
  (typeof SYNCNOTES_INTERNAL_OPERATION_IDS)[number];

export type SyncnotesCatalogOperationId =
  | SyncnotesApprovedAgentOperationId
  | SyncnotesInternalOperationId;

export type SyncnotesHttpMethod = 'GET' | 'POST' | 'DELETE';

export type SyncnotesConfirmationPolicy = 'not_required' | 'explicit';

export type SyncnotesOperationModality = 'sync' | 'async';

export interface SyncnotesChatOperationDefinition {
  readonly operationId: SyncnotesCatalogOperationId;
  readonly alias: string;
  readonly method: SyncnotesHttpMethod;
  readonly pathTemplate: string;
  readonly exposedToAgent: boolean;
  readonly modality: SyncnotesOperationModality;
  readonly paginated: boolean;
  readonly confirmationPolicy: SyncnotesConfirmationPolicy;
  readonly requiredScope: string;
  readonly idempotencyRequired: boolean;
  readonly summary: string;
  readonly inputSchemaRef: string;
  readonly outputSchemaRef: string;
  readonly successStatus: 200 | 202;
  readonly allowedErrorStatuses: readonly number[];
}

export interface SyncnotesChatCallerContext {
  /**
   * Verified actor identifier resolved by the chat platform (UUID or externalId).
   * Never taken from untrusted model arguments.
   */
  actorId: string;
  /**
   * Optional delegated bearer token issued by the platform when integrated.
   */
  delegatedToken?: string;
  /**
   * Optional scopes declared by the platform context (retained as context only;
   * SyncNotes always enforces resource-level authorization).
   */
  scopes?: readonly string[];
  /**
   * Optional correlation / request identifier for tracing.
   */
  correlationId?: string;
  /**
   * Required for idempotent write/import operations.
   */
  idempotencyKey?: string;
  /**
   * Required for operations with `confirmationPolicy: 'explicit'`.
   */
  confirmationId?: string;
}

export type SyncnotesImportMaterialToolArgs = Omit<ImportMaterialDto, 'ownerId'> & {
  ownerId?: string;
};

export type SyncnotesListMaterialsToolArgs = Omit<ListMaterialsQueryDto, 'ownerId'>;

export interface SyncnotesGetMaterialToolArgs {
  materialId: string;
}

export type SyncnotesConsultNotesToolArgs = ConsultationRequestDto;

export interface SyncnotesRetireMaterialToolArgs {
  materialId: string;
  expectedVersion: number;
  confirm?: boolean;
}

export interface SyncnotesApprovedOperationArgMap {
  syncnotes_incorporar_material: SyncnotesImportMaterialToolArgs;
  syncnotes_listar_materiales: SyncnotesListMaterialsToolArgs;
  syncnotes_consultar_material: SyncnotesGetMaterialToolArgs;
  syncnotes_consultar_apuntes: SyncnotesConsultNotesToolArgs;
  syncnotes_retirar_material: SyncnotesRetireMaterialToolArgs;
}

export interface SyncnotesApprovedOperationResultMap {
  syncnotes_incorporar_material: ImportMaterialAcceptedDto;
  syncnotes_listar_materiales: ListMaterialsResponseDto;
  syncnotes_consultar_material: MaterialDetailResponseDto;
  syncnotes_consultar_apuntes: ConsultationResponseDto;
  syncnotes_retirar_material: RetireMaterialResponseDto;
}

export interface SyncnotesChatHttpRequest {
  method: SyncnotesHttpMethod;
  path: string;
  headers: Record<string, string>;
  body?: unknown;
}

export interface SyncnotesChatHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export interface SyncnotesChatHttpTransport {
  send(request: SyncnotesChatHttpRequest): Promise<SyncnotesChatHttpResponse>;
}

export type SyncnotesChatContractErrorCode =
  | 'OPERATION_NOT_APPROVED'
  | 'INTERNAL_ROUTE_NOT_EXPOSED'
  | 'ARBITRARY_URL_FORBIDDEN'
  | 'INVALID_OPERATION_ARGUMENTS'
  | 'CALLER_IDENTITY_REQUIRED'
  | 'ACTOR_MISMATCH_FORBIDDEN'
  | 'CONFIRMATION_REQUIRED'
  | 'INVALID_STATUS_URL'
  | 'INVALID_CONTRACT_RESPONSE'
  | 'PAGINATION_CURSOR_MISSING';

export class SyncnotesChatContractError extends Error {
  readonly code: SyncnotesChatContractErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    code: SyncnotesChatContractErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'SyncnotesChatContractError';
    this.code = code;
    this.details = details;
  }
}

export interface SyncnotesStructuredErrorBody {
  code?: string;
  message?: string;
  title?: string;
  detail?: string;
  status?: number;
  type?: string;
  instance?: string;
  [key: string]: unknown;
}

export class SyncnotesChatHttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly operationId: string;
  readonly problemDetails: SyncnotesStructuredErrorBody | null;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    operationId: string;
    problemDetails: SyncnotesStructuredErrorBody | null;
  }) {
    super(params.message);
    this.name = 'SyncnotesChatHttpError';
    this.status = params.status;
    this.code = params.code;
    this.operationId = params.operationId;
    this.problemDetails = params.problemDetails;
    this.retryable =
      params.status === 429 ||
      params.status === 502 ||
      params.status === 503 ||
      params.status === 504;
  }
}

export interface SyncnotesOperationPollOptions {
  maxAttempts?: number;
  pollIntervalMs?: number;
}

export interface SyncnotesTrackedImportResult {
  accepted: ImportMaterialAcceptedDto;
  finalStatus: OperationStatusDto;
  attempts: number;
}

export interface SyncnotesPaginatedCollectionResult {
  pages: ListMaterialsResponseDto[];
  items: ListMaterialsResponseDto['items'];
  hasMore: boolean;
  nextCursor: string | null;
}
