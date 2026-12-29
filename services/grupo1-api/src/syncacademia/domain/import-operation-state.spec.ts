import { AcademicImportOperationStatus } from '@prisma/client';
import {
  canActorReadOperation,
  canTransitionOperationStatus,
  isOperationConfirmed,
  isTerminalOperationStatus,
  mapOutcomeToPrismaStatus,
  mapPrismaStatusToPublicStatus,
} from './import-operation-state.js';
import {
  ImportExecutionOutcome,
  ScheduleOperationResponseStatus,
} from './syncacademia.enums.js';

describe('import-operation-state', () => {
  it('should allow valid lifecycle transitions and block terminal exits', () => {
    expect(
      canTransitionOperationStatus(
        AcademicImportOperationStatus.QUEUED,
        AcademicImportOperationStatus.PROCESSING,
      ),
    ).toBe(true);
    expect(
      canTransitionOperationStatus(
        AcademicImportOperationStatus.PROCESSING,
        AcademicImportOperationStatus.NEEDS_INPUT,
      ),
    ).toBe(true);
    expect(
      canTransitionOperationStatus(
        AcademicImportOperationStatus.PROCESSING,
        AcademicImportOperationStatus.SUCCEEDED,
      ),
    ).toBe(true);
    expect(
      canTransitionOperationStatus(
        AcademicImportOperationStatus.PROCESSING,
        AcademicImportOperationStatus.FAILED,
      ),
    ).toBe(true);
    expect(
      canTransitionOperationStatus(
        AcademicImportOperationStatus.SUCCEEDED,
        AcademicImportOperationStatus.FAILED,
      ),
    ).toBe(false);
    expect(
      canTransitionOperationStatus(
        AcademicImportOperationStatus.FAILED,
        AcademicImportOperationStatus.PROCESSING,
      ),
    ).toBe(false);
    expect(
      canTransitionOperationStatus(
        AcademicImportOperationStatus.NEEDS_INPUT,
        AcademicImportOperationStatus.SUCCEEDED,
      ),
    ).toBe(false);
  });

  it('should confirm academic data strictly for SUCCEEDED operations', () => {
    expect(isOperationConfirmed(AcademicImportOperationStatus.QUEUED)).toBe(
      false,
    );
    expect(
      isOperationConfirmed(AcademicImportOperationStatus.PROCESSING),
    ).toBe(false);
    expect(
      isOperationConfirmed(AcademicImportOperationStatus.NEEDS_INPUT),
    ).toBe(false);
    expect(isOperationConfirmed(AcademicImportOperationStatus.FAILED)).toBe(
      false,
    );
    expect(isOperationConfirmed(AcademicImportOperationStatus.SUCCEEDED)).toBe(
      true,
    );
  });

  it('should classify terminal states and map Prisma statuses cleanly', () => {
    expect(
      isTerminalOperationStatus(AcademicImportOperationStatus.QUEUED),
    ).toBe(false);
    expect(
      isTerminalOperationStatus(AcademicImportOperationStatus.PROCESSING),
    ).toBe(false);
    expect(
      isTerminalOperationStatus(AcademicImportOperationStatus.NEEDS_INPUT),
    ).toBe(true);
    expect(
      isTerminalOperationStatus(AcademicImportOperationStatus.SUCCEEDED),
    ).toBe(true);
    expect(
      isTerminalOperationStatus(AcademicImportOperationStatus.FAILED),
    ).toBe(true);

    expect(
      mapPrismaStatusToPublicStatus(AcademicImportOperationStatus.NEEDS_INPUT),
    ).toBe(ScheduleOperationResponseStatus.NEEDS_INPUT);
    expect(mapOutcomeToPrismaStatus(ImportExecutionOutcome.NEEDS_INPUT)).toBe(
      AcademicImportOperationStatus.NEEDS_INPUT,
    );
  });

  it('should allow read access only when actor matches operation owner', () => {
    expect(canActorReadOperation('student-1', 'student-1')).toBe(true);
    expect(canActorReadOperation('student-1', 'student-2')).toBe(false);
    expect(canActorReadOperation('student-1', null)).toBe(false);
  });
});
