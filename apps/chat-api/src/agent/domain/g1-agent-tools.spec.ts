import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { DelegatedAudience } from '../../auth/domain/delegated-token.types.js';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import type { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import { DocumentErrorCode } from '../../documents/documents.constants.js';
import type { G1CatalogExecutorService } from '../../g1-catalog/application/g1-catalog-executor.service.js';
import {
  G1CallerContext,
  G1CatalogErrorCode,
  G1HttpMethod,
  G1OperationId,
} from '../../g1-catalog/g1-catalog.constants.js';
import { G1CatalogError } from '../../g1-catalog/domain/g1-operation.types.js';
import { executeG1AgentTool, type G1AgentToolContext } from './g1-agent-tools.js';

const OWNER_USER: AuthenticatedUser = {
  userId: '00000000-0000-4000-8000-000000000001',
  email: 'owner@est.ucab.edu.ve',
  displayName: 'Owner Student',
  role: ChatUserRole.USER,
};

function createContext() {
  const execute = vi.fn<G1CatalogExecutorService['execute']>();
  const getDocumentMetadata = vi.fn<DocumentsUseCase['getDocumentMetadata']>();
  const context: G1AgentToolContext = {
    user: OWNER_USER,
    g1CatalogExecutor: { execute } as unknown as Pick<G1CatalogExecutorService, 'execute'>,
    documentsUseCase: {
      getDocumentMetadata,
    } as unknown as Pick<DocumentsUseCase, 'getDocumentMetadata'>,
    deadlineMs: Date.now() + 10_000,
  };
  return { context, execute, getDocumentMetadata };
}

describe('executeG1AgentTool', () => {
  it('should import material using trusted document metadata and ignore model-supplied file fields', async () => {
    const { context, execute, getDocumentMetadata } = createContext();
    getDocumentMetadata.mockResolvedValue({
      documentId: 'doc-1',
      fileName: 'apuntes.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 4_096,
      checksumSha256: 'a'.repeat(64),
      purpose: 'academic_notes',
      createdAt: new Date('2026-12-27T15:00:00.000Z'),
      expiresAt: new Date('2027-01-26T15:00:00.000Z'),
    });
    execute.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/materials/import',
      status: 202,
      durationMs: 12,
      data: {
        operationId: 'op-1',
        status: 'succeeded',
        statusUrl: '/api/v1/syncnotes/operations/op-1',
        materialId: 'mat-1',
      },
    });

    const result = await executeG1AgentTool(
      {
        name: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        arguments: {
          documentId: 'doc-1',
          subjectId: 'INF-101',
          periodId: '2026-1',
          fileName: '../../evil.pdf',
          mediaType: 'text/html',
          sizeBytes: 1,
        },
      },
      context,
    );

    expect(getDocumentMetadata).toHaveBeenCalledWith('doc-1', OWNER_USER.userId);
    expect(execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
      callerContext: G1CallerContext.AGENT,
      user: OWNER_USER,
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      input: {
        body: {
          documentId: 'doc-1',
          subjectId: 'INF-101',
          periodId: '2026-1',
          purpose: 'academic_notes',
          fileName: 'apuntes.pdf',
          fileSize: 4_096,
          mediaType: 'application/pdf',
          extension: '.pdf',
        },
      },
    });
    expect(result.output).toEqual({
      operationId: 'op-1',
      status: 'succeeded',
      statusUrl: '/api/v1/syncnotes/operations/op-1',
      materialId: 'mat-1',
    });
  });

  it('should poll the internal operation status when an accepted import is not terminal yet', async () => {
    const { context, execute, getDocumentMetadata } = createContext();
    getDocumentMetadata.mockResolvedValue({
      documentId: 'doc-1',
      fileName: 'apuntes.xlsx',
      mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      extension: '.xlsx',
      sizeBytes: 2_048,
      checksumSha256: 'b'.repeat(64),
      purpose: 'study',
      createdAt: new Date('2026-12-27T15:00:00.000Z'),
      expiresAt: new Date('2027-01-26T15:00:00.000Z'),
    });
    execute
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        service: DelegatedAudience.SYNCNOTES,
        method: G1HttpMethod.POST,
        resolvedPath: '/api/v1/syncnotes/materials/import',
        status: 202,
        durationMs: 10,
        data: {
          operationId: 'op-2',
          status: 'queued',
          statusUrl: '/api/v1/syncnotes/operations/op-2',
          materialId: 'mat-2',
        },
      })
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
        service: DelegatedAudience.SYNCNOTES,
        method: G1HttpMethod.GET,
        resolvedPath: '/api/v1/syncnotes/operations/op-2',
        status: 200,
        durationMs: 8,
        data: {
          operationId: 'op-2',
          status: 'succeeded',
          statusUrl: '/api/v1/syncnotes/operations/op-2',
          materialId: 'mat-2-final',
        },
      });

    const result = await executeG1AgentTool(
      {
        name: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        arguments: { documentId: 'doc-1', subjectId: 'INF-101', periodId: '2026-1' },
      },
      context,
    );

    expect(execute).toHaveBeenNthCalledWith(2, {
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: OWNER_USER,
      input: { pathParams: { operationId: 'op-2' } },
    });
    expect(result.output).toMatchObject({
      operationId: 'op-2',
      status: 'succeeded',
      materialId: 'mat-2-final',
    });
  });

  it('should return tool errors safely without calling G1 for unknown tools or foreign documents', async () => {
    const unknownContext = createContext();
    const unknown = await executeG1AgentTool(
      { name: 'syncnotes_retirar_material', arguments: { materialId: 'mat-1' } },
      unknownContext.context,
    );
    expect(unknown.output).toEqual({
      error: {
        code: 'TOOL_NOT_ALLOWED',
        message: 'La herramienta solicitada no esta disponible.',
      },
    });
    expect(unknownContext.execute).not.toHaveBeenCalled();

    const foreignContext = createContext();
    foreignContext.getDocumentMetadata.mockRejectedValue(
      new NotFoundException({
        code: DocumentErrorCode.DOCUMENT_NOT_FOUND,
        message: 'Document not found.',
      }),
    );
    const foreign = await executeG1AgentTool(
      {
        name: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        arguments: { documentId: 'foreign-doc', subjectId: 'INF-101', periodId: '2026-1' },
      },
      foreignContext.context,
    );
    expect(foreign.output).toEqual({
      error: { code: DocumentErrorCode.DOCUMENT_NOT_FOUND, message: 'Document not found.' },
    });
    expect(foreignContext.execute).not.toHaveBeenCalled();

    const failureContext = createContext();
    failureContext.execute.mockRejectedValue(
      new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE),
    );
    const failure = await executeG1AgentTool(
      { name: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS, arguments: { kind: 'library' } },
      failureContext.context,
    );
    expect(failure.output).toEqual({
      error: {
        code: G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE,
        message: expect.any(String),
      },
    });
  });
});
