import { ACADEMIC_TIMEZONE } from './syncacademia.constants.js';

/** Route segment for the admin laboratory availability XLSX upload endpoint. */
export const LABORATORY_AVAILABILITY_ROUTE = 'laboratory-availability';

/** Maximum allowed XLSX file size (2 MiB). */
export const LABORATORY_AVAILABILITY_MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Maximum allowed data rows in a laboratory availability sheet. */
export const LABORATORY_AVAILABILITY_MAX_ROWS = 2_000;

/** Multipart form field name accepted by the upload endpoint. */
export const LABORATORY_AVAILABILITY_MULTIPART_FIELD = 'file';

/** Expected file extension for uploaded laboratory schedules. */
export const LABORATORY_AVAILABILITY_XLSX_EXTENSION = '.xlsx';

/** Operating day start in minutes from midnight (07:00). */
export const LABORATORY_DAY_START_MINUTES = 7 * 60;

/** Operating day end in minutes from midnight (21:00). */
export const LABORATORY_DAY_END_MINUTES = 21 * 60;

/** UTC offset for America/Caracas local timestamps in knownExceptions. */
export const LABORATORY_TIMEZONE_OFFSET = '-04:00';

/** Canonical timezone for persisted laboratory availability windows. */
export const LABORATORY_TIMEZONE = ACADEMIC_TIMEZONE;

/** Mapping from normalized Spanish weekday names (lunes..sabado) to ISO weekday 1..6. */
export const LABORATORY_DAY_BY_NAME: Readonly<Record<string, number>> = {
  lunes: 1,
  martes: 2,
  miercoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
};

/** Ordered ISO weekdays (Monday through Saturday) evaluated for free slots. */
export const LABORATORY_OPERATING_DAYS = [1, 2, 3, 4, 5, 6] as const;

/** Allowed values for the `motivo` column (normalized lowercase). */
export const LABORATORY_MOTIVOS = ['clase', 'mantenimiento', 'reserva'] as const;

/** Normalized required header names in row 1. */
export const LABORATORY_REQUIRED_HEADERS = [
  'laboratorio',
  'sede',
  'dia',
  'desde',
  'hasta',
  'motivo',
] as const;

/** Normalized optional header name for one-off dated exceptions. */
export const LABORATORY_OPTIONAL_HEADER_FECHA = 'fecha';

/** OpenAPI operationId for the laboratory availability upload endpoint. */
export const LABORATORY_AVAILABILITY_OPERATION_ID =
  'syncacademia_upload_laboratory_availability';

/** Metadata origin tag persisted with the created AcademicSource. */
export const LABORATORY_AVAILABILITY_SOURCE_ORIGIN =
  'admin_laboratory_availability_xlsx';

/** Source title stored on upserted laboratory resources. */
export const LABORATORY_AVAILABILITY_SOURCE_TITLE =
  'Disponibilidad de laboratorios (XLSX)';

/** Static error detail messages for laboratory availability uploads. */
export const LaboratoryAvailabilityErrorDetail = {
  FILE_REQUIRED: 'A multipart file field named "file" is required.',
  FILE_TOO_LARGE: 'The uploaded XLSX file exceeds the 2 MB limit.',
  UNSUPPORTED_FORMAT: 'Only .xlsx files are supported.',
  CORRUPT_OR_UNREADABLE: 'The uploaded XLSX file could not be read.',
  EMPTY_WORKBOOK: 'The uploaded workbook contains no sheets with data.',
  MISSING_HEADERS: 'Required headers are missing from row 1.',
  TOO_MANY_ROWS: 'The workbook exceeds the maximum allowed 2000 data rows.',
  INVALID_ROWS: 'The uploaded workbook contains invalid rows; no changes were saved.',
  INVALID_LAB_NAME: 'laboratorio must be a non-empty string.',
  INVALID_CAMPUS: 'sede must be a non-empty string.',
  INVALID_DAY: 'dia must be one of lunes, martes, miercoles, jueves, viernes, sabado.',
  INVALID_TIME: 'desde and hasta must use HH:mm format.',
  INVALID_TIME_RANGE: 'desde must be strictly earlier than hasta.',
  INVALID_MOTIVO: 'motivo must be one of clase, mantenimiento, reserva.',
  INVALID_FECHA: 'fecha must be a valid YYYY-MM-DD calendar date.',
} as const;

/** English OpenAPI summaries and descriptions for the upload endpoint. */
export const LaboratoryAvailabilitySwaggerText = {
  UPLOAD_SUMMARY: 'Upload occupied laboratory slots from an XLSX spreadsheet.',
  UPLOAD_DESCRIPTION:
    'Admin-only endpoint that parses occupied slots (laboratorio, sede, dia, ' +
    'desde, hasta, motivo, optional fecha), validates all rows, and atomically ' +
    'upserts each laboratory resource with computed free slots (07:00-21:00) ' +
    'and dated exceptions.',
  UPLOAD_OK_DESCRIPTION: 'Laboratory availability processed and updated.',
  BAD_REQUEST_DESCRIPTION: 'Missing file or invalid multipart request.',
  PAYLOAD_TOO_LARGE_DESCRIPTION: 'Uploaded XLSX exceeds 2 MB.',
  UNSUPPORTED_MEDIA_TYPE_DESCRIPTION: 'Uploaded file is not an .xlsx workbook.',
  UNPROCESSABLE_ENTITY_DESCRIPTION:
    'Workbook structure or row validation failed; nothing was changed.',
} as const;
