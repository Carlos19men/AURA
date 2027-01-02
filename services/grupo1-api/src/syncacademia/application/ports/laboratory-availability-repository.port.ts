import type { ParsedLaboratorySchedule } from '../../domain/laboratory-availability.policy.js';

/** Injection token for the laboratory availability persistence repository. */
export const LABORATORY_AVAILABILITY_REPOSITORY_PORT = Symbol(
  'LABORATORY_AVAILABILITY_REPOSITORY_PORT',
);

/** Persistence input for atomically replacing laboratory schedules. */
export interface ReplaceLaboratoryAvailabilityInput {
  actorId: string;
  fileName: string;
  checksumSha256: string;
  reviewedAt: Date;
  laboratories: ParsedLaboratorySchedule[];
}

/** Persistence result summary returned after committing the transaction. */
export interface ReplaceLaboratoryAvailabilityResult {
  updatedLaboratories: number;
  freeWindowsCount: number;
  exceptionsCount: number;
}

/** Repository port for atomic laboratory availability XLSX upserts. */
export interface LaboratoryAvailabilityRepositoryPort {
  replaceLaboratories(
    input: ReplaceLaboratoryAvailabilityInput,
  ): Promise<ReplaceLaboratoryAvailabilityResult>;
}
