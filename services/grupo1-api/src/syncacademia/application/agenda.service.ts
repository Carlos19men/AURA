import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import {
  AgendaErrorDetail,
  AgendaMissingField,
  AgendaWarning,
} from '../agenda.constants.js';
import {
  projectConfirmedClassesToOccurrences,
  validateAgendaInterval,
} from '../domain/agenda-projection.policy.js';
import type { AgendaResponse } from '../domain/agenda.types.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import { ErrorCode } from '../syncacademia.constants.js';
import {
  AGENDA_REPOSITORY_PORT,
  type AgendaRepositoryPort,
} from './ports/agenda-repository.port.js';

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
 * schedule into concrete class occurrences for a bounded `[from, to)` interval.
 */
@Injectable()
export class AgendaService {
  constructor(
    @Inject(AGENDA_REPOSITORY_PORT)
    private readonly repository: AgendaRepositoryPort,
  ) {}

  /** Returns class occurrences and coverage metadata for the caller and period. */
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

    const activeLoad = await this.repository.findActiveAcademicLoad(
      params.actorExternalId,
      period.id,
    );
    if (!activeLoad) {
      return {
        data: {
          periodId: period.externalId,
          classes: [],
          evaluations: [],
          academicDates: [],
        },
        meta: {
          requestId: params.requestId,
          generatedAt: new Date().toISOString(),
          completeness: ResponseCompleteness.PARTIAL,
          warnings: [
            AgendaWarning.NO_CONFIRMED_SCHEDULE,
            AgendaWarning.EVALUATIONS_NOT_INCLUDED,
          ],
          missingFields: [AgendaMissingField.CLASSES],
        },
      };
    }

    const projection = projectConfirmedClassesToOccurrences({
      period,
      load: activeLoad,
      interval: intervalResult.interval,
    });
    if (!projection.ok) {
      this.throwUnprocessable(projection.detail);
    }

    return {
      data: {
        periodId: period.externalId,
        classes: projection.occurrences,
        evaluations: [],
        academicDates: [],
      },
      meta: {
        requestId: params.requestId,
        generatedAt: new Date().toISOString(),
        completeness: ResponseCompleteness.COMPLETE,
        warnings: [
          AgendaWarning.PERSONAL_SCHEDULE_SOURCE,
          AgendaWarning.EVALUATIONS_NOT_INCLUDED,
        ],
        missingFields: [],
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
