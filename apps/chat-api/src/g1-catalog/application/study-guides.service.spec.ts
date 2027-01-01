import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import type { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import type { LlmProviderPort } from '../../providers/application/llm-provider.port.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import { StudyGuideError, StudyGuideErrorCode } from '../domain/study-guide.constants.js';
import { G1CatalogErrorCode } from '../g1-catalog.constants.js';
import type { G1CatalogExecutorService } from './g1-catalog-executor.service.js';
import { StudyGuidesService } from './study-guides.service.js';

const testUser: AuthenticatedUser = {
  userId: 'user-1',
  email: 'student@est.ucab.edu.ve',
  displayName: 'Ana Student',
  role: ChatUserRole.USER,
  sessionId: 'sess-1',
};

function createSut() {
  const g1CatalogExecutor = {
    execute: vi.fn(),
  } as unknown as G1CatalogExecutorService;
  const documentsUseCase = {
    uploadDocument: vi.fn(),
    getDocumentContent: vi.fn(),
  } as unknown as DocumentsUseCase;
  const llmProvider = {
    generateResponse: vi.fn(),
  } as unknown as LlmProviderPort;
  const service = new StudyGuidesService(g1CatalogExecutor, documentsUseCase, llmProvider);
  return { service, g1CatalogExecutor, documentsUseCase, llmProvider };
}

describe('StudyGuidesService', () => {
  it('should reject with 404 when a requested material is unreadable', async () => {
    const { service, g1CatalogExecutor, llmProvider } = createSut();
    vi.mocked(g1CatalogExecutor.execute).mockRejectedValueOnce(
      new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_ERROR, 'Forbidden', 404),
    );

    await expect(
      service.generateStudyGuide({
        user: testUser,
        materialIds: ['mat-secret'],
      }),
    ).rejects.toMatchObject({
      code: StudyGuideErrorCode.STUDY_GUIDE_MATERIAL_NOT_FOUND,
      httpStatus: 404,
    } satisfies Partial<StudyGuideError>);

    expect(llmProvider.generateResponse).not.toHaveBeenCalled();
  });

  it('should generate and persist a private markdown study guide when materials are readable', async () => {
    const { service, g1CatalogExecutor, documentsUseCase, llmProvider } = createSut();
    vi.mocked(g1CatalogExecutor.execute).mockResolvedValueOnce({
      data: {
        title: 'Clase 1',
        contributorName: 'Ana',
        blocks: [{ text: 'Definicion de serverless y ejemplos.' }],
      },
      meta: {},
    } as never);
    vi.mocked(llmProvider.generateResponse).mockResolvedValueOnce({
      text: '# Guia de estudio\n\n## Resumen consolidado\nContenido.',
    } as never);
    vi.mocked(documentsUseCase.uploadDocument).mockResolvedValueOnce({
      documentId: 'doc-guide-1',
      fileName: 'Guia-de-estudio.md',
    } as never);

    const result = await service.generateStudyGuide({
      user: testUser,
      materialIds: ['mat-1'],
      title: 'Guia de estudio',
    });

    expect(result.documentId).toBe('doc-guide-1');
    expect(result.truncated).toBe(false);
    expect(result.sources).toEqual([
      { materialId: 'mat-1', title: 'Clase 1', contributorName: 'Ana' },
    ]);
    expect(documentsUseCase.uploadDocument).toHaveBeenCalledTimes(1);
  });
});
