import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import {
  assertApprovedChatOperation,
  getApprovedChatToolCatalog,
  validateAuthorizedStatusUrl,
  validateChatOperationArguments,
} from './chat-catalog.js';
import {
  SyncnotesChatClient,
  createFetchSyncnotesChatTransport,
} from './chat-client.service.js';
import {
  SYNCNOTES_APPROVED_AGENT_OPERATION_IDS,
  SyncnotesChatContractError,
  SyncnotesChatHttpError,
  SyncnotesChatHttpTransport,
} from './chat-contract.types.js';

describe('SyncNotes Chat Catalog & Contract Client (SN-18)', () => {
  it('exposes only approved OpenAPI operations and excludes internal/reserved routes', () => {
    const tools = getApprovedChatToolCatalog();
    const ids = tools.map((tool) => tool.operationId);

    expect(ids).toEqual([...SYNCNOTES_APPROVED_AGENT_OPERATION_IDS]);
    expect(tools.every((tool) => tool.exposedToAgent)).toBe(true);
    expect(ids).not.toContain('syncnotes_consultar_operacion');
    expect(ids).not.toContain('syncnotes_consultar_contenido');
    expect(ids).not.toContain('syncnotes_salud');
    expect(ids).not.toContain('syncnotes_publicar_producto');
  });

  it('rejects internal routes, unknown operations, and arbitrary URLs', () => {
    expect(() =>
      assertApprovedChatOperation('syncnotes_consultar_operacion'),
    ).toThrowError(SyncnotesChatContractError);

    try {
      assertApprovedChatOperation('syncnotes_consultar_contenido');
    } catch (error) {
      expect(error).toBeInstanceOf(SyncnotesChatContractError);
      expect((error as SyncnotesChatContractError).code).toBe(
        'INTERNAL_ROUTE_NOT_EXPOSED',
      );
    }

    try {
      assertApprovedChatOperation('syncnotes_publicar_producto');
    } catch (error) {
      expect(error).toBeInstanceOf(SyncnotesChatContractError);
      expect((error as SyncnotesChatContractError).code).toBe(
        'OPERATION_NOT_APPROVED',
      );
    }

    try {
      assertApprovedChatOperation('https://evil.example.com/api/v1/syncnotes');
    } catch (error) {
      expect(error).toBeInstanceOf(SyncnotesChatContractError);
      expect((error as SyncnotesChatContractError).code).toBe(
        'ARBITRARY_URL_FORBIDDEN',
      );
    }
  });

  it('rejects arbitrary URLs in import arguments and statusUrl', () => {
    expect(() =>
      validateChatOperationArguments('syncnotes_incorporar_material', {
        documentId: 'https://attacker.example.com/secret.pdf',
        subjectId: 'subject-1',
        periodId: 'period-2026-1',
        purpose: 'study',
        fileName: 'notes.pdf',
        fileSize: 4096,
        mediaType: 'application/pdf',
      }),
    ).toThrowError(SyncnotesChatContractError);

    expect(() =>
      validateAuthorizedStatusUrl(
        'https://attacker.example.com/api/v1/syncnotes/operations/00000000-0000-4000-8000-000000000001',
      ),
    ).toThrowError(SyncnotesChatContractError);

    const validOpId = randomUUID();
    const parsed = validateAuthorizedStatusUrl(
      `/api/v1/syncnotes/operations/${validOpId}`,
      validOpId,
    );
    expect(parsed.operationId).toBe(validOpId);
    expect(parsed.path).toBe(`/api/v1/syncnotes/operations/${validOpId}`);
  });

  it('prevents model arguments from overriding authenticated caller actorId', async () => {
    const send = vi.fn();
    const client = new SyncnotesChatClient({ send });

    await expect(
      client.invokeApprovedOperation(
        'syncnotes_incorporar_material',
        {
          documentId: 'doc-001',
          ownerId: 'impersonated-user',
          subjectId: 'subject-1',
          periodId: 'period-2026-1',
          purpose: 'study',
          fileName: 'apuntes.pdf',
          fileSize: 4096,
          mediaType: 'application/pdf',
        },
        { actorId: 'real-student-01', idempotencyKey: 'idem-001' },
      ),
    ).rejects.toMatchObject({ code: 'ACTOR_MISMATCH_FORBIDDEN' });

    expect(send).not.toHaveBeenCalled();
  });

  it('preserves structured HTTP errors and retryable classification', async () => {
    const transport: SyncnotesChatHttpTransport = {
      send: vi.fn().mockResolvedValue({
        status: 503,
        headers: { 'content-type': 'application/problem+json' },
        body: {
          status: 503,
          code: 'SOURCE_UNAVAILABLE',
          detail: 'Material source temporarily unavailable',
        },
      }),
    };
    const client = new SyncnotesChatClient(transport);

    await expect(
      client.consultNotes(
        { question: '¿Qué es una derivada?' },
        { actorId: 'student-1' },
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(SyncnotesChatHttpError);
      const httpError = error as SyncnotesChatHttpError;
      expect(httpError.status).toBe(503);
      expect(httpError.code).toBe('SOURCE_UNAVAILABLE');
      expect(httpError.retryable).toBe(true);
      return true;
    });
  });

  it('rejects fetch transport requests outside /api/v1/syncnotes', async () => {
    const fetchMock = vi.fn();
    const transport = createFetchSyncnotesChatTransport(
      'http://localhost:3000',
      fetchMock as unknown as typeof fetch,
    );

    await expect(
      transport.send({
        method: 'GET',
        path: '/api/v1/syncacademia/schedule',
        headers: {},
      }),
    ).rejects.toMatchObject({ code: 'ARBITRARY_URL_FORBIDDEN' });

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
