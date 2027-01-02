import { createHmac, timingSafeEqual } from 'node:crypto';
import { UUID_V1_TO_V5_PATTERN } from '../../common/constants/http.constants.js';
import {
  ACADEMIC_TIMEZONE,
  RESOURCE_UNVERIFIED_SOURCE_WARNING,
  ResourceCatalogDefaults,
  ScheduleTimeBounds,
} from '../syncacademia.constants.js';
import { ResourceCatalogWarning } from '../resource-catalog.constants.js';
import type {
  AcademicResourceCursorPosition,
  AcademicResourceItem,
  AcademicResourceKnownException,
  AcademicResourceSource,
  AcademicResourceWeeklyWindow,
  PersistedInstitutionalResourceRecord,
  PersistedResourceAvailabilityRecord,
} from './academic-resource.types.js';
import { isArbitraryUrlOrUnsafeReference } from './document-reference.js';
import {
  isResourceExpired,
  isResourceReviewStale,
  toCaracasIsoDateString,
} from './resource-catalog.policy.js';
import {
  AcademicResourceKind,
  ResourceValidationScope,
} from './syncacademia.enums.js';

interface CursorFingerprint {
  kind?: AcademicResourceKind;
  campus?: string;
  capability?: string;
}

interface SignedCursorPayload {
  v: number;
  name: string;
  id: string;
  kind: string | null;
  campus: string | null;
  capability: string | null;
}

/** Outcome of mapping a persisted institutional resource into the public API shape. */
export interface MappedAcademicResource {
  item: AcademicResourceItem;
  warnings: string[];
  missingFields: string[];
}

function getCursorSigningSecret(): string {
  const configured = process.env[ResourceCatalogDefaults.CURSOR_SECRET_ENV]?.trim();
  return configured && configured.length > 0
    ? configured
    : ResourceCatalogDefaults.CURSOR_FALLBACK_SECRET;
}

function signCursorPayload(encodedPayload: string): string {
  return createHmac('sha256', getCursorSigningSecret())
    .update(encodedPayload)
    .digest('base64url');
}

/** Encodes a deterministic, filter-bound, HMAC-signed opaque cursor for resource pagination. */
export function encodeAcademicResourceCursor(
  position: AcademicResourceCursorPosition,
  fingerprint: CursorFingerprint,
): string {
  const payload: SignedCursorPayload = {
    v: ResourceCatalogDefaults.CURSOR_VERSION,
    name: position.name,
    id: position.id,
    kind: fingerprint.kind ?? null,
    campus: fingerprint.campus ? fingerprint.campus.toLowerCase() : null,
    capability: fingerprint.capability ? fingerprint.capability.toLowerCase() : null,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const signature = signCursorPayload(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

/** Decodes and verifies an opaque resource pagination cursor against the active filters. */
export function decodeAcademicResourceCursor(
  rawCursor: string,
  fingerprint: CursorFingerprint,
): AcademicResourceCursorPosition | null {
  const trimmed = rawCursor.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > ResourceCatalogDefaults.MAX_CURSOR_LENGTH
  ) {
    return null;
  }

  const parts = trimmed.split('.');
  if (parts.length !== 2) {
    return null;
  }

  const [encodedPayload, providedSignature] = parts;
  if (!encodedPayload || !providedSignature) {
    return null;
  }

  const expectedSignature = signCursorPayload(encodedPayload);
  const providedBuf = Buffer.from(providedSignature, 'utf8');
  const expectedBuf = Buffer.from(expectedSignature, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  const candidate = parsed as Partial<SignedCursorPayload>;
  if (
    candidate.v !== ResourceCatalogDefaults.CURSOR_VERSION ||
    typeof candidate.name !== 'string' ||
    candidate.name.length === 0 ||
    typeof candidate.id !== 'string' ||
    !UUID_V1_TO_V5_PATTERN.test(candidate.id)
  ) {
    return null;
  }

  const expectedKind = fingerprint.kind ?? null;
  const expectedCampus = fingerprint.campus
    ? fingerprint.campus.toLowerCase()
    : null;
  const expectedCapability = fingerprint.capability
    ? fingerprint.capability.toLowerCase()
    : null;

  if (
    candidate.kind !== expectedKind ||
    candidate.campus !== expectedCampus ||
    candidate.capability !== expectedCapability
  ) {
    return null;
  }

  return {
    name: candidate.name,
    id: candidate.id,
  };
}

/** Maps Prisma InstitutionalResourceType enum values to public lowercase kinds. */
export function mapResourceTypeToKind(
  resourceType: PersistedInstitutionalResourceRecord['resourceType'],
): AcademicResourceKind {
  switch (resourceType) {
    case 'LABORATORY':
      return AcademicResourceKind.LABORATORY;
    case 'STUDY_ROOM':
      return AcademicResourceKind.STUDY_ROOM;
    case 'LIBRARY':
    default:
      return AcademicResourceKind.LIBRARY;
  }
}

/**
 * Formats a PostgreSQL TIME(0) Date (stored by Prisma as 1970-01-01THH:MM:00.000Z
 * representing local wall-clock time in America/Caracas) into strict HH:MM format.
 */
export function formatLocalTimeHHMM(value: Date): string {
  const hours = String(value.getUTCHours()).padStart(2, '0');
  const minutes = String(value.getUTCMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/** Formats a Date instance into ISO 8601 calendar date YYYY-MM-DD. */
export function formatDateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function sanitizeDocumentId(documentId: string | null | undefined): string | null {
  if (typeof documentId !== 'string') {
    return null;
  }
  const trimmed = documentId.trim();
  if (trimmed.length === 0 || isArbitraryUrlOrUnsafeReference(trimmed)) {
    return null;
  }
  return trimmed;
}

function sanitizeKnownExceptions(raw: unknown): AcademicResourceKnownException[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const sanitized: AcademicResourceKnownException[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const candidate = entry as Record<string, unknown>;
    if (
      typeof candidate.startAt === 'string' &&
      candidate.startAt.trim().length > 0 &&
      typeof candidate.endAt === 'string' &&
      candidate.endAt.trim().length > 0 &&
      typeof candidate.reason === 'string' &&
      candidate.reason.trim().length > 0
    ) {
      sanitized.push({
        startAt: candidate.startAt.trim(),
        endAt: candidate.endAt.trim(),
        reason: candidate.reason.trim(),
      });
    }
  }
  return sanitized;
}

function resolveValidationScope(raw: string): ResourceValidationScope {
  return raw === ResourceValidationScope.INSTITUTIONAL_DOCUMENT
    ? ResourceValidationScope.INSTITUTIONAL_DOCUMENT
    : ResourceValidationScope.PROJECT_REVIEW;
}

function mapActiveWeeklyWindows(
  availabilities: readonly PersistedResourceAvailabilityRecord[],
  todayInCaracas: string,
): {
  activeAvailabilities: PersistedResourceAvailabilityRecord[];
  weeklyWindows: AcademicResourceWeeklyWindow[];
} {
  const activeAvailabilities = availabilities
    .filter((row) => {
      const isActiveStatus = row.status === 'ACTIVE';
      const isValidDay =
        row.dayOfWeek >= ScheduleTimeBounds.MIN_ISO_WEEKDAY &&
        row.dayOfWeek <= ScheduleTimeBounds.MAX_ISO_WEEKDAY;
      const isSlotValid =
        row.validUntil === null ||
        formatDateOnly(row.validUntil) >= todayInCaracas;
      return isActiveStatus && isValidDay && isSlotValid;
    })
    .sort((left, right) => {
      if (left.dayOfWeek !== right.dayOfWeek) {
        return left.dayOfWeek - right.dayOfWeek;
      }
      const startCompare = formatLocalTimeHHMM(left.opensAt).localeCompare(
        formatLocalTimeHHMM(right.opensAt),
      );
      if (startCompare !== 0) {
        return startCompare;
      }
      const endCompare = formatLocalTimeHHMM(left.closesAt).localeCompare(
        formatLocalTimeHHMM(right.closesAt),
      );
      if (endCompare !== 0) {
        return endCompare;
      }
      return left.id.localeCompare(right.id);
    });

  const weeklyWindows: AcademicResourceWeeklyWindow[] = activeAvailabilities.map(
    (row) => ({
      dayOfWeek: row.dayOfWeek,
      startLocalTime: formatLocalTimeHHMM(row.opensAt),
      endLocalTime: formatLocalTimeHHMM(row.closesAt),
      timeZone: ACADEMIC_TIMEZONE,
    }),
  );

  return { activeAvailabilities, weeklyWindows };
}

function resolveResourceSource(
  record: PersistedInstitutionalResourceRecord,
  activeAvailabilities: readonly PersistedResourceAvailabilityRecord[],
): {
  source: AcademicResourceSource;
  unverified: boolean;
} {
  const normalizedTitle =
    record.sourceTitle.trim().length > 0
      ? record.sourceTitle.trim()
      : ResourceCatalogDefaults.UNVERIFIED_SOURCE_TITLE;
  const version = record.version >= 1 ? record.version : 1;
  const validationScope = resolveValidationScope(record.validationScope);

  if (record.source) {
    return {
      source: {
        sourceId: record.source.id,
        title: normalizedTitle,
        documentId: sanitizeDocumentId(record.source.documentId),
        version,
        reviewedAt: record.reviewedAt.toISOString(),
        validFrom: formatDateOnly(record.validFrom),
        validUntil: record.validUntil ? formatDateOnly(record.validUntil) : null,
        validationScope,
      },
      unverified: false,
    };
  }

  const availabilityWithSource = activeAvailabilities.find(
    (availability) => availability.source !== null,
  );
  if (availabilityWithSource?.source) {
    return {
      source: {
        sourceId: availabilityWithSource.source.id,
        title: normalizedTitle,
        documentId: sanitizeDocumentId(availabilityWithSource.source.documentId),
        version,
        reviewedAt: record.reviewedAt.toISOString(),
        validFrom: formatDateOnly(availabilityWithSource.validFrom),
        validUntil: availabilityWithSource.validUntil
          ? formatDateOnly(availabilityWithSource.validUntil)
          : record.validUntil
            ? formatDateOnly(record.validUntil)
            : null,
        validationScope,
      },
      unverified: false,
    };
  }

  return {
    source: {
      sourceId: record.id,
      title: ResourceCatalogDefaults.UNVERIFIED_SOURCE_TITLE,
      documentId: null,
      version: 1,
      reviewedAt: record.createdAt.toISOString(),
      validFrom: formatDateOnly(record.createdAt),
      validUntil: null,
      validationScope: ResourceValidationScope.PROJECT_REVIEW,
    },
    unverified: true,
  };
}

/**
 * Maps a persisted institutional resource into the SyncAcademia OpenAPI Resource
 * contract, enforcing requiresOnSiteConfirmation=true, Caracas-date expiry checks,
 * and traceable source fallback.
 */
export function mapPersistedResourceToItem(
  record: PersistedInstitutionalResourceRecord,
  referenceDate: Date = new Date(),
): MappedAcademicResource {
  const warnings: string[] = [];
  const missingFields: string[] = [];
  const todayInCaracas = toCaracasIsoDateString(referenceDate);

  const { activeAvailabilities, weeklyWindows } = mapActiveWeeklyWindows(
    record.availability,
    todayInCaracas,
  );
  const { source, unverified } = resolveResourceSource(
    record,
    activeAvailabilities,
  );

  if (unverified) {
    warnings.push(RESOURCE_UNVERIFIED_SOURCE_WARNING);
    missingFields.push('source');
  }

  const isExpired = isResourceExpired(source.validUntil, referenceDate);
  if (isExpired) {
    warnings.push(ResourceCatalogWarning.EXPIRED_RESOURCE);
  }

  if (isResourceReviewStale(source.reviewedAt, referenceDate)) {
    warnings.push(ResourceCatalogWarning.STALE_REVIEW);
  }

  const campus =
    record.campus.trim().length > 0
      ? record.campus.trim()
      : ResourceCatalogDefaults.DEFAULT_CAMPUS;

  const rawLocation = record.location?.trim() ?? '';
  const location =
    rawLocation.length > 0
      ? rawLocation
      : ResourceCatalogDefaults.DEFAULT_LOCATION;
  if (rawLocation.length === 0) {
    missingFields.push('location');
  }

  const capabilities = record.capabilities
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const conditions = record.conditions
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const knownExceptions = sanitizeKnownExceptions(record.knownExceptions);

  const item: AcademicResourceItem = {
    resourceId: record.externalId ?? record.id,
    kind: mapResourceTypeToKind(record.resourceType),
    name: record.name.trim(),
    campus,
    location,
    ...(typeof record.capacity === 'number' && record.capacity >= 0
      ? { capacity: record.capacity }
      : {}),
    capabilities,
    weeklyWindows: isExpired ? [] : weeklyWindows,
    conditions,
    requiresOnSiteConfirmation: true,
    knownExceptions,
    source,
  };

  return {
    item,
    warnings,
    missingFields,
  };
}
