import { MimeType } from '../../../common/constants/http.constants.js';
import {
  SYNCNOTES_CONTENT_BLOCK_TYPES,
  SYNCNOTES_MATERIAL_SOURCE_TYPES,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS,
  SYNCNOTES_REVOKED_MATERIAL_STATE,
  SYNCNOTES_REVOKED_MATERIAL_STATUS,
  SyncnotesSwaggerExample,
} from '../../syncnotes.constants.js';

/** Shared OpenAPI example for a material source summary. */
export const EXAMPLE_SOURCE_SUMMARY = {
  sourceId: SyncnotesSwaggerExample.SOURCE_ID,
  sourceType: SYNCNOTES_MATERIAL_SOURCE_TYPES[1],
  documentId: SyncnotesSwaggerExample.DOCUMENT_ID,
  format: SyncnotesSwaggerExample.FORMAT_PDF,
  fileName: SyncnotesSwaggerExample.FILE_NAME_PDF,
  fileSize: SyncnotesSwaggerExample.FILE_SIZE_PDF,
  purpose: SyncnotesSwaggerExample.PURPOSE_STUDY,
};

/** Shared OpenAPI example for a material source detail object. */
export const EXAMPLE_SOURCE_DETAIL = {
  ...EXAMPLE_SOURCE_SUMMARY,
  mediaType: MimeType.APPLICATION_PDF,
  extension: SyncnotesSwaggerExample.EXT_PDF,
  declaredMetadata: {
    title: SyncnotesSwaggerExample.TITLE_PDF,
    pageCount: SyncnotesSwaggerExample.PAGE_COUNT_PDF,
  },
  createdAt: SyncnotesSwaggerExample.CREATED_AT,
};

/** Shared OpenAPI example for material version 2. */
export const EXAMPLE_VERSION_V2 = {
  versionId: SyncnotesSwaggerExample.VERSION_ID,
  materialId: SyncnotesSwaggerExample.MATERIAL_ID,
  versionNumber: 2,
  status: SYNCNOTES_MATERIAL_VERSION_STATUSES[1],
  checksum: SyncnotesSwaggerExample.CHECKSUM_V2,
  blockCount: 1,
  contentUrl: SyncnotesSwaggerExample.CONTENT_URL_V2,
  createdAt: SyncnotesSwaggerExample.VERSION_V2_CREATED_AT,
};

/** Shared OpenAPI example for a consultation citation. */
export const EXAMPLE_CITATION = {
  materialId: SyncnotesSwaggerExample.MATERIAL_ID,
  fragmentId: SyncnotesSwaggerExample.BLOCK_ID,
  blockId: SyncnotesSwaggerExample.BLOCK_ID,
  versionId: SyncnotesSwaggerExample.VERSION_ID,
  versionNumber: 2,
  sourceVersion: 2,
  ownerId: SyncnotesSwaggerExample.OWNER_ID,
  ownerExternalId: SyncnotesSwaggerExample.OWNER_EXTERNAL_ID,
  ownerDisplayName: SyncnotesSwaggerExample.OWNER_DISPLAY_NAME,
  authorId: SyncnotesSwaggerExample.OWNER_EXTERNAL_ID,
  title: SyncnotesSwaggerExample.TITLE_PDF,
  subjectId: SyncnotesSwaggerExample.SUBJECT_ID,
  periodId: SyncnotesSwaggerExample.PERIOD_ID,
  ordinal: 0,
  blockType: SYNCNOTES_CONTENT_BLOCK_TYPES[0],
  kind: SyncnotesSwaggerExample.KIND_PARAGRAPH,
  locator: SyncnotesSwaggerExample.LOCATOR_PDF,
  sourceLocator: {
    normalized: true,
    schemaVersion: 1,
    format: SyncnotesSwaggerExample.FORMAT_PDF,
    page: 1,
    blockIndexOnPage: 1,
    localizer: SyncnotesSwaggerExample.LOCATOR_PDF,
    locator: SyncnotesSwaggerExample.LOCATOR_READABLE,
    documentId: SyncnotesSwaggerExample.DOCUMENT_ID,
  },
  url: SyncnotesSwaggerExample.CONTENT_URL_V2,
  contentUrl: SyncnotesSwaggerExample.CONTENT_URL_V2,
  sourceId: SyncnotesSwaggerExample.SOURCE_ID,
  documentId: SyncnotesSwaggerExample.DOCUMENT_ID,
  excerpt: SyncnotesSwaggerExample.EXCERPT_SAMPLE,
};

/** Shared OpenAPI base example for a material retirement response. */
export const EXAMPLE_RETIREMENT_BASE = {
  materialId: SyncnotesSwaggerExample.MATERIAL_ID,
  ownerId: SyncnotesSwaggerExample.OWNER_ID,
  ownerExternalId: SyncnotesSwaggerExample.OWNER_EXTERNAL_ID,
  status: SYNCNOTES_REVOKED_MATERIAL_STATUS[0],
  state: SYNCNOTES_REVOKED_MATERIAL_STATE[0],
  version: 2,
  confirmationId: SyncnotesSwaggerExample.CONFIRMATION_ID,
  idempotencyKey: SyncnotesSwaggerExample.IDEMPOTENCY_KEY_RETIRE,
  retiredAt: SyncnotesSwaggerExample.RETIRED_AT,
  affectedResources: {
    versionsBlocked: 2,
    contentBlocksBlocked: 12,
    viewerPermissionsBlocked: 1,
    operationsBlocked: 2,
    externalSourceDocumentIds: [SyncnotesSwaggerExample.DOCUMENT_ID],
    derivedProductsNote: SyncnotesSwaggerExample.DERIVED_PRODUCTS_NOTE,
  },
  purgePolicy: {
    mode: SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE,
    status: SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS,
    physicalPurgePerformed: false,
    externalOriginalsDeleted: false,
    retentionUntil: null,
    summary: SyncnotesSwaggerExample.PURGE_POLICY_SUMMARY,
  },
};
