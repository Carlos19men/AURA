import { randomUUID } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { ConfirmationStatus } from '../../../generated/client/index.js';
import { ConfirmationErrorCode } from '../confirmations.constants.js';
import { computeConfirmationParametersHash } from '../domain/confirmation-parameters.hash.js';
import type {
  ConfirmationRecord,
  ConfirmationsRepositoryPort,
} from './confirmations.repository.port.js';
import {
  ConfirmationException,
  ConfirmationsUseCase,
} from './confirmations.use-case.js';

function createInMemoryRepository(): ConfirmationsRepositoryPort & {
  records: Map<string, ConfirmationRecord>;
  agentRunOwners: Map<string, string>;
} {
  const agentRunOwners = new Map<string, string>();
  const records = new Map<string, ConfirmationRecord>();
  return {
    records,
    agentRunOwners,
    async isAgentRunOwnedBy(agentRunId, userId) {
      return agentRunOwners.get(agentRunId) === userId;
    },
    async create(input) {
      const record: ConfirmationRecord = {
        id: randomUUID(),
        userId: input.userId,
        agentRunId: input.agentRunId ?? null,
        operation: input.operation,
        parameters: input.parameters,
        parametersHash: input.parametersHash,
        parametersVersion: input.parametersVersion,
        status: ConfirmationStatus.PENDING,
        expiresAt: input.expiresAt,
        resolvedAt: null,
        consumedAt: null,
        consumedIdempotencyKey: null,
        createdAt: new Date(),
      };
      records.set(record.id, record);
      return { ...record };
    },
    async findById(id) {
      const found = records.get(id);
      return found ? { ...found } : null;
    },
    async markExpiredIfActive(id, now) {
      const found = records.get(id);
      if (
        !found ||
        (found.status !== ConfirmationStatus.PENDING &&
          found.status !== ConfirmationStatus.CONFIRMED) ||
        found.expiresAt.getTime() > now.getTime()
      ) {
        return false;
      }
      records.set(id, {
        ...found,
        status: ConfirmationStatus.EXPIRED,
        resolvedAt: now,
      });
      return true;
    },
    async resolveIfPending(input) {
      const found = records.get(input.id);
      if (
        !found ||
        found.userId !== input.userId ||
        found.status !== ConfirmationStatus.PENDING ||
        found.expiresAt.getTime() <= input.now.getTime()
      ) {
        return null;
      }
      const next: ConfirmationRecord = {
        ...found,
        status: input.nextStatus,
        resolvedAt: input.resolvedAt,
      };
      records.set(input.id, next);
      return { ...next };
    },
    async consumeIfConfirmed(input) {
      const found = records.get(input.id);
      if (
        !found ||
        found.userId !== input.userId ||
        found.operation !== input.operation ||
        found.parametersHash !== input.parametersHash ||
        found.parametersVersion !== input.parametersVersion ||
        found.status !== ConfirmationStatus.CONFIRMED ||
        found.expiresAt.getTime() <= input.now.getTime()
      ) {
        return null;
      }
      const next: ConfirmationRecord = {
        ...found,
        status: ConfirmationStatus.CONSUMED,
        consumedAt: input.now,
        consumedIdempotencyKey: input.idempotencyKey,
      };
      records.set(input.id, next);
      return { ...next };
    },
  };
}

const OP_RETIRE = 'syncnotes_retirar_material';
const PARAMS = { materialId: 'mat-100', expectedVersion: 2 };
const HASH = computeConfirmationParametersHash(PARAMS, 'v1');

describe('ConfirmationsUseCase', () => {
  let repo: ReturnType<typeof createInMemoryRepository>;
  let useCase: ConfirmationsUseCase;

  beforeEach(() => {
    repo = createInMemoryRepository();
    const config = {
      get: vi.fn(() => 300),
    } as unknown as ConfigService;
    useCase = new ConfirmationsUseCase(repo, config);
  });

  it('should keep the exact parameters so the student can see what is confirmed', async () => {
    const created = await useCase.request({
      userId: 'user-1',
      operation: OP_RETIRE,
      parameters: PARAMS,
    });

    const found = await useCase.getById(created.id, 'user-1');
    expect(found.parameters).toEqual(PARAMS);
  });

  it.each([
    ['nonexistent', undefined],
    ['owned by another user', 'user-2'],
  ])('should reject an agent run %s without creating a record', async (_case, owner) => {
    const agentRunId = randomUUID();
    if (owner) {
      repo.agentRunOwners.set(agentRunId, owner);
    }

    await expect(
      useCase.request({
        userId: 'user-1',
        operation: OP_RETIRE,
        parameters: PARAMS,
        agentRunId,
      }),
    ).rejects.toMatchObject({
      code: ConfirmationErrorCode.CONFIRMATION_AGENT_RUN_NOT_FOUND,
    });
    expect(repo.records.size).toBe(0);
  });

  it('should accept an agent run owned by the student', async () => {
    const agentRunId = randomUUID();
    repo.agentRunOwners.set(agentRunId, 'user-1');

    const created = await useCase.request({
      userId: 'user-1',
      operation: OP_RETIRE,
      parameters: PARAMS,
      agentRunId,
    });
    expect(created.agentRunId).toBe(agentRunId);
  });

  it('should allow valid approved confirmation once and replay with same Idempotency-Key', async () => {
    const created = await useCase.request({
      userId: 'user-1',
      operation: OP_RETIRE,
      parameters: PARAMS,
    });
    expect(created.status).toBe(ConfirmationStatus.PENDING);

    const approved = await useCase.approve(created.id, 'user-1');
    expect(approved.status).toBe(ConfirmationStatus.CONFIRMED);

    const first = await useCase.verifyAndConsume({
      confirmationId: created.id,
      userId: 'user-1',
      operation: OP_RETIRE,
      parametersHash: HASH,
      idempotencyKey: 'idem-1',
    });
    expect(first).toEqual({
      verified: true,
      replayed: false,
      confirmationId: created.id,
      status: ConfirmationStatus.CONSUMED,
    });

    const replay = await useCase.verifyAndConsume({
      confirmationId: created.id,
      userId: 'user-1',
      operation: OP_RETIRE,
      parametersHash: HASH,
      idempotencyKey: 'idem-1',
    });
    expect(replay).toEqual({
      verified: true,
      replayed: true,
      confirmationId: created.id,
      status: ConfirmationStatus.CONSUMED,
    });
  });

  it('should reject invented confirmation code', async () => {
    const result = await useCase.verifyAndConsume({
      confirmationId: randomUUID(),
      userId: 'user-1',
      operation: OP_RETIRE,
      parametersHash: HASH,
    });
    expect(result).toMatchObject({
      verified: false,
      reason: ConfirmationErrorCode.CONFIRMATION_NOT_FOUND,
    });
  });

  it('should reject expired confirmation and mark it EXPIRED', async () => {
    const created = await useCase.request({
      userId: 'user-1',
      operation: OP_RETIRE,
      parameters: PARAMS,
    });
    await useCase.approve(created.id, 'user-1');
    const existing = repo.records.get(created.id)!;
    repo.records.set(created.id, {
      ...existing,
      expiresAt: new Date(Date.now() - 10_000),
    });

    const result = await useCase.verifyAndConsume({
      confirmationId: created.id,
      userId: 'user-1',
      operation: OP_RETIRE,
      parametersHash: HASH,
    });
    expect(result).toMatchObject({
      verified: false,
      reason: ConfirmationErrorCode.CONFIRMATION_EXPIRED,
    });
    expect(repo.records.get(created.id)?.status).toBe(
      ConfirmationStatus.EXPIRED,
    );
  });

  it('should allow only one winner under concurrent consumption with different keys', async () => {
    const created = await useCase.request({
      userId: 'user-1',
      operation: OP_RETIRE,
      parameters: PARAMS,
    });
    await useCase.approve(created.id, 'user-1');

    const [a, b] = await Promise.all([
      useCase.verifyAndConsume({
        confirmationId: created.id,
        userId: 'user-1',
        operation: OP_RETIRE,
        parametersHash: HASH,
        idempotencyKey: 'idem-a',
      }),
      useCase.verifyAndConsume({
        confirmationId: created.id,
        userId: 'user-1',
        operation: OP_RETIRE,
        parametersHash: HASH,
        idempotencyKey: 'idem-b',
      }),
    ]);

    const outcomes = [a, b];
    expect(outcomes.filter((item) => item.verified)).toHaveLength(1);
    const rejected = outcomes.find((item) => !item.verified);
    expect(rejected).toMatchObject({
      verified: false,
      reason: ConfirmationErrorCode.CONFIRMATION_ALREADY_USED,
    });
  });

  it('should reject confirmation from another user, operation, or parameters without consuming', async () => {
    const created = await useCase.request({
      userId: 'user-1',
      operation: OP_RETIRE,
      parameters: PARAMS,
    });
    await useCase.approve(created.id, 'user-1');

    const wrongUser = await useCase.verifyAndConsume({
      confirmationId: created.id,
      userId: 'user-2',
      operation: OP_RETIRE,
      parametersHash: HASH,
    });
    const wrongOp = await useCase.verifyAndConsume({
      confirmationId: created.id,
      userId: 'user-1',
      operation: 'syncacademia_confirmar_horario',
      parametersHash: HASH,
    });
    const wrongParams = await useCase.verifyAndConsume({
      confirmationId: created.id,
      userId: 'user-1',
      operation: OP_RETIRE,
      parametersHash: computeConfirmationParametersHash({
        materialId: 'mat-999',
        expectedVersion: 2,
      }),
    });

    expect(wrongUser).toMatchObject({
      verified: false,
      reason: ConfirmationErrorCode.CONFIRMATION_OWNER_MISMATCH,
    });
    expect(wrongOp).toMatchObject({
      verified: false,
      reason: ConfirmationErrorCode.CONFIRMATION_OPERATION_MISMATCH,
    });
    expect(wrongParams).toMatchObject({
      verified: false,
      reason: ConfirmationErrorCode.CONFIRMATION_PARAMETERS_MISMATCH,
    });
    expect(repo.records.get(created.id)?.status).toBe(
      ConfirmationStatus.CONFIRMED,
    );
  });

  it('should reject pending or rejected confirmation and forbid approval by another user', async () => {
    const created = await useCase.request({
      userId: 'user-1',
      operation: OP_RETIRE,
      parameters: PARAMS,
    });

    await expect(useCase.approve(created.id, 'user-2')).rejects.toThrow(
      ConfirmationException,
    );

    const pendingVerify = await useCase.verifyAndConsume({
      confirmationId: created.id,
      userId: 'user-1',
      operation: OP_RETIRE,
      parametersHash: HASH,
    });
    expect(pendingVerify).toMatchObject({
      verified: false,
      reason: ConfirmationErrorCode.CONFIRMATION_NOT_APPROVED,
    });

    const rejected = await useCase.reject(created.id, 'user-1');
    expect(rejected.status).toBe(ConfirmationStatus.REJECTED);

    const rejectedVerify = await useCase.verifyAndConsume({
      confirmationId: created.id,
      userId: 'user-1',
      operation: OP_RETIRE,
      parametersHash: HASH,
    });
    expect(rejectedVerify).toMatchObject({
      verified: false,
      reason: ConfirmationErrorCode.CONFIRMATION_NOT_APPROVED,
    });
  });
});
