import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import type { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import type { G1CatalogExecutorService } from '../../g1-catalog/application/g1-catalog-executor.service.js';
import {
  G1CatalogErrorCode,
  G1OperationId,
  SYNCACADEMIA_ACADEMIC_TIMEZONE,
} from '../../g1-catalog/g1-catalog.constants.js';
import {
  AGENDA_CANVAS_DUE_DATES_MESSAGE,
  AGENDA_CONTEXT_FIELDS_MESSAGE,
  AGENDA_INVALID_DATE_MESSAGE,
  AGENDA_INVALID_RANGE_MESSAGE,
  AGENDA_NO_ACTIVE_PERIOD_MESSAGE,
  AGENDA_NO_CLASSES_IN_RANGE_MESSAGE,
  AGENDA_NO_SCHEDULE_MESSAGE,
  executeConsultAgenda,
  getCaracasTodayDate,
  type ExecuteG1OperationFn,
} from './g1-agenda-tool.js';
import type { G1AgentToolContext } from './g1-agent-tools.js';

const OWNER_USER: AuthenticatedUser = {
  userId: '00000000-0000-4000-8000-000000000001',
  email: 'owner@est.ucab.edu.ve',
  displayName: 'Owner Student',
  role: ChatUserRole.USER,
};

function createToolContext(user: AuthenticatedUser = OWNER_USER): G1AgentToolContext {
  return {
    user,
    g1CatalogExecutor: { execute: vi.fn() } as unknown as Pick<
      G1CatalogExecutorService,
      'execute'
    >,
    documentsUseCase: { getDocumentMetadata: vi.fn() } as unknown as Pick<
      DocumentsUseCase,
      'getDocumentMetadata'
    >,
    deadlineMs: Date.now() + 10_000,
  };
}

describe('g1-agenda-tool', () => {
  it('should format Caracas date consistently when UTC instant crosses midnight', () => {
    const instant = new Date('2026-12-31T02:00:00.000Z');
    expect(getCaracasTodayDate(instant)).toBe('2026-12-30');
  });

  it('should resolve active period and return classes when confirmed schedule exists', async () => {
    const executeOp = vi.fn<ExecuteG1OperationFn>();
    executeOp
      .mockResolvedValueOnce({
        data: {
          periods: [
            { periodId: 'period-2025-2', name: '2025-2', status: 'CLOSED' },
            { periodId: 'period-2026-1', name: '2026-1', status: 'ACTIVE' },
          ],
          subjects: [],
        },
      })
      .mockResolvedValueOnce({
        data: {
          periodId: 'period-2026-1',
          classes: [
            {
              classId: 'cls-1',
              subjectId: 'INF-101',
              title: 'Computación en la Nube',
              startAt: '2027-01-04T08:00:00-04:00',
              endAt: '2027-01-04T10:00:00-04:00',
              room: 'A-204',
            },
          ],
          evaluations: [],
          academicDates: [],
        },
        meta: { requestId: 'req-1', completeness: 'complete', warnings: [] },
      });

    const result = await executeConsultAgenda(
      {
        name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        arguments: {
          from: '2027-01-04',
          to: '2027-01-04',
          periodId: 'forged-period',
          userId: 'forged-user',
        },
      },
      createToolContext(),
      executeOp,
    );

    expect(executeOp).toHaveBeenNthCalledWith(
      1,
      expect.any(Object),
      G1OperationId.SYNCACADEMIA_CONSULTAR_CATALOGO,
      {},
    );
    expect(executeOp).toHaveBeenNthCalledWith(
      2,
      expect.any(Object),
      G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
      {
        query: {
          periodId: 'period-2026-1',
          from: '2027-01-04T00:00:00-04:00',
          to: '2027-01-04T23:59:59.999-04:00',
        },
      },
    );
    expect(result).toMatchObject({
      hasConfirmedSchedule: true,
      periodId: 'period-2026-1',
      timeZone: SYNCACADEMIA_ACADEMIC_TIMEZONE,
      range: { from: '2027-01-04', to: '2027-01-04' },
      classes: [{ classId: 'cls-1', title: 'Computación en la Nube' }],
    });
  });

  it('should state no confirmed schedule clearly when classes array is empty', async () => {
    const executeOp = vi.fn<ExecuteG1OperationFn>();
    executeOp
      .mockResolvedValueOnce({
        data: { periods: [{ periodId: 'period-2026-1', status: 'ACTIVE' }] },
      })
      .mockResolvedValueOnce({
        data: { periodId: 'period-2026-1', classes: [], evaluations: [], academicDates: [] },
        meta: { completeness: 'partial', missingFields: ['classes'] },
      });

    const result = await executeConsultAgenda(
      {
        name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        arguments: { from: '2027-01-04', to: '2027-01-04' },
      },
      createToolContext(),
      executeOp,
    );

    expect(result).toMatchObject({
      hasConfirmedSchedule: false,
      message: AGENDA_NO_SCHEDULE_MESSAGE,
      classes: [],
    });
  });

  it('should keep the confirmed schedule when the range has no classes', async () => {
    const executeOp = vi.fn<ExecuteG1OperationFn>();
    executeOp
      .mockResolvedValueOnce({
        data: { periods: [{ periodId: 'period-2026-1', status: 'ACTIVE' }] },
      })
      .mockResolvedValueOnce({
        data: { periodId: 'period-2026-1', classes: [], evaluations: [], academicDates: [] },
      });

    const result = await executeConsultAgenda(
      {
        name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        arguments: { from: '2027-01-04', to: '2027-01-04' },
      },
      createToolContext(),
      executeOp,
    );

    expect(result).toMatchObject({
      hasConfirmedSchedule: true,
      message: AGENDA_NO_CLASSES_IN_RANGE_MESSAGE,
      classes: [],
    });
  });

  it('should return no active period message when catalog has no active period', async () => {
    const executeOp = vi.fn<ExecuteG1OperationFn>().mockResolvedValueOnce({
      data: { periods: [{ periodId: 'period-2025-2', status: 'CLOSED' }] },
    });

    const result = await executeConsultAgenda(
      {
        name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        arguments: { from: '2027-01-04', to: '2027-01-04' },
      },
      createToolContext(),
      executeOp,
    );

    expect(executeOp).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      hasConfirmedSchedule: false,
      message: AGENDA_NO_ACTIVE_PERIOD_MESSAGE,
      classes: [],
    });
  });

  it('should reject ranges exceeding 31 days when querying agenda', async () => {
    const executeOp = vi.fn<ExecuteG1OperationFn>();

    const result = await executeConsultAgenda(
      {
        name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        arguments: { from: '2027-01-01', to: '2027-02-05' },
      },
      createToolContext(),
      executeOp,
    );

    expect(executeOp).not.toHaveBeenCalled();
    expect(result).toEqual({
      error: {
        code: G1CatalogErrorCode.G1_INVALID_INPUT,
        message: AGENDA_INVALID_RANGE_MESSAGE,
      },
    });
  });

  it('should reject malformed dates when querying agenda', async () => {
    const executeOp = vi.fn<ExecuteG1OperationFn>();

    const result = await executeConsultAgenda(
      {
        name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        arguments: { from: '04-01-2027', to: '2027-01-04' },
      },
      createToolContext(),
      executeOp,
    );

    expect(executeOp).not.toHaveBeenCalled();
    expect(result).toEqual({
      error: {
        code: G1CatalogErrorCode.G1_INVALID_INPUT,
        message: AGENDA_INVALID_DATE_MESSAGE,
      },
    });
  });

  it('should include Canvas due dates when there is no confirmed schedule', async () => {
    const today = getCaracasTodayDate();
    const evaluation = {
      evaluationId: 'eval-canvas-1',
      title: 'Canvas Assignment 1',
      dueAt: `${today}T23:59:00-04:00`,
      kind: 'canvas_assignment',
    };
    const executeOp = vi.fn<ExecuteG1OperationFn>();
    executeOp
      .mockResolvedValueOnce({
        data: { periods: [{ periodId: 'period-active', status: 'ACTIVE' }] },
      })
      .mockResolvedValueOnce({
        data: {
          periodId: 'period-active',
          classes: [],
          evaluations: [evaluation],
          academicDates: [],
        },
        meta: { completeness: 'partial', missingFields: ['classes'] },
      });

    const result = await executeConsultAgenda(
      {
        name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        arguments: { from: today, to: today },
      },
      createToolContext(),
      executeOp,
    );

    expect(result).toMatchObject({
      hasConfirmedSchedule: false,
      message: `${AGENDA_NO_SCHEDULE_MESSAGE} ${AGENDA_CANVAS_DUE_DATES_MESSAGE}`,
      evaluations: [evaluation],
    });
  });

  it('should label evaluations as Canvas due dates when classes exist', async () => {
    const today = getCaracasTodayDate();
    const evaluation = {
      evaluationId: 'eval-canvas-2',
      title: 'Canvas Assignment 2',
      dueAt: `${today}T23:59:00-04:00`,
      kind: 'canvas_assignment',
    };
    const executeOp = vi.fn<ExecuteG1OperationFn>();
    executeOp
      .mockResolvedValueOnce({
        data: { periods: [{ periodId: 'period-active', status: 'ACTIVE' }] },
      })
      .mockResolvedValueOnce({
        data: {
          periodId: 'period-active',
          classes: [
            {
              classId: 'cls-1',
              title: 'Software Architecture',
              startAt: `${today}T08:00:00-04:00`,
              endAt: `${today}T10:00:00-04:00`,
            },
          ],
          evaluations: [evaluation],
          academicDates: [],
        },
        meta: { completeness: 'complete', missingFields: [] },
      });

    const result = await executeConsultAgenda(
      {
        name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        arguments: { from: today, to: today },
      },
      createToolContext(),
      executeOp,
    );

    expect(result).toMatchObject({
      hasConfirmedSchedule: true,
      message: AGENDA_CANVAS_DUE_DATES_MESSAGE,
      evaluations: [evaluation],
    });
  });

  it('should forward academicDates and freeWindows and explain them when present', async () => {
    const today = getCaracasTodayDate();
    const academicDates = [{ academicDateId: 'holiday-1', title: 'Feriado', nonTeaching: true }];
    const freeWindows = [{ date: today, start: '07:00', end: '21:00' }];
    const executeOp = vi.fn<ExecuteG1OperationFn>();
    executeOp
      .mockResolvedValueOnce({
        data: { periods: [{ periodId: 'period-active', status: 'ACTIVE' }] },
      })
      .mockResolvedValueOnce({
        data: {
          periodId: 'period-active',
          classes: [],
          evaluations: [],
          academicDates,
          freeWindows,
        },
        meta: { completeness: 'complete', missingFields: [] },
      });

    const result = await executeConsultAgenda(
      {
        name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        arguments: { from: today, to: today },
      },
      createToolContext(),
      executeOp,
    );

    expect(result).toMatchObject({
      hasConfirmedSchedule: true,
      message: `${AGENDA_NO_CLASSES_IN_RANGE_MESSAGE} ${AGENDA_CONTEXT_FIELDS_MESSAGE}`,
      academicDates,
      freeWindows,
    });
  });
});
