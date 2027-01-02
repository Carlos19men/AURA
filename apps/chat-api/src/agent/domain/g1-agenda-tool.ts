import {
  G1_CATALOG_ERROR_MESSAGES,
  G1CatalogErrorCode,
  G1OperationId,
  SYNCACADEMIA_ACADEMIC_TIMEZONE,
  SYNCACADEMIA_AGENDA_MAX_DAYS,
} from '../../g1-catalog/g1-catalog.constants.js';
import type { G1OperationInput } from '../../g1-catalog/domain/g1-operation.types.js';
import type { LlmToolCall } from '../../providers/domain/llm-provider.types.js';
import type { G1AgentToolContext } from './g1-agent-tools.js';

const CARACAS_UTC_OFFSET = '-04:00';
const DAY_START_TIME = '00:00:00';
/** Past the last second: the agenda window excludes its end and deadlines fall at 23:59:59. */
const DAY_END_TIME = '23:59:59.999';
const MS_PER_DAY = 24 * 60 * 60 * 1_000;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ACTIVE_PERIOD_STATUS = 'ACTIVE';
const MISSING_CLASSES_FIELD = 'classes';

/** Message returned when the student has no confirmed classes in the requested range. */
export const AGENDA_NO_SCHEDULE_MESSAGE =
  'No hay un horario de clases confirmado registrado para este estudiante en el rango consultado. ' +
  'Indicalo claramente y no inventes clases, horas ni aulas.';

const UTC_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const CARACAS_OFFSET_MS = -4 * 60 * 60 * 1000;

/** Message returned when the schedule exists but the requested range has no classes. */
export const AGENDA_NO_CLASSES_IN_RANGE_MESSAGE =
  'El estudiante tiene un horario confirmado, pero no hay clases en el rango consultado ' +
  '(por ejemplo, fuera del periodo academico). No digas que le falta el horario.';

/** Message explaining that evaluations returned by the agenda are personal Canvas deadlines and plan evaluations. */
export const AGENDA_CANVAS_DUE_DATES_MESSAGE =
  'El campo evaluations contiene las entregas de Canvas y las evaluaciones de los planes de clase ' +
  'que el estudiante confirmo, con su ponderacion en el titulo si la tiene.';

/** Message explaining academicDates and freeWindows fields in the agenda payload. */
export const AGENDA_CONTEXT_FIELDS_MESSAGE =
  'El campo academicDates lista las fechas academicas (incluidos dias no lectivos y feriados) ' +
  'que se solapan con el rango; freeWindows muestra los bloques libres de al menos 30 minutos ' +
  'entre las 07:00 y las 21:00 (America/Caracas).';
/** Message returned when the academic catalog has no active period. */
export const AGENDA_NO_ACTIVE_PERIOD_MESSAGE =
  'No se encontro un periodo academico activo para consultar la agenda del estudiante. ' +
  'Indicalo claramente y no inventes clases, horas ni aulas.';

/** Message returned when from/to dates are invalid or not in YYYY-MM-DD format. */
export const AGENDA_INVALID_DATE_MESSAGE =
  'Las fechas from y to deben usar el formato YYYY-MM-DD valido en zona America/Caracas.';

/** Message returned when the requested range exceeds the maximum allowed window. */
export const AGENDA_INVALID_RANGE_MESSAGE =
  `El rango consultado debe ser valido y no superar los ${SYNCACADEMIA_AGENDA_MAX_DAYS} dias.`;

/** Function signature used to execute a G1 catalog operation. */
export type ExecuteG1OperationFn = (
  context: G1AgentToolContext,
  operationId: G1OperationId,
  input: G1OperationInput,
) => Promise<Record<string, unknown>>;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Formats the given instant as YYYY-MM-DD in the America/Caracas time zone. */
export function getCaracasTodayDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SYNCACADEMIA_ACADEMIC_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function isValidCalendarDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) {
    return false;
  }
  const parsed = Date.parse(`${value}T${DAY_START_TIME}${CARACAS_UTC_OFFSET}`);
  if (Number.isNaN(parsed)) {
    return false;
  }
  return getCaracasTodayDate(new Date(parsed)) === value;
}

function resolveDateRange(args: Record<string, unknown>):
  | { ok: true; from: string; to: string; fromIso: string; toIso: string }
  | { ok: false; message: string } {
  const today = getCaracasTodayDate();
  const rawFrom = args.from === undefined ? today : args.from;
  const rawTo = args.to === undefined ? rawFrom : args.to;

  if (typeof rawFrom !== 'string' || typeof rawTo !== 'string') {
    return { ok: false, message: AGENDA_INVALID_DATE_MESSAGE };
  }

  const from = rawFrom.trim();
  const to = rawTo.trim();
  if (!isValidCalendarDate(from) || !isValidCalendarDate(to)) {
    return { ok: false, message: AGENDA_INVALID_DATE_MESSAGE };
  }

  const fromIso = `${from}T${DAY_START_TIME}${CARACAS_UTC_OFFSET}`;
  const toIso = `${to}T${DAY_END_TIME}${CARACAS_UTC_OFFSET}`;
  const fromMs = Date.parse(fromIso);
  const toMs = Date.parse(toIso);

  if (fromMs > toMs || toMs - fromMs > SYNCACADEMIA_AGENDA_MAX_DAYS * MS_PER_DAY) {
    return { ok: false, message: AGENDA_INVALID_RANGE_MESSAGE };
  }

  return { ok: true, from, to, fromIso, toIso };
}

function extractActivePeriodId(catalogPayload: Record<string, unknown>): string | null {
  const data = isPlainRecord(catalogPayload.data) ? catalogPayload.data : catalogPayload;
  const periods = Array.isArray(data.periods) ? data.periods : [];

  for (const period of periods) {
    if (
      isPlainRecord(period) &&
      period.status === ACTIVE_PERIOD_STATUS &&
      typeof period.periodId === 'string' &&
      period.periodId.trim().length > 0
    ) {
      return period.periodId.trim();
    }
  }
  return null;
}

/**
 * Rewrites UTC instants with the Caracas offset so the model reads the local day.
 * Venezuela has no daylight saving, so the offset is fixed.
 */
export function toCaracasTimestamps(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, item: unknown) => {
      if (typeof item !== 'string' || !UTC_INSTANT_PATTERN.test(item)) {
        return item;
      }
      const local = new Date(Date.parse(item) + CARACAS_OFFSET_MS).toISOString().slice(0, 19);
      return `${local}${CARACAS_UTC_OFFSET}`;
    }),
  ) as unknown;
}

function buildAgendaOutput(
  periodId: string,
  range: { from: string; to: string },
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const data = isPlainRecord(raw.data) ? raw.data : raw;
  const classes = Array.isArray(data.classes) ? data.classes : [];
  const evaluations = Array.isArray(data.evaluations) ? data.evaluations : [];
  const academicDates = Array.isArray(data.academicDates) ? data.academicDates : [];
  const freeWindows = Array.isArray(data.freeWindows) ? data.freeWindows : [];
  const meta = isPlainRecord(raw.meta) ? raw.meta : undefined;
  // Grupo 1 lists `classes` as missing only when there is no confirmed schedule.
  const missing = Array.isArray(meta?.missingFields) ? meta.missingFields : [];
  const hasConfirmedSchedule = !missing.includes(MISSING_CLASSES_FIELD);
  const baseMessage = hasConfirmedSchedule
    ? AGENDA_NO_CLASSES_IN_RANGE_MESSAGE
    : AGENDA_NO_SCHEDULE_MESSAGE;
  const messageParts: string[] = [];
  if (classes.length === 0) {
    messageParts.push(baseMessage);
  }
  if (evaluations.length > 0) {
    messageParts.push(AGENDA_CANVAS_DUE_DATES_MESSAGE);
  }
  if (academicDates.length > 0 || freeWindows.length > 0) {
    messageParts.push(AGENDA_CONTEXT_FIELDS_MESSAGE);
  }
  const message = messageParts.length > 0 ? messageParts.join(' ') : undefined;

  return {
    hasConfirmedSchedule,
    ...(message ? { message } : {}),
    periodId,
    timeZone: SYNCACADEMIA_ACADEMIC_TIMEZONE,
    range,
    classes: toCaracasTimestamps(classes),
    evaluations: toCaracasTimestamps(evaluations),
    academicDates,
    freeWindows,
    ...(meta ? { meta } : {}),
  };
}

/**
 * Executes syncacademia_consultar_agenda by resolving the active period from the catalog
 * and normalizing the requested date window in America/Caracas.
 */
export async function executeConsultAgenda(
  call: LlmToolCall,
  context: G1AgentToolContext,
  executeOp: ExecuteG1OperationFn,
): Promise<Record<string, unknown>> {
  const range = resolveDateRange(call.arguments);
  if (!range.ok) {
    return {
      error: {
        code: G1CatalogErrorCode.G1_INVALID_INPUT,
        message: range.message || G1_CATALOG_ERROR_MESSAGES[G1CatalogErrorCode.G1_INVALID_INPUT],
      },
    };
  }

  const catalog = await executeOp(context, G1OperationId.SYNCACADEMIA_CONSULTAR_CATALOGO, {});
  const periodId = extractActivePeriodId(catalog);
  if (!periodId) {
    return {
      hasConfirmedSchedule: false,
      message: AGENDA_NO_ACTIVE_PERIOD_MESSAGE,
      timeZone: SYNCACADEMIA_ACADEMIC_TIMEZONE,
      range: { from: range.from, to: range.to },
      classes: [],
      evaluations: [],
      academicDates: [],
      freeWindows: [],
    };
  }

  const agenda = await executeOp(context, G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA, {
    query: { periodId, from: range.fromIso, to: range.toIso },
  });

  return buildAgendaOutput(periodId, { from: range.from, to: range.to }, agenda);
}
