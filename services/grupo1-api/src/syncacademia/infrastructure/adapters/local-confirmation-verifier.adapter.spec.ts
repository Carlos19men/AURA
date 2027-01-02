import { G1AuthMode } from '../../../common/auth/delegated-auth.constants.js';
import { PlatformDelegatedTokenVerifierService } from '../../../common/auth/platform-delegated-token-verifier.service.js';
import { ConfirmationRejectionReason } from '../../domain/syncacademia.enums.js';
import { ResourceCatalogOperationId } from '../../resource-catalog.constants.js';
import { ScheduleConfirmationOperationId } from '../../schedule-confirmation.constants.js';
import { LocalConfirmationVerifierAdapter } from './local-confirmation-verifier.adapter.js';

describe('LocalConfirmationVerifierAdapter', () => {
  let adapter: LocalConfirmationVerifierAdapter;
  const params = {
    confirmationId: 'conf-sa13-001',
    actorId: 'fixture-admin-001',
    operationId: ResourceCatalogOperationId.UPSERT_REFERENCE,
  };

  beforeEach(() => {
    adapter = new LocalConfirmationVerifierAdapter(
      new PlatformDelegatedTokenVerifierService(),
    );
  });

  afterEach(() => {
    adapter.reset();
    vi.unstubAllEnvs();
  });

  it('should accept a well-formed confirmation when running with the local double', async () => {
    vi.stubEnv('G1_AUTH_MODE', G1AuthMode.LOCAL_DOUBLE);

    const result = await adapter.verifyConfirmation(params);

    expect(result.verified).toBe(true);
  });

  it('should reject every confirmation when running in integrated mode', async () => {
    vi.stubEnv('G1_AUTH_MODE', G1AuthMode.INTEGRATED);

    const result = await adapter.verifyConfirmation(params);

    expect(result.verified).toBe(false);
  });

  it('should validate registered confirmations for expiry, actor, operation, and resource', async () => {
    vi.stubEnv('G1_AUTH_MODE', G1AuthMode.LOCAL_DOUBLE);
    const future = new Date(Date.now() + 60_000);
    const past = new Date(Date.now() - 60_000);

    adapter.registerConfirmation({
      confirmationId: 'conf-valid-001',
      actorId: 'student-1',
      operationId: ScheduleConfirmationOperationId.CONFIRM_SCHEDULE,
      resourceId: 'import-1',
      expiresAt: future,
    });
    adapter.registerConfirmation({
      confirmationId: 'conf-stale-001',
      actorId: 'student-1',
      operationId: ScheduleConfirmationOperationId.CONFIRM_SCHEDULE,
      resourceId: 'import-1',
      expiresAt: past,
    });

    expect(
      await adapter.verifyConfirmation({
        confirmationId: 'conf-valid-001',
        actorId: 'student-1',
        operationId: ScheduleConfirmationOperationId.CONFIRM_SCHEDULE,
        resourceId: 'import-1',
      }),
    ).toMatchObject({ verified: true });

    expect(
      await adapter.verifyConfirmation({
        confirmationId: 'conf-stale-001',
        actorId: 'student-1',
        operationId: ScheduleConfirmationOperationId.CONFIRM_SCHEDULE,
        resourceId: 'import-1',
      }),
    ).toMatchObject({
      verified: false,
      reason: ConfirmationRejectionReason.EXPIRED,
    });

    expect(
      await adapter.verifyConfirmation({
        confirmationId: 'conf-expired-unregistered',
        actorId: 'student-1',
        operationId: ScheduleConfirmationOperationId.CONFIRM_SCHEDULE,
        resourceId: 'import-1',
      }),
    ).toMatchObject({
      verified: false,
      reason: ConfirmationRejectionReason.EXPIRED,
    });

    expect(
      await adapter.verifyConfirmation({
        confirmationId: 'conf-valid-001',
        actorId: 'student-2',
        operationId: ScheduleConfirmationOperationId.CONFIRM_SCHEDULE,
        resourceId: 'import-1',
      }),
    ).toMatchObject({
      verified: false,
      reason: ConfirmationRejectionReason.ACTOR_MISMATCH,
    });

    expect(
      await adapter.verifyConfirmation({
        confirmationId: 'conf-valid-001',
        actorId: 'student-1',
        operationId: ResourceCatalogOperationId.UPSERT_REFERENCE,
        resourceId: 'import-1',
      }),
    ).toMatchObject({
      verified: false,
      reason: ConfirmationRejectionReason.OPERATION_MISMATCH,
    });

    expect(
      await adapter.verifyConfirmation({
        confirmationId: 'conf-valid-001',
        actorId: 'student-1',
        operationId: ScheduleConfirmationOperationId.CONFIRM_SCHEDULE,
        resourceId: 'import-2',
      }),
    ).toMatchObject({
      verified: false,
      reason: ConfirmationRejectionReason.RESOURCE_MISMATCH,
    });
  });
});
