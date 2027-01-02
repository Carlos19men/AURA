import { Injectable } from '@nestjs/common';
import {
  InstitutionalResourceStatus,
  InstitutionalResourceType,
  ResourceAvailabilityStatus,
  type Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type { AcademicResourceRepositoryPort } from '../../application/ports/academic-resource-repository.port.js';
import type {
  AcademicResourceQueryFilter,
  AcademicResourceRepositoryPage,
  PersistedInstitutionalResourceRecord,
} from '../../domain/academic-resource.types.js';
import { AcademicResourceKind } from '../../domain/syncacademia.enums.js';

const ACTIVE_RESOURCE_STATUSES: InstitutionalResourceStatus[] = [
  InstitutionalResourceStatus.ACTIVE,
  InstitutionalResourceStatus.REQUIRES_CONFIRMATION,
];

const RESOURCE_INCLUDE = {
  source: {
    select: {
      id: true,
      documentId: true,
      createdAt: true,
    },
  },
  availability: {
    where: {
      status: ResourceAvailabilityStatus.ACTIVE,
    },
    orderBy: [{ dayOfWeek: 'asc' }, { opensAt: 'asc' }, { id: 'asc' }],
    include: {
      source: {
        select: {
          id: true,
          documentId: true,
          createdAt: true,
        },
      },
    },
  },
} as const satisfies Prisma.InstitutionalResourceInclude;

type ResourceWithRelations = Prisma.InstitutionalResourceGetPayload<{
  include: typeof RESOURCE_INCLUDE;
}>;

function mapKindToPrismaType(
  kind: AcademicResourceKind,
): InstitutionalResourceType {
  switch (kind) {
    case AcademicResourceKind.LABORATORY:
      return InstitutionalResourceType.LABORATORY;
    case AcademicResourceKind.STUDY_ROOM:
      return InstitutionalResourceType.STUDY_ROOM;
    case AcademicResourceKind.LIBRARY:
    default:
      return InstitutionalResourceType.LIBRARY;
  }
}

/**
 * Prisma-backed read-only repository for guidance-only SyncAcademia
 * institutional resources and their active weekly availability windows.
 */
@Injectable()
export class PrismaAcademicResourceRepository
  implements AcademicResourceRepositoryPort
{
  constructor(private readonly prisma: PrismaService) {}

  async findResources(
    filter: AcademicResourceQueryFilter,
  ): Promise<AcademicResourceRepositoryPage> {
    const andConditions: Prisma.InstitutionalResourceWhereInput[] = [
      {
        status: {
          in: ACTIVE_RESOURCE_STATUSES,
        },
      },
    ];

    if (filter.kind) {
      andConditions.push({
        resourceType: mapKindToPrismaType(filter.kind),
      });
    }

    if (filter.campus) {
      andConditions.push({
        campus: {
          contains: filter.campus,
          mode: 'insensitive',
        },
      });
    }

    if (filter.after) {
      andConditions.push({
        OR: [
          {
            name: {
              gt: filter.after.name,
            },
          },
          {
            name: filter.after.name,
            id: {
              gt: filter.after.id,
            },
          },
        ],
      });
    }

    const where: Prisma.InstitutionalResourceWhereInput = {
      AND: andConditions,
    };

    const rows = await this.prisma.institutionalResource.findMany({
      where,
      include: RESOURCE_INCLUDE,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      ...(filter.capability ? {} : { take: filter.limit + 1 }),
    });

    const filteredRows = filter.capability
      ? this.filterByCapability(rows, filter.capability)
      : rows;

    const hasMore = filteredRows.length > filter.limit;
    const pageRows = hasMore
      ? filteredRows.slice(0, filter.limit)
      : filteredRows;

    return {
      items: pageRows.map((row) => this.toPersistedRecord(row)),
      hasMore,
    };
  }

  private filterByCapability(
    rows: readonly ResourceWithRelations[],
    capability: string,
  ): ResourceWithRelations[] {
    const target = capability.toLowerCase();
    return rows.filter((row) =>
      row.capabilities.some((cap) => cap.toLowerCase().includes(target)),
    );
  }

  private toPersistedRecord(
    row: ResourceWithRelations,
  ): PersistedInstitutionalResourceRecord {
    return {
      id: row.id,
      externalId: row.externalId,
      resourceType: row.resourceType,
      name: row.name,
      campus: row.campus,
      location: row.location,
      capacity: row.capacity,
      capabilities: row.capabilities,
      conditions: row.conditions,
      knownExceptions: row.knownExceptions,
      requiresOnSiteConfirmation: row.requiresOnSiteConfirmation,
      version: row.version,
      sourceId: row.sourceId,
      sourceTitle: row.sourceTitle,
      validationScope: row.validationScope,
      reviewedAt: row.reviewedAt,
      reviewedBy: row.reviewedBy,
      validFrom: row.validFrom,
      validUntil: row.validUntil,
      status: row.status,
      createdAt: row.createdAt,
      source: row.source
        ? {
            id: row.source.id,
            documentId: row.source.documentId,
            createdAt: row.source.createdAt,
          }
        : null,
      availability: row.availability.map((avail) => ({
        id: avail.id,
        dayOfWeek: avail.dayOfWeek,
        opensAt: avail.opensAt,
        closesAt: avail.closesAt,
        timeZone: avail.timeZone,
        validFrom: avail.validFrom,
        validUntil: avail.validUntil,
        extraordinaryWarning: avail.extraordinaryWarning,
        status: avail.status,
        source: avail.source
          ? {
              id: avail.source.id,
              documentId: avail.source.documentId,
              createdAt: avail.source.createdAt,
            }
          : null,
      })),
    };
  }
}
