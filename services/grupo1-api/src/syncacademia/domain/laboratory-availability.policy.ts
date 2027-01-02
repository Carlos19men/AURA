import type {
  ExtractedXlsxRow,
  RawXlsxExtractionResult,
} from '../../syncnotes/domain/xlsx-extraction.types.js';
import {
  LABORATORY_AVAILABILITY_MAX_ROWS,
  LABORATORY_DAY_BY_NAME,
  LABORATORY_DAY_END_MINUTES,
  LABORATORY_DAY_START_MINUTES,
  LABORATORY_MOTIVOS,
  LABORATORY_OPERATING_DAYS,
  LABORATORY_OPTIONAL_HEADER_FECHA,
  LABORATORY_REQUIRED_HEADERS,
  LABORATORY_TIMEZONE,
  LABORATORY_TIMEZONE_OFFSET,
  LaboratoryAvailabilityErrorDetail,
} from '../laboratory-availability.constants.js';
import { LOCAL_TIME_PATTERN } from '../resource-catalog.constants.js';
import { isValidIsoDate } from './resource-catalog.policy.js';

/** Numeric minute interval within a single day `[startMin, endMin)`. */
export interface MinuteInterval {
  startMin: number;
  endMin: number;
}

/** Computed free weekly availability window for a laboratory. */
export interface ComputedFreeWindow {
  dayOfWeek: number;
  startLocalTime: string;
  endLocalTime: string;
  timeZone: string;
}

/** Dated one-off exception stored in `InstitutionalResource.knownExceptions`. */
export interface LaboratoryDatedException {
  date: string;
  start: string;
  end: string;
  reason: string;
  startAt: string;
  endAt: string;
}

/** Row-level validation error reported back to the admin uploader. */
export interface LaboratoryRowError {
  row: number;
  field: string;
  message: string;
}

/** Parsed, validated schedule for one laboratory + campus pair. */
export interface ParsedLaboratorySchedule {
  externalId: string;
  name: string;
  campus: string;
  freeWindows: ComputedFreeWindow[];
  knownExceptions: LaboratoryDatedException[];
}

/** Discriminated result of parsing a laboratory availability workbook. */
export type LaboratoryParseResult =
  | {
      ok: true;
      totalRows: number;
      laboratories: ParsedLaboratorySchedule[];
    }
  | {
      ok: false;
      code: 'EMPTY_WORKBOOK' | 'MISSING_HEADERS' | 'TOO_MANY_ROWS' | 'INVALID_ROWS';
      detail: string;
      errors: LaboratoryRowError[];
      missingHeaders?: string[];
    };

const MOTIVO_SET = new Set<string>(LABORATORY_MOTIVOS);

/** Normalizes header or Spanish token strings by trimming, lowercasing, and stripping accents. */
export function normalizeSpanishToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Converts an `HH:mm` string into minutes since midnight. */
export function timeToMinutes(hhmm: string): number {
  const [hours, minutes] = hhmm.split(':').map((part) => Number.parseInt(part, 10));
  return hours * 60 + minutes;
}

/** Formats minutes since midnight as zero-padded `HH:mm`. */
export function minutesToTime(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Pure function computing free time intervals within `[dayStart, dayEnd]`
 * by subtracting sorted/merged occupied intervals.
 */
export function computeFreeSlots(
  occupied: readonly MinuteInterval[],
  dayStart: number = LABORATORY_DAY_START_MINUTES,
  dayEnd: number = LABORATORY_DAY_END_MINUTES,
): Array<{ startLocalTime: string; endLocalTime: string }> {
  const clamped = occupied
    .map((slot) => ({
      startMin: Math.max(slot.startMin, dayStart),
      endMin: Math.min(slot.endMin, dayEnd),
    }))
    .filter((slot) => slot.startMin < slot.endMin)
    .sort((a, b) => a.startMin - b.startMin);

  const merged: MinuteInterval[] = [];
  for (const slot of clamped) {
    const previous = merged[merged.length - 1];
    if (previous && slot.startMin <= previous.endMin) {
      previous.endMin = Math.max(previous.endMin, slot.endMin);
    } else {
      merged.push({ ...slot });
    }
  }

  const free: Array<{ startLocalTime: string; endLocalTime: string }> = [];
  let cursor = dayStart;
  for (const busy of merged) {
    if (cursor < busy.startMin) {
      free.push({
        startLocalTime: minutesToTime(cursor),
        endLocalTime: minutesToTime(busy.startMin),
      });
    }
    cursor = Math.max(cursor, busy.endMin);
  }
  if (cursor < dayEnd) {
    free.push({
      startLocalTime: minutesToTime(cursor),
      endLocalTime: minutesToTime(dayEnd),
    });
  }
  return free;
}

function buildLabExternalId(name: string, campus: string): string {
  const slug = (value: string) =>
    normalizeSpanishToken(value)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  return `lab-${slug(campus)}-${slug(name)}`;
}

function getRowCellMap(row: ExtractedXlsxRow): Map<number, string> {
  const map = new Map<number, string>();
  for (const cell of row.cells) {
    if (cell.value !== null) {
      map.set(cell.columnIndex, cell.value.trim());
    }
  }
  return map;
}

function parseHeaderRow(headerRow: ExtractedXlsxRow): {
  indexByHeader: Map<string, number>;
  missingHeaders: string[];
} {
  const indexByHeader = new Map<string, number>();
  for (const cell of headerRow.cells) {
    if (cell.value !== null && cell.value.trim().length > 0) {
      indexByHeader.set(normalizeSpanishToken(cell.value), cell.columnIndex);
    }
  }
  const missingHeaders = LABORATORY_REQUIRED_HEADERS.filter(
    (header) => !indexByHeader.has(header),
  );
  return { indexByHeader, missingHeaders };
}

interface ParsedRow {
  labName: string;
  campus: string;
  dayOfWeek: number;
  start: string;
  end: string;
  motivo: string;
  fecha: string | null;
}

function validateDataRow(
  rowNumber: number,
  cells: Map<number, string>,
  headers: Map<string, number>,
): { value?: ParsedRow; errors: LaboratoryRowError[] } {
  const errors: LaboratoryRowError[] = [];
  const read = (key: string): string => {
    const colIndex = headers.get(key);
    return colIndex !== undefined ? (cells.get(colIndex) ?? '') : '';
  };

  const labName = read('laboratorio');
  const campus = read('sede');
  const dayRaw = read('dia');
  const start = read('desde');
  const end = read('hasta');
  const motivoRaw = read('motivo');
  const fechaRaw = read(LABORATORY_OPTIONAL_HEADER_FECHA);

  if (!labName) {
    errors.push({
      row: rowNumber,
      field: 'laboratorio',
      message: LaboratoryAvailabilityErrorDetail.INVALID_LAB_NAME,
    });
  }
  if (!campus) {
    errors.push({
      row: rowNumber,
      field: 'sede',
      message: LaboratoryAvailabilityErrorDetail.INVALID_CAMPUS,
    });
  }

  const dayOfWeek = LABORATORY_DAY_BY_NAME[normalizeSpanishToken(dayRaw)];
  if (!dayOfWeek) {
    errors.push({
      row: rowNumber,
      field: 'dia',
      message: LaboratoryAvailabilityErrorDetail.INVALID_DAY,
    });
  }

  const isStartValid = LOCAL_TIME_PATTERN.test(start);
  const isEndValid = LOCAL_TIME_PATTERN.test(end);
  if (!isStartValid || !isEndValid) {
    errors.push({
      row: rowNumber,
      field: isStartValid ? 'hasta' : 'desde',
      message: LaboratoryAvailabilityErrorDetail.INVALID_TIME,
    });
  } else if (start >= end) {
    errors.push({
      row: rowNumber,
      field: 'desde',
      message: LaboratoryAvailabilityErrorDetail.INVALID_TIME_RANGE,
    });
  }

  const motivo = normalizeSpanishToken(motivoRaw);
  if (!MOTIVO_SET.has(motivo)) {
    errors.push({
      row: rowNumber,
      field: 'motivo',
      message: LaboratoryAvailabilityErrorDetail.INVALID_MOTIVO,
    });
  }

  let fecha: string | null = null;
  if (fechaRaw.length > 0) {
    if (!isValidIsoDate(fechaRaw)) {
      errors.push({
        row: rowNumber,
        field: 'fecha',
        message: LaboratoryAvailabilityErrorDetail.INVALID_FECHA,
      });
    } else {
      fecha = fechaRaw;
    }
  }

  if (errors.length > 0) {
    return { errors };
  }

  return {
    value: { labName, campus, dayOfWeek, start, end, motivo, fecha },
    errors,
  };
}

/**
 * Parses and validates the first non-empty sheet of a laboratory availability XLSX workbook.
 * Returns all row errors if any row is invalid so the caller can reject the file atomically.
 */
export function parseLaboratoryAvailabilityWorkbook(
  raw: RawXlsxExtractionResult,
): LaboratoryParseResult {
  const sheet = raw.sheets.find((item) => item.rows.length > 0);
  if (!sheet) {
    return {
      ok: false,
      code: 'EMPTY_WORKBOOK',
      detail: LaboratoryAvailabilityErrorDetail.EMPTY_WORKBOOK,
      errors: [],
    };
  }

  const [headerRow, ...dataRows] = sheet.rows;
  const { indexByHeader, missingHeaders } = parseHeaderRow(headerRow);
  if (missingHeaders.length > 0) {
    return {
      ok: false,
      code: 'MISSING_HEADERS',
      detail: LaboratoryAvailabilityErrorDetail.MISSING_HEADERS,
      errors: [],
      missingHeaders,
    };
  }

  if (dataRows.length > LABORATORY_AVAILABILITY_MAX_ROWS) {
    return {
      ok: false,
      code: 'TOO_MANY_ROWS',
      detail: LaboratoryAvailabilityErrorDetail.TOO_MANY_ROWS,
      errors: [],
    };
  }

  const errors: LaboratoryRowError[] = [];
  const validRows: ParsedRow[] = [];

  for (const row of dataRows) {
    const cells = getRowCellMap(row);
    if (cells.size === 0) {
      continue;
    }
    const check = validateDataRow(row.rowNumber, cells, indexByHeader);
    if (check.errors.length > 0) {
      errors.push(...check.errors);
    } else if (check.value) {
      validRows.push(check.value);
    }
  }

  if (errors.length > 0) {
    return {
      ok: false,
      code: 'INVALID_ROWS',
      detail: LaboratoryAvailabilityErrorDetail.INVALID_ROWS,
      errors,
    };
  }

  const grouped = new Map<
    string,
    {
      name: string;
      campus: string;
      occupiedByDay: Map<number, MinuteInterval[]>;
      exceptions: LaboratoryDatedException[];
    }
  >();

  for (const entry of validRows) {
    const key = `${normalizeSpanishToken(entry.campus)}|${normalizeSpanishToken(entry.labName)}`;
    let lab = grouped.get(key);
    if (!lab) {
      lab = {
        name: entry.labName,
        campus: entry.campus,
        occupiedByDay: new Map(),
        exceptions: [],
      };
      grouped.set(key, lab);
    }

    if (entry.fecha) {
      lab.exceptions.push({
        date: entry.fecha,
        start: entry.start,
        end: entry.end,
        reason: entry.motivo,
        startAt: `${entry.fecha}T${entry.start}:00${LABORATORY_TIMEZONE_OFFSET}`,
        endAt: `${entry.fecha}T${entry.end}:00${LABORATORY_TIMEZONE_OFFSET}`,
      });
    } else {
      const list = lab.occupiedByDay.get(entry.dayOfWeek) ?? [];
      list.push({
        startMin: timeToMinutes(entry.start),
        endMin: timeToMinutes(entry.end),
      });
      lab.occupiedByDay.set(entry.dayOfWeek, list);
    }
  }

  const laboratories: ParsedLaboratorySchedule[] = [];
  for (const lab of grouped.values()) {
    const freeWindows: ComputedFreeWindow[] = [];
    for (const dayOfWeek of LABORATORY_OPERATING_DAYS) {
      const occupied = lab.occupiedByDay.get(dayOfWeek) ?? [];
      for (const slot of computeFreeSlots(occupied)) {
        freeWindows.push({
          dayOfWeek,
          startLocalTime: slot.startLocalTime,
          endLocalTime: slot.endLocalTime,
          timeZone: LABORATORY_TIMEZONE,
        });
      }
    }
    laboratories.push({
      externalId: buildLabExternalId(lab.name, lab.campus),
      name: lab.name,
      campus: lab.campus,
      freeWindows,
      knownExceptions: lab.exceptions,
    });
  }

  return {
    ok: true,
    totalRows: validRows.length,
    laboratories,
  };
}
