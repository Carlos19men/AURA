import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuthContextMode } from '../domain/syncacademia.enums.js';
import { LABORATORY_AVAILABILITY_MAX_FILE_BYTES } from '../laboratory-availability.constants.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import { ErrorCode } from '../syncacademia.constants.js';
import { LaboratoryAvailabilityService } from './laboratory-availability.service.js';
import type { LaboratoryAvailabilityRepositoryPort } from './ports/laboratory-availability-repository.port.js';

const ADMIN_ACTOR = {
  actorId: 'admin-01',
  scopes: ['syncacademia:admin'],
  mode: AuthContextMode.DELEGATED_JWT,
  correlationId: 'corr-01',
};

describe('LaboratoryAvailabilityService', () => {
  it('should reject with BAD_REQUEST when no file is provided', async () => {
    const repository: LaboratoryAvailabilityRepositoryPort = {
      replaceLaboratories: vi.fn(),
    };
    const service = new LaboratoryAvailabilityService(repository);

    await expect(
      service.uploadAvailability(undefined, ADMIN_ACTOR, 'req-01'),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
    });
    expect(repository.replaceLaboratories).not.toHaveBeenCalled();
  });

  it('should reject with FILE_TOO_LARGE when file exceeds 2 MB', async () => {
    const repository: LaboratoryAvailabilityRepositoryPort = {
      replaceLaboratories: vi.fn(),
    };
    const service = new LaboratoryAvailabilityService(repository);

    await expect(
      service.uploadAvailability(
        {
          originalname: 'labs.xlsx',
          mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          size: LABORATORY_AVAILABILITY_MAX_FILE_BYTES + 1,
          buffer: Buffer.from('x'),
        },
        ADMIN_ACTOR,
        'req-02',
      ),
    ).rejects.toBeInstanceOf(SyncacademiaProblemException);
    expect(repository.replaceLaboratories).not.toHaveBeenCalled();
  });

  it('should reject with UNSUPPORTED_FORMAT when filename is not .xlsx', async () => {
    const repository: LaboratoryAvailabilityRepositoryPort = {
      replaceLaboratories: vi.fn(),
    };
    const service = new LaboratoryAvailabilityService(repository);

    try {
      await service.uploadAvailability(
        {
          originalname: 'labs.csv',
          mimetype: 'text/csv',
          size: 10,
          buffer: Buffer.from('a,b\n1,2'),
        },
        ADMIN_ACTOR,
        'req-03',
      );
      expect.fail('Expected SyncacademiaProblemException');
    } catch (error) {
      expect(error).toBeInstanceOf(SyncacademiaProblemException);
      expect((error as SyncacademiaProblemException).getStatus()).toBe(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      );
      expect((error as SyncacademiaProblemException).code).toBe(
        ErrorCode.UNSUPPORTED_FORMAT,
      );
    }
    expect(repository.replaceLaboratories).not.toHaveBeenCalled();
  });
});
