import { createHash, createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { getSyncnotesSizeLimits } from '../domain/import-validation.js';
import type {
  PdfDocumentReadRequest,
  PdfDocumentReader,
  PdfDocumentPayload,
} from '../domain/pdf-extraction.types.js';
import type {
  XlsxDocumentReader,
  XlsxDocumentPayload,
} from '../domain/xlsx-extraction.types.js';
import { SyncnotesFormat } from '../syncnotes.constants.js';
import { PrismaService } from './prisma.service.js';

const SIGNING_CONTEXT = 'aura.internal-document-read.v1';
const INTERNAL_CONTENT_ROUTE = 'internal/documents';
const CHAT_API_INTERNAL_URL = 'CHAT_API_INTERNAL_URL';
const AURA_DELEGATED_TOKEN_SECRET = 'AURA_DELEGATED_TOKEN_SECRET';
const READ_TIMEOUT_MS = 10_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MEDIA_TYPES = {
  [SyncnotesFormat.PDF]: 'application/pdf',
  [SyncnotesFormat.XLSX]: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  [SyncnotesFormat.MD]: 'text/markdown',
} as const;

/** Reads only owned, persisted study documents through the authenticated chat-api transfer. */
@Injectable()
export class ChatDocumentReader implements PdfDocumentReader, XlsxDocumentReader {
  constructor(private readonly prisma: PrismaService) {}

  async readPdf(request: PdfDocumentReadRequest): Promise<PdfDocumentPayload> {
    return { content: await this.read(request, SyncnotesFormat.PDF) };
  }

  async readXlsx(request: PdfDocumentReadRequest): Promise<XlsxDocumentPayload> {
    return { content: await this.read(request, SyncnotesFormat.XLSX) };
  }

  async readMarkdown(request: PdfDocumentReadRequest): Promise<PdfDocumentPayload> {
    return { content: await this.read(request, SyncnotesFormat.MD) };
  }

  private async read(
    request: PdfDocumentReadRequest,
    format:
      | typeof SyncnotesFormat.PDF
      | typeof SyncnotesFormat.XLSX
      | typeof SyncnotesFormat.MD,
  ): Promise<Buffer> {
    if (!UUID_PATTERN.test(request.documentId) || !UUID_PATTERN.test(request.ownerId)) {
      throw new Error('Invalid document reference or owner.');
    }
    const material = await this.prisma.studyMaterial.findUnique({
      where: { id: request.materialId },
      select: {
        ownerId: true,
        sources: { orderBy: { createdAt: 'asc' }, take: 1, select: { reference: true, metadata: true } },
      },
    });
    const source = material?.sources[0];
    const metadata = source?.metadata;
    if (
      material?.ownerId !== request.ownerId ||
      source?.reference !== request.documentId ||
      !metadata || typeof metadata !== 'object' || Array.isArray(metadata) ||
      metadata.format !== format || metadata.mediaType !== MEDIA_TYPES[format] ||
      typeof metadata.fileSize !== 'number'
    ) {
      throw new Error('Document is not authorized for this material.');
    }
    const owner = await this.prisma.owner.findUnique({ where: { id: request.ownerId } });
    if (!owner || !UUID_PATTERN.test(owner.externalId)) {
      throw new Error('Document owner is not an authenticated chat user.');
    }
    const secret = process.env[AURA_DELEGATED_TOKEN_SECRET];
    const baseUrl = process.env[CHAT_API_INTERNAL_URL];
    if (!secret || secret.length < 32 || !baseUrl) {
      throw new Error('Internal document transfer is not configured.');
    }
    const base = new URL(baseUrl);
    if (
      !['http:', 'https:'].includes(base.protocol) || base.username || base.password ||
      base.search || base.hash
    ) {
      throw new Error('Invalid internal document transfer URL.');
    }
    const url = new URL(
      `${INTERNAL_CONTENT_ROUTE}/${request.documentId}/content`,
      `${base.href.replace(/\/+$/, '')}/`,
    );
    const timestamp = String(Date.now());
    const signed = `${SIGNING_CONTEXT}\n${request.documentId}\n${owner.externalId}\n${timestamp}`;
    const signature = createHmac('sha256', secret).update(signed).digest('hex');
    const response = await fetch(url, {
      headers: {
        'x-aura-document-owner': owner.externalId,
        'x-aura-document-time': timestamp,
        'x-aura-document-signature': signature,
      },
      redirect: 'error',
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    const maxBytes = getSyncnotesSizeLimits(format).maxBytes;
    if (
      !response.ok || response.status !== 200 ||
      response.headers.get('content-type') !== MEDIA_TYPES[format] ||
      Number(response.headers.get('content-length')) !== metadata.fileSize ||
      metadata.fileSize > maxBytes || !response.body
    ) {
      await response.body?.cancel();
      throw new Error('Document content or metadata does not match the authorized import.');
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > maxBytes || size > metadata.fileSize) {
        await response.body.cancel().catch(() => undefined);
        throw new Error('Document exceeds the authorized file size.');
      }
      chunks.push(chunk);
    }
    const content = Buffer.concat(chunks);
    const checksum = createHash('sha256').update(content).digest('hex');
    if (
      size !== metadata.fileSize ||
      checksum !== response.headers.get('x-aura-document-checksum') ||
      !['study', 'private_study', 'academic_notes', 'course_material'].includes(
        response.headers.get('x-aura-document-purpose') ?? '',
      )
    ) {
      throw new Error('Document integrity or purpose verification failed.');
    }
    return content;
  }
}
