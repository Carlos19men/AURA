import { HttpStatus } from '@nestjs/common';
import {
  AcademicImportOperationStatus,
  AcademicPeriodStatus,
} from '@prisma/client';
import { G1AuthMode } from '../../common/auth/delegated-auth.constants.js';
import { PlatformDelegatedTokenVerifierService } from '../../common/auth/platform-delegated-token-verifier.service.js';
import type { ChatApiConfirmationVerifierAdapter } from '../../common/confirmation/chat-api-confirmation-verifier.adapter.js';
import { computeConfirmationParametersHash } from '../../common/confirmation/confirmation-parameters.hash.js';
import {
  CONFIRMATION_PARAMETERS_VERSION_V1,
  CONFIRMATION_VERIFY_MODE_PLATFORM,
} from '../../common/confirmation/confirmation.constants.js';
import { ACADEMIC_TIMEZONE } from '../syncacademia.constants.js';
import {
  AuthContextMode,
  ScheduleClassModality,
  SyncacademiaScope,
} from '../domain/syncacademia.enums.js';
import { LocalConfirmationVerifierAdapter } from '../infrastructure/adapters/local-confirmation-verifier.adapter.js';
import { SyncacademiaConfirmationVerifierAdapter } from '../infrastructure/adapters/syncacademia-confirmation-verifier.adapter.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import { ScheduleConfirmationOperationId } from '../schedule-confirmation.constants.js';
import {
  AcademicLoadWriteStatus,
  type AcademicLoadRepositoryPort,
  type ConfirmationIdempotencyRecord,
  type ScheduleImportReviewRecord,
} from './ports/academic-load-repository.port.js';
import type { AuthenticatedActor } from './ports/actor-context.port.js';
import { ScheduleConfirmationService } from './schedule-confirmation.service.js';
import type { ConfirmScheduleCommand } from './schedule-confirmation.types.js';

const TEST_IMPORT_ID = '00000000-0000-4000-8000-000000000201';
const TEST_LOAD_ID = '00000000-0000-4000-8000-000000000301';
const TEST_CONFIRMATION_ID = '00000000-0000-4000-8000-000000000401';
const TEST_IDEMPOTENCY_KEY = 'idem-schedule-confirm-001';
const TEST_REQUEST_ID = 'req-schedule-confirm-001';
const TEST_ACTOR: AuthenticatedActor = {
  actorId: 'student-001',
  role: 'student',
  scopes: [SyncacademiaScope.WRITE],
  mode: AuthContextMode.PLATFORM_AUTH,
};

function buildCommand(): ConfirmScheduleCommand {
  return {
    expectedVersion: 1,
    classes: [
      {
        subjectId: 'subject-calculo-1',
        courseOfferingId: 'offering-calculo-1',
        title: 'Calculus I',
        dayOfWeek: 2,
        startLocalTime: '10:00',
        endLocalTime: '12:00',
        timeZone: ACADEMIC_TIMEZONE,
        startsOn: '2026-01-12',
        endsOn: '2026-06-30',
        room: null,
        teacher: null,
        modality: ScheduleClassModality.IN_PERSON,
      },
    ],
  };
}

function buildImportRecord(): ScheduleImportReviewRecord {
  return {
    id: TEST_IMPORT_ID,
    ownerId: 'owner-db-001',
    ownerExternalId: TEST_ACTOR.actorId,
    periodId: 'period-db-001',
    periodExternalId: 'period-2026-1',
    periodStartsAt: new Date('2026-01-01T00:00:00.000Z'),
    periodEndsAt: new Date('2026-07-31T00:00:00.000Z'),
    periodStatus: AcademicPeriodStatus.ACTIVE,
    sourceId: 'source-db-001',
    sourceDocumentId: 'doc-001',
    status: AcademicImportOperationStatus.NEEDS_INPUT,
    metadata: { draft: { draftId: 'draft-001', items: [], issues: [] } },
    createdAt: new Date(Date.now() - 10 * 60 * 1000),
    completedAt: new Date(Date.now() - 5 * 60 * 1000),
    confirmedLoadVersion: null,
  };
}

function buildRepository(): {
  repo: AcademicLoadRepositoryPort;
  confirmAcademicLoad: ReturnType<typeof vi.fn>;
  findConfirmationIdempotencyRecord: ReturnType<typeof vi.fn>;
} {
  const confirmAcademicLoad = vi.fn().mockResolvedValue({
    status: AcademicLoadWriteStatus.CONFIRMED,
    loadId: TEST_LOAD_ID,
    periodId: 'period-2026-1',
    version: 1,
    confirmedAt: new Date('2026-12-30T14:00:00.000Z'),
    replacedPreviousVersion: null,
  });
  const findConfirmationIdempotencyRecord = vi.fn().mockResolvedValue(null);
  const repo: AcademicLoadRepositoryPort = {
    findScheduleImportById: vi.fn().mockResolvedValue(buildImportRecord()),
    findCurrentPeriodLoadVersion: vi.fn().mockResolvedValue(0),
    findConfirmationIdempotencyRecord,
    confirmAcademicLoad,
  };
  return { repo, confirmAcademicLoad, findConfirmationIdempotencyRecord };
}

describe('ScheduleConfirmationService (integrated confirmation)', () => {
  const tokenVerifier = new PlatformDelegatedTokenVerifierService();
  let chatVerifyMock: ReturnType<typeof vi.fn>;
  let service: ScheduleConfirmationService;
  let confirmAcademicLoad: ReturnType<typeof vi.fn>;
  let findConfirmationIdempotencyRecord: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubEnv('G1_AUTH_MODE', G1AuthMode.INTEGRATED);
    chatVerifyMock = vi.fn();
    const chatApiVerifier = {
      verifyConfirmation: chatVerifyMock,
    } as unknown as ChatApiConfirmationVerifierAdapter;
    const localVerifier = new LocalConfirmationVerifierAdapter(tokenVerifier);
    const adapter = new SyncacademiaConfirmationVerifierAdapter(
      tokenVerifier,
      chatApiVerifier,
      localVerifier,
    );
    const built = buildRepository();
    confirmAcademicLoad = built.confirmAcademicLoad;
    findConfirmationIdempotencyRecord = built.findConfirmationIdempotencyRecord;
    service = new ScheduleConfirmationService(built.repo, adapter);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('should accept a confirmation verified by chat-api in integrated mode', async () => {
    const command = buildCommand();
    const expectedHash = computeConfirmationParametersHash(
      { importId: TEST_IMPORT_ID, ...command },
      CONFIRMATION_PARAMETERS_VERSION_V1,
    );
    chatVerifyMock.mockResolvedValue({
      verified: true,
      mode: CONFIRMATION_VERIFY_MODE_PLATFORM,
    });

    const result = await service.confirmScheduleImport(
      TEST_IMPORT_ID,
      command,
      TEST_ACTOR,
      {
        requestId: TEST_REQUEST_ID,
        idempotencyKey: TEST_IDEMPOTENCY_KEY,
        confirmationId: TEST_CONFIRMATION_ID,
      },
    );

    expect(chatVerifyMock).toHaveBeenCalledWith({
      confirmationId: TEST_CONFIRMATION_ID,
      actorId: TEST_ACTOR.actorId,
      operationId: ScheduleConfirmationOperationId.CONFIRM_SCHEDULE,
      resourceId: TEST_IMPORT_ID,
      parametersHash: expectedHash,
      parametersVersion: CONFIRMATION_PARAMETERS_VERSION_V1,
      idempotencyKey: TEST_IDEMPOTENCY_KEY,
    });
    expect(confirmAcademicLoad).toHaveBeenCalledTimes(1);
    expect(result.data.loadId).toBe(TEST_LOAD_ID);
    expect(result.data.version).toBe(1);
  });

  it('should reject an unverified confirmation in integrated mode without writing', async () => {
    chatVerifyMock.mockResolvedValue({
      verified: false,
      mode: CONFIRMATION_VERIFY_MODE_PLATFORM,
    });

    await expect(
      service.confirmScheduleImport(TEST_IMPORT_ID, buildCommand(), TEST_ACTOR, {
        requestId: TEST_REQUEST_ID,
        idempotencyKey: TEST_IDEMPOTENCY_KEY,
        confirmationId: TEST_CONFIRMATION_ID,
      }),
    ).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
    } satisfies Partial<SyncacademiaProblemException>);

    expect(confirmAcademicLoad).not.toHaveBeenCalled();
  });

  it('should return the same result when replaying with the same idempotency key', async () => {
    chatVerifyMock.mockResolvedValue({
      verified: true,
      mode: CONFIRMATION_VERIFY_MODE_PLATFORM,
    });
    const command = buildCommand();
    const first = await service.confirmScheduleImport(
      TEST_IMPORT_ID,
      command,
      TEST_ACTOR,
      {
        requestId: TEST_REQUEST_ID,
        idempotencyKey: TEST_IDEMPOTENCY_KEY,
        confirmationId: TEST_CONFIRMATION_ID,
      },
    );
    const savedCall = confirmAcademicLoad.mock.calls[0]?.[0] as {
      requestHash: string;
    };
    const idempotencyRecord: ConfirmationIdempotencyRecord = {
      idempotencyKey: TEST_IDEMPOTENCY_KEY,
      actorId: TEST_ACTOR.actorId,
      importOperationId: TEST_IMPORT_ID,
      requestHash: savedCall.requestHash,
      loadId: TEST_LOAD_ID,
      periodExternalId: 'period-2026-1',
      responseVersion: 1,
      responseConfirmedAt: new Date(first.data.confirmedAt),
      replacedPreviousVersion: null,
    };
    findConfirmationIdempotencyRecord.mockResolvedValue(idempotencyRecord);

    const replay = await service.confirmScheduleImport(
      TEST_IMPORT_ID,
      command,
      TEST_ACTOR,
      {
        requestId: TEST_REQUEST_ID,
        idempotencyKey: TEST_IDEMPOTENCY_KEY,
        confirmationId: TEST_CONFIRMATION_ID,
      },
    );

    expect(confirmAcademicLoad).toHaveBeenCalledTimes(1);
    expect(replay.data).toEqual(first.data);
  });
});
