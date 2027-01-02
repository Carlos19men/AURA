import { S3Client } from '@aws-sdk/client-s3';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { DEFAULT_CHAT_MAX_DOCUMENT_BYTES, EnvKey } from '../common/constants/app.constants.js';
import type { DocumentStoragePort } from './application/document-storage.port.js';
import { DocumentsUseCase } from './application/documents.use-case.js';
import { ExpiredDocumentsCleanupService } from './application/expired-documents-cleanup.service.js';
import { DOCUMENT_STORAGE, DOCUMENTS_REPOSITORY } from './documents.constants.js';
import { PrismaDocumentsRepository } from './infrastructure/persistence/prisma-documents.repository.js';
import { LocalDocumentStorageAdapter } from './infrastructure/storage/local-document-storage.adapter.js';
import { S3DocumentStorageAdapter } from './infrastructure/storage/s3-document-storage.adapter.js';
import { DocumentsController } from './presentation/documents.controller.js';
import { InternalDocumentController } from './presentation/internal-document.controller.js';

/**
 * Object storage when S3_BUCKET is set, the local volume otherwise. Credentials come
 * from the standard AWS_* variables read by the SDK.
 */
export function createDocumentStorage(
  configService: ConfigService,
  local: LocalDocumentStorageAdapter,
): DocumentStoragePort {
  const bucket = configService.get<string>(EnvKey.S3_BUCKET)?.trim();
  if (!bucket) {
    return local;
  }
  const endpoint = configService.get<string>(EnvKey.S3_ENDPOINT)?.trim();
  const client = new S3Client(endpoint ? { endpoint, forcePathStyle: true } : {});
  return new S3DocumentStorageAdapter(client, bucket);
}

/** Private platform document storage module (CHAT-13). */
@Module({
  imports: [
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const maxBytes =
          configService.get<number>(EnvKey.CHAT_MAX_DOCUMENT_BYTES) ??
          DEFAULT_CHAT_MAX_DOCUMENT_BYTES;
        return {
          limits: {
            fileSize: maxBytes,
            files: 1,
          },
        };
      },
    }),
  ],
  controllers: [DocumentsController, InternalDocumentController],
  providers: [
    DocumentsUseCase,
    ExpiredDocumentsCleanupService,
    PrismaDocumentsRepository,
    LocalDocumentStorageAdapter,
    {
      provide: DOCUMENTS_REPOSITORY,
      useExisting: PrismaDocumentsRepository,
    },
    {
      provide: DOCUMENT_STORAGE,
      useFactory: createDocumentStorage,
      inject: [ConfigService, LocalDocumentStorageAdapter],
    },
  ],
  exports: [DocumentsUseCase, DOCUMENTS_REPOSITORY, DOCUMENT_STORAGE],
})
export class DocumentsModule {}
