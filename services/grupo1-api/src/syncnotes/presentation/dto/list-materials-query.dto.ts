import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  DEFAULT_LIST_MATERIALS_LIMIT,
  MAX_LIST_MATERIALS_LIMIT,
  MIN_LIST_MATERIALS_LIMIT,
  SYNCNOTES_MATERIAL_ACCESS_ROLES,
  SYNCNOTES_MATERIAL_FORMATS,
  SYNCNOTES_MATERIAL_SORT_FIELDS,
  SYNCNOTES_MATERIAL_SORT_ORDERS,
  SYNCNOTES_MATERIAL_SOURCE_TYPES,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
  SyncnotesFieldBounds,
  SyncnotesSwaggerExample,
} from '../../syncnotes.constants.js';

/** Query parameters supported when listing authorized study materials. */
export class ListMaterialsQueryDto {
  @ApiPropertyOptional({
    example: SyncnotesSwaggerExample.SUBJECT_ID,
    minLength: SyncnotesFieldBounds.MIN_ID_LENGTH,
    maxLength: SyncnotesFieldBounds.MAX_ID_LENGTH,
    description:
      'Exact filter by subject identifier (AND-combined over authorized set).',
  })
  subjectId?: string;

  @ApiPropertyOptional({
    example: SyncnotesSwaggerExample.PERIOD_ID,
    minLength: SyncnotesFieldBounds.MIN_ID_LENGTH,
    maxLength: SyncnotesFieldBounds.MAX_ID_LENGTH,
    description:
      'Exact filter by academic period identifier (AND-combined).',
  })
  periodId?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_MATERIAL_FORMATS,
    example: SyncnotesSwaggerExample.FORMAT_PDF,
    description: 'Filter by registered source format (pdf or xlsx).',
  })
  format?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_MATERIAL_SOURCE_TYPES,
    example: SYNCNOTES_MATERIAL_SOURCE_TYPES[1],
    description: 'Filter by source origin type (UPLOAD or EXTERNAL_REFERENCE).',
  })
  sourceType?: string;

  @ApiPropertyOptional({
    example: SyncnotesSwaggerExample.DOCUMENT_ID,
    minLength: SyncnotesFieldBounds.MIN_ID_LENGTH,
    maxLength: SyncnotesFieldBounds.MAX_ID_LENGTH,
    description: 'Exact filter by source documentId reference.',
  })
  documentId?: string;

  @ApiPropertyOptional({
    example: SyncnotesSwaggerExample.SEARCH_TERM,
    minLength: SyncnotesFieldBounds.MIN_ID_LENGTH,
    maxLength: SyncnotesFieldBounds.MAX_SEARCH_LENGTH,
    description: 'Case-insensitive search over authorized material titles.',
  })
  search?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_MATERIAL_ACCESS_ROLES,
    example: SYNCNOTES_MATERIAL_ACCESS_ROLES[0],
    description:
      'Restricts results to owned materials (owner) or explicitly shared ' +
      'VIEWER materials (viewer).',
  })
  accessRole?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_MATERIAL_VERSION_STATUSES,
    example: SYNCNOTES_MATERIAL_VERSION_STATUSES[1],
    description: 'Filter by material version status (processing, ready, failed).',
  })
  versionStatus?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_MATERIAL_SORT_FIELDS,
    default: SYNCNOTES_MATERIAL_SORT_FIELDS[0],
    example: SYNCNOTES_MATERIAL_SORT_FIELDS[0],
    description:
      'Primary stable sort field with deterministic id tie-breaking.',
  })
  sortBy?: string;

  @ApiPropertyOptional({
    enum: SYNCNOTES_MATERIAL_SORT_ORDERS,
    default: SYNCNOTES_MATERIAL_SORT_ORDERS[1],
    example: SYNCNOTES_MATERIAL_SORT_ORDERS[1],
    description: 'Stable sort direction (asc or desc).',
  })
  sortOrder?: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: MIN_LIST_MATERIALS_LIMIT,
    maximum: MAX_LIST_MATERIALS_LIMIT,
    default: DEFAULT_LIST_MATERIALS_LIMIT,
    example: DEFAULT_LIST_MATERIALS_LIMIT,
    description:
      `Maximum items per page (${MIN_LIST_MATERIALS_LIMIT} to ` +
      `${MAX_LIST_MATERIALS_LIMIT}, default ${DEFAULT_LIST_MATERIALS_LIMIT}).`,
  })
  limit?: number | string;

  @ApiPropertyOptional({
    description:
      'Opaque cursor returned in nextCursor by a previous page; bound to ' +
      'requester, filters, and sort order.',
  })
  cursor?: string;

  @ApiPropertyOptional({
    description:
      'UUID or external identifier of the requester when omitted from the ' +
      'x-owner-id header.',
  })
  ownerId?: string;
}
