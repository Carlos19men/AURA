import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { ConfirmationsUseCase } from '../../confirmations/application/confirmations.use-case.js';
import { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  G1CallerContext,
  G1OperationId,
} from '../g1-catalog.constants.js';
import type {
  ConfirmScheduleImportDto,
  StartScheduleImportDto,
} from '../presentation/dto/schedule-import.dto.js';
import { G1CatalogExecutorService } from './g1-catalog-executor.service.js';

const SCHEDULE_IMPORT_SERVICE = 'g1.syncacademia';

/** Public summary of a tracked schedule import reference stored in chat-api. */
export interface ScheduleImportReferenceSummary {
  operationId: string;
  documentId: string;
  documentName: string;
  status: string;
  statusUrl: string;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Orchestrates schedule import, status polling, draft retrieval, and CHAT-18
 * confirmed submission through the closed Grupo 1 catalog while persisting
 * `ImportReference` rows so page reloads recover the same import.
 */
@Injectable()
export class ScheduleImportService {
  constructor(
    private readonly g1CatalogExecutor: G1CatalogExecutorService,
    private readonly documentsUseCase: DocumentsUseCase,
    private readonly confirmations: ConfirmationsUseCase,
    private readonly prisma: PrismaService,
  ) {}

  /** Verifies document ownership, starts G1 schedule import, and tracks it locally. */
  async startImport(
    user: AuthenticatedUser,
    dto: StartScheduleImportDto,
  ): Promise<ScheduleImportReferenceSummary & { periodId: string }> {
    const document = await this.documentsUseCase.getDocumentMetadata(
      dto.documentId,
      user.userId,
    );

    const execution = await this.g1CatalogExecutor.execute<{
      data: { operationId: string; status: string; statusUrl: string };
    }>({
      operationId: G1OperationId.SYNCACADEMIA_IMPORTAR_HORARIO,
      callerContext: G1CallerContext.AGENT,
      user,
      idempotencyKey: randomUUID(),
      input: {
        body: {
          documentId: document.documentId,
          periodId: dto.periodId,
          purpose: 'academic_schedule_import',
          declaredFormat: document.mediaType,
        },
      },
    });

    const { operationId, status, statusUrl } = execution.data.data;
    const saved = await this.prisma.importReference.create({
      data: {
        ownerId: user.userId,
        conversationId: dto.conversationId ?? null,
        documentId: document.documentId,
        documentName: document.fileName,
        service: SCHEDULE_IMPORT_SERVICE,
        operationId,
        statusUrl,
        status,
      },
    });

    return {
      operationId: saved.operationId,
      documentId: saved.documentId,
      documentName: saved.documentName,
      status: saved.status,
      statusUrl: saved.statusUrl,
      errorCode: saved.errorCode,
      errorMessage: saved.errorMessage,
      createdAt: saved.createdAt.toISOString(),
      updatedAt: saved.updatedAt.toISOString(),
      periodId: dto.periodId,
    };
  }

  /** Returns the authenticated student's most recent schedule import reference. */
  async getLatestImport(
    user: AuthenticatedUser,
  ): Promise<ScheduleImportReferenceSummary | null> {
    const row = await this.prisma.importReference.findFirst({
      where: {
        ownerId: user.userId,
        service: SCHEDULE_IMPORT_SERVICE,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!row) {
      return null;
    }

    return {
      operationId: row.operationId,
      documentId: row.documentId,
      documentName: row.documentName,
      status: row.status,
      statusUrl: row.statusUrl,
      errorCode: row.errorCode,
      errorMessage: row.errorMessage,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** Polls G1 operation status and synchronizes the local `ImportReference` row. */
  async getOperationStatus(
    user: AuthenticatedUser,
    operationId: string,
  ): Promise<Record<string, unknown>> {
    const execution = await this.g1CatalogExecutor.execute<{
      data: {
        status: string;
        confirmed?: boolean;
        errorCode: string | null;
        errorMessage: string | null;
      };
      meta: Record<string, unknown>;
    }>({
      operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_OPERACION,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user,
      input: { pathParams: { operationId } },
    });

    const payload = execution.data;
    const statusToStore = payload.data.confirmed ? 'confirmed' : payload.data.status;
    await this.prisma.importReference.updateMany({
      where: { ownerId: user.userId, operationId },
      data: {
        status: statusToStore,
        errorCode: payload.data.errorCode,
        errorMessage: payload.data.errorMessage,
      },
    });

    return { data: payload.data, meta: payload.meta };
  }

  /** Reads the unconfirmed editable schedule draft from Grupo 1. */
  async getImportDraft(
    user: AuthenticatedUser,
    importId: string,
  ): Promise<Record<string, unknown>> {
    const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
      operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_EXTRACCION,
      callerContext: G1CallerContext.AGENT,
      user,
      input: { pathParams: { importId } },
    });
    return { data: execution.data.data, meta: execution.data.meta };
  }

  /** Creates a single-use CHAT-18 confirmation bound to the edited payload and confirms in G1. */
  async confirmImport(
    user: AuthenticatedUser,
    importId: string,
    dto: ConfirmScheduleImportDto,
  ): Promise<Record<string, unknown>> {
    const body = {
      expectedVersion: dto.expectedVersion,
      classes: dto.classes,
    };
    const confirmation = await this.confirmations.requestApproved({
      userId: user.userId,
      operation: G1OperationId.SYNCACADEMIA_CONFIRMAR_HORARIO,
      parameters: { importId, ...body },
    });

    const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
      operationId: G1OperationId.SYNCACADEMIA_CONFIRMAR_HORARIO,
      callerContext: G1CallerContext.AGENT,
      user,
      idempotencyKey: randomUUID(),
      confirmationId: confirmation.id,
      input: {
        pathParams: { importId },
        body,
      },
    });

    await this.prisma.importReference.updateMany({
      where: { ownerId: user.userId, operationId: importId },
      data: { status: 'confirmed', errorCode: null, errorMessage: null },
    });

    return { data: execution.data.data, meta: execution.data.meta };
  }
}
