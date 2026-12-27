import { ForbiddenException } from '@nestjs/common';
import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
} from '../syncnotes.constants.js';

/** Extracts a single owner identifier from a query DTO or throws if repeated. */
export function parseQueryOwnerId(query: unknown): string | undefined {
  const rawOwnerId = (query as Record<string, unknown> | undefined)?.ownerId;
  if (Array.isArray(rawOwnerId)) {
    throw new ForbiddenException({
      code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
      message: SyncnotesErrorMessage.CONFLICTING_ACTOR_IDENTIFIERS,
    });
  }
  return typeof rawOwnerId === 'string' ? rawOwnerId : undefined;
}

/** Validates a direct ownerId query parameter and rejects repeated values. */
export function parseOwnerIdQuery(
  ownerIdQuery?: string | string[],
): string | undefined {
  if (Array.isArray(ownerIdQuery)) {
    throw new ForbiddenException({
      code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
      message: SyncnotesErrorMessage.CONFLICTING_ACTOR_IDENTIFIERS,
    });
  }
  return typeof ownerIdQuery === 'string' ? ownerIdQuery : undefined;
}

/** Extracts an optional ownerId string from a parsed request body object. */
export function parseBodyOwnerId(body: unknown): string | undefined {
  const rawBodyOwnerId =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>).ownerId
      : undefined;
  return typeof rawBodyOwnerId === 'string' ? rawBodyOwnerId : undefined;
}

/** Normalizes scope header values into a non-empty list, or undefined. */
export function extractScopeHeaders(
  syncnotesScopeHeader?: string,
  scopesHeader?: string,
): string[] | undefined {
  const scopes = [syncnotesScopeHeader, scopesHeader].filter(
    (value): value is string =>
      typeof value === 'string' && value.trim().length > 0,
  );
  return scopes.length > 0 ? scopes : undefined;
}
