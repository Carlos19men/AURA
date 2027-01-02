import { createHmac, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { ConfirmationStatus, UserRole } from '../../../generated/client/index.js';
import { executeG1AgentTool } from '../../agent/domain/g1-agent-tools.js';
import { SessionUseCase } from '../../auth/application/session.use-case.js';
import { SessionGuard } from '../../auth/presentation/session.guard.js';
import { EnvKey } from '../../common/constants/app.constants.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { ConfirmationRecord } from '../application/confirmations.repository.port.js';
import {
  CONFIRMATIONS_REPOSITORY,
  ConfirmationErrorCode,
  InternalConfirmationHeader,
} from '../confirmations.constants.js';
import { ConfirmationsModule } from '../confirmations.module.js';
import { computeConfirmationParametersHash } from '../domain/confirmation-parameters.hash.js';
import { buildInternalConfirmationSigningPayload } from './internal-confirmation.controller.js';

const SECRET = 'chat-18-test-shared-hmac-secret-at-least-32-chars';
const USER_1_ID = '00000000-0000-4000-8000-000000000001';
const USER_1_COOKIE = 'aura_session=valid-student-1';
const OP_RETIRE = 'syncnotes_retirar_material';
const PARAMS = { materialId: '00000000-0000-4000-8000-000000000010', expectedVersion: 2 };
const PARAMS_HASH = computeConfirmationParametersHash(PARAMS, 'v1');

function signVerify(
  body: {
    confirmationId: string;
    userId: string;
    operation: string;
    parametersHash: string;
    parametersVersion?: string;
    idempotencyKey?: string;
  },
  timestamp = String(Date.now()),
  secret = SECRET,
) {
  const payload = buildInternalConfirmationSigningPayload({
    confirmationId: body.confirmationId,
    userId: body.userId,
    operation: body.operation,
    parametersHash: body.parametersHash,
    parametersVersion: body.parametersVersion ?? 'v1',
    idempotencyKey: body.idempotencyKey ?? '',
    timestamp,
  });
  return {
    timestamp,
    signature: createHmac('sha256', secret).update(payload).digest('hex'),
  };
}

function createInMemoryRepo() {
  const records = new Map<string, ConfirmationRecord>();
  return {
    records,
    async isAgentRunOwnedBy() {
      return false;
    },
    async create(input: {
      userId: string;
      agentRunId?: string | null;
      operation: string;
      parameters: Record<string, unknown>;
      parametersHash: string;
      parametersVersion: string;
      expiresAt: Date;
    }) {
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
    async findById(id: string) {
      const found = records.get(id);
      return found ? { ...found } : null;
    },
    async markExpiredIfActive() {
      return false;
    },
    async resolveIfPending(input: {
      id: string;
      userId: string;
      nextStatus: ConfirmationStatus;
      resolvedAt: Date;
      now: Date;
    }) {
      const found = records.get(input.id);
      if (
        !found ||
        found.userId !== input.userId ||
        found.status !== ConfirmationStatus.PENDING ||
        found.expiresAt.getTime() <= input.now.getTime()
      ) {
        return null;
      }
      const next = {
        ...found,
        status: input.nextStatus,
        resolvedAt: input.resolvedAt,
      };
      records.set(input.id, next);
      return { ...next };
    },
    async consumeIfConfirmed(input: {
      id: string;
      userId: string;
      operation: string;
      parametersHash: string;
      parametersVersion: string;
      idempotencyKey: string | null;
      now: Date;
    }) {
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
      const next = {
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

describe('Confirmations HTTP & Internal HMAC (CHAT-18)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    process.env[EnvKey.AURA_DELEGATED_TOKEN_SECRET] = SECRET;
    const repo = createInMemoryRepo();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        ConfirmationsModule,
      ],
      providers: [
        {
          provide: SessionUseCase,
          useValue: {
            resolveSessionUser: vi.fn(async (token?: string) => {
              if (token === 'valid-student-1') {
                return {
                  userId: USER_1_ID,
                  email: 'student1@est.ucab.edu.ve',
                  displayName: 'Student 1',
                  role: UserRole.USER,
                };
              }
              throw new Error('Unauthorized');
            }),
          },
        },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(CONFIRMATIONS_REPOSITORY)
      .useValue(repo)
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    delete process.env[EnvKey.AURA_DELEGATED_TOKEN_SECRET];
    await app.close();
  });

  it('should create, approve, and consume via valid HMAC once', async () => {
    const created = await request(app.getHttpServer())
      .post('/confirmations')
      .set('Cookie', USER_1_COOKIE)
      .send({ operation: OP_RETIRE, parameters: PARAMS })
      .expect(201);

    const confirmationId = created.body.confirmationId as string;
    await request(app.getHttpServer())
      .post(`/confirmations/${confirmationId}/approve`)
      .set('Cookie', USER_1_COOKIE)
      .expect(200);

    const verifyBody = {
      confirmationId,
      userId: USER_1_ID,
      operation: OP_RETIRE,
      parametersHash: PARAMS_HASH,
      parametersVersion: 'v1',
      idempotencyKey: 'idem-e2e-1',
    };
    const signed = signVerify(verifyBody);

    const verifyRes = await request(app.getHttpServer())
      .post('/internal/confirmations/verify')
      .set(InternalConfirmationHeader.TIME, signed.timestamp)
      .set(InternalConfirmationHeader.SIGNATURE, signed.signature)
      .send(verifyBody)
      .expect(200);

    expect(verifyRes.body).toEqual({
      verified: true,
      replayed: false,
      confirmationId,
      status: ConfirmationStatus.CONSUMED,
    });
  });

  it('should return the confirmed parameters and reject an unknown agent run', async () => {
    const created = await request(app.getHttpServer())
      .post('/confirmations')
      .set('Cookie', USER_1_COOKIE)
      .send({ operation: OP_RETIRE, parameters: PARAMS })
      .expect(201);
    const found = await request(app.getHttpServer())
      .get(`/confirmations/${created.body.confirmationId as string}`)
      .set('Cookie', USER_1_COOKIE)
      .expect(200);
    expect(found.body.parameters).toEqual(PARAMS);

    const rejected = await request(app.getHttpServer())
      .post('/confirmations')
      .set('Cookie', USER_1_COOKIE)
      .send({
        operation: OP_RETIRE,
        parameters: PARAMS,
        agentRunId: randomUUID(),
      })
      .expect(404);
    expect(rejected.body.code).toBe(
      ConfirmationErrorCode.CONFIRMATION_AGENT_RUN_NOT_FOUND,
    );
  });

  it('should reject internal verify when HMAC is missing, invalid, or expired', async () => {
    const body = {
      confirmationId: randomUUID(),
      userId: USER_1_ID,
      operation: OP_RETIRE,
      parametersHash: PARAMS_HASH,
    };

    await request(app.getHttpServer())
      .post('/internal/confirmations/verify')
      .send(body)
      .expect(401);

    const badSig = signVerify(body, String(Date.now()), 'wrong-secret-at-least-32-chars-000');
    await request(app.getHttpServer())
      .post('/internal/confirmations/verify')
      .set(InternalConfirmationHeader.TIME, badSig.timestamp)
      .set(InternalConfirmationHeader.SIGNATURE, badSig.signature)
      .send(body)
      .expect(401);

    const expiredSig = signVerify(body, String(Date.now() - 60_000));
    await request(app.getHttpServer())
      .post('/internal/confirmations/verify')
      .set(InternalConfirmationHeader.TIME, expiredSig.timestamp)
      .set(InternalConfirmationHeader.SIGNATURE, expiredSig.signature)
      .send(body)
      .expect(401);
  });

  it('should forbid agent/delegated Bearer tokens and internal headers from approving', async () => {
    const created = await request(app.getHttpServer())
      .post('/confirmations')
      .set('Cookie', USER_1_COOKIE)
      .send({ operation: OP_RETIRE, parameters: PARAMS })
      .expect(201);
    const confirmationId = created.body.confirmationId as string;

    const bearerRes = await request(app.getHttpServer())
      .post(`/confirmations/${confirmationId}/approve`)
      .set('Cookie', USER_1_COOKIE)
      .set('Authorization', 'Bearer delegated-agent-token')
      .expect(401);
    expect(bearerRes.body.code).toBe(
      ConfirmationErrorCode.CONFIRMATION_SESSION_REQUIRED,
    );

    const signed = signVerify({
      confirmationId,
      userId: USER_1_ID,
      operation: OP_RETIRE,
      parametersHash: PARAMS_HASH,
    });
    await request(app.getHttpServer())
      .post(`/confirmations/${confirmationId}/approve`)
      .set('Cookie', USER_1_COOKIE)
      .set(InternalConfirmationHeader.TIME, signed.timestamp)
      .set(InternalConfirmationHeader.SIGNATURE, signed.signature)
      .expect(401);

    const toolResult = await executeG1AgentTool(
      {
        name: 'syncnotes_retirar_material',
        arguments: { materialId: PARAMS.materialId, expectedVersion: 2 },
      },
      {
        user: {
          userId: USER_1_ID,
          email: 'student1@est.ucab.edu.ve',
          displayName: 'Student 1',
          role: UserRole.USER,
        },
        g1CatalogExecutor: { execute: vi.fn() } as never,
        documentsUseCase: {} as never,
        deadlineMs: Date.now() + 5_000,
      },
    );
    expect(toolResult.output).toMatchObject({
      error: { code: 'TOOL_NOT_ALLOWED' },
    });
  });
});
