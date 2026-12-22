export const SYNCNOTES_CLOCK = Symbol('SYNCNOTES_CLOCK');

export interface SyncnotesClock {
  now(): Date;
}

export const SYSTEM_SYNCNOTES_CLOCK: SyncnotesClock = {
  now: () => new Date(),
};

export const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;
export const MILLISECONDS_PER_DAY = 24 * MILLISECONDS_PER_HOUR;

// Proposed defaults (all overridable via environment configuration)
export const DEFAULT_IDEMPOTENCY_WINDOW_HOURS = 24;
export const DEFAULT_IDEMPOTENCY_WINDOW_MS =
  DEFAULT_IDEMPOTENCY_WINDOW_HOURS * MILLISECONDS_PER_HOUR;
export const DEFAULT_IDEMPOTENCY_KEY_MAX_LENGTH = 128;

export const DEFAULT_OPERATION_RETENTION_DAYS = 7;
export const DEFAULT_FAILED_OPERATION_RETENTION_HOURS = 24;
export const DEFAULT_RETIRED_MATERIAL_RETENTION_HOURS = 24;

export const DEFAULT_MIN_FILE_SIZE_BYTES = 1024;
export const DEFAULT_MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
export const DEFAULT_MAX_PDF_PAGES = 100;
export const DEFAULT_MAX_XLSX_SHEETS = 50;
export const DEFAULT_PROCESSING_TIMEOUT_MS = 120_000;
export const DEFAULT_MAX_CONCURRENT_OPERATIONS = 4;
export const DEFAULT_CLEANUP_BATCH_SIZE = 100;
export const DEFAULT_CLEANUP_INTERVAL_MS = 0;

export interface SyncnotesRuntimeConfig {
  idempotencyWindowMs: number;
  idempotencyKeyMaxLength: number;
  requireIdempotencyKey: boolean;
  operationRetentionMs: number;
  failedOperationRetentionMs: number;
  retiredMaterialRetentionMs: number;
  minFileSizeBytes: number;
  maxFileSizeBytes: number;
  maxPdfSizeBytes: number;
  maxXlsxSizeBytes: number;
  maxPdfPages: number;
  maxXlsxSheets: number;
  processingTimeoutMs: number;
  maxConcurrentOperations: number;
  cleanupBatchSize: number;
  cleanupIntervalMs: number;
}

export function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

export function parseNonNegativeIntEnv(
  name: string,
  fallback: number,
): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
}

export function parseBooleanEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') {
    return true;
  }
  if (normalized === 'false' || normalized === '0' || normalized === 'no') {
    return false;
  }
  return fallback;
}

export function getIdempotencyWindowMs(): number {
  const explicitMs = parsePositiveIntEnv('SYNCNOTES_IDEMPOTENCY_WINDOW_MS', 0);
  if (explicitMs > 0) {
    return explicitMs;
  }
  const hours = parsePositiveIntEnv(
    'SYNCNOTES_IDEMPOTENCY_WINDOW_HOURS',
    DEFAULT_IDEMPOTENCY_WINDOW_HOURS,
  );
  return hours * MILLISECONDS_PER_HOUR;
}

export function getIdempotencyKeyMaxLength(): number {
  return parsePositiveIntEnv(
    'SYNCNOTES_IDEMPOTENCY_KEY_MAX_LENGTH',
    DEFAULT_IDEMPOTENCY_KEY_MAX_LENGTH,
  );
}

export function getRequireIdempotencyKey(): boolean {
  return parseBooleanEnv('SYNCNOTES_REQUIRE_IDEMPOTENCY_KEY', false);
}

export function getOperationRetentionMs(): number {
  const explicitMs = parsePositiveIntEnv(
    'SYNCNOTES_OPERATION_RETENTION_MS',
    0,
  );
  if (explicitMs > 0) {
    return explicitMs;
  }
  const explicitHours = parsePositiveIntEnv(
    'SYNCNOTES_OPERATION_RETENTION_HOURS',
    0,
  );
  if (explicitHours > 0) {
    return explicitHours * MILLISECONDS_PER_HOUR;
  }
  const days = parsePositiveIntEnv(
    'SYNCNOTES_OPERATION_RETENTION_DAYS',
    DEFAULT_OPERATION_RETENTION_DAYS,
  );
  return days * MILLISECONDS_PER_DAY;
}

export function getFailedOperationRetentionMs(): number {
  const explicitMs = parsePositiveIntEnv(
    'SYNCNOTES_FAILED_OPERATION_RETENTION_MS',
    0,
  );
  if (explicitMs > 0) {
    return explicitMs;
  }
  const hours = parsePositiveIntEnv(
    'SYNCNOTES_FAILED_OPERATION_RETENTION_HOURS',
    DEFAULT_FAILED_OPERATION_RETENTION_HOURS,
  );
  return hours * MILLISECONDS_PER_HOUR;
}

export function getRetiredMaterialRetentionMs(): number {
  const explicitMs = parsePositiveIntEnv(
    'SYNCNOTES_RETIRED_MATERIAL_RETENTION_MS',
    0,
  );
  if (explicitMs > 0) {
    return explicitMs;
  }
  const hours = parsePositiveIntEnv(
    'SYNCNOTES_RETIRED_MATERIAL_RETENTION_HOURS',
    DEFAULT_RETIRED_MATERIAL_RETENTION_HOURS,
  );
  return hours * MILLISECONDS_PER_HOUR;
}

export function getProcessingTimeoutMs(): number {
  return parsePositiveIntEnv(
    'SYNCNOTES_PROCESSING_TIMEOUT_MS',
    DEFAULT_PROCESSING_TIMEOUT_MS,
  );
}

export function getMaxConcurrentOperations(): number {
  return parsePositiveIntEnv(
    'SYNCNOTES_MAX_CONCURRENT_OPERATIONS',
    DEFAULT_MAX_CONCURRENT_OPERATIONS,
  );
}

export function getCleanupBatchSize(): number {
  return parsePositiveIntEnv(
    'SYNCNOTES_CLEANUP_BATCH_SIZE',
    DEFAULT_CLEANUP_BATCH_SIZE,
  );
}

export function getCleanupIntervalMs(): number {
  return parseNonNegativeIntEnv(
    'SYNCNOTES_CLEANUP_INTERVAL_MS',
    DEFAULT_CLEANUP_INTERVAL_MS,
  );
}

export function calculateOperationRetentionUntilFromConfig(
  now = new Date(),
): Date {
  return new Date(now.getTime() + getOperationRetentionMs());
}

export function calculateFailedOperationRetentionUntil(
  now = new Date(),
): Date {
  return new Date(now.getTime() + getFailedOperationRetentionMs());
}

export function calculateIdempotencyExpiresAt(now = new Date()): Date {
  return new Date(now.getTime() + getIdempotencyWindowMs());
}

export function getSyncnotesRuntimeConfig(): SyncnotesRuntimeConfig {
  const minFileSizeBytes = parsePositiveIntEnv(
    'SYNCNOTES_MIN_FILE_SIZE_BYTES',
    DEFAULT_MIN_FILE_SIZE_BYTES,
  );
  const maxFileSizeBytes = parsePositiveIntEnv(
    'SYNCNOTES_MAX_FILE_SIZE_BYTES',
    DEFAULT_MAX_FILE_SIZE_BYTES,
  );

  return {
    idempotencyWindowMs: getIdempotencyWindowMs(),
    idempotencyKeyMaxLength: getIdempotencyKeyMaxLength(),
    requireIdempotencyKey: getRequireIdempotencyKey(),
    operationRetentionMs: getOperationRetentionMs(),
    failedOperationRetentionMs: getFailedOperationRetentionMs(),
    retiredMaterialRetentionMs: getRetiredMaterialRetentionMs(),
    minFileSizeBytes,
    maxFileSizeBytes,
    maxPdfSizeBytes: parsePositiveIntEnv(
      'SYNCNOTES_MAX_PDF_SIZE_BYTES',
      maxFileSizeBytes,
    ),
    maxXlsxSizeBytes: parsePositiveIntEnv(
      'SYNCNOTES_MAX_XLSX_SIZE_BYTES',
      maxFileSizeBytes,
    ),
    maxPdfPages: parsePositiveIntEnv(
      'SYNCNOTES_MAX_PDF_PAGES',
      DEFAULT_MAX_PDF_PAGES,
    ),
    maxXlsxSheets: parsePositiveIntEnv(
      'SYNCNOTES_MAX_XLSX_SHEETS',
      DEFAULT_MAX_XLSX_SHEETS,
    ),
    processingTimeoutMs: getProcessingTimeoutMs(),
    maxConcurrentOperations: getMaxConcurrentOperations(),
    cleanupBatchSize: getCleanupBatchSize(),
    cleanupIntervalMs: getCleanupIntervalMs(),
  };
}
