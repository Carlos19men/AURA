import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { MimeType } from '../../common/constants/http.constants.js';
import {
  hasPdfExtension,
  inspectPdfBuffer,
} from '../domain/pdf-validator.js';
import {
  PdfDocumentKind,
  PdfValidationRejectionReason,
} from '../domain/syncacademia.enums.js';
import {
  PdfValidationConfig,
  type PdfValidationLimitsConfig,
} from '../infrastructure/config/pdf-validation.config.js';
import {
  SyncacademiaProblemException,
} from '../presentation/errors/syncacademia-problem.exception.js';
import {
  ErrorCode,
  PDF_VALIDATION_REJECTED_EVENT,
  SyncacademiaErrorDetail,
} from '../syncacademia.constants.js';
import type { StoredDocumentDescriptor } from './ports/document-storage.port.js';

/** Parameters supplied to validate a candidate schedule PDF before queueing. */
export interface ValidateSchedulePdfParams {
  descriptor: StoredDocumentDescriptor;
  content: Buffer | null;
  requestId: string;
}

/** Outcome of validating a schedule PDF without performing text extraction. */
export interface ValidatedPdfMetadata {
  actualMimeType: string;
  pdfKind: PdfDocumentKind;
  requiresOcr: boolean;
  pageCount: number | null;
  certified: false;
}

interface RejectionSpec {
  status: HttpStatus;
  code: ErrorCode;
  detail: string;
  reason: PdfValidationRejectionReason;
  requestId: string;
}

const REJECTION_BY_REASON: Record<
  PdfValidationRejectionReason,
  { status: HttpStatus; code: ErrorCode; detail: string }
> = {
  [PdfValidationRejectionReason.UNSUPPORTED_DECLARED_FORMAT]: {
    status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    code: ErrorCode.UNSUPPORTED_FORMAT,
    detail: SyncacademiaErrorDetail.UNSUPPORTED_DECLARED_FORMAT,
  },
  [PdfValidationRejectionReason.UNSUPPORTED_STORED_FORMAT]: {
    status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    code: ErrorCode.UNSUPPORTED_FORMAT,
    detail: SyncacademiaErrorDetail.UNSUPPORTED_STORED_FORMAT,
  },
  [PdfValidationRejectionReason.INVALID_EXTENSION]: {
    status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    code: ErrorCode.UNSUPPORTED_FORMAT,
    detail: SyncacademiaErrorDetail.UNSUPPORTED_FILE_EXTENSION,
  },
  [PdfValidationRejectionReason.FAKE_PDF_SIGNATURE]: {
    status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    code: ErrorCode.UNSUPPORTED_FORMAT,
    detail: SyncacademiaErrorDetail.FAKE_PDF_SIGNATURE,
  },
  [PdfValidationRejectionReason.FILE_TOO_LARGE]: {
    status: HttpStatus.PAYLOAD_TOO_LARGE,
    code: ErrorCode.FILE_TOO_LARGE,
    detail: SyncacademiaErrorDetail.SCHEDULE_PDF_TOO_LARGE,
  },
  [PdfValidationRejectionReason.EMPTY_DOCUMENT]: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
    detail: SyncacademiaErrorDetail.EMPTY_PDF_DOCUMENT,
  },
  [PdfValidationRejectionReason.CORRUPT_PDF_STRUCTURE]: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
    detail: SyncacademiaErrorDetail.CORRUPT_PDF_STRUCTURE,
  },
  [PdfValidationRejectionReason.ENCRYPTED_PDF]: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
    detail: SyncacademiaErrorDetail.ENCRYPTED_PDF_NOT_ALLOWED,
  },
  [PdfValidationRejectionReason.INVALID_PAGE_COUNT]: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
    detail: SyncacademiaErrorDetail.INVALID_PDF_PAGE_COUNT,
  },
  [PdfValidationRejectionReason.PAGE_LIMIT_EXCEEDED]: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
    detail: SyncacademiaErrorDetail.PDF_PAGE_LIMIT_EXCEEDED,
  },
  [PdfValidationRejectionReason.SCANNED_PDF_DISABLED]: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
    detail: SyncacademiaErrorDetail.SCANNED_PDF_NOT_ALLOWED,
  },
  [PdfValidationRejectionReason.MISSING_REQUIRED_METADATA]: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
    detail: SyncacademiaErrorDetail.MISSING_DOCUMENT_METADATA,
  },
};

/**
 * Validates schedule PDF metadata, size limits, MIME/extension, binary
 * structure, encryption, page count, and digital vs. scanned classification
 * before any persistence or extraction takes place.
 */
@Injectable()
export class PdfValidationService {
  private readonly logger = new Logger(PdfValidationService.name);

  constructor(private readonly pdfConfig: PdfValidationConfig) {}

  /**
   * Validates a stored schedule PDF candidate against environment-configured
   * limits and logs only the structured rejection reason when invalid.
   */
  validateSchedulePdf(
    params: ValidateSchedulePdfParams,
  ): ValidatedPdfMetadata {
    const limits = this.pdfConfig.getLimits();
    const { descriptor, content, requestId } = params;

    this.validateRequiredMetadata(descriptor, requestId);
    const actualMimeType = this.validateMimeAndExtension(descriptor, requestId);
    this.validateFileSize({
      sizeBytes: descriptor.sizeBytes,
      content,
      limits,
      requestId,
    });

    if (content) {
      return this.validateBinaryContent({
        actualMimeType,
        content,
        limits,
        requestId,
      });
    }

    return this.validateDescriptorPageCount({
      actualMimeType,
      pageCount: descriptor.pageCount ?? null,
      limits,
      requestId,
    });
  }

  private validateRequiredMetadata(
    descriptor: StoredDocumentDescriptor,
    requestId: string,
  ): void {
    const hasRequiredFields =
      Boolean(descriptor.fileName?.trim()) &&
      Boolean(descriptor.checksumSha256?.trim()) &&
      Boolean(descriptor.uploadedAt?.trim());

    if (!hasRequiredFields) {
      this.rejectByReason(
        PdfValidationRejectionReason.MISSING_REQUIRED_METADATA,
        requestId,
      );
    }
  }

  private validateMimeAndExtension(
    descriptor: StoredDocumentDescriptor,
    requestId: string,
  ): string {
    const actualMimeType = descriptor.mimeType.trim().toLowerCase();
    if (actualMimeType !== MimeType.APPLICATION_PDF) {
      this.rejectByReason(
        PdfValidationRejectionReason.UNSUPPORTED_STORED_FORMAT,
        requestId,
      );
    }

    const hasValidFileNameExtension = hasPdfExtension(descriptor.fileName);
    const hasValidDeclaredExtension =
      descriptor.extension === undefined || hasPdfExtension(descriptor.extension);
    if (!hasValidFileNameExtension || !hasValidDeclaredExtension) {
      this.rejectByReason(
        PdfValidationRejectionReason.INVALID_EXTENSION,
        requestId,
      );
    }

    return actualMimeType;
  }

  private validateFileSize(params: {
    sizeBytes: number;
    content: Buffer | null;
    limits: PdfValidationLimitsConfig;
    requestId: string;
  }): void {
    const isEmptyDeclaredSize =
      !Number.isFinite(params.sizeBytes) || params.sizeBytes <= 0;
    if (isEmptyDeclaredSize) {
      this.rejectByReason(
        PdfValidationRejectionReason.EMPTY_DOCUMENT,
        params.requestId,
      );
    }

    const actualSizeBytes = params.content
      ? Math.max(params.sizeBytes, params.content.length)
      : params.sizeBytes;
    if (actualSizeBytes > params.limits.maxSizeBytes) {
      this.rejectByReason(
        PdfValidationRejectionReason.FILE_TOO_LARGE,
        params.requestId,
      );
    }
  }

  private validateBinaryContent(params: {
    actualMimeType: string;
    content: Buffer;
    limits: PdfValidationLimitsConfig;
    requestId: string;
  }): ValidatedPdfMetadata {
    const inspection = inspectPdfBuffer(params.content, {
      minPages: params.limits.minPages,
      maxPages: params.limits.maxPages,
      allowScannedPdf: params.limits.allowScannedPdf,
    });

    if (!inspection.valid) {
      this.rejectByReason(inspection.reason, params.requestId);
    }

    return {
      actualMimeType: params.actualMimeType,
      pdfKind: inspection.pdfKind,
      requiresOcr: inspection.requiresOcr,
      pageCount: inspection.pageCount,
      certified: false,
    };
  }

  private validateDescriptorPageCount(params: {
    actualMimeType: string;
    pageCount: number | null;
    limits: PdfValidationLimitsConfig;
    requestId: string;
  }): ValidatedPdfMetadata {
    if (params.pageCount !== null && params.pageCount < params.limits.minPages) {
      this.rejectByReason(
        PdfValidationRejectionReason.INVALID_PAGE_COUNT,
        params.requestId,
      );
    }

    if (params.pageCount !== null && params.pageCount > params.limits.maxPages) {
      this.rejectByReason(
        PdfValidationRejectionReason.PAGE_LIMIT_EXCEEDED,
        params.requestId,
      );
    }

    return {
      actualMimeType: params.actualMimeType,
      pdfKind: PdfDocumentKind.DIGITAL,
      requiresOcr: false,
      pageCount: params.pageCount,
      certified: false,
    };
  }

  /**
   * Logs only structured, non-sensitive rejection metadata and throws an
   * RFC 7807 compatible exception without persisting or queueing the input.
   */
  logAndThrowRejection(spec: RejectionSpec): never {
    this.logger.warn(
      JSON.stringify({
        event: PDF_VALIDATION_REJECTED_EVENT,
        requestId: spec.requestId,
        status: spec.status,
        code: spec.code,
        reason: spec.reason,
      }),
    );

    throw new SyncacademiaProblemException({
      status: spec.status,
      code: spec.code,
      detail: spec.detail,
    });
  }

  private rejectByReason(
    reason: PdfValidationRejectionReason,
    requestId: string,
  ): never {
    const spec = REJECTION_BY_REASON[reason];
    return this.logAndThrowRejection({
      ...spec,
      reason,
      requestId,
    });
  }
}
