import { Injectable } from '@nestjs/common';
import {
  InstitutionalResourceStatus,
  InstitutionalResourceType,
  Prisma,
  ReferenceValidationScope,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type {
  ListCurrentResourcesFilter,
  ReferenceIdempotencyRecord,
  ResourceCatalogListResult,
  ResourceCatalogRecord,
  ResourceCatalogRepositoryPort,
  UpsertResourcePersistenceInput,
  UpsertResourcePersistenceResult,
} from '../../application/ports/resource-catalog-repository.port.js';
import type {
  KnownExceptionInput,
  WeeklyWindowInput,
} from '../../domain/resource-catalog.policy.js';
import { toIsoDateString } from '../../domain/resource-catalog.policy.js';
import {
  ResourceKind,
  ValidationScope,
} from '../../domain/syncacademia.enums.js';
import {
  CARACAS_TIME_ZONE,
  RESOURCE_SOURCE_ORIGIN,
} from '../../resource-catalog.constants.js';

const RESOURCE_TYPE_TO_KIND: Record<InstitutionalResourceType, ResourceKind> = {
  [InstitutionalResourceType.LABORATORY]: ResourceKind.LABORATORY,
  [InstitutionalResourceType.LIBRARY]: ResourceKind.LIBRARY,
  [InstitutionalResourceType.STUDY_ROOM]: ResourceKind.STUDY_ROOM,
};

const KIND_TO_RESOURCE_TYPE: Record<ResourceKind, InstitutionalResourceType> = {
  [ResourceKind.LABORATORY]: InstitutionalResourceType.LABORATORY,
  [ResourceKind.LIBRARY]: InstitutionalResourceType.LIBRARY,
  [ResourceKind.STUDY_ROOM]: InstitutionalResourceType.STUDY_ROOM,
};

const PRISMA_SCOPE_TO_DOMAIN: Record<ReferenceValidationScope, ValidationScope> =
  {
    [ReferenceValidationScope.PROJECT_REVIEW]: ValidationScope.PROJECT_REVIEW,
    [ReferenceValidationScope.INSTITUTIONAL_DOCUMENT]:
      ValidationScope.INSTITUTIONAL_DOCUMENT,
  };

const DOMAIN_SCOPE_TO_PRISMA: Record<ValidationScope, ReferenceValidationScope> =
  {
    [ValidationScope.PROJECT_REVIEW]: ReferenceValidationScope.PROJECT_REVIEW,
    [ValidationScope.INSTITUTIONAL_DOCUMENT]:
      ReferenceValidationScope.INSTITUTIONAL_DOCUMENT,
  };

const PRISMA_UNIQUE_VIOLATION_CODE = 'P2002';

type ResourceWithRelations = Prisma.InstitutionalResourceGetPayload<{
  include: { source: true; availability: true };
}>;

/** Prisma-backed repository owning SyncAcademia resource catalog persistence. */
@Injectable()
export class PrismaResourceCatalogRepository implements ResourceCatalogRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async findByExternalId(
    externalId: string,
  ): Promise<ResourceCatalogRecord | null> {
    const row = await this.prisma.institutionalResource.findUnique({
      where: { externalId },
      include: {
        source: true,
        availability: {
          orderBy: [{ dayOfWeek: 'asc' }, { opensAt: 'asc' }],
        },
      },
    });
    return row ? this.mapRowToRecord(row) : null;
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
        const source = await tx.academicSource.create({
          data: {
            sourceType: 'MANUAL',
            documentId: input.sourceDocumentId,
            uploadedBy: input.reviewedBy,
            metadata: {
              origin: RESOURCE_SOURCE_ORIGIN,
              title: input.sourceTitle,
              validationScope: input.validationScope,
              version: input.nextVersion,
            },
          },
        });

        const saved = await this.writeResourceRow(tx, input, source.id);
        if (saved.status !== 'saved') {
          return saved;
        }

        await tx.resourceAvailability.deleteMany({
          where: { resourceId: saved.id },
        });
        if (input.weeklyWindows.length > 0) {
          await tx.resourceAvailability.createMany({
            data: input.weeklyWindows.map((window) => ({
              resourceId: saved.id,
              dayOfWeek: window.dayOfWeek,
              opensAt: this.toSqlTimeDate(window.startLocalTime),
              closesAt: this.toSqlTimeDate(window.endLocalTime),
              timeZone: window.timeZone,
              validFrom: this.toSqlDate(input.validFrom),
              validUntil: input.validUntil
                ? this.toSqlDate(input.validUntil)
                : null,
              extraordinaryWarning: true,
              status: 'ACTIVE',
              sourceId: source.id,
            })),
          });
        }

        await tx.referenceIdempotencyKey.upsert({
          where: { idempotencyKey: input.idempotencyKey },
          create: {
            idempotencyKey: input.idempotencyKey,
            referenceId: input.externalId,
            actorId: input.reviewedBy,
            requestHash: input.requestHash,
            responseVersion: input.nextVersion,
            responseUpdatedAt: saved.updatedAt,
            expiresAt: input.idempotencyExpiresAt,
          },
          update: {
            referenceId: input.externalId,
            actorId: input.reviewedBy,
            requestHash: input.requestHash,
            responseVersion: input.nextVersion,
            responseUpdatedAt: saved.updatedAt,
            expiresAt: input.idempotencyExpiresAt,
          },
        });

        return {
          status: 'saved' as const,
          version: input.nextVersion,
          updatedAt: saved.updatedAt,
        };
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        return { status: 'conflict' };
      }
      throw error;
    }
  }

  async listCurrentResources(
    filter: ListCurrentResourcesFilter,
  ): Promise<ResourceCatalogListResult> {
    const todayDate = this.toSqlDate(toIsoDateString(filter.referenceDate));
    const baseWhere: Prisma.InstitutionalResourceWhereInput = {
      status: { not: InstitutionalResourceStatus.INACTIVE },
      ...(filter.kind
        ? { resourceType: KIND_TO_RESOURCE_TYPE[filter.kind] }
        : {}),
      ...(filter.campus
        ? { campus: { equals: filter.campus, mode: 'insensitive' } }
        : {}),
      ...(filter.capability
        ? { capabilities: { has: filter.capability } }
        : {}),
    };

    const currentWhere: Prisma.InstitutionalResourceWhereInput = {
      ...baseWhere,
      validFrom: { lte: todayDate },
      OR: [{ validUntil: null }, { validUntil: { gte: todayDate } }],
      ...(filter.afterExternalId
        ? { externalId: { gt: filter.afterExternalId } }
        : {}),
    };

    const [rows, excludedExpiredCount] = await Promise.all([
      this.prisma.institutionalResource.findMany({
        where: currentWhere,
        include: {
          source: true,
          availability: {
            where: { status: 'ACTIVE' },
            orderBy: [{ dayOfWeek: 'asc' }, { opensAt: 'asc' }],
          },
        },
        orderBy: { externalId: 'asc' },
        take: filter.limit + 1,
      }),
      this.prisma.institutionalResource.count({
        where: {
          ...baseWhere,
          validUntil: { lt: todayDate },
        },
      }),
    ]);

    const hasMore = rows.length > filter.limit;
    const pageRows = hasMore ? rows.slice(0, filter.limit) : rows;
    return {
      items: pageRows.map((row) => this.mapRowToRecord(row)),
      hasMore,
      excludedExpiredCount,
    };
  }

  private async writeResourceRow(
    tx: Prisma.TransactionClient,
    input: UpsertResourcePersistenceInput,
    sourceId: string,
  ): Promise<
    | { status: 'saved'; id: string; updatedAt: Date }
    | { status: 'conflict' }
    | { status: 'not_found' }
  > {
    const commonData = {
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
      sourceId,
      sourceTitle: input.sourceTitle,
      validationScope: DOMAIN_SCOPE_TO_PRISMA[input.validationScope],
      reviewedAt: input.reviewedAt,
      reviewedBy: input.reviewedBy,
      validFrom: this.toSqlDate(input.validFrom),
      validUntil: input.validUntil ? this.toSqlDate(input.validUntil) : null,
      status: InstitutionalResourceStatus.REQUIRES_CONFIRMATION,
    };

    if (input.expectedVersion === 0) {
      const created = await tx.institutionalResource.create({
        data: {
          externalId: input.externalId,
          ...commonData,
        },
      });
      return { status: 'saved', id: created.id, updatedAt: created.updatedAt };
    }

    const updated = await tx.institutionalResource.updateMany({
      where: {
        externalId: input.externalId,
        version: input.expectedVersion,
      },
      data: commonData,
    });
    if (updated.count === 0) {
      const exists = await tx.institutionalResource.findUnique({
        where: { externalId: input.externalId },
        select: { id: true },
      });
      return exists ? { status: 'conflict' } : { status: 'not_found' };
    }

    const reloaded = await tx.institutionalResource.findUniqueOrThrow({
      where: { externalId: input.externalId },
      select: { id: true, updatedAt: true },
    });
    return { status: 'saved', id: reloaded.id, updatedAt: reloaded.updatedAt };
  }

  private mapRowToRecord(row: ResourceWithRelations): ResourceCatalogRecord {
    const weeklyWindows: WeeklyWindowInput[] = row.availability.map((slot) => ({
      dayOfWeek: slot.dayOfWeek,
      startLocalTime: this.formatSqlTime(slot.opensAt),
      endLocalTime: this.formatSqlTime(slot.closesAt),
      timeZone: slot.timeZone || CARACAS_TIME_ZONE,
    }));

    return {
      id: row.id,
      externalId: row.externalId,
      kind: RESOURCE_TYPE_TO_KIND[row.resourceType],
      name: row.name,
      campus: row.campus,
      location: row.location ?? '',
      capacity: row.capacity,
      capabilities: row.capabilities,
      weeklyWindows,
      conditions: row.conditions,
      requiresOnSiteConfirmation: true,
      knownExceptions: this.parseKnownExceptions(row.knownExceptions),
      version: row.version,
      updatedAt: row.updatedAt,
      source: {
        sourceId: row.sourceId ?? row.id,
        title: row.sourceTitle,
        documentId: row.source?.documentId ?? null,
        version: row.version,
        reviewedAt: row.reviewedAt,
        validFrom: toIsoDateString(row.validFrom),
        validUntil: row.validUntil ? toIsoDateString(row.validUntil) : null,
        validationScope: PRISMA_SCOPE_TO_DOMAIN[row.validationScope],
      },
    };
  }

  private parseKnownExceptions(value: Prisma.JsonValue): KnownExceptionInput[] {
    if (!Array.isArray(value)) {
      return [];
    }

    return value.flatMap((entry) => {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        return [];
      }
      const record = entry as Record<string, unknown>;
      if (
        typeof record.startAt === 'string' &&
        typeof record.endAt === 'string' &&
        typeof record.reason === 'string'
      ) {
        return [
          {
            startAt: record.startAt,
            endAt: record.endAt,
            reason: record.reason,
          },
        ];
      }
      return [];
    });
  }

  private toSqlDate(isoDate: string): Date {
    return new Date(`${isoDate}T00:00:00.000Z`);
  }

  private toSqlTimeDate(localTime: string): Date {
    return new Date(`1970-01-01T${localTime}:00.000Z`);
  }

  private formatSqlTime(value: Date): string {
    return value.toISOString().slice(11, 16);
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === PRISMA_UNIQUE_VIOLATION_CODE
    );
  }
}
