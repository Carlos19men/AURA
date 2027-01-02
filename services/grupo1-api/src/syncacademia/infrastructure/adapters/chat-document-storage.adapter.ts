import { createHash, createHmac } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { MimeType } from '../../../common/constants/http.constants.js';
import type {
  DocumentStoragePort,
  StoredDocumentDescriptor,
} from '../../application/ports/document-storage.port.js';
import {
  ScheduleImportPurpose,
  StorageMode,
} from '../../domain/syncacademia.enums.js';
import {
  ScheduleStorageErrorCode,
  SyncacademiaErrorDetail,
} from '../../syncacademia.constants.js';
import { PdfValidationConfig } from '../config/pdf-validation.config.js';

const SIGNING_CONTEXT = 'aura.internal-document-read.v1';
const INTERNAL_DOCUMENTS_ROUTE = 'internal/documents';
const CHAT_API_INTERNAL_URL = 'CHAT_API_INTERNAL_URL';
const AURA_DELEGATED_TOKEN_SECRET = 'AURA_DELEGATED_TOKEN_SECRET';
const READ_TIMEOUT_MS = 10_000;
const MIN_SECRET_LENGTH = 32;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const InternalHeader = {
  OWNER: 'x-aura-document-owner',
  TIME: 'x-aura-document-time',
  PURPOSE: 'x-aura-document-purpose',
  SIGNATURE: 'x-aura-document-signature',
} as const;

const ResponseHeader = {
  CONTENT_TYPE: 'content-type',
  CONTENT_LENGTH: 'content-length',
  CHECKSUM: 'x-aura-document-checksum',
  PURPOSE: 'x-aura-document-purpose',
} as const;

interface ChatDocumentMetadataResponse {
  documentId: string;
  fileName: string;
  mediaType: string;
  extension: string;
  sizeBytes: number;
  checksumSha256: string;
  purpose: string;
  createdAt: string;
  expiresAt?: string;
}

/**
 * Typed error thrown by {@link ChatDocumentStorageAdapter} without leaking
 * signing secrets, filesystem paths, or raw PDF payloads.
 */
export class ChatDocumentStorageError extends Error {
  readonly code: ScheduleStorageErrorCode;
  readonly httpStatus: HttpStatus;
  readonly detail: string;

  constructor(
    code: ScheduleStorageErrorCode,
    httpStatus: HttpStatus,
    detail: string,
  ) {
    super(detail);
    this.name = 'ChatDocumentStorageError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.detail = detail;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseDescriptorPayload(
  raw: unknown,
  expectedDocumentId: string,
): ChatDocumentMetadataResponse {
  if (!isPlainObject(raw)) {
    throw new ChatDocumentStorageError(
      ScheduleStorageErrorCode.DOCUMENT_INTEGRITY_FAILED,
      HttpStatus.SERVICE_UNAVAILABLE,
      SyncacademiaErrorDetail.DOCUMENT_INTEGRITY_FAILED,
    );
  }

  const {
    documentId,
    fileName,
    mediaType,
    extension,
    sizeBytes,
    checksumSha256,
    purpose,
    createdAt,
    expiresAt,
  } = raw;

  const isValid =
    typeof documentId === 'string' &&
    documentId.toLowerCase() === expectedDocumentId.toLowerCase() &&
    typeof fileName === 'string' &&
    fileName.trim().length > 0 &&
    typeof mediaType === 'string' &&
    mediaType.trim().length > 0 &&
    typeof extension === 'string' &&
    extension.trim().length > 0 &&
    typeof sizeBytes === 'number' &&
    Number.isFinite(sizeBytes) &&
    sizeBytes >= 0 &&
    typeof checksumSha256 === 'string' &&
    checksumSha256.trim().length > 0 &&
    typeof purpose === 'string' &&
    purpose.trim().length > 0 &&
    typeof createdAt === 'string' &&
    createdAt.trim().length > 0;

  if (!isValid) {
    throw new ChatDocumentStorageError(
      ScheduleStorageErrorCode.DOCUMENT_INTEGRITY_FAILED,
      HttpStatus.SERVICE_UNAVAILABLE,
      SyncacademiaErrorDetail.DOCUMENT_INTEGRITY_FAILED,
    );
  }

  return {
    documentId,
    fileName,
    mediaType,
    extension,
    sizeBytes,
    checksumSha256,
    purpose,
    createdAt,
    ...(typeof expiresAt === 'string' ? { expiresAt } : {}),
  };
}

/**
 * Reads owned schedule PDF descriptors and binary bytes from `chat-api` over
 * the HMAC-signed internal transfer endpoints when `G1_AUTH_MODE=integrated`.
 */
@Injectable()
export class ChatDocumentStorageAdapter implements DocumentStoragePort {
  readonly storageMode = StorageMode.PLATFORM_STORAGE;

  constructor(private readonly pdfConfig: PdfValidationConfig) {}

  async getDocumentDescriptor(
    documentId: string,
    ownerExternalId?: string,
  ): Promise<StoredDocumentDescriptor | null> {
    if (!UUID_PATTERN.test(documentId)) {
      return null;
    }
    if (!ownerExternalId || !UUID_PATTERN.test(ownerExternalId)) {
      return null;
    }

    const request = this.buildSignedRequest(
      documentId,
      ownerExternalId,
      `${INTERNAL_DOCUMENTS_ROUTE}/${documentId}`,
    );

    const response = await this.performFetch(request.url, request.headers);
    if (response.status === HttpStatus.NOT_FOUND) {
      await response.body?.cancel();
      return null;
    }
    if (response.status === HttpStatus.FORBIDDEN) {
      await response.body?.cancel();
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_PURPOSE_DENIED,
        HttpStatus.FORBIDDEN,
        SyncacademiaErrorDetail.DOCUMENT_PURPOSE_DENIED,
      );
    }
    if (response.status !== HttpStatus.OK) {
      await response.body?.cancel();
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_STORAGE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
        SyncacademiaErrorDetail.DOCUMENT_STORAGE_UNAVAILABLE,
      );
    }

    let rawJson: unknown;
    try {
      rawJson = await response.json();
    } catch {
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_INTEGRITY_FAILED,
        HttpStatus.SERVICE_UNAVAILABLE,
        SyncacademiaErrorDetail.DOCUMENT_INTEGRITY_FAILED,
      );
    }

    const metadata = parseDescriptorPayload(rawJson, documentId);
    if (metadata.purpose !== ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT) {
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_PURPOSE_DENIED,
        HttpStatus.FORBIDDEN,
        SyncacademiaErrorDetail.DOCUMENT_PURPOSE_DENIED,
      );
    }

    return {
      documentId: metadata.documentId,
      ownerExternalId,
      allowedPurposes: [metadata.purpose],
      mimeType: metadata.mediaType,
      extension: metadata.extension,
      fileName: metadata.fileName,
      sizeBytes: metadata.sizeBytes,
      checksumSha256: metadata.checksumSha256,
      storageMode: this.storageMode,
      uploadedAt: metadata.createdAt,
      metadata: {
        sourceChannel: 'chat_api_internal',
        ...(metadata.expiresAt ? { expiresAt: metadata.expiresAt } : {}),
      },
    };
  }

  async getDocumentContent(
    documentId: string,
    ownerExternalId?: string,
  ): Promise<Buffer | null> {
    if (
      !UUID_PATTERN.test(documentId) ||
      !ownerExternalId ||
      !UUID_PATTERN.test(ownerExternalId)
    ) {
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_CONTENT_UNAVAILABLE,
        HttpStatus.NOT_FOUND,
        SyncacademiaErrorDetail.DOCUMENT_CONTENT_UNAVAILABLE,
      );
    }

    const request = this.buildSignedRequest(
      documentId,
      ownerExternalId,
      `${INTERNAL_DOCUMENTS_ROUTE}/${documentId}/content`,
    );

    const response = await this.performFetch(request.url, request.headers);
    if (
      response.status === HttpStatus.NOT_FOUND ||
      response.status === HttpStatus.GONE
    ) {
      await response.body?.cancel();
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_CONTENT_UNAVAILABLE,
        HttpStatus.NOT_FOUND,
        SyncacademiaErrorDetail.DOCUMENT_CONTENT_UNAVAILABLE,
      );
    }
    if (response.status === HttpStatus.FORBIDDEN) {
      await response.body?.cancel();
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_PURPOSE_DENIED,
        HttpStatus.FORBIDDEN,
        SyncacademiaErrorDetail.DOCUMENT_PURPOSE_DENIED,
      );
    }
    if (response.status !== HttpStatus.OK || !response.body) {
      await response.body?.cancel();
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_STORAGE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
        SyncacademiaErrorDetail.DOCUMENT_STORAGE_UNAVAILABLE,
      );
    }

    const maxBytes = this.pdfConfig.getLimits().maxSizeBytes;
    const contentType = (response.headers.get(ResponseHeader.CONTENT_TYPE) ?? '')
      .split(';')[0]
      ?.trim()
      .toLowerCase();
    const declaredLength = Number(
      response.headers.get(ResponseHeader.CONTENT_LENGTH),
    );
    const expectedChecksum = response.headers.get(ResponseHeader.CHECKSUM);
    const responsePurpose = response.headers.get(ResponseHeader.PURPOSE);

    if (
      contentType !== MimeType.APPLICATION_PDF ||
      responsePurpose !== ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT ||
      !Number.isSafeInteger(declaredLength) ||
      declaredLength <= 0 ||
      declaredLength > maxBytes ||
      !expectedChecksum
    ) {
      await response.body.cancel();
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_INTEGRITY_FAILED,
        HttpStatus.SERVICE_UNAVAILABLE,
        SyncacademiaErrorDetail.DOCUMENT_INTEGRITY_FAILED,
      );
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      for await (const chunk of response.body) {
        totalBytes += chunk.byteLength;
        if (totalBytes > maxBytes || totalBytes > declaredLength) {
          await response.body.cancel().catch(() => undefined);
          throw new ChatDocumentStorageError(
            ScheduleStorageErrorCode.DOCUMENT_INTEGRITY_FAILED,
            HttpStatus.SERVICE_UNAVAILABLE,
            SyncacademiaErrorDetail.DOCUMENT_INTEGRITY_FAILED,
          );
        }
        chunks.push(chunk);
      }
    } catch (error) {
      if (error instanceof ChatDocumentStorageError) {
        throw error;
      }
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_STORAGE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
        SyncacademiaErrorDetail.DOCUMENT_STORAGE_UNAVAILABLE,
      );
    }

    const content = Buffer.concat(chunks);
    const actualChecksum = createHash('sha256').update(content).digest('hex');
    if (totalBytes !== declaredLength || actualChecksum !== expectedChecksum) {
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_INTEGRITY_FAILED,
        HttpStatus.SERVICE_UNAVAILABLE,
        SyncacademiaErrorDetail.DOCUMENT_INTEGRITY_FAILED,
      );
    }

    return content;
  }

  private buildSignedRequest(
    documentId: string,
    ownerExternalId: string,
    relativePath: string,
  ): { url: URL; headers: Record<string, string> } {
    const secret = process.env[AURA_DELEGATED_TOKEN_SECRET];
    const baseUrl = process.env[CHAT_API_INTERNAL_URL];
    if (!secret || secret.length < MIN_SECRET_LENGTH || !baseUrl) {
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_STORAGE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
        SyncacademiaErrorDetail.DOCUMENT_STORAGE_UNAVAILABLE,
      );
    }

    let base: URL;
    try {
      base = new URL(baseUrl);
    } catch {
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_STORAGE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
        SyncacademiaErrorDetail.DOCUMENT_STORAGE_UNAVAILABLE,
      );
    }

    if (
      !['http:', 'https:'].includes(base.protocol) ||
      base.username ||
      base.password ||
      base.search ||
      base.hash
    ) {
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_STORAGE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
        SyncacademiaErrorDetail.DOCUMENT_STORAGE_UNAVAILABLE,
      );
    }

    const url = new URL(relativePath, `${base.href.replace(/\/+$/, '')}/`);
    const timestamp = String(Date.now());
    const purpose = ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT;
    const signed = `${SIGNING_CONTEXT}\n${documentId}\n${ownerExternalId}\n${timestamp}\n${purpose}`;
    const signature = createHmac('sha256', secret).update(signed).digest('hex');

    return {
      url,
      headers: {
        [InternalHeader.OWNER]: ownerExternalId,
        [InternalHeader.TIME]: timestamp,
        [InternalHeader.PURPOSE]: purpose,
        [InternalHeader.SIGNATURE]: signature,
      },
    };
  }

  private async performFetch(
    url: URL,
    headers: Record<string, string>,
  ): Promise<Response> {
    try {
      return await fetch(url, {
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      });
    } catch {
      throw new ChatDocumentStorageError(
        ScheduleStorageErrorCode.DOCUMENT_STORAGE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
        SyncacademiaErrorDetail.DOCUMENT_STORAGE_UNAVAILABLE,
      );
    }
  }
}
