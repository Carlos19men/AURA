import { Injectable } from '@nestjs/common';
import {
  AcademicClassModality,
  AcademicEvaluationState as PrismaEvaluationState,
  AcademicLoadStatus,
} from '@prisma/client';
import { UUID_V1_TO_V5_PATTERN } from '../../../common/constants/http.constants.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type { AgendaRepositoryPort } from '../../application/ports/agenda-repository.port.js';
import type {
  PersistedAcademicDateReference,
  PersistedActiveAcademicLoad,
  PersistedAgendaPeriod,
} from '../../domain/agenda.types.js';
import type { PersistedAcademicEvaluation } from '../../domain/evaluation-query.types.js';
import {
  AcademicEvaluationState,
  ScheduleClassModality,
} from '../../domain/syncacademia.enums.js';

const PRISMA_EVALUATION_STATE_TO_DOMAIN: Record<
  PrismaEvaluationState,
  AcademicEvaluationState
> = {
  [PrismaEvaluationState.SCHEDULED]: AcademicEvaluationState.SCHEDULED,
  [PrismaEvaluationState.CANCELLED]: AcademicEvaluationState.CANCELLED,
};

const PRISMA_MODALITY_TO_DOMAIN: Record<
  AcademicClassModality,
  ScheduleClassModality
> = {
  [AcademicClassModality.IN_PERSON]: ScheduleClassModality.IN_PERSON,
  [AcademicClassModality.ONLINE]: ScheduleClassModality.ONLINE,
  [AcademicClassModality.HYBRID]: ScheduleClassModality.HYBRID,
  [AcademicClassModality.UNKNOWN]: ScheduleClassModality.UNKNOWN,
};

/**
 * Prisma-backed read-only repository returning academic periods and the
 * caller's active confirmed academic load without exposing drafts or
 * superseded versions.
 */
@Injectable()
export class PrismaAgendaRepository implements AgendaRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async findAcademicPeriodByIdentifier(
    identifier: string,
  ): Promise<PersistedAgendaPeriod | null> {
    const idFilter = UUID_V1_TO_V5_PATTERN.test(identifier)
      ? [{ id: identifier }]
      : [];

    return this.prisma.academicPeriod.findFirst({
      where: {
        OR: [{ externalId: identifier }, { name: identifier }, ...idFilter],
      },
      select: {
        id: true,
        externalId: true,
        startsAt: true,
        endsAt: true,
      },
    });
  }

  async findActiveAcademicLoad(
    ownerExternalId: string,
    periodId: string,
  ): Promise<PersistedActiveAcademicLoad | null> {
    const load = await this.prisma.academicLoad.findFirst({
      where: {
        owner: {
          externalId: ownerExternalId,
        },
        periodId,
        status: AcademicLoadStatus.ACTIVE,
      },
      orderBy: { version: 'desc' },
      select: {
        id: true,
        version: true,
        confirmedAt: true,
        source: {
          select: {
            id: true,
            documentId: true,
          },
        },
        classes: {
          orderBy: { ordinal: 'asc' },
          select: {
            id: true,
            subjectId: true,
            courseOfferingId: true,
            title: true,
            dayOfWeek: true,
            startLocalTime: true,
            endLocalTime: true,
            timeZone: true,
            startsOn: true,
            endsOn: true,
            room: true,
            teacher: true,
            modality: true,
          },
        },
      },
    });

    if (!load) {
      return null;
    }

    return {
      loadId: load.id,
      version: load.version,
      confirmedAt: load.confirmedAt,
      sourceId: load.source.id,
      sourceDocumentId: load.source.documentId,
      classes: load.classes.map((entry) => ({
        id: entry.id,
        subjectId: entry.subjectId,
        courseOfferingId: entry.courseOfferingId,
        title: entry.title,
        dayOfWeek: entry.dayOfWeek,
        startLocalTime: entry.startLocalTime,
        endLocalTime: entry.endLocalTime,
        timeZone: entry.timeZone,
        startsOn: entry.startsOn,
        endsOn: entry.endsOn,
        room: entry.room,
        teacher: entry.teacher,
        modality: PRISMA_MODALITY_TO_DOMAIN[entry.modality],
      })),
    };
  }

  async findAcademicDatesOverlapping(
    from: Date,
    to: Date,
  ): Promise<PersistedAcademicDateReference[]> {
    return this.prisma.academicDateReference.findMany({
      where: {
        startAt: { lt: to },
        endAt: { gt: from },
      },
      orderBy: [{ startAt: 'asc' }, { externalId: 'asc' }],
      select: {
        externalId: true,
        title: true,
        startAt: true,
        endAt: true,
        campus: true,
        nonTeaching: true,
        sourceExternalId: true,
        sourceTitle: true,
        sourceDocumentId: true,
        sourceVersion: true,
        validationScope: true,
        reviewedAt: true,
        validFrom: true,
        validUntil: true,
      },
    });
  }

  async findAcademicEvaluationsForSubjects(
    periodExternalId: string,
    subjectIds: readonly string[],
    from: Date,
    to: Date,
  ): Promise<Array<PersistedAcademicEvaluation & { dueAt: Date }>> {
    if (subjectIds.length === 0) {
      return [];
    }

    const rows = await this.prisma.academicEvaluation.findMany({
      where: {
        periodId: periodExternalId,
        subjectId: { in: [...subjectIds] },
        dueAt: { gte: from, lt: to },
      },
      orderBy: [{ dueAt: 'asc' }, { externalId: 'asc' }],
      select: {
        externalId: true,
        subjectId: true,
        courseOfferingId: true,
        periodId: true,
        title: true,
        dueAt: true,
        kind: true,
        weightPercent: true,
        state: true,
        version: true,
        sourceExternalId: true,
        sourceTitle: true,
        sourceDocumentId: true,
        sourceVersion: true,
        validationScope: true,
        reviewedAt: true,
        validFrom: true,
        validUntil: true,
      },
    });

    return rows.map((row) => ({
      ...row,
      state: PRISMA_EVALUATION_STATE_TO_DOMAIN[row.state],
    }));
  }
}
