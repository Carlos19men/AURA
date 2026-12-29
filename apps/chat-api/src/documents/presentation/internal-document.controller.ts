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
import { DocumentPurpose } from '../documents.constants.js';

const INTERNAL_DOCUMENT_ROUTE = 'internal/documents';
const CONTENT_ROUTE = ':documentId/content';
const SIGNING_CONTEXT = 'aura.internal-document-read.v1';
const MAX_CLOCK_SKEW_MS = 30_000;
const ALLOWED_PURPOSES = new Set<string>([
  DocumentPurpose.STUDY,
  DocumentPurpose.PRIVATE_STUDY,
  DocumentPurpose.ACADEMIC_NOTES,
  DocumentPurpose.COURSE_MATERIAL,
]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Service-only document transfer; never accepts a browser session as authorization. */
@ApiExcludeController()
@Controller(INTERNAL_DOCUMENT_ROUTE)
export class InternalDocumentController {
  constructor(
    private readonly documents: DocumentsUseCase,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Get(CONTENT_ROUTE)
  async read(
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Headers('x-aura-document-owner') ownerId: string | undefined,
    @Headers('x-aura-document-time') timestamp: string | undefined,
    @Headers('x-aura-document-signature') signature: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const secret = this.config.get<string>(EnvKey.AURA_DELEGATED_TOKEN_SECRET);
    if (!secret || secret.length < 32) {
      throw new HttpException('Document service is not configured.', HttpStatus.SERVICE_UNAVAILABLE);
    }
    const time = Number(timestamp);
    const signed = `${SIGNING_CONTEXT}\n${documentId}\n${ownerId}\n${timestamp}`;
    const expected = createHmac('sha256', secret).update(signed).digest();
    const provided = typeof signature === 'string' && /^[0-9a-f]{64}$/i.test(signature)
      ? Buffer.from(signature, 'hex')
      : Buffer.alloc(0);
    if (
      !ownerId || !UUID_PATTERN.test(ownerId) ||
      !timestamp || !/^\d{13}$/.test(timestamp) ||
      !Number.isSafeInteger(time) || Math.abs(Date.now() - time) > MAX_CLOCK_SKEW_MS ||
      provided.length !== expected.length || !timingSafeEqual(provided, expected)
    ) {
      throw new HttpException('Invalid document service credential.', HttpStatus.UNAUTHORIZED);
    }

    const metadata = await this.documents.getDocumentMetadata(documentId, ownerId);
    if (!ALLOWED_PURPOSES.has(metadata.purpose)) {
      throw new HttpException('Document is not available for study.', HttpStatus.FORBIDDEN);
    }
    const content = await this.documents.getDocumentContent(documentId, ownerId);
    const checksum = createHash('sha256').update(content.buffer).digest('hex');
    if (checksum !== metadata.checksumSha256 || content.buffer.length !== metadata.sizeBytes) {
      throw new HttpException('Document content is unavailable.', HttpStatus.SERVICE_UNAVAILABLE);
    }

    response.setHeader('Content-Type', metadata.mediaType);
    response.setHeader('Content-Length', String(metadata.sizeBytes));
    response.setHeader('X-Aura-Document-Checksum', metadata.checksumSha256);
    response.setHeader('X-Aura-Document-Purpose', metadata.purpose);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(content.buffer);
  }
}
