import { applyStackedDecorators } from './apply-stacked-decorators.js';
import {
  ApiBody,
  ApiExtension,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import {
  JSON_CONTENT_TYPE,
  SYNCNOTES_CONSULTATION_ANSWER_STATUSES,
  SyncnotesAgentAlias,
  SyncnotesHeader,
  SyncnotesParam,
  SyncnotesSwaggerExample,
  SyncnotesSwaggerExtension,
  SyncnotesSwaggerText,
} from '../../syncnotes.constants.js';
import {
  ConsultationRequestDto,
  ConsultationResponseDto,
} from '../dto/consultation.dto.js';
import { SyncnotesErrorDto } from '../dto/import-material.dto.js';
import { EXAMPLE_CITATION } from './syncnotes-swagger.examples.js';

/** Applies OpenAPI documentation for extractive study note consultations. */
export function ApiConsultNotes() {
  return applyStackedDecorators(
    ApiExtension(SyncnotesSwaggerExtension.AGENT, {
      exposed: true,
      alias: SyncnotesAgentAlias.CONSULT_NOTES,
    }),
    ApiOperation({
      summary: SyncnotesSwaggerText.CONSULT_SUMMARY,
      description: SyncnotesSwaggerText.CONSULT_DESCRIPTION,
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
      description: SyncnotesSwaggerText.OWNER_QUERY_ALT_DESC,
    }),
    ApiBody({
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
    }),
    ApiOkResponse({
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
    }),
    ApiUnauthorizedResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.UNAUTHORIZED_DESC,
    }),
    ApiForbiddenResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.CONSULT_FORBIDDEN_DESC,
    }),
    ApiNotFoundResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.CONSULT_NOT_FOUND_DESC,
    }),
    ApiUnprocessableEntityResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.CONSULT_UNPROCESSABLE_DESC,
    }),
    ApiServiceUnavailableResponse({
      type: SyncnotesErrorDto,
      description: SyncnotesSwaggerText.CONSULT_UNAVAILABLE_DESC,
    }),
  );
}
