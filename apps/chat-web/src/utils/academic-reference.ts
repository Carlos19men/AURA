import { ChatApiError, ChatApiErrorKind } from '../api/chat-api-client';
import type { ResourceSource } from '../api/chat-api.types';
import { ResourceValidationScope } from '../api/chat-api.types';
import { ADMIN_FORM_COPY } from '../constants/copy';
import { CARACAS_UTC_OFFSET } from './agenda-week';

const HTTP_CONFLICT = 409;

/** Source fields an administrator fills in for any reference. */
export interface SourceFields {
  title: string;
  validFrom: string;
  validUntil: string;
}

/** Builds the source of a reference, keeping the origin of the one being edited. */
export function buildSource(
  referenceId: string,
  { title, validFrom, validUntil }: SourceFields,
  current?: ResourceSource,
): ResourceSource {
  return {
    sourceId: current?.sourceId ?? referenceId,
    title: title.trim(),
    documentId: current?.documentId ?? null,
    version: current?.version ?? 1,
    reviewedAt: new Date().toISOString(),
    validFrom,
    validUntil: validUntil || null,
    validationScope: current?.validationScope ?? ResourceValidationScope.PROJECT_REVIEW,
  };
}

/** Converts the value of a `datetime-local` input, read in Caracas time, to UTC. */
export function toCaracasInstant(localDateTime: string): string {
  return new Date(`${localDateTime}:00${CARACAS_UTC_OFFSET}`).toISOString();
}

/** Splits a list typed in one field. */
export function splitList(value: string, separator: string): string[] {
  return value
    .split(separator)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/** Explains why a reference could not be saved. */
export function getSaveErrorMessage(error: unknown): string {
  if (!(error instanceof ChatApiError)) {
    return ADMIN_FORM_COPY.ERROR_GENERIC;
  }
  if (error.status === HTTP_CONFLICT) {
    return ADMIN_FORM_COPY.ERROR_CONFLICT;
  }
  return error.kind === ChatApiErrorKind.VALIDATION
    ? ADMIN_FORM_COPY.ERROR_INVALID
    : ADMIN_FORM_COPY.ERROR_GENERIC;
}
