import { Injectable } from '@nestjs/common';
import {
  AcademicSourceType,
  InstitutionalResourceStatus,
  InstitutionalResourceType,
  Prisma,
  ResourceAvailabilityStatus,
} from '@prisma/client';
import { UUID_V1_TO_V5_PATTERN } from '../../../common/constants/http.constants.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { AcademicEventType } from '../../academic-event.constants.js';
import {
  ResourceWriteStatus,
  type ReferenceIdempotencyRecord,
  type ResourceCatalogRepositoryPort,
  type ResourceVersionRecord,
  type UpsertResourcePersistenceInput,
  type UpsertResourcePersistenceResult,
} from '../../application/ports/resource-catalog-repository.port.js';
import { AcademicResourceKind } from '../../domain/syncacademia.enums.js';
import {
  NEW_REFERENCE_VERSION,
  RESOURCE_SOURCE_ORIGIN,
} from '../../resource-catalog.constants.js';
import { recordAcademicEvent } from './academic-event-outbox.writer.js';

const KIND_TO_RESOURCE_TYPE: Record<
  AcademicResourceKind,
  InstitutionalResourceType
> = {
  [AcademicResourceKind.LABORATORY]: InstitutionalResourceType.LABORATORY,
  [AcademicResourceKind.LIBRARY]: InstitutionalResourceType.LIBRARY,
  [AcademicResourceKind.STUDY_ROOM]: InstitutionalResourceType.STUDY_ROOM,
};

const PRISMA_UNIQUE_VIOLATION_CODE = 'P2002';

type ResourceRowWriteResult =
  | { status: typeof ResourceWriteStatus.SAVED; id: string }
  | { status: typeof ResourceWriteStatus.CONFLICT }
  | { status: typeof ResourceWriteStatus.NOT_FOUND };

/** Prisma-backed repository owning SyncAcademia resource catalog writes. */
@Injectable()
export class PrismaResourceCatalogRepository implements ResourceCatalogRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  findByReferenceId(
    referenceId: string,
  ): Promise<ResourceVersionRecord | null> {
    return this.findVersion(this.prisma, referenceId);
  }

  async findIdempotencyRecord(
    idempotencyKey: string,
  ): Promise<ReferenceIdempotencyRecord | null> {
    const row = await this.prisma.referenceIdempotencyKey.findUnique({
      where: { idempotencyKey },
    });
    if (!row || row.expiresAt.getTime() <= Date.now()) {
      return null;
    }

    return {
      idempotencyKey: row.idempotencyKey,
      referenceId: row.referenceId,
      actorId: row.actorId,
      requestHash: row.requestHash,
      responseVersion: row.responseVersion,
      responseUpdatedAt: row.responseUpdatedAt,
      expiresAt: row.expiresAt,
    };
  }

  async upsertResourceReference(
    input: UpsertResourcePersistenceInput,
  ): Promise<UpsertResourcePersistenceResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // The version guard runs first so a rejected write leaves no rows behind.
        const written = await this.writeResourceRow(tx, input);
        if (written.status !== ResourceWriteStatus.SAVED) {
          return written;
        }

        const sourceId = await this.createSource(tx, input);
        const { updatedAt } = await tx.institutionalResource.update({
          where: { id: written.id },
          data: { sourceId },
          select: { updatedAt: true },
        });
        await this.replaceAvailability(tx, input, written.id, sourceId);
        await this.saveIdempotencyKey(tx, input, updatedAt);
        await recordAcademicEvent(tx, {
          eventType: AcademicEventType.RESOURCE_UPDATED,
          resourceId: input.referenceId,
          resourceVersion: input.nextVersion,
          correlationId: input.correlationId,
          ownerExternalId: null,
          operationId: null,
          occurredAt: updatedAt,
        });

        return {
          status: ResourceWriteStatus.SAVED,
          version: input.nextVersion,
          updatedAt,
        };
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        return { status: ResourceWriteStatus.CONFLICT };
      }
      throw error;
    }
  }

  /**
   * Resources created before external ids existed are addressed by their primary
   * key, which is the `resourceId` that the public listing returns for them.
   */
  private findVersion(
    client: Prisma.TransactionClient,
    referenceId: string,
  ): Promise<ResourceVersionRecord | null> {
    const matchers: Prisma.InstitutionalResourceWhereInput[] = [
      { externalId: referenceId },
    ];
    if (UUID_V1_TO_V5_PATTERN.test(referenceId)) {
      matchers.push({ id: referenceId, externalId: null });
    }

    return client.institutionalResource.findFirst({
      where: { OR: matchers },
      select: { id: true, version: true },
    });
  }

  private async writeResourceRow(
    tx: Prisma.TransactionClient,
    input: UpsertResourcePersistenceInput,
  ): Promise<ResourceRowWriteResult> {
    const data = this.toResourceData(input);

    if (input.expectedVersion === NEW_REFERENCE_VERSION) {
      const created = await tx.institutionalResource.create({
        data: { externalId: input.referenceId, ...data },
        select: { id: true },
      });
      return { status: ResourceWriteStatus.SAVED, id: created.id };
    }

    const existing = await this.findVersion(tx, input.referenceId);
    if (!existing) {
      return { status: ResourceWriteStatus.NOT_FOUND };
    }

    const updated = await tx.institutionalResource.updateMany({
      where: { id: existing.id, version: input.expectedVersion },
      data,
    });
    return updated.count === 0
      ? { status: ResourceWriteStatus.CONFLICT }
      : { status: ResourceWriteStatus.SAVED, id: existing.id };
  }

  private toResourceData(input: UpsertResourcePersistenceInput) {
    return {
      resourceType: KIND_TO_RESOURCE_TYPE[input.kind],
      name: input.name,
      campus: input.campus,
      location: input.location,
      capacity: input.capacity,
      capabilities: input.capabilities,
      conditions: input.conditions,
      knownExceptions:
        input.knownExceptions as unknown as Prisma.InputJsonValue,
      requiresOnSiteConfirmation: true,
      version: input.nextVersion,
      sourceTitle: input.sourceTitle,
      validationScope: input.validationScope,
      reviewedAt: input.reviewedAt,
      reviewedBy: input.reviewedBy,
      validFrom: this.toSqlDate(input.validFrom),
      validUntil: input.validUntil ? this.toSqlDate(input.validUntil) : null,
      status: InstitutionalResourceStatus.REQUIRES_CONFIRMATION,
    };
  }

  private async createSource(
    tx: Prisma.TransactionClient,
    input: UpsertResourcePersistenceInput,
  ): Promise<string> {
    const source = await tx.academicSource.create({
      data: {
        sourceType: AcademicSourceType.MANUAL,
        documentId: input.sourceDocumentId,
        uploadedBy: input.reviewedBy,
        metadata: {
          origin: RESOURCE_SOURCE_ORIGIN,
          title: input.sourceTitle,
          validationScope: input.validationScope,
          version: input.nextVersion,
        },
      },
      select: { id: true },
    });
    return source.id;
  }

  private async replaceAvailability(
    tx: Prisma.TransactionClient,
    input: UpsertResourcePersistenceInput,
    resourceId: string,
    sourceId: string,
  ): Promise<void> {
    await tx.resourceAvailability.deleteMany({ where: { resourceId } });
    await tx.resourceAvailability.createMany({
      data: input.weeklyWindows.map((window) => ({
        resourceId,
        dayOfWeek: window.dayOfWeek,
        opensAt: this.toSqlTimeDate(window.startLocalTime),
        closesAt: this.toSqlTimeDate(window.endLocalTime),
        timeZone: window.timeZone,
        validFrom: this.toSqlDate(input.validFrom),
        validUntil: input.validUntil ? this.toSqlDate(input.validUntil) : null,
        extraordinaryWarning: true,
        status: ResourceAvailabilityStatus.ACTIVE,
        sourceId,
      })),
    });
  }

  private async saveIdempotencyKey(
    tx: Prisma.TransactionClient,
    input: UpsertResourcePersistenceInput,
    updatedAt: Date,
  ): Promise<void> {
    const { idempotencyKey } = input;
    await tx.referenceIdempotencyKey.deleteMany({
      where: { idempotencyKey, expiresAt: { lte: new Date() } },
    });
    // A live key hits the unique index, which rolls the whole write back.
    await tx.referenceIdempotencyKey.create({
      data: {
        idempotencyKey,
        referenceId: input.referenceId,
        actorId: input.reviewedBy,
        requestHash: input.requestHash,
        responseVersion: input.nextVersion,
        responseUpdatedAt: updatedAt,
        expiresAt: input.idempotencyExpiresAt,
      },
    });
  }

  private toSqlDate(isoDate: string): Date {
    return new Date(`${isoDate}T00:00:00.000Z`);
  }

  private toSqlTimeDate(localTime: string): Date {
    return new Date(`1970-01-01T${localTime}:00.000Z`);
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === PRISMA_UNIQUE_VIOLATION_CODE
    );
  }
}
