import { applyStackedDecorators } from './apply-stacked-decorators.js';
import {
  ApiExtension,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import {
  JSON_CONTENT_TYPE,
  SYNCNOTES_ACCESS_ROLES,
  SYNCNOTES_ACTIVE_MATERIAL_STATUS,
  SYNCNOTES_CONTENT_BLOCK_TYPES,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
  SYNCNOTES_MATERIAL_VISIBILITIES,
  SyncnotesAgentAlias,
  SyncnotesHeader,
  SyncnotesParam,
  SyncnotesSwaggerExample,
  SyncnotesSwaggerExtension,
  SyncnotesSwaggerText,
} from '../../syncnotes.constants.js';
import { SyncnotesErrorDto } from '../dto/import-material.dto.js';
import {
  MaterialContentResponseDto,
  MaterialDetailResponseDto,
} from '../dto/material-content.dto.js';
import {
  EXAMPLE_SOURCE_DETAIL,
  EXAMPLE_VERSION_V2,
} from './syncnotes-swagger.examples.js';

/** Applies OpenAPI documentation for retrieving material structured blocks. */
export function ApiGetMaterialContent() {
  return applyStackedDecorators(
    ApiExtension(SyncnotesSwaggerExtension.AGENT, {
      exposed: false,
      alias: SyncnotesAgentAlias.CONSULT_CONTENT,
    }),
    ApiOperation({
      summary: SyncnotesSwaggerText.CONTENT_SUMMARY,
      description: SyncnotesSwaggerText.CONTENT_DESCRIPTION,
    }),
    ApiParam({
      name: SyncnotesParam.MATERIAL_ID,
      format: 'uuid',
      description: SyncnotesSwaggerText.MATERIAL_ID_PARAM_DESC,
    }),
    ApiHeader({
      name: SyncnotesHeader.OWNER_ID,
      required: false,
      description: SyncnotesSwaggerText.OWNER_HEADER_DESC,
    }),
    ApiHeader({
      name: SyncnotesHeader.SYNCNOTES_SCOPE,
      required: false,
      description: SyncnotesSwaggerText.SCOPE_HEADER_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.VERSION_ID,
      required: false,
      description: SyncnotesSwaggerText.CONTENT_VERSION_ID_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.VERSION_NUMBER,
      required: false,
      type: Number,
      description: SyncnotesSwaggerText.CONTENT_VERSION_NUM_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.OWNER_ID,
      required: false,
      description: SyncnotesSwaggerText.OWNER_QUERY_DESC,
    }),
    ApiOkResponse({
      description: SyncnotesSwaggerText.CONTENT_OK_DESC,
      content: {
        [JSON_CONTENT_TYPE]: {
          schema: { $ref: getSchemaPath(MaterialContentResponseDto) },
          examples: {
            pdfNormalized: {
              summary: SyncnotesSwaggerText.CONTENT_EXAMPLE_PDF,
              value: {
                materialId: SyncnotesSwaggerExample.MATERIAL_ID,
                ownerId: SyncnotesSwaggerExample.OWNER_ID,
                ownerExternalId: SyncnotesSwaggerExample.OWNER_EXTERNAL_ID,
                ownerDisplayName: SyncnotesSwaggerExample.OWNER_DISPLAY_NAME,
                subjectId: SyncnotesSwaggerExample.SUBJECT_ID,
                periodId: SyncnotesSwaggerExample.PERIOD_ID,
                title: SyncnotesSwaggerExample.TITLE_PDF,
                visibility: SYNCNOTES_MATERIAL_VISIBILITIES[0],
                status: SYNCNOTES_ACTIVE_MATERIAL_STATUS[0],
                accessRole: SYNCNOTES_ACCESS_ROLES[0],
                retentionUntil: null,
                url: SyncnotesSwaggerExample.MATERIAL_URL,
                contentUrl: SyncnotesSwaggerExample.CONTENT_URL,
                version: EXAMPLE_VERSION_V2,
                currentVersion: EXAMPLE_VERSION_V2,
                availableVersions: [EXAMPLE_VERSION_V2],
                source: EXAMPLE_SOURCE_DETAIL,
                sources: [EXAMPLE_SOURCE_DETAIL],
                blockCount: 1,
                blocks: [
                  {
                    blockId: SyncnotesSwaggerExample.BLOCK_ID,
                    materialId: SyncnotesSwaggerExample.MATERIAL_ID,
                    versionId: SyncnotesSwaggerExample.VERSION_ID,
                    versionNumber: 2,
                    ordinal: 0,
                    blockType: SYNCNOTES_CONTENT_BLOCK_TYPES[0],
                    kind: SyncnotesSwaggerExample.KIND_PARAGRAPH,
                    text: SyncnotesSwaggerExample.EXCERPT_SAMPLE,
                    language: SyncnotesSwaggerExample.LANGUAGE_ES,
                    level: null,
                    locator: SyncnotesSwaggerExample.LOCATOR_PDF,
                    sourceLocator: {
                      normalized: true,
                      schemaVersion: 1,
                      format: SyncnotesSwaggerExample.FORMAT_PDF,
                      page: 1,
                      pageCount: SyncnotesSwaggerExample.PAGE_COUNT_PDF,
                      blockIndexOnPage: 1,
                      localizer: SyncnotesSwaggerExample.LOCATOR_PDF,
                      locator: SyncnotesSwaggerExample.LOCATOR_READABLE,
                      documentId: SyncnotesSwaggerExample.DOCUMENT_ID,
                    },
                    sourceId: SyncnotesSwaggerExample.SOURCE_ID,
                    documentId: SyncnotesSwaggerExample.DOCUMENT_ID,
                    createdAt: SyncnotesSwaggerExample.VERSION_V2_CREATED_AT,
                  },
                ],
                createdAt: SyncnotesSwaggerExample.CREATED_AT,
                updatedAt: SyncnotesSwaggerExample.UPDATED_AT,
              },
            },
          },
        },
      },
    }),
    ApiUnauthorizedResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.UNAUTHORIZED_DESC,
    }),
    ApiForbiddenResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.FORBIDDEN_MATERIAL_DESC,
    }),
    ApiNotFoundResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.CONTENT_NOT_FOUND_DESC,
    }),
    ApiUnprocessableEntityResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.CONTENT_UNPROCESSABLE_DESC,
    }),
  );
}

/** Applies OpenAPI documentation for retrieving a material detail card. */
export function ApiGetMaterialDetail() {
  return applyStackedDecorators(
    ApiOperation({
      summary: SyncnotesSwaggerText.DETAIL_SUMMARY,
      description: SyncnotesSwaggerText.DETAIL_DESCRIPTION,
    }),
    ApiParam({
      name: SyncnotesParam.MATERIAL_ID,
      format: 'uuid',
      description: SyncnotesSwaggerText.MATERIAL_ID_PARAM_DESC,
    }),
    ApiHeader({
      name: SyncnotesHeader.OWNER_ID,
      required: false,
      description: SyncnotesSwaggerText.OWNER_HEADER_DESC,
    }),
    ApiHeader({
      name: SyncnotesHeader.SYNCNOTES_SCOPE,
      required: false,
      description: SyncnotesSwaggerText.SCOPE_HEADER_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.OWNER_ID,
      required: false,
      description: SyncnotesSwaggerText.OWNER_QUERY_DESC,
    }),
    ApiOkResponse({
      description: SyncnotesSwaggerText.DETAIL_OK_DESC,
      content: {
        [JSON_CONTENT_TYPE]: {
          schema: { $ref: getSchemaPath(MaterialDetailResponseDto) },
          examples: {
            materialDetail: {
              summary: SyncnotesSwaggerText.DETAIL_EXAMPLE,
              value: {
                materialId: SyncnotesSwaggerExample.MATERIAL_ID,
                ownerId: SyncnotesSwaggerExample.OWNER_ID,
                ownerExternalId: SyncnotesSwaggerExample.OWNER_EXTERNAL_ID,
                ownerDisplayName: SyncnotesSwaggerExample.OWNER_DISPLAY_NAME,
                subjectId: SyncnotesSwaggerExample.SUBJECT_ID,
                periodId: SyncnotesSwaggerExample.PERIOD_ID,
                title: SyncnotesSwaggerExample.TITLE_PDF,
                visibility: SYNCNOTES_MATERIAL_VISIBILITIES[0],
                status: SYNCNOTES_ACTIVE_MATERIAL_STATUS[0],
                accessRole: SYNCNOTES_ACCESS_ROLES[0],
                retentionUntil: null,
                version: 2,
                versionStatus: SYNCNOTES_MATERIAL_VERSION_STATUSES[1],
                currentVersion: { ...EXAMPLE_VERSION_V2, blockCount: 4 },
                availableVersions: [{ ...EXAMPLE_VERSION_V2, blockCount: 4 }],
                source: EXAMPLE_SOURCE_DETAIL,
                sources: [EXAMPLE_SOURCE_DETAIL],
                url: SyncnotesSwaggerExample.MATERIAL_URL,
                contentUrl: SyncnotesSwaggerExample.CONTENT_URL,
                createdAt: SyncnotesSwaggerExample.CREATED_AT,
                updatedAt: SyncnotesSwaggerExample.UPDATED_AT,
              },
            },
          },
        },
      },
    }),
    ApiUnauthorizedResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.UNAUTHORIZED_DESC,
    }),
    ApiForbiddenResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.FORBIDDEN_MATERIAL_DESC,
    }),
    ApiNotFoundResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.MATERIAL_NOT_FOUND_DESC,
    }),
  );
}
