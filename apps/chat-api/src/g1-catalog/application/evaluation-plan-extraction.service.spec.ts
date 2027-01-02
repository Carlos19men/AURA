import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import type { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import type { LlmProviderPort } from '../../providers/application/llm-provider.port.js';
import type { LlmGenerateInput } from '../../providers/domain/llm-provider.types.js';
import { LlmProviderName } from '../../providers/providers.constants.js';
import {
  EVALUATION_PLAN_EXTRACTION_TEMPERATURE,
  EVALUATION_PLAN_JSON_MIME_TYPE,
  EVALUATION_PLAN_PDF_MIME_TYPE,
  EVALUATION_PLAN_RESPONSE_SCHEMA,
} from '../g1-catalog.constants.js';
import { EvaluationPlanExtractionService } from './evaluation-plan-extraction.service.js';

const TEST_USER: AuthenticatedUser = {
  userId: 'student-1',
  email: 'student@example.edu',
  displayName: 'Student',
  role: 'USER',
};

describe('EvaluationPlanExtractionService', () => {
  it('should send owned PDF inline to LLM with schema, temp 0, and no tools', async () => {
    const pdfBytes = Buffer.from('%PDF-1.4 fake');
    const getDocumentContent = vi.fn().mockResolvedValue({
      fileName: 'plan.pdf',
      mediaType: EVALUATION_PLAN_PDF_MIME_TYPE,
      buffer: pdfBytes,
    });
    const fakeDocuments = { getDocumentContent } as unknown as DocumentsUseCase;

    let capturedInput: LlmGenerateInput | undefined;
    const fakeLlm: LlmProviderPort = {
      providerName: LlmProviderName.GEMINI,
      isConfigured: () => true,
      generateResponse: vi.fn(async (input: LlmGenerateInput) => {
        capturedInput = input;
        return {
          text: JSON.stringify({
            courseName: 'Distributed Systems',
            evaluations: [
              { title: 'Final Exam', date: '2026-07-01', time: '10:00', weight: 100 },
            ],
          }),
          model: 'fake-gemini',
        };
      }),
    };

    const service = new EvaluationPlanExtractionService(fakeDocuments, fakeLlm);
    const result = await service.extractFromDocument('doc-42', TEST_USER);

    expect(getDocumentContent).toHaveBeenCalledWith('doc-42', TEST_USER.userId);
    expect(capturedInput?.disableToolCalling).toBe(true);
    expect(capturedInput?.temperature).toBe(EVALUATION_PLAN_EXTRACTION_TEMPERATURE);
    expect(capturedInput?.responseMimeType).toBe(EVALUATION_PLAN_JSON_MIME_TYPE);
    expect(capturedInput?.responseSchema).toEqual(EVALUATION_PLAN_RESPONSE_SCHEMA);
    expect(capturedInput?.messages[0]?.inlineData).toEqual([
      {
        mimeType: EVALUATION_PLAN_PDF_MIME_TYPE,
        dataBase64: pdfBytes.toString('base64'),
      },
    ]);
    expect(result.meta).toEqual({});
    expect(result.data.courseName).toBe('Distributed Systems');
    expect(result.data.evaluations[0]?.issues).toEqual([]);
  });
});
