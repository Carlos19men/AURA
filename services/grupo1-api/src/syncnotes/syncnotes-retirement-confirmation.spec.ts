import {
  ConflictException,
  ForbiddenException,
  GoneException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MaterialStatus } from '@prisma/client';
import { ConfirmationRejectionReason } from '../common/confirmation/confirmation.constants.js';
import { computeConfirmationParametersHash } from '../common/confirmation/confirmation-parameters.hash.js';
import type { ConfirmationVerifierPort } from '../common/confirmation/confirmation-verifier.port.js';
import type { MaterialAccessService } from './application/material-access.service.js';
import { SyncnotesRetirementService } from './application/syncnotes-retirement.service.js';
import type { SyncnotesRepository } from './infrastructure/persistence/syncnotes.repository.js';

const MATERIAL_ID = '00000000-0000-4000-8000-000000000010';
const OWNER_UUID = '00000000-0000-4000-8000-000000000020';
const USER_EXTERNAL_ID = '00000000-0000-4000-8000-000000000030';
const CONF_ID = '00000000-0000-4000-8000-000000000040';

function createHarness(params: {
  verifier: ConfirmationVerifierPort;
  initialStatus?: MaterialStatus;
}) {
  const status = params.initialStatus ?? MaterialStatus.ACTIVE;
  const retireAtomically = vi.fn(async () => ({ count: 1 }));
  const repository = {
    canFindOperationByIdempotencyKey: vi.fn(() => false),
    canReleaseOperationIdempotencyKey: vi.fn(() => false),
    findVersionSummariesForRetirement: vi.fn(async () => [
      { id: 'v1', versionNumber: 2, _count: { blocks: 1 } },
    ]),
    findSourceReferencesByMaterial: vi.fn(async () => []),
    countPermissionsByMaterial: vi.fn(async () => 0),
    countOperationsByMaterial: vi.fn(async () => 0),
    retireMaterialAtomically: retireAtomically,
    findMaterialRetirementState: vi.fn(async () => ({
      id: MATERIAL_ID,
      status: MaterialStatus.REVOKED,
      updatedAt: new Date('2026-12-30T14:00:00.000Z'),
      retentionUntil: null,
      versions: [{ id: 'v1', versionNumber: 2 }],
    })),
  } as unknown as SyncnotesRepository;

  const access = {
    authorizeMaterialRetirement: vi.fn(async () => ({
      actor: { ownerId: OWNER_UUID, externalId: USER_EXTERNAL_ID },
      material: {
        id: MATERIAL_ID,
        ownerId: OWNER_UUID,
        status,
        updatedAt: new Date('2026-12-30T14:00:00.000Z'),
        retentionUntil: null,
        owner: { externalId: USER_EXTERNAL_ID },
      },
    })),
  } as unknown as MaterialAccessService;

  const service = new SyncnotesRetirementService(
    repository,
    access,
    undefined,
    undefined,
    params.verifier,
  );

  return { service, retireAtomically, repository };
}

describe('SyncnotesRetirementService confirmation verification (CHAT-18)', () => {
  it('should verify exact parameter hash before retiring material once', async () => {
    const verifyConfirmation = vi.fn(async () => ({
      verified: true,
      mode: 'platform_auth' as const,
      replayed: false,
    }));
    const { service, retireAtomically } = createHarness({
      verifier: { verifyConfirmation },
    });

    const response = await service.retireMaterial(
      MATERIAL_ID,
      { expectedVersion: 2 },
      {
        requester: { ownerId: USER_EXTERNAL_ID },
        confirmationId: CONF_ID,
        idempotencyKey: 'idem-ok-1',
      },
    );

    expect(response.status).toBe(MaterialStatus.REVOKED);
    expect(retireAtomically).toHaveBeenCalledTimes(1);
    expect(verifyConfirmation).toHaveBeenCalledWith({
      confirmationId: CONF_ID,
      actorId: USER_EXTERNAL_ID,
      operationId: 'syncnotes_retirar_material',
      parametersHash: computeConfirmationParametersHash(
        { materialId: MATERIAL_ID, expectedVersion: 2 },
        'v1',
      ),
      parametersVersion: 'v1',
      idempotencyKey: 'idem-ok-1',
    });
  });

  it('should return same result on idempotent replay without re-retiring', async () => {
    const verifyConfirmation = vi.fn(async () => ({
      verified: true,
      mode: 'platform_auth' as const,
      replayed: true,
    }));
    const { service, retireAtomically } = createHarness({
      verifier: { verifyConfirmation },
      initialStatus: MaterialStatus.REVOKED,
    });

    const response = await service.retireMaterial(
      MATERIAL_ID,
      { expectedVersion: 2 },
      {
        requester: { ownerId: USER_EXTERNAL_ID },
        confirmationId: CONF_ID,
        idempotencyKey: 'idem-ok-1',
      },
    );

    expect(response.alreadyRevoked).toBe(true);
    expect(retireAtomically).not.toHaveBeenCalled();
  });

  it('should reject a reused Idempotency-Key without consuming the confirmation', async () => {
    const verifyConfirmation = vi.fn(async () => ({
      verified: true,
      mode: 'platform_auth' as const,
    }));
    const { service, repository } = createHarness({
      verifier: { verifyConfirmation },
    });
    repository.canFindOperationByIdempotencyKey = () => true;
    repository.findOperationSummaryByIdempotencyKey = vi.fn(async () => ({
      id: 'op-1',
      createdAt: new Date(),
    })) as never;

    await expect(
      service.retireMaterial(
        MATERIAL_ID,
        { expectedVersion: 2 },
        {
          requester: { ownerId: USER_EXTERNAL_ID },
          confirmationId: CONF_ID,
          idempotencyKey: 'idem-taken',
        },
      ),
    ).rejects.toMatchObject({ response: { code: 'IDEMPOTENCY_KEY_CONFLICT' } });
    expect(verifyConfirmation).not.toHaveBeenCalled();
  });

  it.each([
    ['accepted', true, 1],
    ['rejected', false, 0],
  ])(
    'should release an expired Idempotency-Key only when the code is %s',
    async (_case, verified, releases) => {
      const { service, repository } = createHarness({
        verifier: {
          verifyConfirmation: vi.fn(async () => ({
            verified,
            mode: 'platform_auth' as const,
          })),
        },
      });
      const release = vi.fn(async () => undefined);
      repository.canFindOperationByIdempotencyKey = () => true;
      repository.canReleaseOperationIdempotencyKey = () => true;
      repository.releaseOperationIdempotencyKey = release as never;
      repository.findOperationSummaryByIdempotencyKey = vi.fn(async () => ({
        id: 'op-1',
        status: 'SUCCEEDED',
        createdAt: new Date('2020-01-01T00:00:00.000Z'),
      })) as never;

      await service
        .retireMaterial(
          MATERIAL_ID,
          { expectedVersion: 2 },
          {
            requester: { ownerId: USER_EXTERNAL_ID },
            confirmationId: CONF_ID,
            idempotencyKey: 'idem-expired',
          },
        )
        .catch(() => undefined);
      expect(release).toHaveBeenCalledTimes(releases);
    },
  );

  it('should reject a stale version without consuming the confirmation', async () => {
    const verifyConfirmation = vi.fn(async () => ({
      verified: true,
      mode: 'platform_auth' as const,
    }));
    const { service, retireAtomically } = createHarness({
      verifier: { verifyConfirmation },
    });

    await expect(
      service.retireMaterial(
        MATERIAL_ID,
        { expectedVersion: 1 },
        {
          requester: { ownerId: USER_EXTERNAL_ID },
          confirmationId: CONF_ID,
          idempotencyKey: 'idem-stale',
        },
      ),
    ).rejects.toMatchObject({ response: { code: 'VERSION_CONFLICT' } });

    expect(verifyConfirmation).not.toHaveBeenCalled();
    expect(retireAtomically).not.toHaveBeenCalled();
  });

  it.each([
    [
      ConfirmationRejectionReason.CONFIRMATION_NOT_FOUND,
      ForbiddenException,
    ],
    [
      ConfirmationRejectionReason.CONFIRMATION_OWNER_MISMATCH,
      ForbiddenException,
    ],
    [
      ConfirmationRejectionReason.CONFIRMATION_OPERATION_MISMATCH,
      ForbiddenException,
    ],
    [
      ConfirmationRejectionReason.CONFIRMATION_PARAMETERS_MISMATCH,
      ForbiddenException,
    ],
    [
      ConfirmationRejectionReason.CONFIRMATION_NOT_APPROVED,
      ForbiddenException,
    ],
    [ConfirmationRejectionReason.CONFIRMATION_ALREADY_USED, ConflictException],
    [ConfirmationRejectionReason.CONFIRMATION_EXPIRED, GoneException],
    [
      ConfirmationRejectionReason.CONFIRMATION_SERVICE_UNAVAILABLE,
      ServiceUnavailableException,
    ],
  ])(
    'should reject with zero writes when verification fails with %s',
    async (reason, expectedError) => {
      const verifyConfirmation = vi.fn(async () => ({
        verified: false,
        mode: 'platform_auth' as const,
        reason,
      }));
      const { service, retireAtomically } = createHarness({
        verifier: { verifyConfirmation },
      });

      await expect(
        service.retireMaterial(
          MATERIAL_ID,
          { expectedVersion: 2 },
          {
            requester: { ownerId: USER_EXTERNAL_ID },
            confirmationId: CONF_ID,
            idempotencyKey: 'idem-reject',
          },
        ),
      ).rejects.toBeInstanceOf(expectedError);

      expect(retireAtomically).not.toHaveBeenCalled();
    },
  );
});
