import { describe, expect, it } from 'vitest';
import type {
  ExtractedXlsxRow,
  RawXlsxExtractionResult,
} from '../../syncnotes/domain/xlsx-extraction.types.js';
import {
  computeFreeSlots,
  parseLaboratoryAvailabilityWorkbook,
} from './laboratory-availability.policy.js';

function makeRow(rowNumber: number, values: string[]): ExtractedXlsxRow {
  return {
    rowNumber,
    range: `A${rowNumber}:G${rowNumber}`,
    sheetRange: `Sheet1!A${rowNumber}:G${rowNumber}`,
    cells: values.map((value, idx) => ({
      address: `${String.fromCharCode(65 + idx)}${rowNumber}`,
      row: rowNumber,
      column: String.fromCharCode(65 + idx),
      columnIndex: idx + 1,
      dataType: 'string',
      value,
      formula: null,
      hasCachedValue: false,
      cachedValue: null,
      recalculated: false,
      flaggedFormula: false,
    })),
  };
}

function makeWorkbook(rows: ExtractedXlsxRow[]): RawXlsxExtractionResult {
  return {
    status: 'extracted',
    title: 'labs',
    formulaPolicy: 'stored_value_no_recalculation',
    sheetCount: 1,
    sheets: [
      {
        sheetName: 'Sheet1',
        sheetIndex: 0,
        sheetId: '1',
        state: 'visible',
        hasContent: rows.length > 0,
        declaredDimension: null,
        usedRange: null,
        rowCount: rows.length,
        cellCount: rows.reduce((sum, row) => sum + row.cells.length, 0),
        formulaCount: 0,
        rows,
        blocks: [],
        warning: null,
      },
    ],
    emptySheets: [],
    totalRows: rows.length,
    totalCells: 0,
    totalFormulas: 0,
    blocks: [],
    requiresReview: false,
    warnings: [],
    error: null,
  };
}

describe('computeFreeSlots', () => {
  it('should return the full operating day when no occupied slots are provided', () => {
    const result = computeFreeSlots([]);
    expect(result).toEqual([{ startLocalTime: '07:00', endLocalTime: '21:00' }]);
  });

  it('should merge overlapping occupied intervals and return remaining free gaps', () => {
    const result = computeFreeSlots([
      { startMin: 8 * 60, endMin: 10 * 60 },
      { startMin: 9 * 60, endMin: 12 * 60 },
      { startMin: 15 * 60, endMin: 21 * 60 },
    ]);
    expect(result).toEqual([
      { startLocalTime: '07:00', endLocalTime: '08:00' },
      { startLocalTime: '12:00', endLocalTime: '15:00' },
    ]);
  });

  it('should return an empty array when the entire operating day is occupied', () => {
    const result = computeFreeSlots([{ startMin: 6 * 60, endMin: 22 * 60 }]);
    expect(result).toEqual([]);
  });
});

describe('parseLaboratoryAvailabilityWorkbook', () => {
  it('should compute free weekly windows and dated exceptions when rows are valid', () => {
    const workbook = makeWorkbook([
      makeRow(1, ['Laboratorio', 'Sede', 'Día', 'Desde', 'Hasta', 'Motivo', 'Fecha']),
      makeRow(2, ['Lab Redes', 'Guayana', 'lunes', '08:00', '10:00', 'clase', '']),
      makeRow(3, ['Lab Redes', 'Guayana', 'MIÉRCOLES', '14:00', '16:00', 'mantenimiento', '2026-05-13']),
    ]);

    const parsed = parseLaboratoryAvailabilityWorkbook(workbook);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    expect(parsed.totalRows).toBe(2);
    expect(parsed.laboratories).toHaveLength(1);
    const lab = parsed.laboratories[0]!;
    expect(lab.name).toBe('Lab Redes');
    expect(lab.campus).toBe('Guayana');
    expect(lab.freeWindows.filter((w) => w.dayOfWeek === 1)).toEqual([
      { dayOfWeek: 1, startLocalTime: '07:00', endLocalTime: '08:00', timeZone: 'America/Caracas' },
      { dayOfWeek: 1, startLocalTime: '10:00', endLocalTime: '21:00', timeZone: 'America/Caracas' },
    ]);
    expect(lab.freeWindows.filter((w) => w.dayOfWeek === 3)).toEqual([
      { dayOfWeek: 3, startLocalTime: '07:00', endLocalTime: '21:00', timeZone: 'America/Caracas' },
    ]);
    expect(lab.knownExceptions).toEqual([
      {
        date: '2026-05-13',
        start: '14:00',
        end: '16:00',
        reason: 'mantenimiento',
        startAt: '2026-05-13T14:00:00-04:00',
        endAt: '2026-05-13T16:00:00-04:00',
      },
    ]);
  });

  it('should reject the entire workbook with row numbers when any row is invalid', () => {
    const workbook = makeWorkbook([
      makeRow(1, ['laboratorio', 'sede', 'dia', 'desde', 'hasta', 'motivo', 'fecha']),
      makeRow(2, ['Lab 1', 'Guayana', 'domingo', '10:00', '09:00', 'otro', '2026-02-30']),
    ]);

    const parsed = parseLaboratoryAvailabilityWorkbook(workbook);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) {
      return;
    }

    expect(parsed.code).toBe('INVALID_ROWS');
    expect(parsed.errors.map((e) => e.field)).toEqual(['dia', 'desde', 'motivo', 'fecha']);
    expect(parsed.errors.every((e) => e.row === 2)).toBe(true);
  });

  it('should fail with MISSING_HEADERS when a required column header is absent', () => {
    const workbook = makeWorkbook([
      makeRow(1, ['laboratorio', 'sede', 'dia']),
      makeRow(2, ['Lab 1', 'Guayana', 'lunes']),
    ]);

    const parsed = parseLaboratoryAvailabilityWorkbook(workbook);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) {
      return;
    }

    expect(parsed.code).toBe('MISSING_HEADERS');
    expect(parsed.missingHeaders).toEqual(['desde', 'hasta', 'motivo']);
  });
});
