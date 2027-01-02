import { applyStackedDecorators } from './apply-stacked-decorators.js';
import {
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiUnauthorizedResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import {
  JSON_CONTENT_TYPE,
  SYNCNOTES_OPERATION_STATUSES,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesHeader,
  SyncnotesParam,
  SyncnotesSwaggerExample,
  SyncnotesSwaggerText,
} from '../../syncnotes.constants.js';
import { SyncnotesErrorDto } from '../dto/import-material.dto.js';
import { OperationStatusDto } from '../dto/operation-status.dto.js';

/** Applies OpenAPI documentation for querying asynchronous operation status. */
export function ApiGetOperationStatus() {
  return applyStackedDecorators(
    ApiOperation({
      summary: SyncnotesSwaggerText.OPERATION_SUMMARY,
      description: SyncnotesSwaggerText.OPERATION_DESCRIPTION,
    }),
    ApiParam({
      name: SyncnotesParam.OPERATION_ID,
      format: 'uuid',
      description: SyncnotesSwaggerText.OPERATION_ID_PARAM_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.OWNER_ID,
      required: false,
      description: SyncnotesSwaggerText.OWNER_QUERY_DESC,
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
    ApiOkResponse({
      description: SyncnotesSwaggerText.OPERATION_OK_DESC,
      content: {
        [JSON_CONTENT_TYPE]: {
          schema: { $ref: getSchemaPath(OperationStatusDto) },
          examples: {
            queued: {
              summary: SyncnotesSwaggerText.OPERATION_EXAMPLE_QUEUED,
              value: {
                operationId: SyncnotesSwaggerExample.OPERATION_ID,
                status: SYNCNOTES_OPERATION_STATUSES[0],
                statusUrl: SyncnotesSwaggerExample.OPERATION_URL,
                materialId: SyncnotesSwaggerExample.MATERIAL_ID,
                createdAt: SyncnotesSwaggerExample.CREATED_AT,
                updatedAt: SyncnotesSwaggerExample.CREATED_AT,
                startedAt: null,
                completedAt: null,
                expiresAt: SyncnotesSwaggerExample.EXPIRES_AT,
                resultRefs: [],
                error: null,
              },
            },
            processing: {
              summary: SyncnotesSwaggerText.OPERATION_EXAMPLE_PROCESSING,
              value: {
                operationId: SyncnotesSwaggerExample.OPERATION_ID,
                status: SYNCNOTES_OPERATION_STATUSES[1],
                statusUrl: SyncnotesSwaggerExample.OPERATION_URL,
                materialId: SyncnotesSwaggerExample.MATERIAL_ID,
                createdAt: SyncnotesSwaggerExample.CREATED_AT,
                updatedAt: SyncnotesSwaggerExample.STARTED_AT,
                startedAt: SyncnotesSwaggerExample.STARTED_AT,
                completedAt: null,
                expiresAt: SyncnotesSwaggerExample.EXPIRES_AT,
                resultRefs: [],
                error: null,
              },
            },
            succeeded: {
              summary: SyncnotesSwaggerText.OPERATION_EXAMPLE_SUCCEEDED,
              value: {
                operationId: SyncnotesSwaggerExample.OPERATION_ID,
                status: SYNCNOTES_OPERATION_STATUSES[2],
                statusUrl: SyncnotesSwaggerExample.OPERATION_URL,
                materialId: SyncnotesSwaggerExample.MATERIAL_ID,
                createdAt: SyncnotesSwaggerExample.CREATED_AT,
                updatedAt: SyncnotesSwaggerExample.COMPLETED_AT,
                startedAt: SyncnotesSwaggerExample.STARTED_AT,
                completedAt: SyncnotesSwaggerExample.COMPLETED_AT,
                expiresAt: SyncnotesSwaggerExample.EXPIRES_AT,
                resultRefs: [
                  {
                    kind: 'material',
                    resourceId: SyncnotesSwaggerExample.MATERIAL_ID,
                    url: SyncnotesSwaggerExample.MATERIAL_URL,
                  },
                ],
                error: null,
              },
            },
            failed: {
              summary: SyncnotesSwaggerText.OPERATION_EXAMPLE_FAILED,
              value: {
                operationId: SyncnotesSwaggerExample.OPERATION_ID,
                status: SYNCNOTES_OPERATION_STATUSES[3],
                statusUrl: SyncnotesSwaggerExample.OPERATION_URL,
                materialId: SyncnotesSwaggerExample.MATERIAL_ID,
                createdAt: SyncnotesSwaggerExample.CREATED_AT,
                updatedAt: SyncnotesSwaggerExample.COMPLETED_AT,
                startedAt: SyncnotesSwaggerExample.STARTED_AT,
                completedAt: SyncnotesSwaggerExample.COMPLETED_AT,
                expiresAt: SyncnotesSwaggerExample.EXPIRES_AT,
                resultRefs: [],
                error: {
                  code: SyncnotesErrorCode.IMPORT_PROCESSING_FAILED,
                  message: SyncnotesErrorMessage.ASYNC_IMPORT_FAILED,
                },
              },
            },
          },
        },
      },
    }),
    ApiUnauthorizedResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.OPERATION_UNAUTHORIZED_DESC,
    }),
    ApiForbiddenResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.OPERATION_FORBIDDEN_DESC,
    }),
    ApiNotFoundResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.OPERATION_NOT_FOUND_DESC,
    }),
  );
}
