import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { DelegatedAudience, DelegatedScope } from '../../auth/domain/delegated-token.types.js';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import { G1_SYNCACADEMIA_LAB_AVAILABILITY_UPSTREAM_PATH } from '../g1-catalog.constants.js';
import type { G1HttpAdapter } from '../infrastructure/g1-http.adapter.js';
import { SyncacademiaLaboratoryAvailabilityController } from './syncacademia-laboratory-availability.controller.js';

const STUDENT_USER: AuthenticatedUser = {
  userId: 'user-01',
  role: ChatUserRole.USER,
  email: 'student@example.com',
  displayName: 'Student',
};

const ADMIN_USER: AuthenticatedUser = {
  userId: 'admin-01',
  role: ChatUserRole.ADMIN,
  email: 'admin@example.com',
  displayName: 'Admin',
};

const SAMPLE_FILE = {
  originalname: 'labs.xlsx',
  mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  size: 16,
  buffer: Buffer.from('fake-xlsx-bytes!'),
};

describe('SyncacademiaLaboratoryAvailabilityController', () => {
  it('should throw ForbiddenException when caller role is not ADMIN', async () => {
    const adapter = { sendMultipart: vi.fn() } as unknown as G1HttpAdapter;
    const controller = new SyncacademiaLaboratoryAvailabilityController(adapter);

    await expect(
      controller.uploadLaboratoryAvailability(STUDENT_USER, SAMPLE_FILE),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(adapter.sendMultipart).not.toHaveBeenCalled();
  });

  it('should throw BadRequestException when ADMIN sends no file', async () => {
    const adapter = { sendMultipart: vi.fn() } as unknown as G1HttpAdapter;
    const controller = new SyncacademiaLaboratoryAvailabilityController(adapter);

    await expect(
      controller.uploadLaboratoryAvailability(ADMIN_USER, undefined),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(adapter.sendMultipart).not.toHaveBeenCalled();
  });

  it('should forward the file with delegated admin scope when caller is ADMIN', async () => {
    const expected = { data: { processedRows: 2, updatedLaboratories: 1 } };
    const adapter = {
      sendMultipart: vi.fn().mockResolvedValue({ status: 200, body: expected }),
    } as unknown as G1HttpAdapter;
    const controller = new SyncacademiaLaboratoryAvailabilityController(adapter);

    const result = await controller.uploadLaboratoryAvailability(ADMIN_USER, SAMPLE_FILE);

    expect(result).toEqual(expected);
    expect(adapter.sendMultipart).toHaveBeenCalledWith({
      service: DelegatedAudience.SYNCACADEMIA,
      scopes: [DelegatedScope.SYNCACADEMIA_ADMIN],
      path: G1_SYNCACADEMIA_LAB_AVAILABILITY_UPSTREAM_PATH,
      user: ADMIN_USER,
      fieldName: 'file',
      file: {
        originalname: SAMPLE_FILE.originalname,
        mimetype: SAMPLE_FILE.mimetype,
        buffer: SAMPLE_FILE.buffer,
      },
    });
  });
});
