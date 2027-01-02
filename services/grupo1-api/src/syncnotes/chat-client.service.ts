import { Injectable } from '@nestjs/common';
import type { ConsultationResponseDto } from './presentation/dto/consultation.dto.js';
import type { ImportMaterialAcceptedDto } from './presentation/dto/import-material.dto.js';
import type { ListMaterialsResponseDto } from './presentation/dto/list-materials.dto.js';
import type { OperationStatusDto } from './presentation/dto/operation-status.dto.js';
import {
  assertApprovedChatOperation,
  getApprovedChatToolCatalog,
  SYNCNOTES_BASE_PATH,
  SYNCNOTES_CHAT_OPERATION_CATALOG,
  validateAuthorizedStatusUrl,
  validateChatOperationArguments,
} from './chat-catalog.js';
import {
  SyncnotesApprovedAgentOperationId,
  SyncnotesApprovedOperationArgMap,
  SyncnotesApprovedOperationResultMap,
  SyncnotesChatCallerContext,
  SyncnotesChatContractError,
  SyncnotesChatHttpError,
  SyncnotesChatHttpRequest,
  SyncnotesChatHttpResponse,
  SyncnotesChatHttpTransport,
  SyncnotesChatOperationDefinition,
  SyncnotesConsultNotesToolArgs,
  SyncnotesImportMaterialToolArgs,
  SyncnotesListMaterialsToolArgs,
  SyncnotesOperationPollOptions,
  SyncnotesPaginatedCollectionResult,
  SyncnotesStructuredErrorBody,
  SyncnotesTrackedImportResult,
} from './chat-contract.types.js';

const DEFAULT_MAX_POLL_ATTEMPTS = 20;
const DEFAULT_POLL_INTERVAL_MS = 25;
const DEFAULT_MAX_PAGINATION_PAGES = 10;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unwrapSyncnotesEnvelope(body: unknown): unknown {
  if (
    isRecord(body) &&
    'data' in body &&
    'meta' in body &&
    isRecord(body.meta)
  ) {
    return body.data;
  }
  return body;
}

function buildQueryString(params: Record<string, unknown>): string {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      searchParams.set(key, `${value}`);
    }
  }
  const encoded = searchParams.toString();
  return encoded.length > 0 ? `?${encoded}` : '';
}

function normalizeCallerHeaders(
  context: SyncnotesChatCallerContext,
  definition: SyncnotesChatOperationDefinition,
): Record<string, string> {
  if (
    typeof context.actorId !== 'string' ||
    context.actorId.trim().length === 0
  ) {
    throw new SyncnotesChatContractError(
      'CALLER_IDENTITY_REQUIRED',
      'A verified caller actorId is required to invoke SyncNotes operations',
    );
  }

  const headers: Record<string, string> = {
    accept: 'application/json',
    'x-owner-id': context.actorId.trim(),
  };

  if (
    typeof context.delegatedToken === 'string' &&
    context.delegatedToken.trim().length > 0
  ) {
    headers.authorization = `Bearer ${context.delegatedToken.trim()}`;
  }

  if (Array.isArray(context.scopes) && context.scopes.length > 0) {
    headers['x-syncnotes-scope'] = context.scopes.join(' ');
  }

  if (
    typeof context.correlationId === 'string' &&
    context.correlationId.trim().length > 0
  ) {
    headers['x-correlation-id'] = context.correlationId.trim();
  }

  if (
    typeof context.idempotencyKey === 'string' &&
    context.idempotencyKey.trim().length > 0
  ) {
    headers['idempotency-key'] = context.idempotencyKey.trim();
  }

  if (definition.confirmationPolicy === 'explicit') {
    if (
      typeof context.confirmationId !== 'string' ||
      context.confirmationId.trim().length === 0
    ) {
      throw new SyncnotesChatContractError(
        'CONFIRMATION_REQUIRED',
        `Operation "${definition.operationId}" requires an explicit confirmationId`,
        { operationId: definition.operationId },
      );
    }
    headers['x-confirmation-id'] = context.confirmationId.trim();
  }

  return headers;
}

function toHttpError(
  operationId: string,
  response: SyncnotesChatHttpResponse,
): SyncnotesChatHttpError {
  const body = isRecord(response.body)
    ? (response.body as SyncnotesStructuredErrorBody)
    : null;
  const code =
    typeof body?.code === 'string' && body.code.trim().length > 0
      ? body.code
      : `HTTP_${response.status}`;
  const message =
    typeof body?.detail === 'string' && body.detail.trim().length > 0
      ? body.detail
      : typeof body?.message === 'string' && body.message.trim().length > 0
        ? body.message
        : `SyncNotes operation "${operationId}" failed with HTTP ${response.status}`;

  return new SyncnotesChatHttpError({
    status: response.status,
    code,
    message,
    operationId,
    problemDetails: body,
  });
}

function validateConsultationResultContract(
  rawBody: unknown,
): ConsultationResponseDto {
  const body = unwrapSyncnotesEnvelope(rawBody);
  if (!isRecord(body)) {
    throw new SyncnotesChatContractError(
      'INVALID_CONTRACT_RESPONSE',
      'Consultation response must be a JSON object',
    );
  }

  const answerStatus = body.answerStatus;
  const citations = body.citations;
  const limitations = body.limitations;

  if (answerStatus !== 'answered' && answerStatus !== 'insufficient_evidence') {
    throw new SyncnotesChatContractError(
      'INVALID_CONTRACT_RESPONSE',
      'Consultation response must declare answerStatus as answered or insufficient_evidence',
    );
  }

  if (!Array.isArray(citations) || !Array.isArray(limitations)) {
    throw new SyncnotesChatContractError(
      'INVALID_CONTRACT_RESPONSE',
      'Consultation response must include citations and limitations arrays',
    );
  }

  if (answerStatus === 'answered' && citations.length === 0) {
    throw new SyncnotesChatContractError(
      'INVALID_CONTRACT_RESPONSE',
      'Consultation response with answerStatus=answered must preserve at least one citation',
    );
  }

  if (
    answerStatus === 'insufficient_evidence' &&
    (citations.length > 0 || limitations.length === 0)
  ) {
    throw new SyncnotesChatContractError(
      'INVALID_CONTRACT_RESPONSE',
      'Consultation response with answerStatus=insufficient_evidence must have empty citations and at least one limitation',
    );
  }

  return body as unknown as ConsultationResponseDto;
}

function validatePaginatedMaterialsResultContract(
  rawBody: unknown,
): ListMaterialsResponseDto {
  const body = unwrapSyncnotesEnvelope(rawBody);
  if (
    !isRecord(body) ||
    !Array.isArray(body.items) ||
    typeof body.hasMore !== 'boolean' ||
    !(typeof body.nextCursor === 'string' || body.nextCursor === null)
  ) {
    throw new SyncnotesChatContractError(
      'INVALID_CONTRACT_RESPONSE',
      'List materials response must include items[], hasMore (boolean), and nextCursor (string | null)',
    );
  }

  return body as unknown as ListMaterialsResponseDto;
}

function validateAcceptedImportContract(
  rawBody: unknown,
): ImportMaterialAcceptedDto {
  const body = unwrapSyncnotesEnvelope(rawBody);
  if (
    !isRecord(body) ||
    typeof body.operationId !== 'string' ||
    body.status !== 'queued' ||
    typeof body.statusUrl !== 'string'
  ) {
    throw new SyncnotesChatContractError(
      'INVALID_CONTRACT_RESPONSE',
      'Import accepted response must include operationId, status=queued, and statusUrl',
    );
  }

  validateAuthorizedStatusUrl(body.statusUrl, body.operationId);
  return body as unknown as ImportMaterialAcceptedDto;
}

function validateOperationStatusContract(rawBody: unknown): OperationStatusDto {
  const body = unwrapSyncnotesEnvelope(rawBody);
  if (
    !isRecord(body) ||
    typeof body.operationId !== 'string' ||
    (body.status !== 'queued' &&
      body.status !== 'processing' &&
      body.status !== 'succeeded' &&
      body.status !== 'failed')
  ) {
    throw new SyncnotesChatContractError(
      'INVALID_CONTRACT_RESPONSE',
      'Operation status response must include operationId and a valid status',
    );
  }

  return body as unknown as OperationStatusDto;
}

async function delay(ms: number): Promise<void> {
  if (ms <= 0) {
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Contract-bound HTTP client for the minimum SyncNotes chat flow:
 * - Exposes only approved operations from the OpenAPI catalog
 * - Rejects internal routes and arbitrary model URLs
 * - Preserves delegated/caller identity, async operation states, structured errors,
 *   cursor pagination, citations, and insufficient_evidence responses.
 */
export class SyncnotesChatClient {
  constructor(private readonly transport: SyncnotesChatHttpTransport) {}

  listApprovedTools(): SyncnotesChatOperationDefinition[] {
    return getApprovedChatToolCatalog();
  }

  async invokeApprovedOperation<TOp extends SyncnotesApprovedAgentOperationId>(
    operationId: TOp,
    args: SyncnotesApprovedOperationArgMap[TOp],
    context: SyncnotesChatCallerContext,
  ): Promise<SyncnotesApprovedOperationResultMap[TOp]> {
    const definition = assertApprovedChatOperation(operationId);
    validateChatOperationArguments(operationId, args);
    const headers = normalizeCallerHeaders(context, definition);

    const request = this.buildApprovedRequest(
      operationId,
      args,
      context,
      headers,
    );
    const response = await this.transport.send(request);

    if (response.status !== definition.successStatus) {
      throw toHttpError(operationId, response);
    }

    return this.validateApprovedResult(
      operationId,
      response.body,
    ) as SyncnotesApprovedOperationResultMap[TOp];
  }

  /**
   * Internal async tracking helper: follows an authorized SyncNotes statusUrl
   * without exposing `operations/:operationId` as a general agent tool.
   */
  async followStatusUrl(
    statusUrl: string,
    context: SyncnotesChatCallerContext,
    expectedOperationId?: string,
  ): Promise<OperationStatusDto> {
    const validated = validateAuthorizedStatusUrl(
      statusUrl,
      expectedOperationId,
    );
    const definition =
      SYNCNOTES_CHAT_OPERATION_CATALOG.syncnotes_consultar_operacion;
    const headers = normalizeCallerHeaders(context, definition);

    const response = await this.transport.send({
      method: 'GET',
      path: validated.path,
      headers,
    });

    if (response.status !== 200) {
      throw toHttpError(definition.operationId, response);
    }

    return validateOperationStatusContract(response.body);
  }

  async getOperationStatus(
    operationId: string,
    context: SyncnotesChatCallerContext,
  ): Promise<OperationStatusDto> {
    return this.followStatusUrl(
      `${SYNCNOTES_BASE_PATH}/operations/${operationId}`,
      context,
      operationId,
    );
  }

  /**
   * Starts an asynchronous material import and polls its authorized statusUrl
   * until a terminal state (`succeeded` or `failed`) is reached.
   */
  async startImportAndTrackOperation(
    args: SyncnotesImportMaterialToolArgs,
    context: SyncnotesChatCallerContext,
    pollOptions?: SyncnotesOperationPollOptions,
  ): Promise<SyncnotesTrackedImportResult> {
    const accepted = await this.invokeApprovedOperation(
      'syncnotes_incorporar_material',
      args,
      context,
    );

    const maxAttempts = pollOptions?.maxAttempts ?? DEFAULT_MAX_POLL_ATTEMPTS;
    const pollIntervalMs =
      pollOptions?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;

    let attempts = 0;
    let latestStatus: OperationStatusDto | null = null;

    while (attempts < maxAttempts) {
      attempts += 1;
      latestStatus = await this.followStatusUrl(
        accepted.statusUrl,
        context,
        accepted.operationId,
      );

      if (
        latestStatus.status === 'succeeded' ||
        latestStatus.status === 'failed'
      ) {
        break;
      }

      if (attempts < maxAttempts) {
        await delay(pollIntervalMs);
      }
    }

    if (latestStatus === null) {
      throw new SyncnotesChatContractError(
        'INVALID_CONTRACT_RESPONSE',
        'Unable to retrieve operation status after import acceptance',
      );
    }

    return {
      accepted,
      finalStatus: latestStatus,
      attempts,
    };
  }

  async listMaterialsFirstPage(
    filters: Omit<SyncnotesListMaterialsToolArgs, 'cursor'>,
    context: SyncnotesChatCallerContext,
  ): Promise<ListMaterialsResponseDto> {
    return this.invokeApprovedOperation(
      'syncnotes_listar_materiales',
      filters,
      context,
    );
  }

  async listMaterialsNextPage(
    previousPage: ListMaterialsResponseDto,
    filters: Omit<SyncnotesListMaterialsToolArgs, 'cursor'>,
    context: SyncnotesChatCallerContext,
  ): Promise<ListMaterialsResponseDto> {
    if (!previousPage.hasMore || !previousPage.nextCursor) {
      throw new SyncnotesChatContractError(
        'PAGINATION_CURSOR_MISSING',
        'Cannot request next page when hasMore is false or nextCursor is null',
      );
    }

    return this.invokeApprovedOperation(
      'syncnotes_listar_materiales',
      {
        ...filters,
        cursor: previousPage.nextCursor,
      },
      context,
    );
  }

  /**
   * Consumes the first page and continues via `nextCursor` only while `hasMore`
   * is true and within `maxPages`, verifying no duplicate material IDs across pages.
   */
  async collectMaterialsPages(
    filters: Omit<SyncnotesListMaterialsToolArgs, 'cursor'>,
    context: SyncnotesChatCallerContext,
    maxPages = DEFAULT_MAX_PAGINATION_PAGES,
  ): Promise<SyncnotesPaginatedCollectionResult> {
    const pages: ListMaterialsResponseDto[] = [];
    const items: ListMaterialsResponseDto['items'] = [];
    const seenIds = new Set<string>();

    let currentPage = await this.listMaterialsFirstPage(filters, context);
    pages.push(currentPage);

    for (const item of currentPage.items) {
      seenIds.add(item.materialId);
      items.push(item);
    }

    while (
      currentPage.hasMore &&
      currentPage.nextCursor !== null &&
      pages.length < maxPages
    ) {
      currentPage = await this.listMaterialsNextPage(
        currentPage,
        filters,
        context,
      );
      pages.push(currentPage);

      for (const item of currentPage.items) {
        if (seenIds.has(item.materialId)) {
          throw new SyncnotesChatContractError(
            'INVALID_CONTRACT_RESPONSE',
            `Duplicate materialId "${item.materialId}" detected across paginated pages`,
            { materialId: item.materialId },
          );
        }
        seenIds.add(item.materialId);
        items.push(item);
      }
    }

    return {
      pages,
      items,
      hasMore: currentPage.hasMore,
      nextCursor: currentPage.nextCursor,
    };
  }

  async consultNotes(
    args: SyncnotesConsultNotesToolArgs,
    context: SyncnotesChatCallerContext,
  ): Promise<ConsultationResponseDto> {
    return this.invokeApprovedOperation(
      'syncnotes_consultar_apuntes',
      args,
      context,
    );
  }

  private buildApprovedRequest<TOp extends SyncnotesApprovedAgentOperationId>(
    operationId: TOp,
    args: SyncnotesApprovedOperationArgMap[TOp],
    context: SyncnotesChatCallerContext,
    headers: Record<string, string>,
  ): SyncnotesChatHttpRequest {
    switch (operationId) {
      case 'syncnotes_incorporar_material': {
        const input =
          args as SyncnotesApprovedOperationArgMap['syncnotes_incorporar_material'];
        if (
          input.ownerId !== undefined &&
          input.ownerId.trim() !== context.actorId.trim()
        ) {
          throw new SyncnotesChatContractError(
            'ACTOR_MISMATCH_FORBIDDEN',
            'Model arguments cannot override the authenticated caller actorId',
          );
        }
        return {
          method: 'POST',
          path: `${SYNCNOTES_BASE_PATH}/materials/import`,
          headers: {
            ...headers,
            'content-type': 'application/json',
          },
          body: {
            ...input,
            ownerId: context.actorId.trim(),
          },
        };
      }

      case 'syncnotes_listar_materiales': {
        const input =
          args as SyncnotesApprovedOperationArgMap['syncnotes_listar_materiales'];
        const query = buildQueryString(
          input as unknown as Record<string, unknown>,
        );
        return {
          method: 'GET',
          path: `${SYNCNOTES_BASE_PATH}/materials${query}`,
          headers,
        };
      }

      case 'syncnotes_consultar_material': {
        const input =
          args as SyncnotesApprovedOperationArgMap['syncnotes_consultar_material'];
        return {
          method: 'GET',
          path: `${SYNCNOTES_BASE_PATH}/materials/${encodeURIComponent(input.materialId)}`,
          headers,
        };
      }

      case 'syncnotes_consultar_apuntes': {
        const input =
          args as SyncnotesApprovedOperationArgMap['syncnotes_consultar_apuntes'];
        return {
          method: 'POST',
          path: `${SYNCNOTES_BASE_PATH}/consultas`,
          headers: {
            ...headers,
            'content-type': 'application/json',
          },
          body: input,
        };
      }

      case 'syncnotes_retirar_material': {
        const input =
          args as SyncnotesApprovedOperationArgMap['syncnotes_retirar_material'];
        const query = buildQueryString({
          expectedVersion: input.expectedVersion,
          ...(input.confirm !== undefined ? { confirm: input.confirm } : {}),
        });
        return {
          method: 'DELETE',
          path: `${SYNCNOTES_BASE_PATH}/materials/${encodeURIComponent(input.materialId)}${query}`,
          headers,
        };
      }
    }
  }

  private validateApprovedResult(
    operationId: SyncnotesApprovedAgentOperationId,
    body: unknown,
  ): unknown {
    switch (operationId) {
      case 'syncnotes_incorporar_material':
        return validateAcceptedImportContract(body);
      case 'syncnotes_listar_materiales':
        return validatePaginatedMaterialsResultContract(body);
      case 'syncnotes_consultar_apuntes':
        return validateConsultationResultContract(body);
      case 'syncnotes_consultar_material':
      case 'syncnotes_retirar_material': {
        const unwrapped = unwrapSyncnotesEnvelope(body);
        if (!isRecord(unwrapped)) {
          throw new SyncnotesChatContractError(
            'INVALID_CONTRACT_RESPONSE',
            `Response for "${operationId}" must be a JSON object`,
          );
        }
        return unwrapped;
      }
    }
  }
}

export function createFetchSyncnotesChatTransport(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): SyncnotesChatHttpTransport {
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');

  return {
    async send(
      request: SyncnotesChatHttpRequest,
    ): Promise<SyncnotesChatHttpResponse> {
      if (!request.path.startsWith(SYNCNOTES_BASE_PATH)) {
        throw new SyncnotesChatContractError(
          'ARBITRARY_URL_FORBIDDEN',
          `Transport only permits requests under "${SYNCNOTES_BASE_PATH}"`,
          { path: request.path },
        );
      }

      const response = await fetchImpl(`${normalizedBaseUrl}${request.path}`, {
        method: request.method,
        headers: request.headers,
        ...(request.body !== undefined
          ? { body: JSON.stringify(request.body) }
          : {}),
      });

      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key.toLowerCase()] = value;
      });

      const rawText = await response.text();
      let parsedBody: unknown = null;
      if (rawText.length > 0) {
        try {
          parsedBody = JSON.parse(rawText) as unknown;
        } catch {
          parsedBody = rawText;
        }
      }

      return {
        status: response.status,
        headers: responseHeaders,
        body: parsedBody,
      };
    },
  };
}

@Injectable()
export class SyncnotesChatCatalogService {
  getApprovedTools(): SyncnotesChatOperationDefinition[] {
    return getApprovedChatToolCatalog();
  }

  getOperationDefinition(
    operationId: string,
  ): SyncnotesChatOperationDefinition {
    return assertApprovedChatOperation(operationId);
  }

  createClient(transport: SyncnotesChatHttpTransport): SyncnotesChatClient {
    return new SyncnotesChatClient(transport);
  }
}
