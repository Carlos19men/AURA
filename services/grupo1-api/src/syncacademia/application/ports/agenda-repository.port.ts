import type {
  PersistedAcademicDateReference,
  PersistedActiveAcademicLoad,
  PersistedAgendaPeriod,
} from '../../domain/agenda.types.js';

/** Injection token for the SyncAcademia agenda read repository. */
export const AGENDA_REPOSITORY_PORT = Symbol('AGENDA_REPOSITORY_PORT');

/** Read-only repository port loading periods and active confirmed academic loads. */
export interface AgendaRepositoryPort {
  findAcademicPeriodByIdentifier(
    identifier: string,
  ): Promise<PersistedAgendaPeriod | null>;

  findActiveAcademicLoad(
    ownerExternalId: string,
    periodId: string,
  ): Promise<PersistedActiveAcademicLoad | null>;

  findAcademicDatesOverlapping(
    from: Date,
    to: Date,
  ): Promise<PersistedAcademicDateReference[]>;
}
