import { applyStackedDecorators } from './apply-stacked-decorators.js';
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiServiceUnavailableResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { MimeType } from '../../../common/constants/http.constants.js';
import {
  SYNCNOTES_XLSX_MIME_TYPE,
  SyncnotesHeader,
  SyncnotesHttpStatus,
  SyncnotesSwaggerExample,
  SyncnotesSwaggerText,
} from '../../syncnotes.constants.js';
import {
  ImportMaterialAcceptedDto,
  ImportMaterialDto,
} from '../dto/import-material.dto.js';
import { SyncnotesProblemDetailsDto } from '../syncnotes-problem-details.js';

/** Applies OpenAPI documentation for queuing a material import. */
export function ApiImportMaterial() {
  return applyStackedDecorators(
    ApiOperation({
      summary: SyncnotesSwaggerText.IMPORT_SUMMARY,
      description: SyncnotesSwaggerText.IMPORT_DESCRIPTION,
    }),
    ApiHeader({
      name: SyncnotesHeader.IDEMPOTENCY_KEY,
      required: false,
      description: SyncnotesSwaggerText.IMPORT_IDEMPOTENCY_DESC,
    }),
    ApiHeader({
      name: SyncnotesHeader.CORRELATION_ID,
      required: false,
      description: SyncnotesSwaggerText.IMPORT_CORRELATION_DESC,
    }),
    ApiBody({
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
    }),
    ApiAcceptedResponse({
      type: ImportMaterialAcceptedDto,
      description: SyncnotesSwaggerText.IMPORT_ACCEPTED_DESC,
    }),
    ApiForbiddenResponse({
      type: SyncnotesProblemDetailsDto,
      description: SyncnotesSwaggerText.IMPORT_FORBIDDEN_DESC,
    }),
    ApiConflictResponse({
      type: SyncnotesProblemDetailsDto,
      description: SyncnotesSwaggerText.IMPORT_CONFLICT_DESC,
    }),
    ApiResponse({
      status: SyncnotesHttpStatus.PAYLOAD_TOO_LARGE,
      type: SyncnotesProblemDetailsDto,
      description: SyncnotesSwaggerText.IMPORT_PAYLOAD_TOO_LARGE_DESC,
    }),
    ApiResponse({
      status: SyncnotesHttpStatus.UNSUPPORTED_MEDIA_TYPE,
      type: SyncnotesProblemDetailsDto,
      description: SyncnotesSwaggerText.IMPORT_UNSUPPORTED_MEDIA_DESC,
    }),
    ApiUnprocessableEntityResponse({
      type: SyncnotesProblemDetailsDto,
      description: SyncnotesSwaggerText.IMPORT_UNPROCESSABLE_DESC,
    }),
    ApiServiceUnavailableResponse({
      type: SyncnotesProblemDetailsDto,
      description: SyncnotesSwaggerText.IMPORT_UNAVAILABLE_DESC,
    }),
  );
}
