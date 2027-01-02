import { randomUUID } from 'node:crypto';
import { PrismaClient, ConfirmationStatus } from '../../../../generated/client/index.js';
import type { PrismaService } from '../../../prisma/prisma.service.js';
import { PrismaConfirmationsRepository } from './prisma-confirmations.repository.js';

const hasDatabase = Boolean(process.env.CHAT_DATABASE_URL);

describe.skipIf(!hasDatabase)('PrismaConfirmationsRepository (DB)', () => {
  const prisma = new PrismaClient();
  let repository: PrismaConfirmationsRepository;
  let userId: string;

  beforeAll(async () => {
    await prisma.$connect();
    repository = new PrismaConfirmationsRepository(
      prisma as unknown as PrismaService,
    );
    const user = await prisma.user.create({
      data: {
        googleSub: `chat18-db-spec-${randomUUID()}`,
        email: `chat18-${randomUUID()}@est.ucab.edu.ve`,
      },
    });
    userId = user.id;
  });

  afterAll(async () => {
    if (userId) {
      await prisma.confirmation.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    await prisma.$disconnect();
  });

  it('should consume a confirmed record atomically at most once', async () => {
    const hash = 'a'.repeat(64);
    const expiresAt = new Date(Date.now() + 60_000);
    const created = await repository.create({
      userId,
      operation: 'syncnotes_retirar_material',
      parameters: { materialId: 'mat-1', expectedVersion: 1 },
      parametersHash: hash,
      parametersVersion: 'v1',
      expiresAt,
    });

    await repository.resolveIfPending({
      id: created.id,
      userId,
      nextStatus: ConfirmationStatus.CONFIRMED,
      resolvedAt: new Date(),
      now: new Date(),
    });

    const [first, second] = await Promise.all([
      repository.consumeIfConfirmed({
        id: created.id,
        userId,
        operation: 'syncnotes_retirar_material',
        parametersHash: hash,
        parametersVersion: 'v1',
        idempotencyKey: 'idem-db-1',
        now: new Date(),
      }),
      repository.consumeIfConfirmed({
        id: created.id,
        userId,
        operation: 'syncnotes_retirar_material',
        parametersHash: hash,
        parametersVersion: 'v1',
        idempotencyKey: 'idem-db-2',
        now: new Date(),
      }),
    ]);

    const succeeded = [first, second].filter((item) => item !== null);
    expect(succeeded).toHaveLength(1);
    expect(succeeded[0]?.status).toBe(ConfirmationStatus.CONSUMED);
  });

  it('should leave confirmation unchanged when parameters hash does not match', async () => {
    const created = await repository.create({
      userId,
      operation: 'syncnotes_retirar_material',
      parameters: { materialId: 'mat-1', expectedVersion: 1 },
      parametersHash: 'c'.repeat(64),
      parametersVersion: 'v1',
      expiresAt: new Date(Date.now() + 60_000),
    });
    await repository.resolveIfPending({
      id: created.id,
      userId,
      nextStatus: ConfirmationStatus.CONFIRMED,
      resolvedAt: new Date(),
      now: new Date(),
    });

    const rejected = await repository.consumeIfConfirmed({
      id: created.id,
      userId,
      operation: 'syncnotes_retirar_material',
      parametersHash: 'd'.repeat(64),
      parametersVersion: 'v1',
      idempotencyKey: 'idem-db-mismatch',
      now: new Date(),
    });

    expect(rejected).toBeNull();
    const persisted = await repository.findById(created.id);
    expect(persisted?.status).toBe(ConfirmationStatus.CONFIRMED);
  });

  it('should persist parameters verbatim, including nested and escaped values', async () => {
    const parameters = {
      materialId: 'mat-1',
      nested: { list: [1, null, 'ñ'], empty: {} },
      escaped: 'a\u0000b',
    };
    const created = await repository.create({
      userId,
      operation: 'syncnotes_retirar_material',
      parameters,
      parametersHash: 'e'.repeat(64),
      parametersVersion: 'v1',
      expiresAt: new Date(Date.now() + 60_000),
    });

    const persisted = await repository.findById(created.id);
    expect(persisted?.parameters).toEqual(parameters);
  });

  it('should recognize an agent run only for the owner of its conversation', async () => {
    const conversation = await prisma.conversation.create({
      data: { ownerId: userId, agentRuns: { create: {} } },
      include: { agentRuns: true },
    });
    const agentRunId = conversation.agentRuns[0]!.id;

    expect(await repository.isAgentRunOwnedBy(agentRunId, userId)).toBe(true);
    expect(await repository.isAgentRunOwnedBy(agentRunId, randomUUID())).toBe(
      false,
    );
    expect(await repository.isAgentRunOwnedBy(randomUUID(), userId)).toBe(
      false,
    );
  });
});
