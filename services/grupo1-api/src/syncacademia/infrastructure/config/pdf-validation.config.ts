import { Injectable } from '@nestjs/common';
import { BYTES_PER_MIB } from '../../../common/constants/http.constants.js';
import {
  DEFAULT_ALLOW_SCANNED_PDF,
  DEFAULT_MAX_SCHEDULE_PDF_PAGES,
  DEFAULT_MIN_SCHEDULE_PDF_PAGES,
  EnvBooleanLiteral,
  MAX_SCHEDULE_PDF_SIZE_MIB,
  POSITIVE_INTEGER_PATTERN,
  SyncacademiaPdfEnv,
} from '../../syncacademia.constants.js';

/** Runtime PDF validation limits loaded from environment variables. */
export interface PdfValidationLimitsConfig {
  maxSizeMib: number;
  maxSizeBytes: number;
  minPages: number;
  maxPages: number;
  allowScannedPdf: boolean;
}

function parsePositiveInteger(
  rawValue: string | undefined,
  fallback: number,
): number {
  if (!rawValue) {
    return fallback;
  }
  const trimmed = rawValue.trim();
  if (!POSITIVE_INTEGER_PATTERN.test(trimmed)) {
    return fallback;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function parseBooleanFlag(
  rawValue: string | undefined,
  fallback: boolean,
): boolean {
  if (!rawValue) {
    return fallback;
  }
  const normalized = rawValue.trim().toLowerCase();
  if (EnvBooleanLiteral.TRUE.includes(normalized)) {
    return true;
  }
  if (EnvBooleanLiteral.FALSE.includes(normalized)) {
    return false;
  }
  return fallback;
}

/**
 * Resolves SyncAcademia PDF validation limits from environment variables
 * with safe fallbacks so limits are never hardcoded inside services.
 */
export function resolvePdfValidationLimits(
  env: NodeJS.ProcessEnv = process.env,
): PdfValidationLimitsConfig {
  const maxSizeMib = parsePositiveInteger(
    env[SyncacademiaPdfEnv.MAX_SIZE_MIB],
    MAX_SCHEDULE_PDF_SIZE_MIB,
  );
  const minPages = parsePositiveInteger(
    env[SyncacademiaPdfEnv.MIN_PAGES],
    DEFAULT_MIN_SCHEDULE_PDF_PAGES,
  );
  const parsedMaxPages = parsePositiveInteger(
    env[SyncacademiaPdfEnv.MAX_PAGES],
    DEFAULT_MAX_SCHEDULE_PDF_PAGES,
  );
  const maxPages = Math.max(parsedMaxPages, minPages);
  const allowScannedPdf = parseBooleanFlag(
    env[SyncacademiaPdfEnv.ALLOW_SCANNED_PDF],
    DEFAULT_ALLOW_SCANNED_PDF,
  );

  return {
    maxSizeMib,
    maxSizeBytes: maxSizeMib * BYTES_PER_MIB,
    minPages,
    maxPages,
    allowScannedPdf,
  };
}

/** NestJS provider exposing environment-backed PDF validation limits. */
@Injectable()
export class PdfValidationConfig {
  getLimits(): PdfValidationLimitsConfig {
    return resolvePdfValidationLimits(process.env);
  }
}
