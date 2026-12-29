/** Subjects and campuses belong to the shared academic catalog, which does not exist yet (D03). */
export interface AcademicCatalog {
  hasSubject(id: string): boolean;
  hasCampus(id: string): boolean;
}

export const ACADEMIC_CATALOG = Symbol('ACADEMIC_CATALOG');

/** Local double with invented identifiers. */
export class LocalAcademicCatalog implements AcademicCatalog {
  private readonly subjects = new Set(['subject-example-01', 'subject-example-02', 'subject-example-03', 'subject-example-04']);
  private readonly campuses = new Set(['campus-example-01', 'campus-example-02']);

  hasSubject(id: string) {
    return this.subjects.has(id);
  }

  hasCampus(id: string) {
    return this.campuses.has(id);
  }

  withdraw(subjectId: string) {
    this.subjects.delete(subjectId);
  }

  restore(subjectId: string) {
    this.subjects.add(subjectId);
  }
}
