import {
  ACADEMIC_TIMEZONE,
} from '../syncacademia.constants.js';
import type { DigitalPdfTextLine } from './digital-pdf-extraction.types.js';
import {
  parseCaracasTimeRange,
  parseIsoWeekday,
  parseScheduleLinesToDraft,
} from './schedule-draft-parser.js';
import {
  ExtractedFieldStatus,
  ExtractionIssueCode,
} from './syncacademia.enums.js';

describe('schedule-draft-parser', () => {
  it('should map Spanish and English weekday tokens to ISO 1..7', () => {
    expect(parseIsoWeekday('Lunes')).toBe(1);
    expect(parseIsoWeekday('Miércoles')).toBe(3);
    expect(parseIsoWeekday('Friday')).toBe(5);
    expect(parseIsoWeekday('dom')).toBe(7);
    expect(parseIsoWeekday('funday')).toBeNull();
  });

  it('should parse local America/Caracas time ranges and detect midnight crossing', () => {
    expect(parseCaracasTimeRange('08:00 - 10:00')).toEqual({
      startTime: '08:00',
      endTime: '10:00',
      crossesMidnight: false,
    });
    expect(parseCaracasTimeRange('22:30 - 00:30')).toEqual({
      startTime: '22:30',
      endTime: '00:30',
      crossesMidnight: true,
    });
    expect(parseCaracasTimeRange('25:00 - 26:00')).toBeNull();
  });

  it('should parse complete and partial classes without fabricating missing fields', () => {
    const lines: DigitalPdfTextLine[] = [
      {
        page: 1,
        line: 1,
        offset: 0,
        length: 15,
        text: 'PERIODO: 2026-1',
        isIllegible: false,
      },
      {
        page: 1,
        line: 2,
        offset: 20,
        length: 98,
        text:
          'Materia: Calculo I | Curso: MAT-101 | Seccion: 01 | ' +
          'Dia: Lunes | Hora: 08:00 - 10:00 | Aula: A-12 | Docente: Ana Ruiz',
        isIllegible: false,
      },
      {
        page: 1,
        line: 3,
        offset: 130,
        length: 56,
        text: 'Materia: Algoritmos | Dia: Jueves | Hora: 22:30 - 00:30',
        isIllegible: false,
      },
      {
        page: 2,
        line: 1,
        offset: 210,
        length: 12,
        text: '###badbytes',
        isIllegible: true,
      },
    ];

    const result = parseScheduleLinesToDraft(lines);

    expect(result.classes).toHaveLength(2);
    expect(result.classes[0]).toMatchObject({
      timezone: ACADEMIC_TIMEZONE,
      crossesMidnight: false,
      subject: { value: 'Calculo I', status: ExtractedFieldStatus.EXTRACTED },
      course: { value: 'MAT-101', status: ExtractedFieldStatus.EXTRACTED },
      section: { value: '01', status: ExtractedFieldStatus.EXTRACTED },
      dayOfWeekIso: { value: 1, status: ExtractedFieldStatus.EXTRACTED },
      startTime: { value: '08:00', status: ExtractedFieldStatus.EXTRACTED },
      endTime: { value: '10:00', status: ExtractedFieldStatus.EXTRACTED },
      period: { value: '2026-1', status: ExtractedFieldStatus.EXTRACTED },
      classroom: { value: 'A-12', status: ExtractedFieldStatus.EXTRACTED },
      instructor: { value: 'Ana Ruiz', status: ExtractedFieldStatus.EXTRACTED },
    });
    expect(result.classes[0]?.classroom.locator).toMatchObject({
      page: 1,
      line: 2,
    });

    expect(result.classes[1]).toMatchObject({
      crossesMidnight: true,
      section: { value: null, status: ExtractedFieldStatus.MISSING },
      classroom: { value: null, status: ExtractedFieldStatus.MISSING },
      instructor: { value: null, status: ExtractedFieldStatus.MISSING },
      period: { value: '2026-1', status: ExtractedFieldStatus.EXTRACTED },
    });

    expect(result.issues.map((issue) => issue.code)).toEqual([
      ExtractionIssueCode.CROSSES_MIDNIGHT,
      ExtractionIssueCode.ILLEGIBLE_TEXT_LINE,
    ]);
  });
});
