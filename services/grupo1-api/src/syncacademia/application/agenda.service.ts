import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import {
  AgendaErrorDetail,
  AgendaMissingField,
  AgendaWarning,
} from '../agenda.constants.js';
import { CanvasDefaults } from '../canvas.constants.js';
import { computeAgendaFreeWindows } from '../domain/agenda-free-windows.policy.js';
import {
  projectConfirmedClassesToOccurrences,
  validateAgendaInterval,
} from '../domain/agenda-projection.policy.js';
import type {
  AgendaAcademicDate,
  AgendaEvaluation,
  AgendaResponse,
  PersistedAcademicDateReference,
} from '../domain/agenda.types.js';
import {
  buildCanvasCourseOfferingId,
  buildCanvasEvaluationId,
  resolveCanvasEvaluationKind,
} from '../domain/canvas.policy.js';
import {
  isWithinInterval,
  toCaracasDueDate,
} from '../domain/evaluation-plan.policy.js';
import { mapPersistedEvaluationToAgendaItem } from '../domain/evaluation-query.policy.js';
import { EvaluationPlanDefaults } from '../evaluation-plan.constants.js';
import { ResourceValidationScope } from '../domain/syncacademia.enums.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import { ErrorCode } from '../syncacademia.constants.js';
import {
  AGENDA_REPOSITORY_PORT,
  type AgendaRepositoryPort,
} from './ports/agenda-repository.port.js';
import {
  CANVAS_REPOSITORY_PORT,
  type CanvasRepositoryPort,
} from './ports/canvas-repository.port.js';
import {
  EVALUATION_PLAN_REPOSITORY_PORT,
  type EvaluationPlanRepositoryPort,
} from './ports/evaluation-plan-repository.port.js';

/** Raw query parameters accepted by `AgendaService.getAgenda()`. */
export interface GetAgendaQueryInput {
  periodId: string;
  from: string;
  to: string;
}

/** Parameters required to resolve a caller's projected agenda. */
export interface GetAgendaParams {
  query: GetAgendaQueryInput;
  actorExternalId: string;
  requestId: string;
}

/**
 * Application service projecting the authenticated student's active confirmed
 * schedule into concrete class occurrences for a bounded `[from, to)` interval,
 * enriched with the user's synced Canvas assignments.
 */
@Injectable()
export class AgendaService {
  constructor(
    @Inject(AGENDA_REPOSITORY_PORT)
    private readonly repository: AgendaRepositoryPort,
    @Optional()
    @Inject(CANVAS_REPOSITORY_PORT)
    private readonly canvasRepository?: CanvasRepositoryPort,
    @Optional()
    @Inject(EVALUATION_PLAN_REPOSITORY_PORT)
    private readonly evaluationPlanRepository?: EvaluationPlanRepositoryPort,
  ) {}

  /** Returns class occurrences, Canvas evaluations, and coverage metadata. */
  async getAgenda(params: GetAgendaParams): Promise<AgendaResponse> {
    const periodId = params.query.periodId.trim();
    if (periodId.length === 0) {
      this.throwUnprocessable(AgendaErrorDetail.EMPTY_PERIOD_ID);
    }

    const intervalResult = validateAgendaInterval(
      params.query.from,
      params.query.to,
    );
    if (!intervalResult.valid) {
      this.throwUnprocessable(intervalResult.detail);
    }

    const period = await this.repository.findAcademicPeriodByIdentifier(
      periodId,
    );
    if (!period) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.NOT_FOUND,
        code: ErrorCode.RESOURCE_NOT_FOUND,
        detail: AgendaErrorDetail.ACADEMIC_PERIOD_NOT_FOUND,
      });
    }

    const [canvasEvaluations, planEvaluations, academicDateRefs, activeLoad] =
      await Promise.all([
        this.loadCanvasEvaluations(
          params.actorExternalId,
          period.externalId,
          intervalResult.interval.fromDate,
          intervalResult.interval.toDate,
        ),
        this.loadPlanEvaluations(
          params.actorExternalId,
          period.externalId,
          intervalResult.interval.fromDate,
          intervalResult.interval.toDate,
        ),
        this.repository.findAcademicDatesOverlapping(
          intervalResult.interval.fromDate,
          intervalResult.interval.toDate,
        ),
        this.repository.findActiveAcademicLoad(
          params.actorExternalId,
          period.id,
        ),
      ]);
    const academicDates = academicDateRefs.map((item) =>
      this.mapAcademicDate(item),
    );
    const nonTeachingDates = academicDateRefs
      .filter((item) => item.nonTeaching)
      .map((item) => ({ startAt: item.startAt, endAt: item.endAt }));

    if (!activeLoad) {
      return {
        data: {
          periodId: period.externalId,
          classes: [],
          evaluations: this.sortEvaluations([
            ...canvasEvaluations,
            ...planEvaluations,
          ]),
          academicDates,
          freeWindows: [],
        },
        meta: {
          requestId: params.requestId,
          generatedAt: new Date().toISOString(),
          completeness: ResponseCompleteness.PARTIAL,
          warnings: [AgendaWarning.NO_CONFIRMED_SCHEDULE],
          missingFields: [AgendaMissingField.CLASSES],
        },
      };
    }

    const confirmedSubjectIds = Array.from(
      new Set(activeLoad.classes.map((entry) => entry.subjectId)),
    );
    const referenceEvaluationRows =
      confirmedSubjectIds.length > 0
        ? await this.repository.findAcademicEvaluationsForSubjects(
            period.externalId,
            confirmedSubjectIds,
            intervalResult.interval.fromDate,
            intervalResult.interval.toDate,
          )
        : [];
    const referenceEvaluations = referenceEvaluationRows.map((item) =>
      mapPersistedEvaluationToAgendaItem(item),
    );
    const evaluations = this.sortEvaluations([
      ...referenceEvaluations,
      ...canvasEvaluations,
      ...planEvaluations,
    ]);

    const projection = projectConfirmedClassesToOccurrences({
      period,
      load: activeLoad,
      interval: intervalResult.interval,
      nonTeachingDates,
    });
    if (!projection.ok) {
      this.throwUnprocessable(projection.detail);
    }

    const freeWindows = computeAgendaFreeWindows(
      intervalResult.interval,
      projection.occurrences,
    );

    return {
      data: {
        periodId: period.externalId,
        classes: projection.occurrences,
        evaluations,
        academicDates,
        freeWindows,
      },
      meta: {
        requestId: params.requestId,
        generatedAt: new Date().toISOString(),
        completeness: ResponseCompleteness.COMPLETE,
        warnings: [AgendaWarning.PERSONAL_SCHEDULE_SOURCE],
        missingFields: [],
      },
    };
  }

  private sortEvaluations(evaluations: AgendaEvaluation[]): AgendaEvaluation[] {
    return evaluations.sort((a, b) => {
      const timeDiff = Date.parse(a.dueAt) - Date.parse(b.dueAt);
      if (timeDiff !== 0) {
        return timeDiff;
      }
      return a.evaluationId.localeCompare(b.evaluationId);
    });
  }

  private async loadCanvasEvaluations(
    ownerExternalId: string,
    periodExternalId: string,
    from: Date,
    to: Date,
  ): Promise<AgendaEvaluation[]> {
    if (!this.canvasRepository) {
      return [];
    }

    const assignments = await this.canvasRepository.findAssignmentsInInterval(
      ownerExternalId,
      from,
      to,
    );

    return assignments.map((item) => {
      const courseOfferingId = buildCanvasCourseOfferingId(item.canvasCourseId);
      return {
        evaluationId: buildCanvasEvaluationId(
          item.canvasCourseId,
          item.canvasAssignmentId,
        ),
        subjectId: courseOfferingId,
        courseOfferingId,
        periodId: periodExternalId,
        title: item.title,
        dueAt: item.dueAt.toISOString(),
        kind: resolveCanvasEvaluationKind(),
        weightPercent: null,
        state: CanvasDefaults.EVALUATION_STATE_SCHEDULED,
        version: CanvasDefaults.SOURCE_VERSION,
        source: {
          sourceId: item.id,
          title: CanvasDefaults.SOURCE_TITLE,
          documentId: null,
          version: CanvasDefaults.SOURCE_VERSION,
          reviewedAt: item.syncedAt.toISOString(),
          validFrom: item.syncedAt.toISOString().slice(0, 10),
          validUntil: null,
          validationScope: ResourceValidationScope.PROJECT_REVIEW,
        },
      };
    });
  }

  private async loadPlanEvaluations(
    ownerExternalId: string,
    periodExternalId: string,
    from: Date,
    to: Date,
  ): Promise<AgendaEvaluation[]> {
    if (!this.evaluationPlanRepository) {
      return [];
    }

    const items = await this.evaluationPlanRepository.findEvaluationsByOwner(
      ownerExternalId,
    );
    const result: AgendaEvaluation[] = [];

    for (const item of items) {
      const dueAt = toCaracasDueDate(item.date, item.time);
      if (!isWithinInterval(dueAt, from, to)) {
        continue;
      }
      const courseOfferingId =
        `${EvaluationPlanDefaults.COURSE_OFFERING_PREFIX}${item.documentId}`;
      result.push({
        evaluationId:
          `${EvaluationPlanDefaults.EVALUATION_ID_PREFIX}${item.evaluationId}`,
        subjectId: courseOfferingId,
        courseOfferingId,
        periodId: periodExternalId,
        title: `${item.title} (${item.courseName})`,
        dueAt: dueAt.toISOString(),
        kind: EvaluationPlanDefaults.EVALUATION_KIND,
        weightPercent: item.weight,
        state: EvaluationPlanDefaults.EVALUATION_STATE_SCHEDULED,
        version: EvaluationPlanDefaults.SOURCE_VERSION,
        source: {
          sourceId: item.planId,
          title: EvaluationPlanDefaults.SOURCE_TITLE,
          documentId: item.documentId,
          version: EvaluationPlanDefaults.SOURCE_VERSION,
          reviewedAt: item.confirmedAt.toISOString(),
          validFrom: item.confirmedAt.toISOString().slice(0, 10),
          validUntil: null,
          validationScope: ResourceValidationScope.PROJECT_REVIEW,
        },
      });
    }

    return result;
  }

  private mapAcademicDate(
    item: PersistedAcademicDateReference,
  ): AgendaAcademicDate {
    return {
      academicDateId: item.externalId,
      title: item.title,
      startAt: item.startAt.toISOString(),
      endAt: item.endAt.toISOString(),
      campus: item.campus,
      nonTeaching: item.nonTeaching,
      source: {
        sourceId: item.sourceExternalId,
        title: item.sourceTitle,
        documentId: item.sourceDocumentId,
        version: item.sourceVersion,
        reviewedAt: item.reviewedAt.toISOString(),
        validFrom: item.validFrom.toISOString().slice(0, 10),
        validUntil: item.validUntil
          ? item.validUntil.toISOString().slice(0, 10)
          : null,
        validationScope: item.validationScope as ResourceValidationScope,
      },
    };
  }

  private throwUnprocessable(detail: string): never {
    throw new SyncacademiaProblemException({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
      detail,
    });
  }
}
