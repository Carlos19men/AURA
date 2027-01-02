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
import {
  ACADEMIC_SCHEDULE_IMPORT_PURPOSE,
  AGENT_IMPORT_GUARD_ERROR_MESSAGES,
  AgentImportGuardErrorCode,
} from '../agent.constants.js';
import {
  G1_AGENT_TOOL_DECLARATIONS,
  executeG1AgentTool,
  getAgentToolDeclarations,
  hasExplicitImportIntent,
  type G1AgentToolContext,
} from './g1-agent-tools.js';

const OWNER_USER: AuthenticatedUser = {
  userId: '00000000-0000-4000-8000-000000000001',
  email: 'owner@est.ucab.edu.ve',
  displayName: 'Owner Student',
  role: ChatUserRole.USER,
};

function createContext() {
  const execute = vi.fn<G1CatalogExecutorService['execute']>();
  const getDocumentMetadata = vi.fn<DocumentsUseCase['getDocumentMetadata']>();
  const resolveImportedDocument = vi.fn<
    NonNullable<G1AgentToolContext['resolveImportedDocument']>
  >();
  const persistImportReference = vi.fn<
    NonNullable<G1AgentToolContext['persistImportReference']>
  >();
  resolveImportedDocument.mockResolvedValue(null);
  persistImportReference.mockResolvedValue(undefined);
  const context: G1AgentToolContext = {
    user: OWNER_USER,
    g1CatalogExecutor: { execute } as unknown as Pick<G1CatalogExecutorService, 'execute'>,
    documentsUseCase: {
      getDocumentMetadata,
    } as unknown as Pick<DocumentsUseCase, 'getDocumentMetadata'>,
    resolveImportedDocument,
    persistImportReference,
    deadlineMs: Date.now() + 10_000,
  };
  return { context, execute, getDocumentMetadata, resolveImportedDocument, persistImportReference };
}

describe('executeG1AgentTool', () => {
  it('should import material using trusted document metadata and ignore model-supplied file fields', async () => {
    const { context, execute, getDocumentMetadata, persistImportReference } = createContext();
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
    expect(persistImportReference).toHaveBeenCalledWith({
      documentId: 'doc-1',
      documentName: 'apuntes.pdf',
      operationId: 'op-1',
      statusUrl: '/api/v1/syncnotes/operations/op-1',
      materialId: 'mat-1',
      status: 'succeeded',
      errorCode: null,
      errorMessage: null,
      expiresAt: null,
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

  it('should read material content using the server-resolved materialId and ignore a forged materialId from the model', async () => {
    const { context, execute, resolveImportedDocument } = createContext();
    const document = {
      importId: 'import-1',
      documentId: 'doc-1',
      documentName: 'Apuntes Cálculo.pdf',
      materialId: 'real-material-id',
      status: 'succeeded',
    };
    resolveImportedDocument.mockResolvedValue(document);
    execute.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_CONTENIDO,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.GET,
      resolvedPath: '/api/v1/syncnotes/materials/real-material-id/content',
      status: 200,
      durationMs: 14,
      data: {
        materialId: 'real-material-id',
        title: 'Apuntes Cálculo',
        subjectId: 'INF-101',
        periodId: '2026-1',
        blockCount: 2,
        blocks: [
          { blockId: 'block-2', ordinal: 1, text: 'Integrales definidas.', locator: 'página 2', versionId: 'version-1', versionNumber: 1 },
          { blockId: 'block-1', ordinal: 0, text: 'Límites y derivadas.', locator: 'página 1', versionId: 'version-1', versionNumber: 1 },
        ],
      },
    });

    const result = await executeG1AgentTool(
      {
        name: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
        arguments: { documentId: 'doc-1', materialId: 'forged-material-id' },
      },
      context,
    );

    expect(resolveImportedDocument).toHaveBeenCalledWith('doc-1');
    expect(execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_CONTENIDO,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: OWNER_USER,
      input: { pathParams: { materialId: 'real-material-id' } },
    });
    expect(result.output).toMatchObject({
      document: { documentId: 'doc-1', name: 'Apuntes Cálculo', totalBlocks: 2 },
      content: { complete: true, partial: false, includedBlocks: 2, omittedBlocks: 0 },
      blocks: [
        { ordinal: 0, locator: 'página 1', text: 'Límites y derivadas.', truncated: false },
        { ordinal: 1, locator: 'página 2', text: 'Integrales definidas.', truncated: false },
      ],
    });
    expect(result.consultation?.citations).toHaveLength(2);
    expect(result.consultation?.citations[0]).toMatchObject({
      materialId: 'real-material-id',
      blockId: 'block-1',
      title: 'Apuntes Cálculo',
      locator: 'página 1',
      documentId: 'doc-1',
      excerpt: 'Límites y derivadas.',
    });
    expect(result.consultation?.limitations).toEqual([]);
    expect(result.audit).toEqual({ documentId: 'doc-1', materialId: 'real-material-id' });
  });

  it('should report a partial reading when the material content exceeds the returned character budget', async () => {
    const { context, execute, resolveImportedDocument } = createContext();
    resolveImportedDocument.mockResolvedValue({
      importId: 'import-1',
      documentId: 'doc-1',
      documentName: 'Tesis.pdf',
      materialId: 'mat-long',
      status: 'succeeded',
    });
    execute.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_CONTENIDO,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.GET,
      resolvedPath: '/api/v1/syncnotes/materials/mat-long/content',
      status: 200,
      durationMs: 20,
      data: {
        materialId: 'mat-long',
        title: 'Tesis',
        blockCount: 3,
        blocks: [
          { blockId: 'b1', ordinal: 0, text: 'a'.repeat(120_000) },
          { blockId: 'b2', ordinal: 1, text: 'b'.repeat(120_000) },
          { blockId: 'b3', ordinal: 2, text: 'c'.repeat(120_000) },
        ],
      },
    });

    const result = await executeG1AgentTool(
      { name: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL, arguments: {} },
      context,
    );

    expect(resolveImportedDocument).toHaveBeenCalledWith(undefined);
    expect(result.output).toMatchObject({
      content: { complete: false, partial: true, includedBlocks: 2, omittedBlocks: 1 },
    });
    expect(result.output.blocks).toEqual([
      { ordinal: 0, text: 'a'.repeat(120_000), truncated: false },
      { ordinal: 1, text: 'b'.repeat(80_000), truncated: true },
    ]);
    expect(result.consultation?.limitations).toEqual([
      'Se recuperó una lectura parcial del documento (2 de 3 bloques).',
    ]);
  });

  it('should consult notes with the server-resolved materialId and omit it when allDocuments is requested', async () => {
    const { context, execute, resolveImportedDocument } = createContext();
    resolveImportedDocument.mockResolvedValue({
      importId: 'import-1',
      documentId: 'doc-1',
      documentName: 'Apuntes.pdf',
      materialId: 'mat-real',
      status: 'succeeded',
    });
    execute.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/consultas',
      status: 200,
      durationMs: 10,
      data: {
        answerStatus: 'answered',
        answer: 'Respuesta basada en apuntes.',
        citations: [],
        limitations: [],
      },
    });

    await executeG1AgentTool(
      {
        name: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
        arguments: { question: '¿Qué dice?', materialId: 'forged', documentId: 'doc-1' },
      },
      context,
    );
    expect(execute).toHaveBeenNthCalledWith(1, {
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      callerContext: G1CallerContext.AGENT,
      user: OWNER_USER,
      input: { body: { question: '¿Qué dice?', materialId: 'mat-real' } },
    });

    await executeG1AgentTool(
      {
        name: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
        arguments: { question: '¿Qué dicen todos mis apuntes?', allDocuments: true },
      },
      context,
    );
    expect(execute).toHaveBeenNthCalledWith(2, {
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      callerContext: G1CallerContext.AGENT,
      user: OWNER_USER,
      input: { body: { question: '¿Qué dicen todos mis apuntes?' } },
    });
  });

  it('should map an upstream MATERIAL_NOT_FOUND after rechecking the authorized reference', async () => {
    const { context, execute, resolveImportedDocument } = createContext();
    resolveImportedDocument.mockResolvedValue({
      importId: 'import-1',
      documentId: 'doc-1',
      documentName: 'Apuntes.pdf',
      materialId: 'mat-missing',
      status: 'succeeded',
    });
    execute.mockRejectedValue(
      new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_ERROR, {
        httpStatus: 404,
        details: { upstreamStatus: 404, upstreamCode: 'MATERIAL_NOT_FOUND' },
      }),
    );

    const result = await executeG1AgentTool(
      { name: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL, arguments: {} },
      context,
    );

    expect(resolveImportedDocument).toHaveBeenCalledTimes(2);
    expect(result.output).toEqual({
      error: {
        code: 'MATERIAL_NOT_FOUND',
        message: 'No se pudo consultar el contenido del documento seleccionado en SyncNotes.',
      },
    });
    expect(result.audit).toEqual({ documentId: 'doc-1', materialId: 'mat-missing' });
  });

  it('should preserve source, requiresOnSiteConfirmation, and meta.warnings when querying academic resources', async () => {
    const { context, execute } = createContext();
    const resourcesEnvelope = {
      data: {
        items: [
          {
            resourceId: '00000000-0000-4000-8000-000000000108',
            kind: 'laboratory',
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
            conditions: ['Confirmar disponibilidad presencialmente.'],
            requiresOnSiteConfirmation: true,
            knownExceptions: [],
            source: {
              sourceId: '00000000-0000-4000-8000-000000000105',
              title: 'Guía referencial de laboratorios (fixture)',
              documentId: 'fixture-library-manual-001',
              version: 1,
              reviewedAt: '2026-01-10T14:00:00.000Z',
              validFrom: '2026-01-01',
              validUntil: '2026-12-31',
              validationScope: 'project_review',
            },
          },
        ],
        page: { nextCursor: null },
      },
      meta: {
        requestId: 'req-res-1',
        generatedAt: '2026-12-29T18:00:00.000Z',
        completeness: 'partial',
        warnings: ['UNVERIFIED_SOURCE'],
        missingFields: ['source'],
      },
    };
    execute.mockResolvedValue({
      operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
      service: DelegatedAudience.SYNCACADEMIA,
      method: G1HttpMethod.GET,
      resolvedPath: '/api/v1/syncacademia/recursos?kind=laboratory&campus=Guayana',
      status: 200,
      durationMs: 11,
      data: resourcesEnvelope,
    });

    const result = await executeG1AgentTool(
      {
        name: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
        arguments: { kind: 'laboratory', campus: 'Guayana' },
      },
      context,
    );

    expect(execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
      callerContext: G1CallerContext.AGENT,
      user: OWNER_USER,
      input: { query: { kind: 'laboratory', campus: 'Guayana' } },
    });
    expect(result.output).toEqual(resourcesEnvelope);
    expect(result.output).toMatchObject({
      data: {
        items: [
          {
            weeklyWindows: [
              {
                dayOfWeek: 2,
                startLocalTime: '14:00',
                endLocalTime: '16:00',
                timeZone: 'America/Caracas',
              },
            ],
            requiresOnSiteConfirmation: true,
            source: {
              title: 'Guía referencial de laboratorios (fixture)',
              validFrom: '2026-01-01',
              validUntil: '2026-12-31',
              validationScope: 'project_review',
            },
          },
        ],
      },
      meta: {
        warnings: ['UNVERIFIED_SOURCE'],
      },
    });

    const resourcesTool = G1_AGENT_TOOL_DECLARATIONS.find(
      (tool) => tool.name === G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
    );
    expect(resourcesTool?.description).toContain('weeklyWindows');
    expect(resourcesTool?.description).toContain('dayOfWeek');
    expect(resourcesTool?.description).toContain('horarios de clases personales');
    expect(resourcesTool?.description).toContain('source.title');
    expect(resourcesTool?.description).toContain('project_review');
    expect(resourcesTool?.description).toContain('requiresOnSiteConfirmation');
    expect(resourcesTool?.description).toContain('meta.warnings');
  });

  it('should instruct the model how to obtain a valid reference when document reference is not found', async () => {
    const { context, resolveImportedDocument } = createContext();
    resolveImportedDocument.mockResolvedValue(null);

    const result = await executeG1AgentTool(
      {
        name: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
        arguments: { documentId: 'wrong-ref' },
      },
      context,
    );

    expect(result.output).toMatchObject({
      error: {
        code: 'DOCUMENT_REFERENCE_NOT_FOUND',
        message: expect.stringContaining('syncnotes_listar_materiales'),
      },
    });
    expect(String((result.output.error as { message: string }).message)).toContain(
      'syncnotes_consultar_apuntes',
    );
    expect(String((result.output.error as { message: string }).message)).toContain(
      'No reintentes',
    );

    const readTool = G1_AGENT_TOOL_DECLARATIONS.find(
      (tool) => tool.name === G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
    );
    const consultTool = G1_AGENT_TOOL_DECLARATIONS.find(
      (tool) => tool.name === G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
    );
    expect(readTool?.description).toContain('syncnotes_listar_materiales');
    expect(readTool?.description).toContain('no reintentes');
    expect(consultTool?.description).toContain('syncnotes_listar_materiales');
    expect(consultTool?.description).toContain('no reintentes');
  });

  it('should detect explicit import intent when student uses accent-insensitive Spanish import verbs', () => {
    expect(hasExplicitImportIntent('Importa este archivo a mis apuntes')).toBe(true);
    expect(hasExplicitImportIntent('Incorpora el PDF de cálculo')).toBe(true);
    expect(hasExplicitImportIntent('Agrega mis apuntes de física')).toBe(true);
    expect(hasExplicitImportIntent('Añade este documento')).toBe(true);
    expect(hasExplicitImportIntent('Anade el archivo')).toBe(true);
    expect(hasExplicitImportIntent('Sube este PDF a SyncNotes')).toBe(true);
    expect(hasExplicitImportIntent('Carga este archivo')).toBe(true);
    expect(hasExplicitImportIntent('Guarda este documento en mis apuntes')).toBe(true);
    expect(hasExplicitImportIntent('Resume mis apuntes')).toBe(false);
    expect(hasExplicitImportIntent('¿Qué clases tengo el lunes?')).toBe(false);
  });

  it('should exclude syncnotes_incorporar_material from tool declarations when import is not allowed', () => {
    const disallowed = getAgentToolDeclarations(false).map((tool) => tool.name);
    const allowed = getAgentToolDeclarations(true).map((tool) => tool.name);

    expect(disallowed).not.toContain(G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL);
    expect(allowed).toContain(G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL);
  });

  it('should reject syncnotes_incorporar_material without calling G1 when allowImport is false', async () => {
    const { context, execute, getDocumentMetadata } = createContext();
    context.allowImport = false;

    const result = await executeG1AgentTool(
      {
        name: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        arguments: { documentId: 'doc-1', subjectId: 'INF-101', periodId: '2026-1' },
      },
      context,
    );

    expect(result.output).toEqual({
      error: {
        code: AgentImportGuardErrorCode.IMPORT_INTENT_REQUIRED,
        message:
          AGENT_IMPORT_GUARD_ERROR_MESSAGES[AgentImportGuardErrorCode.IMPORT_INTENT_REQUIRED],
      },
    });
    expect(getDocumentMetadata).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it('should reject importing a document with academic_schedule_import purpose before calling G1', async () => {
    const { context, execute, getDocumentMetadata } = createContext();
    context.allowImport = true;
    getDocumentMetadata.mockResolvedValue({
      documentId: 'doc-schedule-1',
      fileName: 'horario.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 1_024,
      checksumSha256: 'c'.repeat(64),
      purpose: ACADEMIC_SCHEDULE_IMPORT_PURPOSE,
      createdAt: new Date('2026-12-27T15:00:00.000Z'),
      expiresAt: new Date('2027-01-26T15:00:00.000Z'),
    });

    const result = await executeG1AgentTool(
      {
        name: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        arguments: { documentId: 'doc-schedule-1', subjectId: 'INF-101', periodId: '2026-1' },
      },
      context,
    );

    expect(getDocumentMetadata).toHaveBeenCalledWith('doc-schedule-1', OWNER_USER.userId);
    expect(result.output).toEqual({
      error: {
        code: AgentImportGuardErrorCode.SCHEDULE_DOCUMENT_NOT_NOTES,
        message:
          AGENT_IMPORT_GUARD_ERROR_MESSAGES[
            AgentImportGuardErrorCode.SCHEDULE_DOCUMENT_NOT_NOTES
          ],
      },
    });
    expect(execute).not.toHaveBeenCalled();
  });
});
