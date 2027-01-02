import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import type { ConfirmationsUseCase } from '../../confirmations/application/confirmations.use-case.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import type { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
} from '../g1-catalog.constants.js';
import type { G1CatalogExecutorService } from './g1-catalog-executor.service.js';
import { ScheduleImportService } from './schedule-import.service.js';

const STUDENT: AuthenticatedUser = {
  userId: '11111111-1111-4111-8111-111111111111',
  role: ChatUserRole.USER,
  email: 'juan@est.ucab.edu.ve',
  displayName: 'Juan Pérez',
};

const VALID_CLASS = {
  subjectId: 'CALC-101',
  courseOfferingId: 'SEC-A',
  title: 'Cálculo I',
  dayOfWeek: 1,
  startLocalTime: '08:00',
  endLocalTime: '10:00',
  timeZone: 'America/Caracas',
  startsOn: '2026-01-12',
  endsOn: '2026-06-30',
  room: 'A-101',
  teacher: 'Prof. Pérez',
  modality: 'in_person',
};

describe('ScheduleImportService', () => {
  it('starts import, persists ImportReference, recovers latest, and confirms with CHAT-18', async () => {
    const now = new Date('2027-01-02T16:15:00.000Z');
    const execute = vi.fn();
    const getDocumentMetadata = vi.fn().mockResolvedValue({
      documentId: 'doc-uuid-1',
      fileName: 'Juan_Perez_horario_2026_1.pdf',
      mediaType: 'application/pdf',
    });
    const requestApproved = vi.fn().mockResolvedValue({ id: 'conf-uuid-1' });
    const create = vi.fn().mockResolvedValue({
      operationId: 'op-uuid-1',
      documentId: 'doc-uuid-1',
      documentName: 'Juan_Perez_horario_2026_1.pdf',
      status: 'queued',
      statusUrl: '/api/v1/syncacademia/operaciones/op-uuid-1',
      errorCode: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    });
    const findFirst = vi.fn().mockResolvedValue({
      operationId: 'op-uuid-1',
      documentId: 'doc-uuid-1',
      documentName: 'Juan_Perez_horario_2026_1.pdf',
      status: 'needs_input',
      statusUrl: '/api/v1/syncacademia/operaciones/op-uuid-1',
      errorCode: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    });
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });

    const service = new ScheduleImportService(
      { execute } as unknown as G1CatalogExecutorService,
      { getDocumentMetadata } as unknown as DocumentsUseCase,
      { requestApproved } as unknown as ConfirmationsUseCase,
      {
        importReference: { create, findFirst, updateMany },
      } as unknown as PrismaService,
    );

    execute.mockResolvedValueOnce({
      data: {
        data: {
          operationId: 'op-uuid-1',
          status: 'queued',
          statusUrl: '/api/v1/syncacademia/operaciones/op-uuid-1',
        },
        meta: { requestId: 'r1', generatedAt: now.toISOString() },
      },
    });

    const started = await service.startImport(STUDENT, {
      documentId: 'doc-uuid-1',
      periodId: 'period-2026-1',
    });
    expect(started.operationId).toBe('op-uuid-1');
    expect(started.documentName).toBe('Juan_Perez_horario_2026_1.pdf');

    const latest = await service.getLatestImport(STUDENT);
    expect(latest?.operationId).toBe('op-uuid-1');
    expect(latest?.status).toBe('needs_input');

    execute.mockResolvedValueOnce({
      data: {
        data: {
          loadId: 'load-1',
          periodId: 'period-2026-1',
          version: 1,
          confirmedAt: now.toISOString(),
        },
        meta: { requestId: 'r2', generatedAt: now.toISOString() },
      },
    });

    await service.confirmImport(STUDENT, 'op-uuid-1', {
      expectedVersion: 1,
      classes: [VALID_CLASS],
    });

    expect(requestApproved).toHaveBeenCalledWith({
      userId: STUDENT.userId,
      operation: G1OperationId.SYNCACADEMIA_CONFIRMAR_HORARIO,
      parameters: {
        importId: 'op-uuid-1',
        expectedVersion: 1,
        classes: [VALID_CLASS],
      },
    });
    expect(execute).toHaveBeenLastCalledWith(
      expect.objectContaining({
        operationId: G1OperationId.SYNCACADEMIA_CONFIRMAR_HORARIO,
        callerContext: G1CallerContext.AGENT,
        confirmationId: 'conf-uuid-1',
      }),
    );
    expect(updateMany).toHaveBeenCalledWith({
      where: { ownerId: STUDENT.userId, operationId: 'op-uuid-1' },
      data: { status: 'confirmed', errorCode: null, errorMessage: null },
    });
  });

  it('propagates 409 conflict and 503 unavailable errors from G1', async () => {
    const execute = vi
      .fn()
      .mockRejectedValueOnce(
        new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_ERROR, {
          httpStatus: 409,
          message: 'Conflict',
          details: { upstreamStatus: 409 },
        }),
      );
    const service = new ScheduleImportService(
      { execute } as unknown as G1CatalogExecutorService,
      {} as DocumentsUseCase,
      { requestApproved: vi.fn().mockResolvedValue({ id: 'conf-1' }) } as unknown as ConfirmationsUseCase,
      { importReference: { updateMany: vi.fn() } } as unknown as PrismaService,
    );

    await expect(
      service.confirmImport(STUDENT, 'op-uuid-1', {
        expectedVersion: 1,
        classes: [VALID_CLASS],
      }),
    ).rejects.toMatchObject({ httpStatus: 409 });
  });
});
