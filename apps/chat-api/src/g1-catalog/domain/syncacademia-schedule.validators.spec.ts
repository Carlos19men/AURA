import {
  validateSyncacademiaConfirmScheduleInput,
  validateSyncacademiaConfirmScheduleOutput,
  validateSyncacademiaGetDraftInput,
  validateSyncacademiaGetDraftOutput,
  validateSyncacademiaGetOperationInput,
  validateSyncacademiaGetOperationOutput,
} from './syncacademia-schedule.validators.js';

const META = {
  requestId: 'req-chat16-01',
  generatedAt: '2027-01-02T16:00:00.000Z',
  completeness: 'complete',
  warnings: [],
  missingFields: [],
};

const VALID_CLASS = {
  subjectId: 'CALC-101',
  courseOfferingId: 'SEC-A',
  title: 'Cálculo I',
  dayOfWeek: 1,
  startLocalTime: '08:00',
  endLocalTime: '10:00',
  timeZone: 'America/Caracas',
  startsOn: '2026-01-12',
  endsOn: '2026-06-30',
  room: 'A-101',
  teacher: 'Prof. Pérez',
  modality: 'in_person',
};

describe('syncacademia-schedule.validators', () => {
  it('validates operation status input and output envelopes', () => {
    expect(
      validateSyncacademiaGetOperationInput({
        pathParams: { operationId: 'op-123' },
      }).ok,
    ).toBe(true);
    expect(
      validateSyncacademiaGetOperationInput({
        pathParams: { operationId: '../bad' },
      }).ok,
    ).toBe(false);

    expect(
      validateSyncacademiaGetOperationOutput({
        data: {
          operationId: 'op-123',
          status: 'needs_input',
          channel: 'pdf_schedule',
          progress: 100,
          confirmed: false,
          resultRefs: [],
          source: { sourceType: 'PDF', documentId: 'doc-1', version: 1, certified: false },
          errorCode: null,
          errorMessage: null,
        },
        meta: META,
      }).ok,
    ).toBe(true);
  });

  it('validates draft input and output including nullable fields and issues', () => {
    expect(
      validateSyncacademiaGetDraftInput({
        pathParams: { importId: 'imp-123' },
      }).ok,
    ).toBe(true);

    expect(
      validateSyncacademiaGetDraftOutput({
        data: {
          importId: 'imp-123',
          version: 1,
          periodId: 'period-2026-1',
          documentId: 'doc-1',
          classes: [{ ...VALID_CLASS, subjectId: null, room: null, teacher: null }],
          issues: [{ path: 'classes[0].subjectId', message: 'Falta código de materia' }],
        },
        meta: { ...META, completeness: 'partial', missingFields: ['subjectId'] },
      }).ok,
    ).toBe(true);
  });

  it('validates confirmation input and output strictly', () => {
    expect(
      validateSyncacademiaConfirmScheduleInput({
        pathParams: { importId: 'imp-123' },
        body: { expectedVersion: 1, classes: [VALID_CLASS] },
      }).ok,
    ).toBe(true);

    expect(
      validateSyncacademiaConfirmScheduleInput({
        pathParams: { importId: 'imp-123' },
        body: { expectedVersion: 0, classes: [VALID_CLASS] },
      }).ok,
    ).toBe(false);

    expect(
      validateSyncacademiaConfirmScheduleInput({
        pathParams: { importId: 'imp-123' },
        body: { expectedVersion: 1, classes: [{ ...VALID_CLASS, subjectId: '' }] },
      }).ok,
    ).toBe(false);

    expect(
      validateSyncacademiaConfirmScheduleOutput({
        data: {
          loadId: 'load-1',
          periodId: 'period-2026-1',
          version: 1,
          confirmedAt: '2027-01-02T16:10:00.000Z',
        },
        meta: META,
      }).ok,
    ).toBe(true);
  });
});
