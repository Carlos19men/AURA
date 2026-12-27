import type { ChatUserRole } from '../../conversations/conversations.constants.js';
import type {
  DelegatedAudience,
  DelegatedScope,
} from '../../auth/domain/delegated-token.types.js';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import {
  G1_CATALOG_ERROR_HTTP_STATUS,
  G1_CATALOG_ERROR_MESSAGES,
  type G1CallerContext,
  type G1CatalogErrorCode,
  type G1ConfirmationPolicy,
  type G1HttpMethod,
  type G1IdempotencyPolicy,
  type G1ImplementationStatus,
  type G1OperationCategory,
  type G1OperationEffect,
  type G1OperationId,
} from '../g1-catalog.constants.js';

/** Raw arguments passed when invoking a cataloged Grupo 1 operation. */
export interface G1OperationInput {
  pathParams?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
}

/** Validated, normalized HTTP parts ready to be sent to the configured G1 service. */
export interface ValidatedG1HttpInput {
  pathParams: Record<string, string>;
  query: Record<string, string>;
  body?: Record<string, unknown>;
}

/** Validation outcome returned by pure input and output validators. */
export type G1ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: string[] };

/** Closed-catalog metadata and validators describing a single Grupo 1 operation. */
export interface G1OperationDefinition {
  readonly operationId: G1OperationId;
  readonly service: DelegatedAudience;
  readonly method: G1HttpMethod;
  /** Path declared in contracts/grupo1/*.openapi.json. */
  readonly contractPath: string;
  /** Canonical path exposed by services/grupo1-api (with :param placeholders). */
  readonly realPath: string;
  /** Optional Spanish contract alias also supported by services/grupo1-api. */
  readonly contractAliasPath?: string;
  readonly summary: string;
  readonly category: G1OperationCategory;
  readonly agentExposed: boolean;
  readonly enabled: boolean;
  readonly implementationStatus: G1ImplementationStatus;
  readonly effect: G1OperationEffect;
  readonly requiredScopes: readonly DelegatedScope[];
  readonly allowedRoles: readonly ChatUserRole[];
  readonly confirmationPolicy: G1ConfirmationPolicy;
  readonly idempotencyPolicy: G1IdempotencyPolicy;
  readonly timeoutMs: number;
  readonly expectedSuccessStatus: number;
  readonly errorStatuses: readonly number[];
  readonly validateInput?: (
    input: G1OperationInput,
    user: AuthenticatedUser,
  ) => G1ValidationResult<ValidatedG1HttpInput>;
  readonly validateOutput?: (payload: unknown) => G1ValidationResult<Record<string, unknown>>;
}

/** Request passed to G1CatalogExecutorService.execute(). */
export interface G1ExecutionRequest {
  operationId: string;
  callerContext: G1CallerContext;
  user: AuthenticatedUser;
  input?: G1OperationInput;
  idempotencyKey?: string;
  confirmationId?: string;
  requestId?: string;
  correlationId?: string;
}

/** Successful execution envelope returned by G1CatalogExecutorService. */
export interface G1ExecutionResult<TData = Record<string, unknown>> {
  operationId: G1OperationId;
  service: DelegatedAudience;
  method: G1HttpMethod;
  resolvedPath: string;
  status: number;
  data: TData;
  durationMs: number;
}

/** Sanitized upstream error detail extracted from a G1 HTTP error response. */
export interface G1UpstreamErrorDetail {
  upstreamStatus: number;
  upstreamCode?: string;
  upstreamDetail?: string;
  retryable?: boolean;
}

/** Typed domain error thrown by the G1 catalog and HTTP adapter without leaking credentials. */
export class G1CatalogError extends Error {
  readonly code: G1CatalogErrorCode;
  readonly httpStatus: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: G1CatalogErrorCode,
    options?: {
      httpStatus?: number;
      message?: string;
      details?: Record<string, unknown>;
    },
  ) {
    super(options?.message ?? G1_CATALOG_ERROR_MESSAGES[code]);
    this.name = 'G1CatalogError';
    this.code = code;
    this.httpStatus = options?.httpStatus ?? G1_CATALOG_ERROR_HTTP_STATUS[code];
    this.details = options?.details;
  }
}
