import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChatApiError,
  ChatApiErrorKind,
  consultNotes,
  createConversation,
  createNotesImport,
  deleteDocument,
  getConversation,
  listConversations,
  listNotesImports,
  queryAcademicResources,
  refreshNotesImportStatus,
  sendConversationMessage,
  uploadDocument,
} from './chat-api-client';
import {
  AcademicResourceKind,
  DocumentErrorCode,
  DocumentPurpose,
  NotesImportStatus,
  ResourceValidationScope,
} from './chat-api.types';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('chat-api-client', () => {
  it('should call all CHAT-06 conversation endpoints via /api with same-origin credentials', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'conv-1',
            ownerId: 'user-1',
            title: null,
            createdAt: '2026-12-28T10:00:00.000Z',
            updatedAt: '2026-12-28T10:00:00.000Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'conv-1',
            ownerId: 'user-1',
            title: null,
            createdAt: '2026-12-28T10:00:00.000Z',
            updatedAt: '2026-12-28T10:00:00.000Z',
            messages: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            userMessage: {
              id: 'msg-1',
              conversationId: 'conv-1',
              role: 'USER',
              content: 'Hola AURA',
              sequence: 1,
              createdAt: '2026-12-28T10:01:00.000Z',
            },
            assistantMessage: {
              id: 'msg-2',
              conversationId: 'conv-1',
              role: 'ASSISTANT',
              content: 'Hola, ¿en qué puedo ayudarte hoy?',
              sequence: 2,
              createdAt: '2026-12-28T10:01:01.000Z',
            },
            agentRun: {
              id: 'run-1',
              conversationId: 'conv-1',
              status: 'SUCCEEDED',
              startedAt: '2026-12-28T10:01:00.100Z',
              finishedAt: '2026-12-28T10:01:01.000Z',
              errorCode: null,
              createdAt: '2026-12-28T10:01:00.050Z',
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    await listConversations();
    await createConversation();
    await getConversation('conv-1');
    const sendResult = await sendConversationMessage('conv-1', 'Hola AURA');

    expect(sendResult.userMessage).toMatchObject({
      id: 'msg-1',
      role: 'USER',
      content: 'Hola AURA',
      sequence: 1,
    });
    expect(sendResult.assistantMessage).toMatchObject({
      id: 'msg-2',
      role: 'ASSISTANT',
      content: 'Hola, ¿en qué puedo ayudarte hoy?',
      sequence: 2,
    });
    expect(sendResult.agentRun).toMatchObject({
      id: 'run-1',
      status: 'SUCCEEDED',
      errorCode: null,
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/conversations',
      expect.objectContaining({ method: 'GET', credentials: 'same-origin' }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/conversations',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: '{}',
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      '/api/conversations/conv-1',
      expect.objectContaining({ method: 'GET', credentials: 'same-origin' }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      '/api/conversations/conv-1/messages',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: JSON.stringify({ content: 'Hola AURA' }),
      }),
    );
  });

  it('should map 401 responses to UNAUTHORIZED with server error code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: 'SESSION_EXPIRED',
            message: 'Authentication session has expired.',
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    let caught: unknown;
    try {
      await listConversations();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ChatApiError);
    expect((caught as ChatApiError).kind).toBe(ChatApiErrorKind.UNAUTHORIZED);
    expect((caught as ChatApiError).status).toBe(401);
    expect((caught as ChatApiError).code).toBe('SESSION_EXPIRED');
  });

  it('should map 400 responses to VALIDATION', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: 'CONVERSATION_VALIDATION_ERROR',
            message: 'Request payload validation failed.',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(sendConversationMessage('conv-1', 'Hola')).rejects.toMatchObject({
      kind: ChatApiErrorKind.VALIDATION,
      status: 400,
      code: 'CONVERSATION_VALIDATION_ERROR',
    });
  });

  it('should map 404 responses to NOT_FOUND', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: 'CONVERSATION_NOT_FOUND',
            message: 'Conversation was not found.',
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(listConversations()).rejects.toMatchObject({
      kind: ChatApiErrorKind.NOT_FOUND,
      status: 404,
      code: 'CONVERSATION_NOT_FOUND',
    });
  });

  it('should map 500 responses and malformed success JSON to SERVER', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(new Response('Internal error', { status: 500 })),
    );

    await expect(listConversations()).rejects.toMatchObject({
      kind: ChatApiErrorKind.SERVER,
      status: 500,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(new Response('<html>not json</html>', { status: 200 })),
    );

    await expect(listConversations()).rejects.toMatchObject({
      kind: ChatApiErrorKind.SERVER,
      status: 200,
    });
  });

  it('should map rejected fetch calls to NETWORK', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(listConversations()).rejects.toMatchObject({
      kind: ChatApiErrorKind.NETWORK,
    });
  });

  it('should preserve LLM provider error codes and statuses (429, 503, 504, 502)', async () => {
    for (const [status, code] of [
      [429, 'LLM_QUOTA_EXCEEDED'],
      [503, 'LLM_NOT_CONFIGURED'],
      [504, 'LLM_TIMEOUT'],
      [502, 'LLM_PROVIDER_UNAVAILABLE'],
    ] as const) {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              code,
              message: 'Provider error',
              details: { agentRunId: 'run-err-1' },
            }),
            { status, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      );

      await expect(sendConversationMessage('conv-1', 'Hola')).rejects.toMatchObject({
        kind: ChatApiErrorKind.SERVER,
        status,
        code,
      });
    }
  });

  it('should reject an empty assistant reply envelope as LLM_EMPTY_RESPONSE instead of success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            userMessage: {
              id: 'msg-1',
              conversationId: 'conv-1',
              role: 'USER',
              content: 'Hola',
              sequence: 1,
              createdAt: '2026-12-28T10:01:00.000Z',
            },
            assistantMessage: {
              id: 'msg-2',
              conversationId: 'conv-1',
              role: 'ASSISTANT',
              content: '   ',
              sequence: 2,
              createdAt: '2026-12-28T10:01:01.000Z',
            },
            agentRun: {
              id: 'run-1',
              conversationId: 'conv-1',
              status: 'SUCCEEDED',
              startedAt: null,
              finishedAt: null,
              errorCode: null,
              createdAt: '2026-12-28T10:01:00.050Z',
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(sendConversationMessage('conv-1', 'Hola')).rejects.toMatchObject({
      kind: ChatApiErrorKind.SERVER,
      code: 'LLM_EMPTY_RESPONSE',
    });
  });

  it('should call POST /conversations/:id/g1/syncnotes/consultations with same-origin credentials and return citations', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          userMessage: {
            id: 'msg-10',
            conversationId: 'conv-1',
            role: 'USER',
            content: '¿Qué es serverless?',
            sequence: 1,
            answerStatus: null,
            citations: null,
            limitations: null,
            createdAt: '2026-12-28T11:00:00.000Z',
          },
          assistantMessage: {
            id: 'msg-11',
            conversationId: 'conv-1',
            role: 'ASSISTANT',
            content: 'Serverless delega la gestión de servidores al proveedor.',
            sequence: 2,
            answerStatus: 'answered',
            citations: [
              {
                materialId: 'mat-1',
                title: 'Apuntes Nube',
                locator: 'página 4',
                excerpt: 'Serverless delega la gestión de servidores.',
              },
            ],
            limitations: [],
            createdAt: '2026-12-28T11:00:01.000Z',
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await consultNotes('conv-1', {
      question: '¿Qué es serverless?',
      subjectId: 'INF-101',
      maxCitations: 3,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/conversations/conv-1/g1/syncnotes/consultations',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: JSON.stringify({
          question: '¿Qué es serverless?',
          subjectId: 'INF-101',
          maxCitations: 3,
        }),
      }),
    );
    expect(result.assistantMessage.answerStatus).toBe('answered');
    expect(result.assistantMessage.citations).toHaveLength(1);
    expect(result.assistantMessage.citations?.[0]?.title).toBe('Apuntes Nube');
  });

  it('should preserve G1 error codes and reject malformed consultNotes envelopes', async () => {
    for (const [status, code] of [
      [403, 'G1_UPSTREAM_ERROR'],
      [503, 'G1_UPSTREAM_UNAVAILABLE'],
      [504, 'G1_UPSTREAM_TIMEOUT'],
      [502, 'G1_INVALID_OUTPUT'],
    ] as const) {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValueOnce(
          new Response(JSON.stringify({ code, message: 'G1 error' }), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      );

      await expect(consultNotes('conv-1', { question: 'Prueba' })).rejects.toMatchObject({
        kind: ChatApiErrorKind.SERVER,
        status,
        code,
      });
    }

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            userMessage: { id: 'msg-1' },
            assistantMessage: { id: 'msg-2', content: '   ' },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(consultNotes('conv-1', { question: 'Prueba' })).rejects.toMatchObject({
      kind: ChatApiErrorKind.SERVER,
      code: 'G1_INVALID_OUTPUT',
    });
  });

  it('should upload a private document via FormData without setting Content-Type manually', async () => {
    const stored = {
      documentId: '550e8400-e29b-41d4-a716-446655440001',
      fileName: 'horario.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 16,
      checksumSha256: 'a'.repeat(64),
      purpose: DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT,
      createdAt: '2026-12-28T16:00:00.000Z',
      expiresAt: '2027-01-27T16:00:00.000Z',
    };
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify(stored), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const file = new File(['%PDF-1.7\ncontent'], 'horario.pdf', { type: 'application/pdf' });
    const result = await uploadDocument(file, DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT);

    expect(result).toEqual(stored);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe('/api/documents');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get('file')).toBe(file);
    expect((init.body as FormData).get('purpose')).toBe(DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT);
    expect((init.headers as Record<string, string>)['Content-Type']).toBeUndefined();
  });

  it('should map document upload error statuses (401, 413, 415, 422) and deleteDocument (204)', async () => {
    for (const [status, code, expectedKind] of [
      [401, 'SESSION_EXPIRED', ChatApiErrorKind.UNAUTHORIZED],
      [413, DocumentErrorCode.DOCUMENT_TOO_LARGE, ChatApiErrorKind.VALIDATION],
      [415, DocumentErrorCode.DOCUMENT_UNSUPPORTED_MEDIA_TYPE, ChatApiErrorKind.VALIDATION],
      [422, DocumentErrorCode.DOCUMENT_SIGNATURE_MISMATCH, ChatApiErrorKind.VALIDATION],
    ] as const) {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValueOnce(
          new Response(JSON.stringify({ code, message: 'Upload failed' }), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      );

      const file = new File(['%PDF-1.7'], 'test.pdf', { type: 'application/pdf' });
      await expect(uploadDocument(file)).rejects.toMatchObject({
        kind: expectedKind,
        status,
        code,
      });
    }

    const deleteFetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', deleteFetch);

    await expect(deleteDocument('550e8400-e29b-41d4-a716-446655440001')).resolves.toBeUndefined();
    expect(deleteFetch).toHaveBeenCalledWith(
      '/api/documents/550e8400-e29b-41d4-a716-446655440001',
      expect.objectContaining({
        method: 'DELETE',
        credentials: 'same-origin',
      }),
    );
  });

  it('should call createNotesImport, listNotesImports, and refreshNotesImportStatus with same-origin credentials', async () => {
    const queuedImport = {
      importId: '8a1c3f40-51a4-4f6a-8c3e-6b4e93db1a22',
      documentId: '550e8400-e29b-41d4-a716-446655440001',
      documentName: 'apuntes.pdf',
      operationId: 'op-sync-1',
      statusUrl: '/api/v1/syncnotes/operations/op-sync-1',
      materialId: 'mat-sync-1',
      status: NotesImportStatus.QUEUED,
      errorCode: null,
      errorMessage: null,
      expiresAt: '2027-01-05T17:00:00.000Z',
      createdAt: '2026-12-28T17:00:00.000Z',
      updatedAt: '2026-12-28T17:00:00.000Z',
    };
    const succeededImport = {
      ...queuedImport,
      status: NotesImportStatus.SUCCEEDED,
      materialId: 'mat-sync-final-1',
      updatedAt: '2026-12-28T17:01:00.000Z',
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(queuedImport), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([queuedImport]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(succeededImport), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const created = await createNotesImport('conv-1', {
      documentId: queuedImport.documentId,
      subjectId: 'INF-101',
      periodId: '2026-1',
      purpose: DocumentPurpose.STUDY,
    });
    const listed = await listNotesImports('conv-1');
    const refreshed = await refreshNotesImportStatus('conv-1', queuedImport.importId);

    expect(created).toEqual(queuedImport);
    expect(listed).toEqual([queuedImport]);
    expect(refreshed).toEqual(succeededImport);

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/conversations/conv-1/g1/syncnotes/imports',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: JSON.stringify({
          documentId: queuedImport.documentId,
          subjectId: 'INF-101',
          periodId: '2026-1',
          purpose: DocumentPurpose.STUDY,
        }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/conversations/conv-1/g1/syncnotes/imports',
      expect.objectContaining({
        method: 'GET',
        credentials: 'same-origin',
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      `/api/conversations/conv-1/g1/syncnotes/imports/${queuedImport.importId}/status`,
      expect.objectContaining({
        method: 'GET',
        credentials: 'same-origin',
      }),
    );
  });

  it('should reject malformed import responses as G1_INVALID_OUTPUT and map import error statuses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ importId: 'only-id' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    await expect(
      createNotesImport('conv-1', {
        documentId: '550e8400-e29b-41d4-a716-446655440001',
        subjectId: 'INF-101',
        periodId: '2026-1',
      }),
    ).rejects.toMatchObject({
      kind: ChatApiErrorKind.SERVER,
      code: 'G1_INVALID_OUTPUT',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: DocumentErrorCode.DOCUMENT_NOT_FOUND,
            message: 'Document was not found.',
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(
      createNotesImport('conv-1', {
        documentId: '550e8400-e29b-41d4-a716-446655440099',
        subjectId: 'INF-101',
        periodId: '2026-1',
      }),
    ).rejects.toMatchObject({
      kind: ChatApiErrorKind.NOT_FOUND,
      status: 404,
      code: DocumentErrorCode.DOCUMENT_NOT_FOUND,
    });
  });

  it('should call GET /api/g1/syncacademia/resources with encoded query filters and validate response shape', async () => {
    const validResponse = {
      data: {
        items: [
          {
            resourceId: '00000000-0000-4000-8000-000000000108',
            kind: AcademicResourceKind.LABORATORY,
            name: 'Laboratorio de Computación 1',
            campus: 'Guayana',
            location: 'Módulo B, Piso 1',
            capacity: 30,
            capabilities: ['pc_linux'],
            weeklyWindows: [
              {
                dayOfWeek: 2,
                startLocalTime: '14:00',
                endLocalTime: '16:00',
                timeZone: 'America/Caracas',
              },
            ],
            conditions: ['Confirmar presencialmente.'],
            requiresOnSiteConfirmation: true,
            knownExceptions: [],
            source: {
              sourceId: '00000000-0000-4000-8000-000000000105',
              title: 'Guía referencial de laboratorios',
              documentId: 'fixture-library-manual-001',
              version: 1,
              reviewedAt: '2026-01-10T14:00:00.000Z',
              validFrom: '2026-01-01',
              validUntil: '2026-12-31',
              validationScope: ResourceValidationScope.PROJECT_REVIEW,
            },
          },
        ],
        page: { nextCursor: null },
      },
      meta: {
        requestId: 'req-res-01',
        generatedAt: '2026-12-28T17:40:00.000Z',
        completeness: 'complete',
        warnings: [],
        missingFields: [],
      },
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(validResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(validResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const unfiltered = await queryAcademicResources();
    expect(unfiltered).toEqual(validResponse);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/g1/syncacademia/resources',
      expect.objectContaining({ method: 'GET', credentials: 'same-origin' }),
    );

    const filtered = await queryAcademicResources({
      kind: AcademicResourceKind.LABORATORY,
      campus: 'Puerto Ordaz',
      capability: 'pc_linux',
      limit: 10,
    });
    expect(filtered).toEqual(validResponse);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/api/g1/syncacademia/resources?kind=laboratory&campus=Puerto+Ordaz&capability=pc_linux&limit=10',
      expect.objectContaining({ method: 'GET', credentials: 'same-origin' }),
    );
  });

  it('should reject malformed queryAcademicResources payloads as G1_INVALID_OUTPUT and map 401/403/503', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ data: { items: [{ broken: true }], page: {} }, meta: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    await expect(queryAcademicResources()).rejects.toMatchObject({
      kind: ChatApiErrorKind.SERVER,
      code: 'G1_INVALID_OUTPUT',
    });

    for (const [status, code, expectedKind] of [
      [401, 'SESSION_EXPIRED', ChatApiErrorKind.UNAUTHORIZED],
      [403, 'G1_UPSTREAM_ERROR', ChatApiErrorKind.SERVER],
      [503, 'G1_UPSTREAM_UNAVAILABLE', ChatApiErrorKind.SERVER],
    ] as const) {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValueOnce(
          new Response(JSON.stringify({ code, message: 'Resources error' }), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      );

      await expect(queryAcademicResources()).rejects.toMatchObject({
        kind: expectedKind,
        status,
        code,
      });
    }
  });

  describe('live answers', () => {
    const RESULT = {
      userMessage: { id: 'm1', content: 'Hola', sequence: 1 },
      assistantMessage: { id: 'm2', content: 'Buen día ñ', sequence: 2 },
      agentRun: { id: 'r1', status: 'SUCCEEDED' },
    };

    function stubStream(events: unknown[]): void {
      const text = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          new TextEncoder().encode(text).forEach((byte) => controller.enqueue(Uint8Array.of(byte)));
          controller.close();
        },
      });
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
          ),
      );
    }

    it('should report the progress and resolve with the saved turn when the stream finishes', async () => {
      const progress = [{ type: 'thinking' }, { type: 'delta', text: 'Buen día ñ' }];
      stubStream([...progress, { type: 'done', result: RESULT }]);
      const onProgress = vi.fn();
      await expect(sendConversationMessage('c1', 'Hola', onProgress)).resolves.toEqual(RESULT);
      expect(onProgress.mock.calls.flat()).toEqual(progress);
    });

    it('should reject with the server code when the stream ends in an error', async () => {
      stubStream([{ type: 'error', status: 429, code: 'LLM_QUOTA_EXCEEDED', message: 'x' }]);
      await expect(sendConversationMessage('c1', 'Hola')).rejects.toMatchObject({
        status: 429,
        code: 'LLM_QUOTA_EXCEEDED',
      });
    });

    it('should reject as a network failure when the stream is cut short', async () => {
      stubStream([{ type: 'thinking' }]);
      await expect(sendConversationMessage('c1', 'Hola')).rejects.toMatchObject({
        kind: 'network',
      });
    });
  });
});
