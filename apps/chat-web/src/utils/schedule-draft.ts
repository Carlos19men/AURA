import { ChatApiError, ChatApiErrorKind } from '../api/chat-api-client';
import type {
  ConfirmedScheduleClassInput,
  ScheduleDraftClass,
  ScheduleDraftIssue,
} from '../api/chat-api.types';

const LOCAL_TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ACADEMIC_TIMEZONE = 'America/Caracas';

/** Distinct user-facing error messages required by CHAT-16. */
export const SCHEDULE_ERROR_MESSAGES = {
  SESSION_EXPIRED:
    'Tu sesión venció. Inicia sesión nuevamente para continuar con tu horario.',
  VERSION_CONFLICT:
    'Conflicto de versión: el borrador cambió antes de confirmar. Recarga el borrador y revisa los datos antes de intentar de nuevo.',
  G1_UNAVAILABLE:
    'El servicio académico (Grupo 1) no está disponible en este momento. Tus datos no se perdieron; intenta nuevamente en unos minutos.',
  GENERIC: 'No se pudo completar la operación del horario. Intenta nuevamente.',
} as const;

/** Maps API errors to distinct Spanish messages for 401, 409, and G1 outages. */
export function resolveScheduleErrorMessage(error: unknown): string {
  if (error instanceof ChatApiError) {
    if (error.kind === ChatApiErrorKind.UNAUTHORIZED || error.status === 401) {
      return SCHEDULE_ERROR_MESSAGES.SESSION_EXPIRED;
    }
    if (error.status === 409) {
      return SCHEDULE_ERROR_MESSAGES.VERSION_CONFLICT;
    }
    if (
      error.kind === ChatApiErrorKind.NETWORK ||
      error.status === 502 ||
      error.status === 503 ||
      error.status === 504
    ) {
      return SCHEDULE_ERROR_MESSAGES.G1_UNAVAILABLE;
    }
    if (error.message.trim().length > 0) {
      return error.message;
    }
  }
  return SCHEDULE_ERROR_MESSAGES.GENERIC;
}

/** Per-class validation result summarizing missing/invalid mandatory fields. */
export interface ClassFieldValidation {
  missingFields: string[];
  isValid: boolean;
}

/** Validates a single editable schedule class row before confirmation is allowed. */
export function validateScheduleDraftClass(
  item: ScheduleDraftClass,
): ClassFieldValidation {
  const missingFields: string[] = [];

  if (!item.subjectId || item.subjectId.trim().length === 0) {
    missingFields.push('subjectId');
  }
  if (!item.title || item.title.trim().length === 0) {
    missingFields.push('title');
  }
  if (
    item.dayOfWeek === null ||
    !Number.isInteger(item.dayOfWeek) ||
    item.dayOfWeek < 1 ||
    item.dayOfWeek > 7
  ) {
    missingFields.push('dayOfWeek');
  }
  if (!item.startLocalTime || !LOCAL_TIME_PATTERN.test(item.startLocalTime)) {
    missingFields.push('startLocalTime');
  }
  if (!item.endLocalTime || !LOCAL_TIME_PATTERN.test(item.endLocalTime)) {
    missingFields.push('endLocalTime');
  }
  if (
    item.startLocalTime &&
    item.endLocalTime &&
    LOCAL_TIME_PATTERN.test(item.startLocalTime) &&
    LOCAL_TIME_PATTERN.test(item.endLocalTime) &&
    item.startLocalTime >= item.endLocalTime
  ) {
    missingFields.push('timeRange');
  }
  if (!item.startsOn || !ISO_DATE_PATTERN.test(item.startsOn)) {
    missingFields.push('startsOn');
  }
  if (!item.endsOn || !ISO_DATE_PATTERN.test(item.endsOn)) {
    missingFields.push('endsOn');
  }

  return {
    missingFields,
    isValid: missingFields.length === 0,
  };
}

/** Checks whether every class in the draft satisfies mandatory fields. */
export function canConfirmScheduleClasses(
  classes: readonly ScheduleDraftClass[],
): boolean {
  if (classes.length === 0) {
    return false;
  }
  return classes.every((item) => validateScheduleDraftClass(item).isValid);
}

/** Converts a validated editable draft row into the API confirmation payload. */
export function toConfirmedScheduleClass(
  item: ScheduleDraftClass,
): ConfirmedScheduleClassInput {
  return {
    subjectId: (item.subjectId ?? '').trim(),
    courseOfferingId: item.courseOfferingId?.trim() || null,
    title: item.title.trim(),
    dayOfWeek: item.dayOfWeek ?? 1,
    startLocalTime: (item.startLocalTime ?? '').trim(),
    endLocalTime: (item.endLocalTime ?? '').trim(),
    timeZone: item.timeZone || ACADEMIC_TIMEZONE,
    startsOn: (item.startsOn ?? '').trim(),
    endsOn: (item.endsOn ?? '').trim(),
    room: item.room?.trim() || null,
    teacher: item.teacher?.trim() || null,
    modality: item.modality,
  };
}

/** Collects issue messages associated with a specific class index. */
export function getIssuesForClass(
  issues: readonly ScheduleDraftIssue[],
  index: number,
): ScheduleDraftIssue[] {
  const prefix = `classes[${index}]`;
  return issues.filter(
    (issue) => issue.path === prefix || issue.path.startsWith(`${prefix}.`),
  );
}

/** Returns true when a specific field on a class has a reported issue or validation error. */
export function hasFieldWarning(
  issues: readonly ScheduleDraftIssue[],
  index: number,
  field: string,
  validation: ClassFieldValidation,
): boolean {
  if (validation.missingFields.includes(field)) {
    return true;
  }
  const targetPath = `classes[${index}].${field}`;
  return issues.some((issue) => issue.path === targetPath);
}

export const DAY_OF_WEEK_OPTIONS = [
  { value: 1, label: 'Lunes' },
  { value: 2, label: 'Martes' },
  { value: 3, label: 'Miércoles' },
  { value: 4, label: 'Jueves' },
  { value: 5, label: 'Viernes' },
  { value: 6, label: 'Sábado' },
  { value: 7, label: 'Domingo' },
] as const;
