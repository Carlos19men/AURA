import { BadRequestException, HttpException, Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import type { LlmProviderPort } from '../../providers/application/llm-provider.port.js';
import { LlmProviderError, LlmRole } from '../../providers/domain/llm-provider.types.js';
import { LLM_PROVIDER } from '../../providers/providers.constants.js';
import {
  type ExtractedEvaluationPlan,
  normalizeExtractedEvaluationPlan,
} from '../domain/evaluation-plan-extraction.js';
import {
  EVALUATION_PLAN_EXTRACTION_SYSTEM_PROMPT,
  EVALUATION_PLAN_EXTRACTION_TEMPERATURE,
  EVALUATION_PLAN_JSON_MIME_TYPE,
  EVALUATION_PLAN_PDF_MIME_TYPE,
  EVALUATION_PLAN_RESPONSE_SCHEMA,
  G1CatalogErrorCode,
} from '../g1-catalog.constants.js';

const EXTRACTION_USER_PROMPT = 'Extract the evaluation plan from the attached PDF.';

/**
 * Extracts a draft evaluation plan from an authenticated student's own uploaded PDF
 * using the configured LLM provider with zero tools and strict JSON schema output.
 * Nothing is persisted before the student explicitly confirms the plan.
 */
@Injectable()
export class EvaluationPlanExtractionService {
  constructor(
    private readonly documentsUseCase: DocumentsUseCase,
    @Inject(LLM_PROVIDER)
    private readonly llmProvider: LlmProviderPort,
  ) {}

  /** Reads the owned PDF bytes, runs Gemini structured extraction, and computes issue codes. */
  async extractFromDocument(
    documentId: string,
    user: AuthenticatedUser,
  ): Promise<{ data: ExtractedEvaluationPlan; meta: Record<string, unknown> }> {
    const document = await this.documentsUseCase.getDocumentContent(documentId, user.userId);

    if (document.mediaType !== EVALUATION_PLAN_PDF_MIME_TYPE) {
      throw new BadRequestException({
        code: G1CatalogErrorCode.G1_INVALID_INPUT,
        message: 'Only PDF documents are supported for evaluation plan extraction.',
      });
    }

    let resultText: string;
    try {
      const result = await this.llmProvider.generateResponse({
        systemPrompt: EVALUATION_PLAN_EXTRACTION_SYSTEM_PROMPT,
        messages: [
          {
            role: LlmRole.USER,
            content: EXTRACTION_USER_PROMPT,
            inlineData: [
              {
                mimeType: EVALUATION_PLAN_PDF_MIME_TYPE,
                dataBase64: document.buffer.toString('base64'),
              },
            ],
          },
        ],
        disableToolCalling: true,
        temperature: EVALUATION_PLAN_EXTRACTION_TEMPERATURE,
        responseMimeType: EVALUATION_PLAN_JSON_MIME_TYPE,
        responseSchema: EVALUATION_PLAN_RESPONSE_SCHEMA,
      });
      resultText = result.text;
    } catch (error) {
      if (error instanceof LlmProviderError) {
        throw new HttpException(
          {
            code: error.code,
            message: error.message,
          },
          error.httpStatus,
        );
      }
      throw error;
    }

    return {
      data: normalizeExtractedEvaluationPlan(resultText, documentId),
      meta: {},
    };
  }
}
