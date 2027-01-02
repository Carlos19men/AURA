import { applyStackedDecorators } from './apply-stacked-decorators.js';
import {
  ApiConflictResponse,
  ApiExtension,
  ApiForbiddenResponse,
  ApiGoneResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import {
  JSON_CONTENT_TYPE,
  SYNCNOTES_ACTIVE_MATERIAL_STATUS,
  SYNCNOTES_REVOKED_MATERIAL_STATUS,
  SyncnotesAgentAlias,
  SyncnotesHeader,
  SyncnotesParam,
  SyncnotesSwaggerExtension,
  SyncnotesSwaggerText,
} from '../../syncnotes.constants.js';
import { SyncnotesErrorDto } from '../dto/import-material.dto.js';
import { RetireMaterialResponseDto } from '../dto/retire-material.dto.js';
import { SyncnotesProblemDetailsDto } from '../syncnotes-problem-details.js';
import { EXAMPLE_RETIREMENT_BASE } from './syncnotes-swagger.examples.js';

/** Applies OpenAPI documentation for logically retiring a study material. */
export function ApiRetireMaterial() {
  return applyStackedDecorators(
    ApiExtension(SyncnotesSwaggerExtension.AGENT, {
      exposed: true,
      alias: SyncnotesAgentAlias.RETIRE_MATERIAL,
    }),
    ApiExtension(
      SyncnotesSwaggerExtension.CONFIRMATION_POLICY,
      SyncnotesSwaggerExtension.CONFIRMATION_EXPLICIT,
    ),
    ApiOperation({
      summary: SyncnotesSwaggerText.RETIRE_SUMMARY,
      description: SyncnotesSwaggerText.RETIRE_DESCRIPTION,
    }),
    ApiParam({
      name: SyncnotesParam.MATERIAL_ID,
      format: 'uuid',
      description: SyncnotesSwaggerText.RETIRE_PARAM_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.EXPECTED_VERSION,
      required: true,
      type: Number,
      description: SyncnotesSwaggerText.RETIRE_EXPECTED_VERSION_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.CONFIRM,
      required: false,
      type: Boolean,
      description: SyncnotesSwaggerText.RETIRE_CONFIRM_DESC,
    }),
    ApiQuery({
      name: SyncnotesParam.OWNER_ID,
      required: false,
      description: SyncnotesSwaggerText.OWNER_QUERY_OWNER_DESC,
    }),
    ApiHeader({
      name: SyncnotesHeader.OWNER_ID,
      required: false,
      description: SyncnotesSwaggerText.OWNER_HEADER_DESC,
    }),
    ApiHeader({
      name: SyncnotesHeader.CONFIRMATION_ID,
      required: true,
      description: SyncnotesSwaggerText.RETIRE_CONFIRMATION_HEADER_DESC,
    }),
    ApiHeader({
      name: SyncnotesHeader.IDEMPOTENCY_KEY,
      required: false,
      description: SyncnotesSwaggerText.RETIRE_IDEMPOTENCY_HEADER_DESC,
    }),
    ApiHeader({
      name: SyncnotesHeader.SYNCNOTES_SCOPE,
      required: false,
      description: SyncnotesSwaggerText.SCOPE_HEADER_DESC,
    }),
    ApiHeader({
      name: SyncnotesHeader.CORRELATION_ID,
      required: false,
      description: SyncnotesSwaggerText.RETIRE_CORRELATION_HEADER_DESC,
    }),
    ApiOkResponse({
      description: SyncnotesSwaggerText.RETIRE_OK_DESC,
      content: {
        [JSON_CONTENT_TYPE]: {
          schema: { $ref: getSchemaPath(RetireMaterialResponseDto) },
          examples: {
            retired: {
              summary: SyncnotesSwaggerText.RETIRE_EXAMPLE_FIRST,
              value: {
                ...EXAMPLE_RETIREMENT_BASE,
                previousStatus: SYNCNOTES_ACTIVE_MATERIAL_STATUS[0],
                alreadyRevoked: false,
                idempotentReplay: false,
              },
            },
            idempotentReplay: {
              summary: SyncnotesSwaggerText.RETIRE_EXAMPLE_REPLAY,
              value: {
                ...EXAMPLE_RETIREMENT_BASE,
                previousStatus: SYNCNOTES_REVOKED_MATERIAL_STATUS[0],
                alreadyRevoked: true,
                idempotentReplay: true,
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
      description: SyncnotesSwaggerText.RETIRE_FORBIDDEN_DESC,
    }),
    ApiNotFoundResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.MATERIAL_NOT_FOUND_DESC,
    }),
    ApiConflictResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.RETIRE_CONFLICT_DESC,
    }),
    ApiGoneResponse({
      type: SyncnotesErrorDto,
      description: 'The confirmation code has expired (CONFIRMATION_EXPIRED).',
    }),
    ApiUnprocessableEntityResponse({
      type: SyncnotesProblemDetailsDto,
      description: SyncnotesSwaggerText.RETIRE_UNPROCESSABLE_DESC,
    }),
    ApiServiceUnavailableResponse({
      type: SyncnotesProblemDetailsDto,
      description: SyncnotesSwaggerText.IMPORT_UNAVAILABLE_DESC,
    }),
  );
}
