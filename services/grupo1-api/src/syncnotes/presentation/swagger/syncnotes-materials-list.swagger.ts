import { applyStackedDecorators } from './apply-stacked-decorators.js';
import {
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import {
  JSON_CONTENT_TYPE,
  SYNCNOTES_ACCESS_ROLES,
  SYNCNOTES_ACTIVE_MATERIAL_STATUS,
  SYNCNOTES_MATERIAL_ACCESS_ROLES,
  SYNCNOTES_MATERIAL_FORMATS,
  SYNCNOTES_MATERIAL_SORT_FIELDS,
  SYNCNOTES_MATERIAL_SORT_ORDERS,
  SYNCNOTES_MATERIAL_SOURCE_TYPES,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
  SYNCNOTES_MATERIAL_VISIBILITIES,
  SyncnotesHeader,
  SyncnotesParam,
  SyncnotesSwaggerExample,
  SyncnotesSwaggerText,
} from '../../syncnotes.constants.js';
import { SyncnotesErrorDto } from '../dto/import-material.dto.js';
import { ListMaterialsResponseDto } from '../dto/list-materials.dto.js';
import { EXAMPLE_SOURCE_SUMMARY } from './syncnotes-swagger.examples.js';

/** Applies OpenAPI documentation for listing authorized study materials. */
export function ApiListMaterials() {
  return applyStackedDecorators(
    ApiOperation({
      summary: SyncnotesSwaggerText.LIST_SUMMARY,
      description: SyncnotesSwaggerText.LIST_DESCRIPTION,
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
      name: SyncnotesParam.SUBJECT_ID,
      required: false,
      description: SyncnotesSwaggerText.SUBJECT_ID_FILTER_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.PERIOD_ID,
      required: false,
      description: SyncnotesSwaggerText.PERIOD_ID_FILTER_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.FORMAT,
      required: false,
      enum: SYNCNOTES_MATERIAL_FORMATS,
      description: SyncnotesSwaggerText.FORMAT_FILTER_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.SOURCE_TYPE,
      required: false,
      enum: SYNCNOTES_MATERIAL_SOURCE_TYPES,
      description: SyncnotesSwaggerText.SOURCE_TYPE_FILTER_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.DOCUMENT_ID,
      required: false,
      description: SyncnotesSwaggerText.DOCUMENT_ID_FILTER_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.SEARCH,
      required: false,
      description: SyncnotesSwaggerText.SEARCH_FILTER_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.ACCESS_ROLE,
      required: false,
      enum: SYNCNOTES_MATERIAL_ACCESS_ROLES,
      description: SyncnotesSwaggerText.ACCESS_ROLE_FILTER_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.VERSION_STATUS,
      required: false,
      enum: SYNCNOTES_MATERIAL_VERSION_STATUSES,
      description: SyncnotesSwaggerText.VERSION_STATUS_FILTER_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.SORT_BY,
      required: false,
      enum: SYNCNOTES_MATERIAL_SORT_FIELDS,
      description: SyncnotesSwaggerText.SORT_BY_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.SORT_ORDER,
      required: false,
      enum: SYNCNOTES_MATERIAL_SORT_ORDERS,
      description: SyncnotesSwaggerText.SORT_ORDER_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.LIMIT,
      required: false,
      type: Number,
      description: SyncnotesSwaggerText.LIMIT_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.CURSOR,
      required: false,
      description: SyncnotesSwaggerText.CURSOR_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.OWNER_ID,
      required: false,
      description: SyncnotesSwaggerText.OWNER_QUERY_DESC,
    }),
    ApiOkResponse({
      description: SyncnotesSwaggerText.LIST_OK_DESC,
      content: {
        [JSON_CONTENT_TYPE]: {
          schema: { $ref: getSchemaPath(ListMaterialsResponseDto) },
          examples: {
            firstPage: {
              summary: SyncnotesSwaggerText.LIST_EXAMPLE_FIRST_PAGE,
              value: {
                items: [
                  {
                    materialId: SyncnotesSwaggerExample.MATERIAL_ID,
                    ownerId: SyncnotesSwaggerExample.OWNER_ID,
                    ownerExternalId: SyncnotesSwaggerExample.OWNER_EXTERNAL_ID,
                    subjectId: SyncnotesSwaggerExample.SUBJECT_ID,
                    periodId: SyncnotesSwaggerExample.PERIOD_ID,
                    title: SyncnotesSwaggerExample.TITLE_PDF,
                    visibility: SYNCNOTES_MATERIAL_VISIBILITIES[0],
                    status: SYNCNOTES_ACTIVE_MATERIAL_STATUS[0],
                    accessRole: SYNCNOTES_ACCESS_ROLES[0],
                    version: 1,
                    versionStatus: SYNCNOTES_MATERIAL_VERSION_STATUSES[1],
                    url: SyncnotesSwaggerExample.MATERIAL_URL,
                    source: EXAMPLE_SOURCE_SUMMARY,
                    createdAt: SyncnotesSwaggerExample.CREATED_AT,
                    updatedAt: SyncnotesSwaggerExample.UPDATED_AT,
                  },
                ],
                nextCursor: SyncnotesSwaggerExample.CURSOR_TOKEN,
                hasMore: true,
              },
            },
            lastPage: {
              summary: SyncnotesSwaggerText.LIST_EXAMPLE_LAST_PAGE,
              value: { items: [], nextCursor: null, hasMore: false },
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
      description: SyncnotesSwaggerText.FORBIDDEN_LIST_DESC,
    }),
    ApiUnprocessableEntityResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.LIST_UNPROCESSABLE_DESC,
    }),
  );
}
