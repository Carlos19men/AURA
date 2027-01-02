import {
  type ArgumentsHost,
  BadRequestException,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  DOCUMENT_ERROR_MESSAGES,
  DocumentErrorCode,
  type DocumentErrorBody,
} from '../documents.constants.js';

function hasStructuredCode(payload: unknown): payload is DocumentErrorBody {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    typeof (payload as { code?: unknown }).code === 'string'
  );
}

/**
 * Normalizes unstructured Express/Multer upload exceptions (e.g. LIMIT_FILE_SIZE -> 413)
 * into the stable `{ code, message }` error envelope used across chat-api.
 */
@Catch(HttpException)
export class DocumentUploadExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const status = exception.getStatus();
    const rawResponse = exception.getResponse();

    if (hasStructuredCode(rawResponse)) {
      response.status(status).json(rawResponse);
      return;
    }

    if (exception instanceof PayloadTooLargeException || status === HttpStatus.PAYLOAD_TOO_LARGE) {
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_TOO_LARGE,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_TOO_LARGE],
      };
      response.status(HttpStatus.PAYLOAD_TOO_LARGE).json(body);
      return;
    }

    if (exception instanceof BadRequestException) {
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_VALIDATION_ERROR,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_VALIDATION_ERROR],
      };
      response.status(HttpStatus.BAD_REQUEST).json(body);
      return;
    }

    response.status(status).json(rawResponse);
  }
}
