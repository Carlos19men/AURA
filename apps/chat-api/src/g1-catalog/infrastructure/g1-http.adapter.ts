import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DelegatedIdentityService } from '../../auth/application/delegated-identity.service.js';
import { DelegatedAudience } from '../../auth/domain/delegated-token.types.js';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import {
  DEFAULT_G1_API_BASE_URL,
  DEFAULT_G1_HTTP_TIMEOUT_MS,
  EnvKey,
} from '../../common/constants/app.constants.js';
import {
  G1CatalogError,
  type G1OperationDefinition,
  type ValidatedG1HttpInput,
} from '../domain/g1-operation.types.js';
import { validateConfiguredBaseUrl } from '../domain/g1-validators.js';
import { G1CatalogErrorCode, G1HttpHeader, G1HttpMethod } from '../g1-catalog.constants.js';

/** Raw HTTP execution result returned by G1HttpAdapter. */
export interface G1HttpAdapterResponse {
  status: number;
  resolvedPath: string;
  body: unknown;
  durationMs: number;
}

/** Parameters required by G1HttpAdapter.send() for a single cataloged call. */
export interface G1HttpAdapterSendParams {
  operation: G1OperationDefinition;
  user: AuthenticatedUser;
  validatedInput: ValidatedG1HttpInput;
  idempotencyKey?: string;
  confirmationId?: string;
  requestId?: string;
  correlationId?: string;
}

/** Parameters required by G1HttpAdapter.sendMultipart() for forwarding a file upload. */
export interface G1HttpAdapterMultipartParams {
  service: DelegatedAudience;
  scopes: readonly import('../../auth/domain/delegated-token.types.js').DelegatedScope[];
  path: string;
  user: AuthenticatedUser;
  fieldName: string;
  file: { originalname: string; mimetype: string; buffer: Buffer };
  timeoutMs?: number;
}

function interpolatePath(template: string, pathParams: Record<string, string>): string {
  return template.replace(/:([A-Za-z0-9_]+)/g, (_match, key: string) => {
    const value = pathParams[key];
    if (!value) {
      throw new G1CatalogError(G1CatalogErrorCode.G1_INVALID_INPUT, {
        details: { errors: [`Missing required path parameter: ${key}`] },
      });
    }
    return encodeURIComponent(value);
  });
}

function extractUpstreamErrorMetadata(parsedBody: unknown): {
  upstreamCode?: string;
  upstreamDetail?: string;
  retryable?: boolean;
} {
  if (typeof parsedBody !== 'object' || parsedBody === null || Array.isArray(parsedBody)) {
    return {};
  }
  const record = parsedBody as Record<string, unknown>;
  const upstreamCode = typeof record.code === 'string' ? record.code : undefined;
  const upstreamDetail =
    typeof record.detail === 'string'
      ? record.detail
      : typeof record.message === 'string'
        ? record.message
        : undefined;
  const retryable = typeof record.retryable === 'boolean' ? record.retryable : undefined;
  return {
    ...(upstreamCode !== undefined ? { upstreamCode } : {}),
    ...(upstreamDetail !== undefined ? { upstreamDetail } : {}),
    ...(retryable !== undefined ? { retryable } : {}),
  };
}

/**
 * Closed-destination HTTP adapter for Grupo 1 services (SyncAcademia & SyncNotes).
 * Resolves destinations exclusively from validated server environment variables
 * and attaches short-lived delegated Bearer tokens from DelegatedIdentityService.
 */
@Injectable()
export class G1HttpAdapter {
  private readonly logger = new Logger(G1HttpAdapter.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly delegatedIdentityService: DelegatedIdentityService,
  ) {}

  /** Resolves and validates the server-configured base URL for a G1 service audience. */
  resolveServiceBaseUrl(service: DelegatedAudience): URL {
    const specificEnvKey =
      service === DelegatedAudience.SYNCACADEMIA
        ? EnvKey.G1_SYNCACADEMIA_BASE_URL
        : EnvKey.G1_SYNCNOTES_BASE_URL;

    const specificRaw = this.configService.get<string>(specificEnvKey)?.trim();
    const fallbackRaw =
      this.configService.get<string>(EnvKey.G1_API_BASE_URL)?.trim() || DEFAULT_G1_API_BASE_URL;
    const rawUrl = specificRaw || fallbackRaw;

    const validation = validateConfiguredBaseUrl(rawUrl);
    if (!validation.ok) {
      throw new G1CatalogError(G1CatalogErrorCode.G1_DESTINATION_NOT_CONFIGURED, {
        details: { service, errors: validation.errors },
      });
    }
    return validation.value;
  }

  /** Executes an authenticated HTTP request against the configured G1 service endpoint. */
  async send(params: G1HttpAdapterSendParams): Promise<G1HttpAdapterResponse> {
    const { operation, user, validatedInput } = params;
    const baseUrl = this.resolveServiceBaseUrl(operation.service);
    const resolvedPath = interpolatePath(operation.realPath, validatedInput.pathParams);
    const normalizedBasePath = baseUrl.pathname.replace(/\/+$/, '');

    const targetUrl = new URL(`${normalizedBasePath}${resolvedPath}`, baseUrl.origin);
    // Defense in depth: guarantee path interpolation cannot escape the configured origin.
    if (targetUrl.origin !== baseUrl.origin) {
      throw new G1CatalogError(G1CatalogErrorCode.G1_OPERATION_NOT_ALLOWED, {
        details: { operationId: operation.operationId },
      });
    }

    for (const [key, value] of Object.entries(validatedInput.query)) {
      targetUrl.searchParams.set(key, value);
    }

    const authHeaders = this.delegatedIdentityService.buildAuthorizedHeaders(user, {
      audience: operation.service,
      scopes: [...operation.requiredScopes],
      requestId: params.requestId,
      correlationId: params.correlationId,
    });

    const headers: Record<string, string> = {
      ...authHeaders,
      [G1HttpHeader.ACCEPT]: 'application/json, application/problem+json',
    };

    if (params.idempotencyKey?.trim()) {
      headers[G1HttpHeader.IDEMPOTENCY_KEY] = params.idempotencyKey.trim();
    }
    if (params.confirmationId?.trim()) {
      headers[G1HttpHeader.CONFIRMATION_ID] = params.confirmationId.trim();
    }

    const hasJsonBody =
      validatedInput.body !== undefined &&
      (operation.method === G1HttpMethod.POST || operation.method === G1HttpMethod.PUT);
    if (hasJsonBody) {
      headers[G1HttpHeader.CONTENT_TYPE] = 'application/json';
    }

    const configuredCeiling =
      this.configService.get<number>(EnvKey.G1_HTTP_TIMEOUT_MS) ?? DEFAULT_G1_HTTP_TIMEOUT_MS;
    const effectiveTimeoutMs = Math.min(operation.timeoutMs, configuredCeiling);

    const startedAt = Date.now();
    let response: Response;
    try {
      response = await fetch(targetUrl, {
        method: operation.method,
        headers,
        body: hasJsonBody ? JSON.stringify(validatedInput.body) : undefined,
        signal: AbortSignal.timeout(effectiveTimeoutMs),
      });
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const isTimeout =
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError');
      this.logger.warn(
        `G1 HTTP call failed: operationId=${operation.operationId} service=${operation.service} timeout=${isTimeout} durationMs=${durationMs}`,
      );
      throw new G1CatalogError(
        isTimeout
          ? G1CatalogErrorCode.G1_UPSTREAM_TIMEOUT
          : G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE,
        {
          details: {
            operationId: operation.operationId,
            service: operation.service,
            durationMs,
          },
        },
      );
    }

    const durationMs = Date.now() - startedAt;
    const rawText = await response.text();
    let parsedBody: unknown = null;
    if (rawText.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        parsedBody = { rawText };
      }
    }

    if (!response.ok) {
      const upstream = extractUpstreamErrorMetadata(parsedBody);
      this.logger.warn(
        `G1 upstream error: operationId=${operation.operationId} status=${response.status} code=${upstream.upstreamCode ?? 'UNKNOWN'} durationMs=${durationMs}`,
      );
      throw new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_ERROR, {
        httpStatus: response.status,
        details: {
          operationId: operation.operationId,
          service: operation.service,
          upstreamStatus: response.status,
          ...upstream,
        },
      });
    }

    return {
      status: response.status,
      resolvedPath,
      body: parsedBody,
      durationMs,
    };
  }

  /** Forwards a multipart file upload to a configured G1 endpoint with a delegated Bearer token. */
  async sendMultipart(params: G1HttpAdapterMultipartParams): Promise<G1HttpAdapterResponse> {
    const baseUrl = this.resolveServiceBaseUrl(params.service);
    const normalizedBasePath = baseUrl.pathname.replace(/\/+$/, '');
    const targetUrl = new URL(`${normalizedBasePath}${params.path}`, baseUrl.origin);
    if (targetUrl.origin !== baseUrl.origin) {
      throw new G1CatalogError(G1CatalogErrorCode.G1_OPERATION_NOT_ALLOWED, {
        details: { path: params.path },
      });
    }

    const authHeaders = this.delegatedIdentityService.buildAuthorizedHeaders(params.user, {
      audience: params.service,
      scopes: [...params.scopes],
    });
    const formData = new FormData();
    const blob = new Blob([new Uint8Array(params.file.buffer)], {
      type: params.file.mimetype || 'application/octet-stream',
    });
    formData.append(params.fieldName, blob, params.file.originalname);

    const configuredCeiling =
      this.configService.get<number>(EnvKey.G1_HTTP_TIMEOUT_MS) ?? DEFAULT_G1_HTTP_TIMEOUT_MS;
    const effectiveTimeoutMs = Math.min(params.timeoutMs ?? configuredCeiling, configuredCeiling);

    const startedAt = Date.now();
    let response: Response;
    try {
      response = await fetch(targetUrl, {
        method: G1HttpMethod.POST,
        headers: {
          ...authHeaders,
          [G1HttpHeader.ACCEPT]: 'application/json, application/problem+json',
        },
        body: formData,
        signal: AbortSignal.timeout(effectiveTimeoutMs),
      });
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const isTimeout =
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError');
      throw new G1CatalogError(
        isTimeout
          ? G1CatalogErrorCode.G1_UPSTREAM_TIMEOUT
          : G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE,
        { details: { path: params.path, service: params.service, durationMs } },
      );
    }

    const durationMs = Date.now() - startedAt;
    const rawText = await response.text();
    let parsedBody: unknown = null;
    if (rawText.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        parsedBody = { rawText };
      }
    }

    if (!response.ok) {
      const upstream = extractUpstreamErrorMetadata(parsedBody);
      throw new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_ERROR, {
        httpStatus: response.status,
        details: {
          path: params.path,
          service: params.service,
          upstreamStatus: response.status,
          ...upstream,
        },
      });
    }

    return { status: response.status, resolvedPath: params.path, body: parsedBody, durationMs };
  }
}
