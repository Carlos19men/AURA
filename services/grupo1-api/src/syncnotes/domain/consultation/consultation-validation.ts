import {
  HttpException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  DEFAULT_MAX_CONSULTATION_CITATIONS,
  MAX_CONSULTATION_CITATIONS,
  MAX_CONSULTATION_QUESTION_LENGTH,
  MIN_CONSULTATION_CITATIONS,
  MIN_CONSULTATION_QUESTION_LENGTH,
} from '../../presentation/dto/consultation.dto.js';
import {
  CONSULTATION_ERROR_MESSAGES,
  ConsultationErrorCode,
  MAX_FILTER_ID_LENGTH,
  PRISMA_UNAVAILABLE_ERROR_CODES,
} from './consultation.constants.js';
import type { ValidatedConsultationInput } from './consultation.types.js';

/** Validates and normalizes a raw consultation request payload. */
export function validateConsultationInput(
  raw: unknown,
): ValidatedConsultationInput {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw createInvalidConsultationInputException(
      CONSULTATION_ERROR_MESSAGES.INVALID_PAYLOAD,
    );
  }

  const record = raw as Record<string, unknown>;
  const rawQuestion = record.question;
  if (typeof rawQuestion !== 'string') {
    throw createInvalidConsultationInputException(
      CONSULTATION_ERROR_MESSAGES.QUESTION_REQUIRED,
    );
  }

  const trimmedQuestion = rawQuestion.trim();
  if (trimmedQuestion.length < MIN_CONSULTATION_QUESTION_LENGTH) {
    throw createInvalidConsultationInputException(
      `question must contain at least ${MIN_CONSULTATION_QUESTION_LENGTH} non-whitespace character`,
    );
  }

  if (
    rawQuestion.length > MAX_CONSULTATION_QUESTION_LENGTH ||
    trimmedQuestion.length > MAX_CONSULTATION_QUESTION_LENGTH
  ) {
    throw createInvalidConsultationInputException(
      `question must not exceed ${MAX_CONSULTATION_QUESTION_LENGTH} characters`,
    );
  }

  const subjectId = parseOptionalIdentifier(record.subjectId, 'subjectId');
  const periodId = parseOptionalIdentifier(record.periodId, 'periodId');
  const materialId = parseOptionalIdentifier(record.materialId, 'materialId');
  const nrc = parseOptionalIdentifier(record.nrc, 'nrc');
  const teacherName = parseOptionalIdentifier(record.teacherName, 'teacherName');
  const termCut = parseOptionalTermCut(record.termCut);
  const topic = parseOptionalIdentifier(record.topic, 'topic');
  const createdFrom = parseOptionalIsoDate(record.createdFrom, 'createdFrom');
  const createdTo = parseOptionalIsoDate(record.createdTo, 'createdTo');

  let ownerId: string | undefined;
  if (record.ownerId !== undefined && record.ownerId !== null) {
    if (typeof record.ownerId !== 'string') {
      throw createInvalidConsultationInputException(
        CONSULTATION_ERROR_MESSAGES.OWNER_ID_MUST_BE_STRING,
      );
    }
    ownerId = record.ownerId;
  }

  let maxCitations: number = DEFAULT_MAX_CONSULTATION_CITATIONS;
  if (record.maxCitations !== undefined && record.maxCitations !== null) {
    if (
      typeof record.maxCitations !== 'number' ||
      !Number.isInteger(record.maxCitations) ||
      record.maxCitations < MIN_CONSULTATION_CITATIONS ||
      record.maxCitations > MAX_CONSULTATION_CITATIONS
    ) {
      throw createInvalidConsultationInputException(
        `maxCitations must be an integer between ${MIN_CONSULTATION_CITATIONS} and ${MAX_CONSULTATION_CITATIONS}`,
      );
    }
    maxCitations = record.maxCitations;
  }

  return {
    question: trimmedQuestion,
    subjectId,
    periodId,
    materialId,
    nrc,
    teacherName,
    termCut,
    topic,
    createdFrom,
    createdTo,
    maxCitations,
    ownerId,
  };
}

/** Rethrows known HTTP errors or maps database unavailability to 503. */
export function rethrowConsultationDependencyError(error: unknown): never {
  if (error instanceof HttpException) {
    throw error;
  }

  if (isDatabaseUnavailableError(error)) {
    throw new ServiceUnavailableException({
      code: ConsultationErrorCode.DEPENDENCY_UNAVAILABLE,
      message: CONSULTATION_ERROR_MESSAGES.DEPENDENCY_UNAVAILABLE,
    });
  }

  throw error;
}

function isDatabaseUnavailableError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return PRISMA_UNAVAILABLE_ERROR_CODES.has(error.code);
  }

  if (typeof error === 'object' && error !== null) {
    const record = error as { name?: unknown; code?: unknown };
    if (record.name === 'PrismaClientInitializationError') {
      return true;
    }
    if (
      typeof record.code === 'string' &&
      PRISMA_UNAVAILABLE_ERROR_CODES.has(record.code)
    ) {
      return true;
    }
  }

  return false;
}

function parseOptionalIdentifier(
  raw: unknown,
  fieldName: string,
): string | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw createInvalidConsultationInputException(
      `${fieldName} must be a non-empty string`,
    );
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_FILTER_ID_LENGTH) {
    throw createInvalidConsultationInputException(
      `${fieldName} must be between 1 and ${MAX_FILTER_ID_LENGTH} characters`,
    );
  }
  return trimmed;
}

function parseOptionalTermCut(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 4) {
    throw createInvalidConsultationInputException(
      'termCut must be an integer between 1 and 4',
    );
  }
  return raw;
}

function parseOptionalIsoDate(
  raw: unknown,
  fieldName: string,
): string | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw createInvalidConsultationInputException(
      `${fieldName} must be an ISO date string`,
    );
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || Number.isNaN(Date.parse(trimmed))) {
    throw createInvalidConsultationInputException(
      `${fieldName} must be a valid ISO date string`,
    );
  }
  return trimmed;
}

function createInvalidConsultationInputException(
  message: string,
): UnprocessableEntityException {
  return new UnprocessableEntityException({
    code: ConsultationErrorCode.INVALID_CONSULTATION_INPUT,
    message,
  });
}
