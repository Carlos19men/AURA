import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseFilters,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiConflictResponse,
  ApiExtension,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { MimeType } from '../../common/constants/http.constants.js';
import { SyncnotesService } from '../application/syncnotes.service.js';
import { extractCorrelationIdFromHeaders } from '../domain/domain-events.utils.js';
import {
  JSON_CONTENT_TYPE,
  SYNCNOTES_ACCESS_ROLES,
  SYNCNOTES_ACTIVE_MATERIAL_STATUS,
  SYNCNOTES_BASE_PATH,
  SYNCNOTES_CONSULTATION_ANSWER_STATUSES,
  SYNCNOTES_CONTENT_BLOCK_TYPES,
  SYNCNOTES_MATERIAL_ACCESS_ROLES,
  SYNCNOTES_MATERIAL_FORMATS,
  SYNCNOTES_MATERIAL_SORT_FIELDS,
  SYNCNOTES_MATERIAL_SORT_ORDERS,
  SYNCNOTES_MATERIAL_SOURCE_TYPES,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
  SYNCNOTES_MATERIAL_VISIBILITIES,
  SYNCNOTES_OPERATION_STATUSES,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS,
  SYNCNOTES_REVOKED_MATERIAL_STATE,
  SYNCNOTES_REVOKED_MATERIAL_STATUS,
  SYNCNOTES_SWAGGER_TAG,
  SYNCNOTES_XLSX_MIME_TYPE,
  SyncnotesAgentAlias,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesHeader,
  SyncnotesHttpStatus,
  SyncnotesParam,
  SyncnotesRoute,
  SyncnotesSwaggerExample,
  SyncnotesSwaggerExtension,
  SyncnotesSwaggerText,
} from '../syncnotes.constants.js';
import {
  ConsultationAppliedFiltersDto,
  ConsultationCitationDto,
  ConsultationRequestDto,
  ConsultationResponseDto,
} from './dto/consultation.dto.js';
import {
  SyncnotesDomainEventEnvelopeDto,
  SyncnotesMaterialEventDataDto,
} from './dto/domain-event.dto.js';
import {
  ImportMaterialAcceptedDto,
  ImportMaterialDto,
  SyncnotesErrorDto,
} from './dto/import-material.dto.js';
import {
  ListMaterialsQueryDto,
  ListMaterialsResponseDto,
  MaterialListItemDto,
  MaterialSourceSummaryDto,
} from './dto/list-materials.dto.js';
import {
  MaterialContentBlockDto,
  MaterialContentQueryDto,
  MaterialContentResponseDto,
  MaterialDetailQueryDto,
  MaterialDetailResponseDto,
  MaterialSourceDetailDto,
  MaterialVersionSummaryDto,
} from './dto/material-content.dto.js';
import {
  OperationResultRefDto,
  OperationStatusDto,
} from './dto/operation-status.dto.js';
import {
  MaterialPurgePolicyDto,
  MaterialRetirementAffectedResourcesDto,
  RetireMaterialQueryDto,
  RetireMaterialResponseDto,
} from './dto/retire-material.dto.js';
import {
  SyncnotesProblemDetailsDto,
  SyncnotesProblemDetailsFilter,
} from './syncnotes-problem-details.js';

const EXAMPLE_SOURCE_SUMMARY = {
  sourceId: SyncnotesSwaggerExample.SOURCE_ID,
  sourceType: SYNCNOTES_MATERIAL_SOURCE_TYPES[1],
  documentId: SyncnotesSwaggerExample.DOCUMENT_ID,
  format: SyncnotesSwaggerExample.FORMAT_PDF,
  fileName: SyncnotesSwaggerExample.FILE_NAME_PDF,
  fileSize: SyncnotesSwaggerExample.FILE_SIZE_PDF,
  purpose: SyncnotesSwaggerExample.PURPOSE_STUDY,
};

const EXAMPLE_SOURCE_DETAIL = {
  ...EXAMPLE_SOURCE_SUMMARY,
  mediaType: MimeType.APPLICATION_PDF,
  extension: SyncnotesSwaggerExample.EXT_PDF,
  declaredMetadata: {
    title: SyncnotesSwaggerExample.TITLE_PDF,
    pageCount: SyncnotesSwaggerExample.PAGE_COUNT_PDF,
  },
  createdAt: SyncnotesSwaggerExample.CREATED_AT,
};

const EXAMPLE_VERSION_V2 = {
  versionId: SyncnotesSwaggerExample.VERSION_ID,
  materialId: SyncnotesSwaggerExample.MATERIAL_ID,
  versionNumber: 2,
  status: SYNCNOTES_MATERIAL_VERSION_STATUSES[1],
  checksum: SyncnotesSwaggerExample.CHECKSUM_V2,
  blockCount: 1,
  contentUrl: SyncnotesSwaggerExample.CONTENT_URL_V2,
  createdAt: SyncnotesSwaggerExample.VERSION_V2_CREATED_AT,
};

const EXAMPLE_CITATION = {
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

const EXAMPLE_RETIREMENT_BASE = {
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

/** HTTP controller exposing SyncNotes material management and consultations. */
@ApiTags(SYNCNOTES_SWAGGER_TAG)
@ApiExtraModels(
  OperationStatusDto,
  OperationResultRefDto,
  SyncnotesErrorDto,
  SyncnotesProblemDetailsDto,
  ListMaterialsResponseDto,
  MaterialListItemDto,
  MaterialSourceSummaryDto,
  MaterialDetailResponseDto,
  MaterialContentResponseDto,
  MaterialVersionSummaryDto,
  MaterialSourceDetailDto,
  MaterialContentBlockDto,
  ConsultationRequestDto,
  ConsultationAppliedFiltersDto,
  ConsultationCitationDto,
  ConsultationResponseDto,
  RetireMaterialResponseDto,
  MaterialPurgePolicyDto,
  MaterialRetirementAffectedResourcesDto,
  SyncnotesDomainEventEnvelopeDto,
  SyncnotesMaterialEventDataDto,
)
@UseFilters(SyncnotesProblemDetailsFilter)
@Controller(SYNCNOTES_BASE_PATH)
export class SyncnotesController {
  constructor(private readonly syncnotesService: SyncnotesService) {}

  /** Returns the operational health status of the SyncNotes module. */
  @Get()
  @ApiOperation({ summary: SyncnotesSwaggerText.HEALTH_SUMMARY })
  @ApiOkResponse({ description: SyncnotesSwaggerText.HEALTH_OK_DESCRIPTION })
  getHealth() {
    return this.syncnotesService.getHealth();
  }

  /** Lists authorized study materials with AND filters and cursor pagination. */
  @Get(SyncnotesRoute.MATERIALS)
  @ApiOperation({
    summary: SyncnotesSwaggerText.LIST_SUMMARY,
    description: SyncnotesSwaggerText.LIST_DESCRIPTION,
  })
  @ApiHeader({
    name: SyncnotesHeader.OWNER_ID,
    required: false,
    description: SyncnotesSwaggerText.OWNER_HEADER_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.SYNCNOTES_SCOPE,
    required: false,
    description: SyncnotesSwaggerText.SCOPE_HEADER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.SUBJECT_ID,
    required: false,
    description: SyncnotesSwaggerText.SUBJECT_ID_FILTER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.PERIOD_ID,
    required: false,
    description: SyncnotesSwaggerText.PERIOD_ID_FILTER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.FORMAT,
    required: false,
    enum: SYNCNOTES_MATERIAL_FORMATS,
    description: SyncnotesSwaggerText.FORMAT_FILTER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.SOURCE_TYPE,
    required: false,
    enum: SYNCNOTES_MATERIAL_SOURCE_TYPES,
    description: SyncnotesSwaggerText.SOURCE_TYPE_FILTER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.DOCUMENT_ID,
    required: false,
    description: SyncnotesSwaggerText.DOCUMENT_ID_FILTER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.SEARCH,
    required: false,
    description: SyncnotesSwaggerText.SEARCH_FILTER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.ACCESS_ROLE,
    required: false,
    enum: SYNCNOTES_MATERIAL_ACCESS_ROLES,
    description: SyncnotesSwaggerText.ACCESS_ROLE_FILTER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.VERSION_STATUS,
    required: false,
    enum: SYNCNOTES_MATERIAL_VERSION_STATUSES,
    description: SyncnotesSwaggerText.VERSION_STATUS_FILTER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.SORT_BY,
    required: false,
    enum: SYNCNOTES_MATERIAL_SORT_FIELDS,
    description: SyncnotesSwaggerText.SORT_BY_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.SORT_ORDER,
    required: false,
    enum: SYNCNOTES_MATERIAL_SORT_ORDERS,
    description: SyncnotesSwaggerText.SORT_ORDER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.LIMIT,
    required: false,
    type: Number,
    description: SyncnotesSwaggerText.LIMIT_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.CURSOR,
    required: false,
    description: SyncnotesSwaggerText.CURSOR_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.OWNER_ID,
    required: false,
    description: SyncnotesSwaggerText.OWNER_QUERY_DESC,
  })
  @ApiOkResponse({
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
  })
  @ApiUnauthorizedResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.UNAUTHORIZED_DESC,
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.FORBIDDEN_LIST_DESC,
  })
  @ApiUnprocessableEntityResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.LIST_UNPROCESSABLE_DESC,
  })
  async listMaterials(
    @Query() query: ListMaterialsQueryDto,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
  ): Promise<ListMaterialsResponseDto> {
    const rawOwnerId = (query as Record<string, unknown> | undefined)?.ownerId;
    if (Array.isArray(rawOwnerId)) {
      throw new ForbiddenException({
        code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
        message: SyncnotesErrorMessage.CONFLICTING_ACTOR_IDENTIFIERS,
      });
    }

    const scopes = [syncnotesScopeHeader, scopesHeader].filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );

    return this.syncnotesService.listMaterials(query, {
      queryActorId: typeof rawOwnerId === 'string' ? rawOwnerId : undefined,
      headerActorId: ownerIdHeader,
      scopes: scopes.length > 0 ? scopes : undefined,
    });
  }

  /** Answers extractive questions over authorized study note blocks. */
  @Post(SyncnotesRoute.CONSULTATIONS)
  @HttpCode(HttpStatus.OK)
  @ApiExtension(SyncnotesSwaggerExtension.AGENT, {
    exposed: true,
    alias: SyncnotesAgentAlias.CONSULT_NOTES,
  })
  @ApiOperation({
    summary: SyncnotesSwaggerText.CONSULT_SUMMARY,
    description: SyncnotesSwaggerText.CONSULT_DESCRIPTION,
  })
  @ApiHeader({
    name: SyncnotesHeader.OWNER_ID,
    required: false,
    description: SyncnotesSwaggerText.OWNER_HEADER_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.SYNCNOTES_SCOPE,
    required: false,
    description: SyncnotesSwaggerText.SCOPE_HEADER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.OWNER_ID,
    required: false,
    description: SyncnotesSwaggerText.OWNER_QUERY_ALT_DESC,
  })
  @ApiBody({
    type: ConsultationRequestDto,
    examples: {
      supportedQuestion: {
        summary: SyncnotesSwaggerText.CONSULT_EXAMPLE_SUPPORTED,
        value: {
          question: SyncnotesSwaggerExample.QUESTION_SUPPORTED,
          subjectId: SyncnotesSwaggerExample.SUBJECT_ID,
        },
      },
      insufficientEvidenceQuestion: {
        summary: SyncnotesSwaggerText.CONSULT_EXAMPLE_INSUFFICIENT,
        value: {
          question: SyncnotesSwaggerExample.QUESTION_INSUFFICIENT,
          subjectId: SyncnotesSwaggerExample.SUBJECT_ID,
        },
      },
    },
  })
  @ApiOkResponse({
    description: SyncnotesSwaggerText.CONSULT_OK_DESC,
    content: {
      [JSON_CONTENT_TYPE]: {
        schema: { $ref: getSchemaPath(ConsultationResponseDto) },
        examples: {
          answered: {
            summary: SyncnotesSwaggerText.CONSULT_EXAMPLE_ANSWERED,
            value: {
              answerStatus: SYNCNOTES_CONSULTATION_ANSWER_STATUSES[0],
              answer: SyncnotesSwaggerExample.ANSWER_SAMPLE,
              citations: [EXAMPLE_CITATION],
              limitations: [],
              question: SyncnotesSwaggerExample.QUESTION_SUPPORTED,
              appliedFilters: {
                subjectId: SyncnotesSwaggerExample.SUBJECT_ID,
                periodId: null,
                materialId: null,
              },
            },
          },
          partial_coverage: {
            summary: SyncnotesSwaggerText.CONSULT_EXAMPLE_PARTIAL,
            value: {
              answerStatus: SYNCNOTES_CONSULTATION_ANSWER_STATUSES[0],
              answer: SyncnotesSwaggerExample.ANSWER_SAMPLE,
              citations: [EXAMPLE_CITATION],
              limitations: [SyncnotesSwaggerExample.PARTIAL_LIMITATION],
              question: SyncnotesSwaggerExample.QUESTION_SUPPORTED,
              appliedFilters: {
                subjectId: SyncnotesSwaggerExample.SUBJECT_ID,
                periodId: null,
                materialId: null,
              },
            },
          },
          insufficient_evidence: {
            summary: SyncnotesSwaggerText.CONSULT_EXAMPLE_NO_EVIDENCE,
            value: {
              answerStatus: SYNCNOTES_CONSULTATION_ANSWER_STATUSES[1],
              answer: SyncnotesSwaggerExample.ANSWER_INSUFFICIENT,
              citations: [],
              limitations: [
                SyncnotesSwaggerExample.INSUFFICIENT_LIMITATION_1,
                SyncnotesSwaggerExample.INSUFFICIENT_LIMITATION_2,
              ],
              question: SyncnotesSwaggerExample.QUESTION_INSUFFICIENT,
              appliedFilters: {
                subjectId: SyncnotesSwaggerExample.SUBJECT_ID,
                periodId: null,
                materialId: null,
              },
            },
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.UNAUTHORIZED_DESC,
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.CONSULT_FORBIDDEN_DESC,
  })
  @ApiNotFoundResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.CONSULT_NOT_FOUND_DESC,
  })
  @ApiUnprocessableEntityResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.CONSULT_UNPROCESSABLE_DESC,
  })
  @ApiServiceUnavailableResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.CONSULT_UNAVAILABLE_DESC,
  })
  async consultNotes(
    @Body() dto: ConsultationRequestDto,
    @Query(SyncnotesParam.OWNER_ID) ownerIdQuery?: string | string[],
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
  ): Promise<ConsultationResponseDto> {
    if (Array.isArray(ownerIdQuery)) {
      throw new ForbiddenException({
        code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
        message: SyncnotesErrorMessage.CONFLICTING_ACTOR_IDENTIFIERS,
      });
    }

    const rawBodyOwnerId =
      typeof dto === 'object' && dto !== null && !Array.isArray(dto)
        ? (dto as unknown as Record<string, unknown>).ownerId
        : undefined;

    const scopes = [syncnotesScopeHeader, scopesHeader].filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );

    return this.syncnotesService.consultNotes(dto, {
      ownerId: typeof rawBodyOwnerId === 'string' ? rawBodyOwnerId : undefined,
      queryActorId: typeof ownerIdQuery === 'string' ? ownerIdQuery : undefined,
      headerActorId: ownerIdHeader,
      scopes: scopes.length > 0 ? scopes : undefined,
    });
  }

  /** Registers and queues an authorized material reference for ingestion. */
  @Post(SyncnotesRoute.MATERIAL_IMPORT)
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: SyncnotesSwaggerText.IMPORT_SUMMARY,
    description: SyncnotesSwaggerText.IMPORT_DESCRIPTION,
  })
  @ApiHeader({
    name: SyncnotesHeader.IDEMPOTENCY_KEY,
    required: false,
    description: SyncnotesSwaggerText.IMPORT_IDEMPOTENCY_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.CORRELATION_ID,
    required: false,
    description: SyncnotesSwaggerText.IMPORT_CORRELATION_DESC,
  })
  @ApiBody({
    type: ImportMaterialDto,
    examples: {
      pdf: {
        value: {
          documentId: SyncnotesSwaggerExample.DOCUMENT_ID,
          ownerId: SyncnotesSwaggerExample.MATERIAL_ID,
          subjectId: SyncnotesSwaggerExample.SUBJECT_ID,
          periodId: SyncnotesSwaggerExample.PERIOD_ID,
          purpose: SyncnotesSwaggerExample.PURPOSE_STUDY,
          fileName: SyncnotesSwaggerExample.FILE_NAME_PDF,
          fileSize: SyncnotesSwaggerExample.FILE_SIZE_PDF,
          mediaType: MimeType.APPLICATION_PDF,
          extension: SyncnotesSwaggerExample.EXT_PDF,
          metadata: {
            title: SyncnotesSwaggerExample.TITLE_PDF,
            pageCount: SyncnotesSwaggerExample.PAGE_COUNT_PDF,
          },
        },
      },
      xlsx: {
        value: {
          documentId: SyncnotesSwaggerExample.DOCUMENT_ID_XLSX,
          ownerId: SyncnotesSwaggerExample.MATERIAL_ID,
          subjectId: SyncnotesSwaggerExample.SUBJECT_ID,
          periodId: SyncnotesSwaggerExample.PERIOD_ID,
          purpose: SyncnotesSwaggerExample.PURPOSE_COURSE_MATERIAL,
          fileName: SyncnotesSwaggerExample.FILE_NAME_XLSX,
          fileSize: SyncnotesSwaggerExample.FILE_SIZE_XLSX,
          mediaType: SYNCNOTES_XLSX_MIME_TYPE,
          extension: SyncnotesSwaggerExample.EXT_XLSX,
          metadata: {
            title: SyncnotesSwaggerExample.TITLE_XLSX,
            sheetCount: SyncnotesSwaggerExample.SHEET_COUNT_XLSX,
            sheetNames: ['Limites', 'Derivadas'],
          },
        },
      },
    },
  })
  @ApiAcceptedResponse({
    type: ImportMaterialAcceptedDto,
    description: SyncnotesSwaggerText.IMPORT_ACCEPTED_DESC,
  })
  @ApiForbiddenResponse({
    type: SyncnotesProblemDetailsDto,
    description: SyncnotesSwaggerText.IMPORT_FORBIDDEN_DESC,
  })
  @ApiConflictResponse({
    type: SyncnotesProblemDetailsDto,
    description: SyncnotesSwaggerText.IMPORT_CONFLICT_DESC,
  })
  @ApiResponse({
    status: SyncnotesHttpStatus.PAYLOAD_TOO_LARGE,
    type: SyncnotesProblemDetailsDto,
    description: SyncnotesSwaggerText.IMPORT_PAYLOAD_TOO_LARGE_DESC,
  })
  @ApiResponse({
    status: SyncnotesHttpStatus.UNSUPPORTED_MEDIA_TYPE,
    type: SyncnotesProblemDetailsDto,
    description: SyncnotesSwaggerText.IMPORT_UNSUPPORTED_MEDIA_DESC,
  })
  @ApiUnprocessableEntityResponse({
    type: SyncnotesProblemDetailsDto,
    description: SyncnotesSwaggerText.IMPORT_UNPROCESSABLE_DESC,
  })
  @ApiServiceUnavailableResponse({
    type: SyncnotesProblemDetailsDto,
    description: SyncnotesSwaggerText.IMPORT_UNAVAILABLE_DESC,
  })
  async importMaterial(
    @Body() dto: ImportMaterialDto,
    @Headers(SyncnotesHeader.IDEMPOTENCY_KEY)
    idempotencyKeyHeader?: string | string[],
    @Headers(SyncnotesHeader.CORRELATION_ID)
    correlationIdHeader?: string | string[],
    @Headers(SyncnotesHeader.REQUEST_ID) requestIdHeader?: string | string[],
  ): Promise<ImportMaterialAcceptedDto> {
    const correlationId = extractCorrelationIdFromHeaders({
      correlationId: correlationIdHeader,
      requestId: requestIdHeader,
    });
    return this.syncnotesService.importMaterial(dto, {
      idempotencyKey: idempotencyKeyHeader,
      ...(correlationId !== undefined ? { correlationId } : {}),
    });
  }

  /** Retrieves authorized structured blocks and locators for a material. */
  @Get(SyncnotesRoute.MATERIAL_CONTENT)
  @ApiExtension(SyncnotesSwaggerExtension.AGENT, {
    exposed: false,
    alias: SyncnotesAgentAlias.CONSULT_CONTENT,
  })
  @ApiOperation({
    summary: SyncnotesSwaggerText.CONTENT_SUMMARY,
    description: SyncnotesSwaggerText.CONTENT_DESCRIPTION,
  })
  @ApiParam({
    name: SyncnotesParam.MATERIAL_ID,
    format: 'uuid',
    description: SyncnotesSwaggerText.MATERIAL_ID_PARAM_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.OWNER_ID,
    required: false,
    description: SyncnotesSwaggerText.OWNER_HEADER_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.SYNCNOTES_SCOPE,
    required: false,
    description: SyncnotesSwaggerText.SCOPE_HEADER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.VERSION_ID,
    required: false,
    description: SyncnotesSwaggerText.CONTENT_VERSION_ID_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.VERSION_NUMBER,
    required: false,
    type: Number,
    description: SyncnotesSwaggerText.CONTENT_VERSION_NUM_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.OWNER_ID,
    required: false,
    description: SyncnotesSwaggerText.OWNER_QUERY_DESC,
  })
  @ApiOkResponse({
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
  })
  @ApiUnauthorizedResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.UNAUTHORIZED_DESC,
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.FORBIDDEN_MATERIAL_DESC,
  })
  @ApiNotFoundResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.CONTENT_NOT_FOUND_DESC,
  })
  @ApiUnprocessableEntityResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.CONTENT_UNPROCESSABLE_DESC,
  })
  async getMaterialContent(
    @Param(SyncnotesParam.MATERIAL_ID) materialId: string,
    @Query() query: MaterialContentQueryDto,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
  ): Promise<MaterialContentResponseDto> {
    const rawOwnerId = (query as Record<string, unknown> | undefined)?.ownerId;
    if (Array.isArray(rawOwnerId)) {
      throw new ForbiddenException({
        code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
        message: SyncnotesErrorMessage.CONFLICTING_ACTOR_IDENTIFIERS,
      });
    }

    const scopes = [syncnotesScopeHeader, scopesHeader].filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );

    return this.syncnotesService.getMaterialContent(materialId, query, {
      queryActorId: typeof rawOwnerId === 'string' ? rawOwnerId : undefined,
      headerActorId: ownerIdHeader,
      scopes: scopes.length > 0 ? scopes : undefined,
    });
  }

  /** Retrieves the authorized detail card of a study material. */
  @Get(SyncnotesRoute.MATERIAL_BY_ID)
  @ApiOperation({
    summary: SyncnotesSwaggerText.DETAIL_SUMMARY,
    description: SyncnotesSwaggerText.DETAIL_DESCRIPTION,
  })
  @ApiParam({
    name: SyncnotesParam.MATERIAL_ID,
    format: 'uuid',
    description: SyncnotesSwaggerText.MATERIAL_ID_PARAM_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.OWNER_ID,
    required: false,
    description: SyncnotesSwaggerText.OWNER_HEADER_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.SYNCNOTES_SCOPE,
    required: false,
    description: SyncnotesSwaggerText.SCOPE_HEADER_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.OWNER_ID,
    required: false,
    description: SyncnotesSwaggerText.OWNER_QUERY_DESC,
  })
  @ApiOkResponse({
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
  })
  @ApiUnauthorizedResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.UNAUTHORIZED_DESC,
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.FORBIDDEN_MATERIAL_DESC,
  })
  @ApiNotFoundResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.MATERIAL_NOT_FOUND_DESC,
  })
  async getMaterialDetail(
    @Param(SyncnotesParam.MATERIAL_ID) materialId: string,
    @Query() query: MaterialDetailQueryDto,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
  ): Promise<MaterialDetailResponseDto> {
    const rawOwnerId = (query as Record<string, unknown> | undefined)?.ownerId;
    if (Array.isArray(rawOwnerId)) {
      throw new ForbiddenException({
        code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
        message: SyncnotesErrorMessage.CONFLICTING_ACTOR_IDENTIFIERS,
      });
    }

    const scopes = [syncnotesScopeHeader, scopesHeader].filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );

    return this.syncnotesService.getMaterialDetail(materialId, {
      queryActorId: typeof rawOwnerId === 'string' ? rawOwnerId : undefined,
      headerActorId: ownerIdHeader,
      scopes: scopes.length > 0 ? scopes : undefined,
    });
  }

  /** Logically retires a study material (status REVOKED). */
  @Delete(SyncnotesRoute.MATERIAL_BY_ID)
  @HttpCode(HttpStatus.OK)
  @ApiExtension(SyncnotesSwaggerExtension.AGENT, {
    exposed: true,
    alias: SyncnotesAgentAlias.RETIRE_MATERIAL,
  })
  @ApiExtension(
    SyncnotesSwaggerExtension.CONFIRMATION_POLICY,
    SyncnotesSwaggerExtension.CONFIRMATION_EXPLICIT,
  )
  @ApiOperation({
    summary: SyncnotesSwaggerText.RETIRE_SUMMARY,
    description: SyncnotesSwaggerText.RETIRE_DESCRIPTION,
  })
  @ApiParam({
    name: SyncnotesParam.MATERIAL_ID,
    format: 'uuid',
    description: SyncnotesSwaggerText.RETIRE_PARAM_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.EXPECTED_VERSION,
    required: true,
    type: Number,
    description: SyncnotesSwaggerText.RETIRE_EXPECTED_VERSION_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.CONFIRM,
    required: false,
    type: Boolean,
    description: SyncnotesSwaggerText.RETIRE_CONFIRM_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.OWNER_ID,
    required: false,
    description: SyncnotesSwaggerText.OWNER_QUERY_OWNER_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.OWNER_ID,
    required: false,
    description: SyncnotesSwaggerText.OWNER_HEADER_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.CONFIRMATION_ID,
    required: true,
    description: SyncnotesSwaggerText.RETIRE_CONFIRMATION_HEADER_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.IDEMPOTENCY_KEY,
    required: false,
    description: SyncnotesSwaggerText.RETIRE_IDEMPOTENCY_HEADER_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.SYNCNOTES_SCOPE,
    required: false,
    description: SyncnotesSwaggerText.SCOPE_HEADER_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.CORRELATION_ID,
    required: false,
    description: SyncnotesSwaggerText.RETIRE_CORRELATION_HEADER_DESC,
  })
  @ApiOkResponse({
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
  })
  @ApiUnauthorizedResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.UNAUTHORIZED_DESC,
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.RETIRE_FORBIDDEN_DESC,
  })
  @ApiNotFoundResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.MATERIAL_NOT_FOUND_DESC,
  })
  @ApiConflictResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.RETIRE_CONFLICT_DESC,
  })
  @ApiUnprocessableEntityResponse({
    type: SyncnotesProblemDetailsDto,
    description: SyncnotesSwaggerText.RETIRE_UNPROCESSABLE_DESC,
  })
  @ApiServiceUnavailableResponse({
    type: SyncnotesProblemDetailsDto,
    description: SyncnotesSwaggerText.IMPORT_UNAVAILABLE_DESC,
  })
  async retireMaterial(
    @Param(SyncnotesParam.MATERIAL_ID) materialId: string,
    @Query() query: RetireMaterialQueryDto,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.CONFIRMATION_ID)
    confirmationIdHeader?: string | string[],
    @Headers(SyncnotesHeader.IDEMPOTENCY_KEY)
    idempotencyKeyHeader?: string | string[],
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
    @Headers(SyncnotesHeader.CORRELATION_ID)
    correlationIdHeader?: string | string[],
    @Headers(SyncnotesHeader.REQUEST_ID) requestIdHeader?: string | string[],
  ): Promise<RetireMaterialResponseDto> {
    const rawOwnerId = (
      query as unknown as Record<string, unknown> | undefined
    )?.ownerId;
    if (Array.isArray(rawOwnerId)) {
      throw new ForbiddenException({
        code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
        message: SyncnotesErrorMessage.CONFLICTING_ACTOR_IDENTIFIERS,
      });
    }

    const scopes = [syncnotesScopeHeader, scopesHeader].filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );

    const correlationId = extractCorrelationIdFromHeaders({
      correlationId: correlationIdHeader,
      requestId: requestIdHeader,
    });

    return this.syncnotesService.retireMaterial(materialId, query, {
      requester: {
        queryActorId: typeof rawOwnerId === 'string' ? rawOwnerId : undefined,
        headerActorId: ownerIdHeader,
        scopes: scopes.length > 0 ? scopes : undefined,
      },
      confirmationId: confirmationIdHeader,
      idempotencyKey: idempotencyKeyHeader,
      ...(correlationId !== undefined ? { correlationId } : {}),
    });
  }

  /** Retrieves the persisted status of an asynchronous SyncNotes operation. */
  @Get(SyncnotesRoute.OPERATION_BY_ID)
  @ApiOperation({
    summary: SyncnotesSwaggerText.OPERATION_SUMMARY,
    description: SyncnotesSwaggerText.OPERATION_DESCRIPTION,
  })
  @ApiParam({
    name: SyncnotesParam.OPERATION_ID,
    format: 'uuid',
    description: SyncnotesSwaggerText.OPERATION_ID_PARAM_DESC,
  })
  @ApiQuery({
    name: SyncnotesParam.OWNER_ID,
    required: false,
    description: SyncnotesSwaggerText.OWNER_QUERY_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.OWNER_ID,
    required: false,
    description: SyncnotesSwaggerText.OWNER_HEADER_DESC,
  })
  @ApiHeader({
    name: SyncnotesHeader.SYNCNOTES_SCOPE,
    required: false,
    description: SyncnotesSwaggerText.SCOPE_HEADER_DESC,
  })
  @ApiOkResponse({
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
  })
  @ApiUnauthorizedResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.OPERATION_UNAUTHORIZED_DESC,
  })
  @ApiForbiddenResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.OPERATION_FORBIDDEN_DESC,
  })
  @ApiNotFoundResponse({
    type: SyncnotesErrorDto,
    description: SyncnotesSwaggerText.OPERATION_NOT_FOUND_DESC,
  })
  async getOperationStatus(
    @Param(SyncnotesParam.OPERATION_ID) operationId: string,
    @Query(SyncnotesParam.OWNER_ID) ownerIdQuery?: string,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
  ): Promise<OperationStatusDto> {
    const scopes = [syncnotesScopeHeader, scopesHeader].filter(
      (value): value is string =>
        typeof value === 'string' && value.trim().length > 0,
    );

    return this.syncnotesService.getOperationStatus(operationId, {
      queryActorId: ownerIdQuery,
      headerActorId: ownerIdHeader,
      scopes: scopes.length > 0 ? scopes : undefined,
    });
  }
}
