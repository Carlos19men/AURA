import { Injectable } from '@nestjs/common';
import {
  AcademicSourceType,
  InstitutionalResourceStatus,
  InstitutionalResourceType,
  Prisma,
  ResourceAvailabilityStatus,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type {
  LaboratoryAvailabilityRepositoryPort,
  ReplaceLaboratoryAvailabilityInput,
  ReplaceLaboratoryAvailabilityResult,
} from '../../application/ports/laboratory-availability-repository.port.js';
import {
  LABORATORY_AVAILABILITY_SOURCE_ORIGIN,
  LABORATORY_AVAILABILITY_SOURCE_TITLE,
} from '../../laboratory-availability.constants.js';
import { ResourceValidationScope } from '../../domain/syncacademia.enums.js';

/** Prisma repository atomically upserting laboratory resources and free availability slots. */
@Injectable()
export class PrismaLaboratoryAvailabilityRepository
  implements LaboratoryAvailabilityRepositoryPort
{
  constructor(private readonly prisma: PrismaService) {}

  async replaceLaboratories(
    input: ReplaceLaboratoryAvailabilityInput,
  ): Promise<ReplaceLaboratoryAvailabilityResult> {
    return this.prisma.$transaction(async (tx) => {
      const source = await tx.academicSource.create({
        data: {
          sourceType: AcademicSourceType.MANUAL,
          uploadedBy: input.actorId,
          checksum: input.checksumSha256,
          metadata: {
            origin: LABORATORY_AVAILABILITY_SOURCE_ORIGIN,
            fileName: input.fileName,
            laboratoryCount: input.laboratories.length,
          },
        },
        select: { id: true },
      });

      const validFromDate = new Date(
        `${input.reviewedAt.toISOString().slice(0, 10)}T00:00:00.000Z`,
      );
      let freeWindowsCount = 0;
      let exceptionsCount = 0;

      for (const lab of input.laboratories) {
        const existing = await tx.institutionalResource.findFirst({
          where: {
            OR: [
              { externalId: lab.externalId },
              {
                resourceType: InstitutionalResourceType.LABORATORY,
                name: lab.name,
                campus: lab.campus,
              },
            ],
          },
          select: { id: true, version: true },
        });

        const baseData = {
          resourceType: InstitutionalResourceType.LABORATORY,
          name: lab.name,
          campus: lab.campus,
          knownExceptions:
            lab.knownExceptions as unknown as Prisma.InputJsonValue,
          requiresOnSiteConfirmation: true,
          sourceId: source.id,
          sourceTitle: LABORATORY_AVAILABILITY_SOURCE_TITLE,
          validationScope: ResourceValidationScope.PROJECT_REVIEW,
          reviewedAt: input.reviewedAt,
          reviewedBy: input.actorId,
          validFrom: validFromDate,
          status: InstitutionalResourceStatus.ACTIVE,
        };

        const resourceId = existing
          ? (
              await tx.institutionalResource.update({
                where: { id: existing.id },
                data: { ...baseData, version: existing.version + 1 },
                select: { id: true },
              })
            ).id
          : (
              await tx.institutionalResource.create({
                data: { ...baseData, externalId: lab.externalId, version: 1 },
                select: { id: true },
              })
            ).id;

        await tx.resourceAvailability.deleteMany({ where: { resourceId } });
        if (lab.freeWindows.length > 0) {
          await tx.resourceAvailability.createMany({
            data: lab.freeWindows.map((window) => ({
              resourceId,
              dayOfWeek: window.dayOfWeek,
              opensAt: new Date(`1970-01-01T${window.startLocalTime}:00.000Z`),
              closesAt: new Date(`1970-01-01T${window.endLocalTime}:00.000Z`),
              timeZone: window.timeZone,
              validFrom: validFromDate,
              extraordinaryWarning: false,
              status: ResourceAvailabilityStatus.ACTIVE,
              sourceId: source.id,
            })),
          });
        }

        freeWindowsCount += lab.freeWindows.length;
        exceptionsCount += lab.knownExceptions.length;
      }

      return {
        updatedLaboratories: input.laboratories.length,
        freeWindowsCount,
        exceptionsCount,
      };
    });
  }
}
