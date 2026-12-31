import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { EvaluationPlanService } from './evaluation-plan.service.js';
import type { EvaluationPlanRepositoryPort } from './ports/evaluation-plan-repository.port.js';
import { EvaluationPlanErrorDetail } from '../evaluation-plan.constants.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';

function makeIsoDate(offsetDays: number): string {
  const base = new Date();
  base.setUTCHours(12, 0, 0, 0);
  base.setUTCDate(base.getUTCDate() + offsetDays);
  return base.toISOString().slice(0, 10);
}

function createRepoMock(): EvaluationPlanRepositoryPort {
  return {
    upsertPlan: vi.fn(),
    listPlansByOwner: vi.fn(),
    deletePlanByOwner: vi.fn(),
    findEvaluationsByOwner: vi.fn(),
  };
}

describe('EvaluationPlanService', () => {
  it('should save and return a confirmed plan when payload is valid', async () => {
    const repo = createRepoMock();
    const confirmedAt = new Date();
    const date = makeIsoDate(15);
    vi.mocked(repo.upsertPlan).mockResolvedValue({
      id: '00000000-0000-4000-8000-000000000101',
      ownerExternalId: 'student-1',
      documentId: 'doc-plan-1',
      courseName: 'Physics I',
      confirmedAt,
      evaluations: [
        {
          id: '00000000-0000-4000-8000-000000000201',
          ordinal: 0,
          title: 'Lab Report',
          date,
          time: '11:00',
          weight: 20,
        },
      ],
    });
    const service = new EvaluationPlanService(repo);

    const response = await service.confirmPlan(
      'student-1',
      {
        documentId: 'doc-plan-1',
        courseName: 'Physics I',
        evaluations: [
          { title: 'Lab Report', date, time: '11:00', weight: 20 },
        ],
      },
      'req-1',
    );

    expect(response.data).toEqual({
      planId: '00000000-0000-4000-8000-000000000101',
      documentId: 'doc-plan-1',
      courseName: 'Physics I',
      confirmedAt: confirmedAt.toISOString(),
      evaluations: [
        {
          evaluationId: '00000000-0000-4000-8000-000000000201',
          title: 'Lab Report',
          date,
          time: '11:00',
          weight: 20,
        },
      ],
    });
    expect(response.meta.requestId).toBe('req-1');
  });

  it('should throw 422 when evaluation time is malformed', async () => {
    const repo = createRepoMock();
    const service = new EvaluationPlanService(repo);

    await expect(
      service.confirmPlan(
        'student-1',
        {
          documentId: 'doc-plan-1',
          courseName: 'Physics I',
          evaluations: [
            {
              title: 'Lab Report',
              date: makeIsoDate(5),
              time: '25:99',
              weight: 10,
            },
          ],
        },
        'req-2',
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
    });
  });

  it('should throw 400 when deleting with an invalid UUID', async () => {
    const repo = createRepoMock();
    const service = new EvaluationPlanService(repo);

    await expect(
      service.deletePlan('student-1', 'not-a-uuid', 'req-3'),
    ).rejects.toBeInstanceOf(SyncacademiaProblemException);
  });

  it('should throw 404 when deleting a non-existent or foreign plan', async () => {
    const repo = createRepoMock();
    vi.mocked(repo.deletePlanByOwner).mockResolvedValue(false);
    const service = new EvaluationPlanService(repo);

    await expect(
      service.deletePlan(
        'student-1',
        '00000000-0000-4000-8000-000000000999',
        'req-4',
      ),
    ).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
      response: expect.objectContaining({
        detail: EvaluationPlanErrorDetail.PLAN_NOT_FOUND,
      }),
    });
  });

  it('should return deleted true when plan exists for owner', async () => {
    const repo = createRepoMock();
    vi.mocked(repo.deletePlanByOwner).mockResolvedValue(true);
    const service = new EvaluationPlanService(repo);
    const planId = '00000000-0000-4000-8000-000000000101';

    const response = await service.deletePlan('student-1', planId, 'req-5');

    expect(response.data).toEqual({ planId, deleted: true });
  });
});
