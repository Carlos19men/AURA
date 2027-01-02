import { ApiProperty } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';

/** Allowed completeness values declared by contracts/grupo1/syncnotes.openapi.json. */
export const SyncnotesCompleteness = {
  COMPLETE: 'complete',
  PARTIAL: 'partial',
} as const;

export type SyncnotesCompleteness =
  (typeof SyncnotesCompleteness)[keyof typeof SyncnotesCompleteness];

/** Standard metadata block returned inside every SyncNotes response envelope. */
export class SyncnotesMetaDto {
  @ApiProperty({ example: 'req-example-01' })
  requestId!: string;

  @ApiProperty({ example: '2026-12-30T00:00:00.000Z' })
  generatedAt!: string;

  @ApiProperty({
    enum: Object.values(SyncnotesCompleteness),
    example: SyncnotesCompleteness.COMPLETE,
  })
  completeness!: SyncnotesCompleteness;

  @ApiProperty({ type: [String], example: [] })
  warnings!: string[];

  @ApiProperty({ type: [String], example: [] })
  missingFields!: string[];
}

/** Standard `{ data, meta }` envelope matching contracts/grupo1/syncnotes.openapi.json. */
export interface SyncnotesEnvelope<T> {
  data: T;
  meta: SyncnotesMetaDto;
}

/** Resolves a correlation/request id from incoming header values or generates a UUID. */
export function resolveSyncnotesRequestId(
  headerValue?: string | string[],
): string {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : randomUUID();
}

/** Wraps a SyncNotes DTO payload into the contractual `{ data, meta }` envelope. */
export function wrapSyncnotesEnvelope<T>(
  data: T,
  requestId?: string | string[],
): SyncnotesEnvelope<T> {
  return {
    data,
    meta: {
      requestId: resolveSyncnotesRequestId(requestId),
      generatedAt: new Date().toISOString(),
      completeness: SyncnotesCompleteness.COMPLETE,
      warnings: [],
      missingFields: [],
    },
  };
}
