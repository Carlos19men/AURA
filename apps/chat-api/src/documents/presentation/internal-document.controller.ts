import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  Controller,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../../auth/presentation/public.decorator.js';
import { EnvKey } from '../../common/constants/app.constants.js';
import { DocumentsUseCase } from '../application/documents.use-case.js';
import {
  DOCUMENT_CACHE_CONTROL_NO_STORE,
  DOCUMENT_CONTENT_ROUTE,
  DOCUMENT_CONTENT_TYPE_OPTIONS_NOSNIFF,
  DOCUMENT_DETAIL_ROUTE,
  DOCUMENT_ERROR_MESSAGES,
  DOCUMENT_ID_PARAM,
  DocumentErrorCode,
  DocumentPurpose,
  DocumentResponseHeader,
  INTERNAL_DOCUMENTS_ROUTE_PREFIX,
  InternalDocumentHeader,
} from '../documents.constants.js';
import type { PublicStoredDocument } from '../domain/documents.types.js';

const SIGNING_CONTEXT = 'aura.internal-document-read.v1';
const MAX_CLOCK_SKEW_MS = 30_000;
const STUDY_PURPOSES = new Set<string>([
  DocumentPurpose.STUDY,
  DocumentPurpose.PRIVATE_STUDY,
  DocumentPurpose.ACADEMIC_NOTES,
  DocumentPurpose.COURSE_MATERIAL,
  DocumentPurpose.STUDY_GUIDE,
]);
const SCHEDULE_PURPOSES = new Set<string>([DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface VerifiedServiceRequest {
  ownerId: string;
  allowedPurposes: ReadonlySet<string>;
  forbiddenErrorCode:
    | typeof DocumentErrorCode.DOCUMENT_NOT_AVAILABLE_FOR_STUDY
    | typeof DocumentErrorCode.DOCUMENT_NOT_AVAILABLE_FOR_SCHEDULE;
}

/** Service-only document transfer; never accepts a browser session as authorization. */
@ApiExcludeController()
@Controller(INTERNAL_DOCUMENTS_ROUTE_PREFIX)
export class InternalDocumentController {
  constructor(
    private readonly documents: DocumentsUseCase,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Get(DOCUMENT_DETAIL_ROUTE)
  async getDescriptor(
    @Param(DOCUMENT_ID_PARAM, ParseUUIDPipe) documentId: string,
    @Headers(InternalDocumentHeader.OWNER) ownerId: string | undefined,
    @Headers(InternalDocumentHeader.TIME) timestamp: string | undefined,
    @Headers(InternalDocumentHeader.PURPOSE) requestedPurpose: string | undefined,
    @Headers(InternalDocumentHeader.SIGNATURE) signature: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PublicStoredDocument> {
    const verified = this.verifyServiceRequest(
      documentId,
      ownerId,
      timestamp,
      signature,
      requestedPurpose,
    );

    const metadata = await this.documents.getDocumentMetadata(documentId, verified.ownerId);
    this.assertAllowedPurpose(metadata.purpose, verified);

    response.setHeader(DocumentResponseHeader.PURPOSE, metadata.purpose);
    response.setHeader(DocumentResponseHeader.CACHE_CONTROL, DOCUMENT_CACHE_CONTROL_NO_STORE);
    response.setHeader(
      DocumentResponseHeader.CONTENT_TYPE_OPTIONS,
      DOCUMENT_CONTENT_TYPE_OPTIONS_NOSNIFF,
    );
    return metadata;
  }

  @Public()
  @Get(DOCUMENT_CONTENT_ROUTE)
  async read(
    @Param(DOCUMENT_ID_PARAM, ParseUUIDPipe) documentId: string,
    @Headers(InternalDocumentHeader.OWNER) ownerId: string | undefined,
    @Headers(InternalDocumentHeader.TIME) timestamp: string | undefined,
    @Headers(InternalDocumentHeader.PURPOSE) requestedPurpose: string | undefined,
    @Headers(InternalDocumentHeader.SIGNATURE) signature: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const verified = this.verifyServiceRequest(
      documentId,
      ownerId,
      timestamp,
      signature,
      requestedPurpose,
    );

    const metadata = await this.documents.getDocumentMetadata(documentId, verified.ownerId);
    this.assertAllowedPurpose(metadata.purpose, verified);

    const content = await this.documents.getDocumentContent(documentId, verified.ownerId);
    const checksum = createHash('sha256').update(content.buffer).digest('hex');
    if (checksum !== metadata.checksumSha256 || content.buffer.length !== metadata.sizeBytes) {
      throw new HttpException(
        DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_CONTENT_UNAVAILABLE],
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    response.setHeader(DocumentResponseHeader.CONTENT_TYPE, metadata.mediaType);
    response.setHeader(DocumentResponseHeader.CONTENT_LENGTH, String(metadata.sizeBytes));
    response.setHeader(DocumentResponseHeader.CHECKSUM, metadata.checksumSha256);
    response.setHeader(DocumentResponseHeader.PURPOSE, metadata.purpose);
    response.setHeader(DocumentResponseHeader.CACHE_CONTROL, DOCUMENT_CACHE_CONTROL_NO_STORE);
    response.setHeader(
      DocumentResponseHeader.CONTENT_TYPE_OPTIONS,
      DOCUMENT_CONTENT_TYPE_OPTIONS_NOSNIFF,
    );
    return new StreamableFile(content.buffer);
  }

  private verifyServiceRequest(
    documentId: string,
    ownerId: string | undefined,
    timestamp: string | undefined,
    signature: string | undefined,
    requestedPurpose: string | undefined,
  ): VerifiedServiceRequest {
    const secret = this.config.get<string>(EnvKey.AURA_DELEGATED_TOKEN_SECRET);
    if (!secret || secret.length < 32) {
      throw new HttpException(
        DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_SERVICE_UNAVAILABLE],
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    if (
      requestedPurpose !== undefined &&
      requestedPurpose !== DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT
    ) {
      throw new HttpException(
        DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_INVALID_PURPOSE],
        HttpStatus.FORBIDDEN,
      );
    }

    const isScheduleRequest = requestedPurpose === DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT;
    const time = Number(timestamp);
    const signed = isScheduleRequest
      ? `${SIGNING_CONTEXT}\n${documentId}\n${ownerId}\n${timestamp}\n${requestedPurpose}`
      : `${SIGNING_CONTEXT}\n${documentId}\n${ownerId}\n${timestamp}`;
    const expected = createHmac('sha256', secret).update(signed).digest();
    const provided =
      typeof signature === 'string' && /^[0-9a-f]{64}$/i.test(signature)
        ? Buffer.from(signature, 'hex')
        : Buffer.alloc(0);

    if (
      !ownerId ||
      !UUID_PATTERN.test(ownerId) ||
      !timestamp ||
      !/^\d{13}$/.test(timestamp) ||
      !Number.isSafeInteger(time) ||
      Math.abs(Date.now() - time) > MAX_CLOCK_SKEW_MS ||
      provided.length !== expected.length ||
      !timingSafeEqual(provided, expected)
    ) {
      throw new HttpException(
        DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_INVALID_SERVICE_CREDENTIAL],
        HttpStatus.UNAUTHORIZED,
      );
    }

    return {
      ownerId,
      allowedPurposes: isScheduleRequest ? SCHEDULE_PURPOSES : STUDY_PURPOSES,
      forbiddenErrorCode: isScheduleRequest
        ? DocumentErrorCode.DOCUMENT_NOT_AVAILABLE_FOR_SCHEDULE
        : DocumentErrorCode.DOCUMENT_NOT_AVAILABLE_FOR_STUDY,
    };
  }

  private assertAllowedPurpose(purpose: string, verified: VerifiedServiceRequest): void {
    if (!verified.allowedPurposes.has(purpose)) {
      throw new HttpException(
        DOCUMENT_ERROR_MESSAGES[verified.forbiddenErrorCode],
        HttpStatus.FORBIDDEN,
      );
    }
  }
}
