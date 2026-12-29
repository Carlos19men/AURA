import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import {
  DEFAULT_CHAT_MAX_DOCUMENT_BYTES,
  EnvKey,
} from '../common/constants/app.constants.js';
import { DocumentsUseCase } from './application/documents.use-case.js';
import { DOCUMENT_STORAGE, DOCUMENTS_REPOSITORY } from './documents.constants.js';
import { PrismaDocumentsRepository } from './infrastructure/persistence/prisma-documents.repository.js';
import { LocalDocumentStorageAdapter } from './infrastructure/storage/local-document-storage.adapter.js';
import { DocumentsController } from './presentation/documents.controller.js';
import { InternalDocumentController } from './presentation/internal-document.controller.js';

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
    PrismaDocumentsRepository,
    LocalDocumentStorageAdapter,
    {
      provide: DOCUMENTS_REPOSITORY,
      useExisting: PrismaDocumentsRepository,
    },
    {
      provide: DOCUMENT_STORAGE,
      useExisting: LocalDocumentStorageAdapter,
    },
  ],
  exports: [DocumentsUseCase, DOCUMENTS_REPOSITORY, DOCUMENT_STORAGE],
})
export class DocumentsModule {}
