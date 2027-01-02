import { HttpStatus } from '@nestjs/common';
import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import {
  AgendaErrorDetail,
  AgendaMissingField,
  AgendaWarning,
} from '../agenda.constants.js';
import type {
  PersistedActiveAcademicLoad,
  PersistedAgendaPeriod,
} from '../domain/agenda.types.js';
import { ScheduleClassModality } from '../domain/syncacademia.enums.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import { ACADEMIC_TIMEZONE, ErrorCode } from '../syncacademia.constants.js';
import { AgendaService } from './agenda.service.js';
import type { AgendaRepositoryPort } from './ports/agenda-repository.port.js';

const PERIOD_FIXTURE: PersistedAgendaPeriod = {
  id: '00000000-0000-4000-8000-000000000010',
  externalId: 'period-2026-1',
  startsAt: new Date('2026-01-12T00:00:00.000Z'),
  endsAt: new Date('2026-06-30T23:59:59.000Z'),
};

const ACTIVE_LOAD_FIXTURE: PersistedActiveAcademicLoad = {
  loadId: '00000000-0000-4000-8000-000000000301',
  version: 2,
  confirmedAt: new Date('2026-01-10T14:00:00.000Z'),
  sourceId: '00000000-0000-4000-8000-000000000101',
  sourceDocumentId: 'doc-horario-2026-01',
  classes: [
    {
      id: '00000000-0000-4000-8000-000000000401',
      subjectId: 'subject-calc',
      courseOfferingId: 'offering-calc-a',
      title: 'Cálculo I',
      dayOfWeek: 1,
      startLocalTime: '08:00',
      endLocalTime: '10:00',
      timeZone: ACADEMIC_TIMEZONE,
      startsOn: new Date('2026-01-12T00:00:00.000Z'),
      endsOn: new Date('2026-06-30T00:00:00.000Z'),
      room: 'Aula 201',
      teacher: 'Prof. García',
      modality: ScheduleClassModality.IN_PERSON,
    },
    {
      id: '00000000-0000-4000-8000-000000000402',
      subjectId: 'subject-prog',
      courseOfferingId: null,
      title: 'Programación I',
      dayOfWeek: 3,
      startLocalTime: '10:00',
      endLocalTime: '12:00',
      timeZone: ACADEMIC_TIMEZONE,
      startsOn: new Date('2026-01-12T00:00:00.000Z'),
      endsOn: new Date('2026-06-30T00:00:00.000Z'),
      room: null,
      teacher: null,
      modality: ScheduleClassModality.ONLINE,
    },
    {
      id: '00000000-0000-4000-8000-000000000403',
      subjectId: 'subject-alg',
      courseOfferingId: null,
      title: 'Álgebra',
      dayOfWeek: 5,
      startLocalTime: '14:00',
      endLocalTime: '16:00',
      timeZone: ACADEMIC_TIMEZONE,
      startsOn: new Date('2026-01-12T00:00:00.000Z'),
      endsOn: new Date('2026-06-30T00:00:00.000Z'),
      room: 'Lab 3',
      teacher: 'Prof. Díaz',
      modality: ScheduleClassModality.HYBRID,
    },
  ],
};

function createRepositoryMock() {
  const findAcademicPeriodByIdentifier =
    vi.fn<AgendaRepositoryPort['findAcademicPeriodByIdentifier']>();
  const findActiveAcademicLoad =
    vi.fn<AgendaRepositoryPort['findActiveAcademicLoad']>();
  const findAcademicDatesOverlapping =
    vi.fn<AgendaRepositoryPort['findAcademicDatesOverlapping']>();
  findAcademicDatesOverlapping.mockResolvedValue([]);
  const findAcademicEvaluationsForSubjects =
    vi.fn<AgendaRepositoryPort['findAcademicEvaluationsForSubjects']>();
  findAcademicEvaluationsForSubjects.mockResolvedValue([]);
  const repository: AgendaRepositoryPort = {
    findAcademicPeriodByIdentifier,
    findActiveAcademicLoad,
    findAcademicDatesOverlapping,
    findAcademicEvaluationsForSubjects,
  };
  return {
    repository,
    findAcademicPeriodByIdentifier,
    findActiveAcademicLoad,
    findAcademicDatesOverlapping,
    findAcademicEvaluationsForSubjects,
  };
}

describe('AgendaService', () => {
  it('should return three ordered occurrences with complete coverage when a schedule is confirmed', async () => {
    // Arrange
    const { repository, findAcademicPeriodByIdentifier, findActiveAcademicLoad } =
      createRepositoryMock();
    findAcademicPeriodByIdentifier.mockResolvedValue(PERIOD_FIXTURE);
    findActiveAcademicLoad.mockResolvedValue(ACTIVE_LOAD_FIXTURE);
    const service = new AgendaService(repository);

    // Act
    const response = await service.getAgenda({
      query: {
        periodId: 'period-2026-1',
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      },
      actorExternalId: 'fixture-student-001',
      requestId: 'req-agenda-01',
    });

    // Assert
    expect(findAcademicPeriodByIdentifier).toHaveBeenCalledWith('period-2026-1');
    expect(findActiveAcademicLoad).toHaveBeenCalledWith(
      'fixture-student-001',
      PERIOD_FIXTURE.id,
    );
    expect(response.data.periodId).toBe('period-2026-1');
    expect(response.data.classes).toHaveLength(3);
    expect(response.data.evaluations).toEqual([]);
    expect(response.data.academicDates).toEqual([]);
    expect(response.meta.completeness).toBe(ResponseCompleteness.COMPLETE);
    expect(response.meta.missingFields).toEqual([]);
    expect(response.meta.warnings).toContain(
      AgendaWarning.PERSONAL_SCHEDULE_SOURCE,
    );
    expect(response.meta.warnings).not.toContain(
      AgendaWarning.EVALUATIONS_NOT_INCLUDED,
    );
    expect(response.meta.warnings).not.toContain(
      AgendaWarning.NO_CONFIRMED_SCHEDULE,
    );
  });

  it('should return complete empty list when confirmed schedule has no classes in the interval', async () => {
    // Arrange
    const { repository, findAcademicPeriodByIdentifier, findActiveAcademicLoad } =
      createRepositoryMock();
    findAcademicPeriodByIdentifier.mockResolvedValue(PERIOD_FIXTURE);
    findActiveAcademicLoad.mockResolvedValue(ACTIVE_LOAD_FIXTURE);
    const service = new AgendaService(repository);

    // Act
    const response = await service.getAgenda({
      query: {
        periodId: 'period-2026-1',
        from: '2026-01-17T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      },
      actorExternalId: 'fixture-student-001',
      requestId: 'req-agenda-02',
    });

    // Assert
    expect(response.data.classes).toEqual([]);
    expect(response.meta.completeness).toBe(ResponseCompleteness.COMPLETE);
    expect(response.meta.missingFields).toEqual([]);
    expect(response.meta.warnings).not.toContain(
      AgendaWarning.NO_CONFIRMED_SCHEDULE,
    );
  });

  it('should return partial coverage and missing-data warning when no schedule is confirmed', async () => {
    // Arrange
    const { repository, findAcademicPeriodByIdentifier, findActiveAcademicLoad } =
      createRepositoryMock();
    findAcademicPeriodByIdentifier.mockResolvedValue(PERIOD_FIXTURE);
    findActiveAcademicLoad.mockResolvedValue(null);
    const service = new AgendaService(repository);

    // Act
    const response = await service.getAgenda({
      query: {
        periodId: 'period-2026-1',
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      },
      actorExternalId: 'fixture-student-002',
      requestId: 'req-agenda-03',
    });

    // Assert
    expect(response.data.classes).toEqual([]);
    expect(response.data.freeWindows).toEqual([]);
    expect(response.meta.completeness).toBe(ResponseCompleteness.PARTIAL);
    expect(response.meta.missingFields).toEqual([AgendaMissingField.CLASSES]);
    expect(response.meta.warnings).toContain(
      AgendaWarning.NO_CONFIRMED_SCHEDULE,
    );
  });

  it('should exclude classes on non-teaching dates and return academicDates and freeWindows', async () => {
    // Arrange
    const {
      repository,
      findAcademicPeriodByIdentifier,
      findActiveAcademicLoad,
      findAcademicDatesOverlapping,
    } = createRepositoryMock();
    findAcademicPeriodByIdentifier.mockResolvedValue(PERIOD_FIXTURE);
    findActiveAcademicLoad.mockResolvedValue(ACTIVE_LOAD_FIXTURE);
    findAcademicDatesOverlapping.mockResolvedValue([
      {
        externalId: 'holiday-2026-01-12',
        title: 'Feriado',
        startAt: new Date('2026-01-12T04:00:00.000Z'),
        endAt: new Date('2026-01-13T03:59:59.000Z'),
        campus: 'Guayana',
        nonTeaching: true,
        sourceExternalId: 'src-cal',
        sourceTitle: 'Calendario UCAB',
        sourceDocumentId: null,
        sourceVersion: 1,
        validationScope: 'project_review',
        reviewedAt: new Date('2026-01-01T00:00:00.000Z'),
        validFrom: new Date('2026-01-01T00:00:00.000Z'),
        validUntil: null,
      },
    ]);
    const service = new AgendaService(repository);

    // Act
    const response = await service.getAgenda({
      query: {
        periodId: 'period-2026-1',
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-15T00:00:00-04:00',
      },
      actorExternalId: 'fixture-student-001',
      requestId: 'req-agenda-07',
    });

    // Assert
    expect(response.data.classes).toHaveLength(1);
    expect(response.data.classes[0]?.startAt).toBe('2026-01-14T10:00:00-04:00');
    expect(response.data.academicDates).toHaveLength(1);
    expect(response.data.academicDates[0]?.academicDateId).toBe(
      'holiday-2026-01-12',
    );
    expect(response.data.freeWindows).toEqual([
      { date: '2026-01-12', start: '07:00', end: '21:00' },
      { date: '2026-01-13', start: '07:00', end: '21:00' },
      { date: '2026-01-14', start: '07:00', end: '10:00' },
      { date: '2026-01-14', start: '12:00', end: '21:00' },
    ]);
  });

  it('should throw 404 when the requested academic period does not exist', async () => {
    // Arrange
    const { repository, findAcademicPeriodByIdentifier } = createRepositoryMock();
    findAcademicPeriodByIdentifier.mockResolvedValue(null);
    const service = new AgendaService(repository);

    // Act / Assert
    await expect(
      service.getAgenda({
        query: {
          periodId: 'period-missing',
          from: '2026-01-12T00:00:00-04:00',
          to: '2026-01-19T00:00:00-04:00',
        },
        actorExternalId: 'fixture-student-001',
        requestId: 'req-agenda-04',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.RESOURCE_NOT_FOUND,
      detail: AgendaErrorDetail.ACADEMIC_PERIOD_NOT_FOUND,
    });
  });

  it('should throw 422 when periodId is blank or the interval is invalid', async () => {
    // Arrange
    const { repository, findAcademicPeriodByIdentifier } = createRepositoryMock();
    const service = new AgendaService(repository);

    // Act / Assert
    const blankPeriodError = await service
      .getAgenda({
        query: {
          periodId: '   ',
          from: '2026-01-12T00:00:00-04:00',
          to: '2026-01-19T00:00:00-04:00',
        },
        actorExternalId: 'fixture-student-001',
        requestId: 'req-agenda-05',
      })
      .catch((error: unknown) => error);
    const invalidIntervalError = await service
      .getAgenda({
        query: {
          periodId: 'period-2026-1',
          from: '2026-01-12T00:00:00',
          to: '2026-01-19T00:00:00-04:00',
        },
        actorExternalId: 'fixture-student-001',
        requestId: 'req-agenda-06',
      })
      .catch((error: unknown) => error);

    expect(findAcademicPeriodByIdentifier).not.toHaveBeenCalled();
    expect(blankPeriodError).toBeInstanceOf(SyncacademiaProblemException);
    expect((blankPeriodError as SyncacademiaProblemException).getStatus()).toBe(
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
    expect((blankPeriodError as SyncacademiaProblemException).detail).toBe(
      AgendaErrorDetail.EMPTY_PERIOD_ID,
    );
    expect(invalidIntervalError).toBeInstanceOf(SyncacademiaProblemException);
    expect(
      (invalidIntervalError as SyncacademiaProblemException).getStatus(),
    ).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect((invalidIntervalError as SyncacademiaProblemException).detail).toBe(
      AgendaErrorDetail.MISSING_TIMEZONE_OFFSET,
    );
  });
});
